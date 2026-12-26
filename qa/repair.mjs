// Node 24, ausschließlich seriell auf einer isolierten lokalen Depot-Wegwerfinstanz.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD.
// Eigene Sicherung und eigene Dateien. Während des Tests keine anderen Zugriffe oder Jobs.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createReadStream } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { lstat, mkdir, open, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { DEPOT_QA_FIXTURE, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && DEPOT_DATA && isAbsolute(DEPOT_DATA) && username && password,
  'Vollständig eingerichtete isolierte Depot-QS-Instanz erforderlich.');
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && process.env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv,process.env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')));
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/');
if (server.hostname === 'localhost') {
  const resolved = await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r => ['127.0.0.1','::1'].includes(r.address)));
}
const run = 'qa-repair-' + randomUUID().slice(0,12), data = resolve(DEPOT_DATA);
const objects = join(data,'objects'), folder = join(data,'backups'), own = new Map();
const backups = '/api/v1/backups', api = '/api/v1/storage/integrity', users = '/api/v1/users';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const temporary = ['read','admin'].map(role => ({ username:run + '-' + role,password:randomUUID(),role }));
const basic = ({username,password}) => ({Authorization:'Basic ' + Buffer.from(username + ':' + password).toString('base64')});
const [reader,secondAdmin] = temporary.map(basic), created = [];
const secrets = [password,...temporary.map(u => u.password),reader.Authorization,secondAdmin.Authorization];
let admin, checks = 0;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function digest(file) {
  const hasher = createHash('sha256');
  for await (const chunk of createReadStream(file)) hasher.update(chunk);
  return hasher.digest('hex');
}
async function directory(path) {
  assert((await lstat(path)).isDirectory() && relative(path,await realpath(path)) === '','Fremdes Verzeichnis.');
}
async function regular(path) {
  const stat = await lstat(path,{bigint:true});
  assert(stat.isFile() && stat.nlink === 1n && relative(path,await realpath(path)) === '','Reguläre Datei ohne Verknüpfungen erwartet.');
  return stat;
}
const absent = async file => assert.rejects(lstat(file),{code:'ENOENT'});

async function request(method,url,code,body,auth = admin,ui = true) {
  const endpoint = new URL(url,server);
  assert.equal(endpoint.origin,server.origin);
  const json = body != null && !Buffer.isBuffer(body);
  const response = await fetch(endpoint,{method,redirect:'error',signal:AbortSignal.timeout(180000),
    headers:{...auth,...(method !== 'GET' ? {Origin:server.origin} : {}),
      ...(ui && method !== 'GET' ? {'X-Depot-UI':'1'} : {}),
      ...(json ? {'Content-Type':'application/json'} : {})},
    body:json ? JSON.stringify(body) : body});
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,code,method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + code);
  checks++;
  assert(!secrets.some(value => bytes.includes(value)),'Vertrauliche Daten in einer HTTP-Antwort.');
  if (url.startsWith(api)) assert(!bytes.includes(data) && !bytes.includes(JSON.stringify(data).slice(1,-1)),
    'Absoluter Datenpfad im Prüfbericht.');
  if (code >= 400) return;
  if (url === '/api/v1/auth/login') {
    const cookie = response.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
    assert(cookie);
    return {Cookie:cookie.split(';')[0]};
  }
  if (url.startsWith('/artifactory/')) return {bytes,headers:response.headers};
  if (!bytes.length) return;
  try { return JSON.parse(bytes.toString()); }
  catch { throw new Error('Ungültiges JSON bei ' + method + ' ' + url); }
}
const get = (url,code = 200) => request('GET',url,code);
const post = (url,body,code = 200,auth) => request('POST',url,code,body,auth);
const current = async () => (await get(api)).job;
const active = job => ['running','cancelling'].includes(job?.status);
async function scan(changes = []) {
  let job = await post(api,{},202);
  assert.match(job.id,uuid);
  const id = job.id, deadline = Date.now() + 180000;
  while (active(job)) {
    assert(Date.now() < deadline,'Integritätsprüfung ohne Abschluss.');
    await sleep(50);
    job = await current();
    assert.equal(job.id,id);
  }
  assert.equal(job.status,'completed');
  assert.equal(job.total,job.checked);
  assert.equal(job.errors,changes.length,'Unerwarteter Schaden im Testbestand.');
  assert.equal(job.issues.length,changes.length);
  for (const [item,reason] of changes) {
    const issue = job.issues.find(i => i.sha256 === item.sha256);
    assert(issue && issue.repo === run && issue.reason === reason);
    assert.equal(issue.references,item.paths.length);
  }
  return job;
}
async function setup() {
  const status = await get('/api/v1/auth/status');
  assert(status.local && !status.setup && !status.authenticated);
  admin = await post('/api/v1/auth/login',{username,password},204);
  secrets.push(admin.Cookie);
  assert.equal((await get('/api/v1/overview')).role,'admin');
  const ops = await get('/api/v1/operations');
  assert(ops.ready && isAbsolute(ops.dataPath) && relative(data,await realpath(ops.dataPath)) === '');
  await directory(data);
  await directory(objects);
  await regular(join(objects,'.depot-store'));
  const storage = await get('/api/v1/storage');
  assert(storage.days === 0 && storage.freeBytes > 2 * storage.objectBytes + 256 * 1024 ** 2);
  const previous = await get(backups);
  assert(!previous.busy && !previous.enabled && previous.nextRun === null);
  assert.equal((await get(api + '/schedule')).enabled,false,'Prüfplan muss ausgeschaltet sein.');
  assert(isAbsolute(previous.directory) && relative(folder,previous.directory) === '');
  assert(!active(await current()));
  await scan();
  await post('/api/v1/repositories',{key:run,type:'local',policy:'mixed'},201);
  return previous;
}

async function backupJob(url,action) {
  const first = await post(url,{},202);
  assert.match(first.id,uuid);
  assert.match(first.backupId,uuid);
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const state = await get(backups);
    const job = state.jobs.find(j => j.id === first.id);
    assert(job && job.action === action && job.backupId === first.backupId && !job.scheduled);
    if (job.status !== 'running') {
      assert.equal(job.status,'success');
      const item = state.items.find(i => i.id === job.backupId);
      assert(item?.available && !item.scheduled && !state.busy);
      return item;
    }
    await sleep(100);
  }
  throw new Error('Zeitüberschreitung beim Sicherungsauftrag.');
}
async function createBackup(previous) {
  const item = await backupJob(backups,'create');
  assert(!previous.items.some(i => i.id === item.id));
  assert.equal(item.valid,null);
  assert.equal(item.verified,null);
  await directory(folder);
  const zip = join(folder,item.id + '.zip');
  const stat = await regular(zip);
  assert.equal(stat.size,BigInt(item.bytes));
  assert.equal(await digest(zip),item.sha256);
  return {...item,zip,ino:stat.ino};
}
async function verify(backup) {
  const item = await backupJob(backups + '/' + backup.id + '/verify','verify');
  assert(item.valid === true && item.verified && item.sha256 === backup.sha256 && item.id === backup.id);
}
// Nur den DOS-Zeitstempel des ersten lokalen ZIP-Headers ändern. Alle Einträge bleiben lesbar.
async function alteredArchive(backup,check) {
  await directory(folder);
  assert.equal((await regular(backup.zip)).ino,backup.ino);
  assert.equal(await digest(backup.zip),backup.sha256);
  const handle = await open(backup.zip,'r+');
  try {
    assert.equal((await handle.stat({bigint:true})).ino,backup.ino);
    const header = Buffer.alloc(12);
    assert.equal((await handle.read(header,0,12,0)).bytesRead,12);
    assert.equal(header.readUInt32LE(0),0x04034b50);
    const byte = header[10];
    async function replace(value) {
      assert.equal((await handle.write(Buffer.from([value]),0,1,10)).bytesWritten,1);
      await handle.sync();
    }
    try {
      await replace(byte ^ 1);
      assert.notEqual(await digest(backup.zip),backup.sha256);
      await check();
    } finally { await replace(byte); }
  } finally {
    await handle.close();
    assert.equal(await digest(backup.zip),backup.sha256);
  }
}

const maven = path => '/artifactory/' + run + '/' + path;
const detail = path => get('/api/v1/artifacts/detail?' + new URLSearchParams({repo:run,path}));
const trash = () => get('/api/v1/trash?q=' + run);
async function intact(item) {
  assert.equal(own.get(item.sha256),item);
  await directory(objects);
  await directory(dirname(item.file));
  const stat = await regular(item.file);
  assert.equal(stat.size,BigInt(item.bytes.length));
  assert.equal(await digest(item.file),item.sha256);
  return stat;
}
async function create(version,copies = 1,toTrash = false) {
  const bytes = Buffer.alloc(8192,run + '-' + randomUUID());
  const sha256 = hash(bytes), file = join(objects,sha256.slice(0,2),sha256);
  assert(!own.has(sha256));
  try { await directory(dirname(file)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await absent(file);
  const paths = [];
  for (let i=0;i<copies;i++) {
    const v = version + '.' + i, path = 'com/firma/qa/' + run + '/' + v + '/' + run + '-' + v + '.jar';
    await request('PUT',maven(path),201,bytes);
    paths.push({repo:run,path,trash:false});
  }
  if (toTrash) {
    const spec = {action:'delete',repo:run,path:paths[0].path,scope:'file'};
    const plan = await post('/api/v1/artifacts/preview',spec);
    assert.equal(plan.count,1);
    const result = await post('/api/v1/artifacts/apply',{...spec,revision:plan.revision});
    assert.match(result.trashId,uuid);
    paths[0].trash = true;
  }
  const item = {bytes,sha256,file,paths,ino:(await regular(file)).ino};
  own.set(sha256,item);
  await intact(item);
  return item;
}
async function downloads(item) {
  await intact(item);
  for (const {path,trash} of item.paths) {
    if (trash) await get(maven(path),404);
    else {
      const hit = await get(maven(path));
      assert(hit.bytes.equals(item.bytes),'Abweichender Inhalt beim Abruf nach Reparatur.');
      assert.equal(hit.headers.get('x-checksum-sha256'),item.sha256);
    }
  }
}

// Originale behalten. Nur die eigene Ersatzdatei oder einen exakt wiederhergestellten Inhalt entfernen.
async function damaged(changes,check) {
  const undo = [];
  try {
    for (const [item,reason] of changes) {
      assert.equal((await intact(item)).ino,item.ino);
      const file = item.file, saved = file + '.' + run;
      await absent(saved);
      await rename(file,saved);
      let replacement;
      undo.push(async () => {
        await directory(objects);
        await directory(dirname(file));
        assert.equal((await regular(saved)).ino,item.ino);
        assert.equal(await digest(saved),item.sha256);
        let current;
        try { current = await lstat(file,{bigint:true}); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (current?.isDirectory()) {
          assert(reason === 'unreadable' && current.ino === replacement?.ino);
          await rmdir(file);
        } else if (current) {
          const stat = await regular(file);
          if (stat.ino !== replacement?.ino) await intact(item);
          await unlink(file);
        }
        await absent(file);
        await rename(saved,file);
        assert.equal((await intact(item)).ino,item.ino);
      });
      if (reason === 'missing') continue;
      if (reason === 'unreadable') await mkdir(file);
      else {
        assert(reason === 'size' || reason === 'checksum');
        await writeFile(file,Buffer.alloc(item.bytes.length + Number(reason === 'size'),0xa5),{flag:'wx'});
      }
      replacement = await lstat(file,{bigint:true});
    }
    await check();
  } finally {
    const errors = [];
    for (const restore of undo.reverse()) {
      try { await restore(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors,'Rücksetzung der eigenen Testdateien fehlgeschlagen.');
  }
}

const endpoint = (job,operation) => api + '/' + job.id + '/repair/' + operation;
const key = (item,backup) => ({sha256:item.sha256,backupId:backup.id});
const confirmation = plan => ({sha256:plan.sha256,backupId:plan.backupId,revision:plan.revision,confirm:'REPARIEREN'});
function result(item) {
  const trash = item.paths.filter(p => p.trash).length;
  return {sha256:item.sha256,bytes:item.bytes.length,active:item.paths.length - trash,trash};
}
async function preview(job,item,backup,reason) {
  const plan = await post(endpoint(job,'preview'),key(item,backup));
  assert.match(plan.revision,uuid);
  const expected = {...result(item),reason,backupId:backup.id,backupSha256:backup.sha256};
  for (const [field,value] of Object.entries(expected)) assert.equal(plan[field],value,field);
  assert.equal(plan.paths.length,Math.min(10,item.paths.length));
  assert.equal(new Set(plan.paths.map(p => p.path)).size,plan.paths.length);
  for (const path of plan.paths) assert.deepEqual(path,item.paths.find(p => p.path === path.path));
  return plan;
}
async function repair(job,item,backup,reason) {
  const plan = await preview(job,item,backup,reason);
  const body = confirmation(plan), url = endpoint(job,'apply');
  assert.deepEqual(await post(url,body),result(item));
  await downloads(item);
  await post(url,body,409);
  await post(endpoint(job,'preview'),key(item,backup),409);
}

// Erst nach der Ablehnung den laufenden, idempotenten Upload derselben eigenen Datei beenden.
async function duringTransfer(job,item,backup,healthy) {
  const plan = await preview(job,item,backup,'missing');
  const url = new URL(maven(healthy.paths[0].path),server);
  const transport = server.protocol === 'https:' ? https : http;
  let blocked = false;
  const code = await new Promise((resolve,reject) => {
    const req = transport.request(url,{method:'PUT',signal:AbortSignal.timeout(180000),
      headers:{...admin,'X-Depot-UI':'1',Origin:server.origin,'Content-Length':healthy.bytes.length,
        Expect:'100-continue'}},response => {
      response.resume();
      response.on('end',() => resolve(response.statusCode));
      response.on('error',reject);
    });
    req.on('error',reject);
    req.once('continue',() => {
      req.write(healthy.bytes.subarray(0,100),() => {
        post(endpoint(job,'apply'),confirmation(plan),409).then(() => {
          blocked = true;
          req.end(healthy.bytes.subarray(100));
        },error => req.destroy(error));
      });
    });
    req.flushHeaders();
  });
  assert(blocked && code === 201,'Die Reparatur muss während eines Uploads abgewiesen werden.');
  checks++;
  await absent(item.file);
  await post(endpoint(job,'apply'),confirmation(plan),409);
}

async function history(job,backup,changes) {
  const url = '/api/v1/activities?q=' + backup.id;
  const events = (await get(url)).items;
  for (const action of ['REPAIR_REQUEST','REPAIR_OBJECT']) {
    const rows = events.filter(row => row.action === action && row.path.includes(job.id));
    for (const [item] of changes)
      assert(rows.some(row => row.path.includes(item.sha256) && row.actor === username));
    if (action === 'REPAIR_OBJECT') assert.equal(rows.length,changes.length);
  }
  assert(events.some(row => row.action === 'REPAIR_FAILED' && row.actor === username));
  const visible = await request('GET',url,200,undefined,reader);
  assert(!visible.items.some(row => row.action.startsWith('REPAIR_')));
}

async function test(previous) {
  const shared = await create('1',12,true), onlyTrash = await create('2',1,true);
  const checksum = await create('3'), unreadable = await create('4'), healthy = await create('5');
  const recovered = await create('6');
  const backup = await createBackup(previous);
  // Das nachträgliche Objekt und die neue Eigenschaft dürfen nicht aus einem früheren Stand ersetzt werden.
  const late = await create('7');
  const path = shared.paths[1].path, description = await detail(path);
  await request('PUT','/api/v1/artifacts/properties',200,{repo:run,path,revision:description.propertyRevision,
    properties:{stand:['nach Sicherung']}});
  const before = await detail(path), batches = await trash();
  assert.equal(batches.total,2);
  for (const account of temporary) {
    await post(users,account,201);
    created.push(account.username);
  }
  const changes = [[shared,'missing'],[onlyTrash,'size'],[checksum,'checksum']];
  const rejected = [[unreadable,'unreadable'],[late,'missing'],[recovered,'missing']];
  await damaged(changes,async () => {
    await damaged(rejected,async () => {
      const job = await scan([...changes,...rejected]);
      const url = endpoint(job,'preview'), apply = endpoint(job,'apply'), body = key(shared,backup);
      await post(url,body,409);
      await verify(backup);
      for (const [auth,code] of [[{},401],[reader,403]]) {
        await post(url,body,code,auth);
        await post(apply,{...body,revision:randomUUID(),confirm:'REPARIEREN'},code,auth);
      }
      await request('POST',url,403,body,admin,false);
      for (const invalid of [{},{...body,sha256:'abc'},{...body,backupId:'abc'},{...body,path}])
        await post(url,invalid,400);
      await post(url,key(healthy,backup),404);
      await post(url,key(unreadable,backup),409);
      await post(url,key(late,backup),409);
      await directory(unreadable.file);
      await absent(late.file);
      const changed = await preview(job,recovered,backup,'missing');
      await writeFile(recovered.file,recovered.bytes,{flag:'wx'});
      await post(apply,confirmation(changed),409);
      await intact(recovered);
      const plan = await preview(job,shared,backup,'missing');
      const valid = confirmation(plan);
      await post(apply,{...valid,confirm:'NEIN'},400);
      await post(apply,{...valid,revision:randomUUID()},409);
      await post(apply,valid,409,secondAdmin);
      await request('POST',apply,403,valid,admin,false);
      await absent(shared.file);
      const authorized = await preview(job,shared,backup,'missing');
      await alteredArchive(backup,async () => {
        await post(apply,confirmation(authorized),409);
        await absent(shared.file);
      });
      await verify(backup);
      const stale = await preview(job,shared,backup,'missing');
      const next = await scan([...changes,...rejected.slice(0,2)]);
      await post(url,body,404);
      await post(apply,confirmation(stale),404);
      await post(endpoint(next,'apply'),confirmation(stale),409);
      await absent(shared.file);
      await absent(late.file);
      await directory(unreadable.file);
      console.log('Rollen, Freigabebindung, Archivwechsel, fehlender Eintrag, geänderter Zustand und veralteter Lauf geprüft.');
    });
    const job = await scan(changes);
    await duringTransfer(job,shared,backup,healthy);
    for (const [item,reason] of changes) await repair(job,item,backup,reason);
    await history(job,backup,changes);
    assert.deepEqual(await current(),job);
    assert.deepEqual(await get(api + '/' + job.id + '/export.json'),job);
    assert.deepEqual(await trash(),batches);
    const after = await detail(path);
    for (const field of ['item','properties','propertyRevision']) assert.deepEqual(after[field],before[field]);
    assert.deepEqual(after.properties,{stand:['nach Sicherung']});
    await downloads(healthy);
    await downloads(late);
    await scan();
    console.log('Fehlende Datei, Größe, Prüfsumme, 12 Verweise, Papierkorb, Maven-Downloads und fehlerfreier Kontrolllauf geprüft.');
  });
  for (const item of own.values()) assert.equal((await intact(item)).ino,item.ino);
  assert.equal(await digest(backup.zip),backup.sha256);
}
try {
  await test(await setup());
} finally {
  try {
    for (const name of created.reverse()) await request('DELETE',users + '/' + name,204);
  } finally {
    if (admin) await post('/api/v1/auth/logout',{},204);
  }
}
console.log('Depot-Einzelreparatur: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
