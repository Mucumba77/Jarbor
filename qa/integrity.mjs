// Node 24, seriell auf einer isolierten lokalen Wegwerf-Instanz mit deaktivierten Automatiken.
// DEPOT_QA_FIXTURE=1, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME, DEPOT_PASSWORD.
// Während der Prüfung keine weiteren Zugriffe oder Sicherungen. Keinen vorhandenen Bestand verändern.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { DEPOT_QA_FIXTURE, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && DEPOT_DATA && isAbsolute(DEPOT_DATA) && username && password,
  'Vollständig eingerichtete lokale QS-Instanz erforderlich.');
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && process.env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv, process.env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')));
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/');
if (server.hostname === 'localhost') {
  const resolved = await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r => ['127.0.0.1','::1'].includes(r.address)));
}
const run = 'qa-integrity-' + randomUUID().slice(0,12), prefix = 'com/firma/qa/' + run + '/';
const data = resolve(DEPOT_DATA), objects = join(data,'objects'), storage = '/api/v1/storage';
const api = storage + '/integrity', users = '/api/v1/users';
const cancel = id => api + '/' + id + '/cancel', report = id => api + '/' + id + '/export.json';
const reader = { username:run, password:randomUUID(), role:'read' };
const basic = ({ username,password }) => ({ Authorization:'Basic ' + Buffer.from(username + ':' + password).toString('base64') });
const credentials = basic({ username,password });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const active = job => ['running','cancelling'].includes(job?.status);
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
let checks = 0, admin, created = false;

async function request(method, url, code, body, auth = admin, ui = true) {
  const endpoint = new URL(url,server);
  assert.equal(endpoint.origin,server.origin);
  const json = body != null && !Buffer.isBuffer(body);
  const response = await fetch(endpoint,{ method, redirect:'error', signal:AbortSignal.timeout(60000),
    headers:{ ...auth, ...(method !== 'GET' ? { Origin:server.origin } : {}),
      ...(ui && method !== 'GET' ? { 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(body) : body });
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,code,method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + code);
  checks++;
  assert(![password,reader.password,credentials.Authorization,admin?.Cookie].some(s => s && buffer.includes(s)),
    'Vertrauliche Daten in einer HTTP-Antwort.');
  if (code >= 400) return;
  if (url.endsWith('/export.json')) {
    assert.match(response.headers.get('content-disposition') || '',/^attachment\b/i);
    assert.match(response.headers.get('content-type') || '',/^application\/json\b/i);
  }
  if (url.startsWith(api)) {
    assert(!buffer.includes(data) && !buffer.includes(JSON.stringify(data).slice(1,-1)), 'Absoluter Datenpfad im Prüfbericht.');
  }
  if (url === '/api/v1/auth/login') {
    const cookie = response.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
    assert(cookie);
    return { Cookie:cookie.split(';')[0] };
  }
  if (!buffer.length || !url.startsWith('/api/')) return;
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültiges JSON bei ' + method + ' ' + url); }
}
const get = (url,code = 200,auth) => request('GET',url,code,undefined,auth);
const post = (url,body,code = 200,auth) => request('POST',url,code,body,auth);
const current = async () => (await get(api)).job;
const start = () => post(api,{},202);

function validate(job) {
  assert.match(job.id,uuid);
  assert(['running','cancelling','completed','cancelled','failed'].includes(job.status));
  assert(stamp(job.started) && (active(job) ? job.finished === null : stamp(job.finished)));
  assert.equal(typeof job.message,'string');
  for (const field of ['total','checked','errors','bytesRead'])
    assert(Number.isSafeInteger(job[field]) && job[field] >= 0,field);
  assert(job.errors <= job.checked && job.checked <= job.total);
  if (job.status === 'completed') assert.equal(job.checked,job.total);
  assert.equal(job.issues.length,Math.min(100,job.errors));
  assert.equal(new Set(job.issues.map(i => i.sha256)).size,job.issues.length);
  for (const issue of job.issues) {
    assert.match(issue.sha256,/^[a-f0-9]{64}$/);
    assert.equal(issue.repo,run);
    assert(issue.path.startsWith(prefix));
    assert.equal(typeof issue.trash,'boolean');
    assert(Number.isSafeInteger(issue.references) && issue.references > 0);
    assert(['missing','size','checksum','unreadable','metadata'].includes(issue.reason));
  }
}
async function finish(initial,expected = 'completed') {
  validate(initial);
  const deadline = Date.now() + 120000;
  let job = initial;
  while (active(job)) {
    assert(Date.now() < deadline,'Integritätsprüfung ohne Abschluss.');
    await sleep(20);
    const next = await current();
    validate(next);
    assert.equal(next.id,initial.id);
    assert.equal(next.started,initial.started);
    assert(!job.total || job.total === next.total);
    for (const field of ['checked','bytesRead','errors']) assert(next[field] >= job[field],field);
    job = next;
  }
  assert.equal(job.status,expected);
  assert.deepEqual(await get(report(job.id)),job);
  return job;
}

// Nur einmalig erzeugte, bei Upload noch nicht existierende, reguläre Inhalte mit genau einem Dateilink.
const own = new Map();
const absent = async file => assert.rejects(lstat(file),{code:'ENOENT'});
async function directory(path) {
  assert((await lstat(path)).isDirectory() && relative(path,await realpath(path)) === '', 'Fremder Verzeichnispfad.');
}
async function regular(file) {
  const stat = await lstat(file,{bigint:true});
  assert(stat.isFile() && stat.nlink === 1n && relative(file,await realpath(file)) === '', 'Unerwarteter Dateityp.');
  return stat;
}
async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function original(item) {
  assert.equal(own.get(item.sha256),item);
  await directory(objects);
  await directory(dirname(item.file));
  const stat = await regular(item.file);
  assert.equal(stat.ino,item.ino);
  assert.equal(stat.size,BigInt(item.size));
  assert.equal(await digest(item.file),item.sha256);
}
async function upload(path,bytes) {
  assert(path.startsWith(prefix));
  await request('PUT','/artifactory/' + run + '/' + path,201,bytes);
}
async function create(name,size = 256) {
  const bytes = Buffer.alloc(size,run + '-' + randomUUID());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const file = join(objects,sha256.slice(0,2),sha256), path = prefix + name + '.jar';
  assert(!own.has(sha256));
  try { await directory(dirname(file)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await absent(file);
  await upload(path,bytes);
  const item = { file,path,sha256,size,ino:(await regular(file)).ino };
  own.set(sha256,item);
  await original(item);
  return item;
}
async function discard(item) {
  const spec = { action:'delete',repo:run,path:item.path,scope:'file' };
  const preview = await post('/api/v1/artifacts/preview',spec);
  assert.equal(preview.count,1);
  const result = await post('/api/v1/artifacts/apply',{...spec,revision:preview.revision});
  assert.match(result.trashId,uuid);
}

// Jedes Original bleibt vollständig erhalten. Keine rekursiven Löschoperationen.
async function temporary(changes,check) {
  const undo = [];
  try {
    for (const [item,reason] of changes) {
      await original(item);
      const file = item.file, saved = file + '.' + run;
      await absent(saved);
      await rename(file,saved);
      let replacement;
      undo.push(async () => {
        await directory(objects);
        await directory(dirname(file));
        assert.equal((await regular(saved)).ino,item.ino);
        if (replacement) {
          const stat = await lstat(file,{bigint:true});
          assert.equal(stat.ino,replacement.ino);
          if (stat.isDirectory()) await rmdir(file);
          else {
            assert(stat.isFile() && stat.nlink === 1n);
            await unlink(file);
          }
        }
        await absent(file);
        await rename(saved,file);
        await original(item);
      });
      if (reason === 'missing') continue;
      if (reason === 'unreadable') await mkdir(file);
      else {
        assert(['checksum','size'].includes(reason));
        await writeFile(file,Buffer.alloc(item.size + Number(reason === 'size'),0xa5),{flag:'wx'});
      }
      replacement = await lstat(file,{bigint:true});
    }
    await check();
    for (const [item,reason] of changes) {
      if (reason === 'missing') await absent(item.file);
      else if (reason === 'unreadable') await directory(item.file);
      else {
        const bytes = Buffer.alloc(item.size + Number(reason === 'size'),0xa5);
        assert.equal(await digest(item.file),createHash('sha256').update(bytes).digest('hex'),'Prüfung hat Daten verändert.');
      }
    }
  } finally {
    const errors = [];
    for (const restore of undo.reverse()) {
      try { await restore(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors,'Wiederherstellung der eigenen Testdateien fehlgeschlagen.');
  }
}

async function access() {
  const status = await get('/api/v1/auth/status',200,{});
  assert(status.local && !status.setup && !status.authenticated);
  admin = await post('/api/v1/auth/login',{username,password},204,{});
  assert.equal((await get('/api/v1/overview')).role,'admin');
  const ops = await get('/api/v1/operations');
  assert(ops.ready && isAbsolute(ops.dataPath) && relative(data,await realpath(ops.dataPath)) === '');
  await directory(data);
  await directory(objects);
  await regular(join(objects,'.depot-store'));
  const backups = await get('/api/v1/backups');
  assert(!backups.busy && !backups.enabled);
  assert.equal((await get(api + '/schedule')).enabled,false,'Prüfplan muss ausgeschaltet sein.');
  const stats = await get(storage);
  assert(stats.days === 0 && stats.freeBytes >= 256 * 1024 ** 2);
  const previous = await current();
  assert(previous === null || (previous.id && !active(previous)));
  assert.deepEqual((await get(api,200,credentials)).job,previous);
  const old = randomUUID();
  await post(users,reader,201);
  created = true;
  for (const [auth,code] of [[{},401],[basic(reader),403]]) {
    await get(api,code,auth);
    await post(api,{},code,auth);
    await get(report(old),code,auth);
    await post(cancel(old),{},code,auth);
  }
  await request('POST',api,403,{},admin,false);
  await post(api,{path:'objects'},400);
  await post(api,[],400);
  await get(api + '?path=objects',400);
  await post(api + '?force=true',{},400);
  await post(cancel(old),{force:true},400);
  await get(report(old) + '?path=objects',400);
  await post(cancel(old),{},404);
  await get(report(old),404);
  assert.deepEqual(await current(),previous);
  console.log('Lokale Speicherbindung, Rollen, Sitzungsschutz und unzulässige Eingaben geprüft.');
}

async function interruption() {
  for (let i=0;i<4;i++) await create('large-' + i,16 * 1024 ** 2);
  const selection = { mode:'trash',repo:run,days:0 };
  const plan = await post(storage + '/preview',selection);
  assert.equal(plan.count,0);
  const body = {...selection,revision:plan.revision,confirm:'LÖSCHEN'};
  const started = await start();
  assert.equal(started.status,'running');
  // Ein paralleles Lesen würde die Bereinigung auch ohne die separate Prüfsperre blockieren.
  await post(storage + '/apply',body,409);
  await Promise.all([post(api,{},409),get(report(started.id),409)]);
  assert.equal((await finish(started)).errors,0);
  await post(storage + '/apply',body);
  const next = await start();
  const stopping = await post(cancel(next.id),{},202);
  assert.equal(stopping.id,next.id);
  assert(['cancelling','cancelled'].includes(stopping.status));
  await finish(stopping,'cancelled');
  await post(cancel(next.id),{},409);
  await get(report(started.id),404);
  await post(cancel(started.id),{},404);
  await get(report(next.id),403,basic(reader));
  console.log('Doppelstart, Bereinigungssperre, Exportgrenze, Abbruch und veraltete Laufkennung geprüft.');
}

async function defects(baseline) {
  const missing = await create('missing'), size = await create('size'), checksum = await create('checksum');
  const copy = prefix + 'copy.jar';
  const shared = await create('trash-copy'), trashOnly = await create('trash-only');
  const unreadable = await create('directory');
  const orphan = await create('1.0-SNAPSHOT/replaced');
  const live = await create('1.0-SNAPSHOT/replaced');
  await upload(copy,await readFile(checksum.file));
  await upload(shared.path + '.copy',await readFile(shared.file));
  await discard(shared);
  await discard(trashOnly);
  const clean = await finish(await start());
  assert.equal(clean.errors,0);
  assert.equal(clean.total,baseline.total + own.size - 1);
  const sizeDelta = [...own.values()].reduce((sum,f) => sum + f.size,0) - orphan.size;
  assert.equal(clean.bytesRead,baseline.bytesRead + sizeDelta);
  const cases = [[missing,'missing'],[size,'size'],[checksum,'checksum'],[shared,'checksum'],
    [trashOnly,'missing'],[unreadable,'unreadable']];
  await temporary([...cases,[orphan,'missing']],async () => {
    const job = await finish(await start());
    assert.equal(job.total,clean.total);
    assert.equal(job.errors,cases.length);
    for (const [item,reason] of cases) {
      const issue = job.issues.find(entry => entry.sha256 === item.sha256);
      assert(issue);
      assert.equal(issue.reason,reason);
      assert.equal(issue.references,item === checksum || item === shared ? 2 : 1);
      const allowed = item === checksum ? [item.path,copy] : item === shared ? [item.path,item.path + '.copy'] : [item.path];
      assert(allowed.includes(issue.path));
      assert.equal(issue.trash,item === trashOnly || (item === shared && issue.path === item.path));
    }
    assert(!job.issues.some(entry => entry.sha256 === orphan.sha256));
    await post(cancel(job.id),{},409);
    await get(report(job.id),403,basic(reader));
  });
  await original(live);
  const restored = await finish(await start());
  assert.deepEqual([restored.errors,restored.total,restored.bytesRead],[0,clean.total,clean.bytesRead]);
  console.log('Fehlende Dateien, Größe, Prüfsummen, Pfadschutz, Referenzen, Papierkorb und verwaiste Inhalte geprüft.');
  return restored;
}

async function cap(clean) {
  const entries = [];
  for (let i=0;i<101;i++) entries.push(await create('limit-' + i));
  await temporary(entries.map(item => [item,'missing']),async () => {
    const job = await finish(await start());
    assert.deepEqual([job.total,job.errors,job.issues.length],[clean.total+101,101,100]);
    assert.equal(job.bytesRead,clean.bytesRead);
    for (const issue of job.issues) {
      assert(issue.reason === 'missing' && issue.references === 1 && !issue.trash);
      assert(entries.some(entry => entry.sha256 === issue.sha256 && entry.path === issue.path));
    }
  });
  const final = await finish(await start());
  assert.deepEqual([final.total,final.errors,final.bytesRead],[clean.total+101,0,clean.bytesRead+101*256]);
  assert.deepEqual(await current(),final);
  console.log('101 Fehler, 100 Details in Status und Export sowie fehlerfreier Abschlusslauf geprüft.');
}

try {
  await access();
  const baseline = await finish(await post(api,{},202,credentials));
  assert.equal(baseline.errors,0,'Die isolierte Instanz muss vor dem Test fehlerfrei sein.');
  await post('/api/v1/repositories',{key:run,type:'local',policy:'mixed'},201);
  await interruption();
  // Auch auf einer frisch aufgesetzten Instanz muss der letzte Lauf mehrere Cursor-Seiten lesen.
  for (let i=0;i<18;i++) await create('cursor-' + i);
  await cap(await defects(baseline));
} finally {
  if (created) await request('DELETE',users + '/' + reader.username,204);
  if (admin) await post('/api/v1/auth/logout',{},204);
}
console.log('Depot-Integrität: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
