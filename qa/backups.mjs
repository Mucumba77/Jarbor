// Node 24, ausschließlich für eine eigene lokale Wegwerf-Instanz, seriell ausführen.
// Erwartet DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD.
// Der Dienst muss unter demselben Betriebssystem laufen. Kein Dienststart oder Wechsel des Datenordners.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, readFile, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { DEPOT_QA_FIXTURE, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && DEPOT_DATA && isAbsolute(DEPOT_DATA), 'Isolierte lokale QS-Instanz erforderlich.');
const server = new URL(DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/',
  'DEPOT_URL muss eine lokale Basis-URL sein.');
assert(username && password, 'Zugangsdaten fehlen.');
const data = await realpath(DEPOT_DATA);
const backups = '/api/v1/backups', users = '/api/v1/users';
const run = 'qa-backup-' + randomUUID().slice(0, 10);
const temporaryUser = { username:run, password:randomUUID(), role:'deploy' };
const hidden = [password, temporaryUser.password];
const hash = value => createHash('sha256').update(value).digest('hex');
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const samePath = (a,b) => relative(a,b) === '';
const missing = async path => assert.rejects(lstat(path), { code:'ENOENT' });
let checks = 0;
async function regular(path, secret = false) {
  const stat = await lstat(path);
  assert(stat.isFile() && !stat.isSymbolicLink(), 'Reguläre Datei erwartet.');
  if (secret && process.platform !== 'win32') assert.equal(stat.mode & 0o077, 0, 'Dateirechte zu weit.');
  return stat;
}
async function fileHash(path) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}
async function secret(path) {
  await regular(path, true);
  const text = (await readFile(path, 'utf8')).trim();
  assert(text.length >= 32, 'Unvollständige Schlüsseldatei.');
  hidden.push(text);
  return hash(text);
}
const originalKey = await secret(join(data,'connections.key'));
const marker = root => join(root,'objects','.depot-store');
const originalStore = await readFile(marker(data),'utf8');
const sourcePG = await lstat(join(data,'postgres.secret')).catch(e => {
  if (e.code !== 'ENOENT') throw e;
});
const originalPG = sourcePG && await secret(join(data,'postgres.secret'));
async function request(method, url, code, auth = {}, body, ui = true) {
  const json = body != null && !Buffer.isBuffer(body);
  const endpoint = new URL(url, server);
  assert.equal(endpoint.origin,server.origin);
  const response = await fetch(endpoint, { method, redirect:'error', signal:AbortSignal.timeout(60000),
    headers:{ ...auth, ...(method !== 'GET' ? { Origin:server.origin } : {}),
      ...(ui && method !== 'GET' ? { 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(body) : body });
  const buffer = Buffer.from(await response.arrayBuffer());
  const codes = Array.isArray(code) ? code : [code];
  assert(codes.includes(response.status), method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + codes);
  assert(!hidden.some(value => buffer.includes(value)), 'Vertrauliche Daten in einer HTTP-Antwort.');
  checks++;
  return { headers:response.headers, status:response.status, buffer };
}
async function api(method, url, code, auth, body) {
  const { status, buffer } = await request(method,url,code,auth,body);
  if (status >= 400 || !buffer.length) return;
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort für ' + method + ' ' + url); }
}
async function login({ username,password }) {
  const { headers } = await request('POST','/api/v1/auth/login',204,{}, { username,password });
  const cookie = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
  assert(cookie,'Sitzungscookie fehlt.');
  return { Cookie:cookie.split(';')[0] };
}
const status = await api('GET','/api/v1/auth/status',200);
assert(status.local && !status.setup && !status.authenticated);
const admin = await login({ username,password });
const get = url => api('GET',url,200,admin);
const post = (url,body,code = 202) => api('POST',url,code,admin,body);
const logout = auth => request('POST','/api/v1/auth/logout',204,auth,{});
const state = () => get(backups);
const confirm = 'WIEDERHERSTELLEN';

async function schedule() {
  const initial = await state();
  assert.equal((await get('/api/v1/overview')).role,'admin');
  assert(!initial.busy && !initial.enabled && initial.nextRun === null, 'Ruhende QS-Instanz ohne Zeitplan erforderlich.');
  assert.equal(initial.windows,process.platform === 'win32');
  assert(isAbsolute(initial.directory) && samePath(initial.directory,join(data,'backups')));
  assert(isAbsolute(initial.restoreRoot) && !samePath(initial.restoreRoot,data));
  assert(initial.zone && initial.revision && Array.isArray(initial.items) && Array.isArray(initial.jobs));
  assert.match(initial.time,/^(?:[01]\d|2[0-3]):[0-5]\d$/);
  const update = (time, revision, code) => request('PUT',backups + '/schedule',code,admin,{ enabled:false,time,revision });
  await request('GET',backups,401);
  await request('POST',backups,403,admin,{},false);
  await update('24:00',initial.revision,400);
  const time = initial.time === '03:27' ? '05:42' : '03:27';
  await update(time,initial.revision,204);
  try {
    const changed = await state();
    assert(!changed.enabled && changed.nextRun === null && changed.time === time && changed.revision !== initial.revision);
    await update(initial.time,initial.revision,409);
  } finally {
    const current = await state();
    if (!current.enabled && current.time === time) await update(initial.time,current.revision,204);
  }
  assert.equal((await state()).time,initial.time);
  return initial;
}

async function permissions(item) {
  await post(users,temporaryUser,201);
  try {
    const writer = await login(temporaryUser);
    try {
      const current = await state();
      await request('GET',backups,403,writer);
      await request('PUT',backups + '/schedule',403,writer,{ enabled:false,time:current.time,revision:current.revision });
      await request('POST',backups,403,writer,{});
      await request('POST',backups + '/' + item.id + '/verify',403,writer,{});
      await request('POST',backups + '/' + item.id + '/restore',403,writer,{ sha256:item.sha256,confirm });
    } finally { await logout(writer); }
  } finally { await request('DELETE',users + '/' + run,204,admin); }
}

// Eigene Nutzdaten. A und B teilen sich einen Hash, C liegt nur im Papierkorb.
const bytes = tag => Buffer.alloc(4096,run + '-' + tag);
const shared = bytes('shared'), deleted = bytes('trash'), orphan = bytes('orphan');
const snapshot = bytes('snapshot'), later = bytes('later');
const file = version => 'com/firma/qa/' + run + '/' + version + '/' + run + '-' + version + '.jar';
const artifact = version => '/artifactory/' + run + '/' + file(version);
const upload = (version,content) => request('PUT',artifact(version),201,admin,content);
const objectPath = (root,digest) => join(root,'objects',digest.slice(0,2),digest);
async function populate() {
  await post('/api/v1/repositories',{ key:run,type:'local',policy:'mixed',description:'QS für Sicherungen – „Größe“' },201);
  await upload('1.0',shared);
  await upload('1.1',shared);
  await upload('1.2',deleted);
  await upload('2.0-SNAPSHOT',orphan);
  await upload('2.0-SNAPSHOT',snapshot);
  for (const version of ['1.0','1.2']) {
    const path=file(version);
    const detail=await get('/api/v1/artifacts/detail?'+new URLSearchParams({repo:run,path}));
    const properties={archive:['Prüfung',version]};
    const saved=await api('PUT','/api/v1/artifacts/properties',200,admin,
      {repo:run,path,revision:detail.propertyRevision,properties});
    assert.deepEqual(saved.properties,properties);
  }
  const spec = { action:'delete',repo:run,path:file('1.2'),scope:'file' };
  const { revision } = await post('/api/v1/artifacts/preview',spec,200);
  const { trashId } = await post('/api/v1/artifacts/apply',{ ...spec,revision },200);
  assert(trashId);
  for (const content of [shared,deleted,snapshot,orphan]) await regular(objectPath(data,hash(content)));
  return trashId;
}

async function finish(start, action, expected = 'success') {
  assert(safeId(start.id) && start.action === action && !start.scheduled && iso(start.started));
  const timeout = Date.now() + 180000;
  while (Date.now() < timeout) {
    const overview = await state();
    const job = overview.jobs.find(row => row.id === start.id);
    assert(job && job.action === action && job.scheduled === false && typeof job.message === 'string');
    if (job.status === 'running') {
      assert(overview.busy && job.finished === null);
    } else {
      assert.equal(job.status,expected,action + ' unerwarteter Auftragsstatus.');
      assert(iso(job.finished) && Date.parse(job.finished) >= Date.parse(job.started));
      if (!overview.busy) return job;
    }
    await sleep(150);
  }
  throw new Error('Zeitüberschreitung beim Auftrag ' + action);
}
async function find(id) {
  const row = (await state()).items.find(entry => entry.id === id);
  assert(row,'Sicherung im Verlauf nicht gefunden.');
  return row;
}

async function verifyArchive(initial) {
  const created = await finish(await post(backups,{}),'create');
  const id = created.backupId;
  assert(safeId(id) && !initial.items.some(row => row.id === id), 'Keine neue eigene Sicherung.');
  const item = await find(id);
  assert(item.scheduled === false && item.available && iso(item.created));
  assert(item.valid === null && item.verified === null);
  assert(item.objects >= 3 && item.files > item.objects && item.bytes > 0 && /^[a-f0-9]{64}$/.test(item.sha256));
  const folder = join(data,'backups');
  assert(samePath(await realpath(folder),folder));
  const zip = join(folder,id + '.zip');
  assert.equal((await regular(zip,true)).size,item.bytes);
  assert.equal(await fileHash(zip),item.sha256);
  const markerFile = join(folder,id + '.json');
  await regular(markerFile,true);
  const index = JSON.parse(await readFile(markerFile,'utf8'));
  for (const field of ['id','bytes','objects','files','sha256','scheduled']) {
    assert(index[field] === item[field],'Abweichung zwischen Sicherungskatalog und Archivindex bei ' + field);
  }
  await missing(zip + '.part');
  await missing(markerFile + '.part');
  const verify = backups + '/' + id + '/verify', restore = backups + '/' + id + '/restore';
  const body = { sha256:item.sha256,confirm };
  await post(restore,body,409);
  await permissions(item);
  await finish(await post(verify,{}),'verify');
  assert.equal((await find(id)).valid,true);
  // Originaldatei unter privatem Namen erhalten. Nur die eigens erzeugte Ersatzdatei entfernen.
  const saved = zip + '.qa-' + randomUUID();
  await missing(saved);
  await rename(zip,saved);
  let replacement, incident;
  try {
    assert.equal((await find(id)).available,false);
    await post(verify,{},404);
    replacement = await open(zip,'wx',0o600);
    try {
      await replacement.write(Buffer.from('beschädigte QS-Kopie'));
      await replacement.truncate(item.bytes);
    } finally { await replacement.close(); }
    // Ein früherer Prüferfolg darf den späteren Austausch der Datei nicht überdecken.
    const refused = await api('POST',restore,[202,409],admin,body);
    if (refused) {
      const failedRestore = await finish(refused,'restore','failed');
      assert(!failedRestore.target);
      await missing(join(initial.restoreRoot,failedRestore.id));
      await missing(join(initial.restoreRoot,'.' + failedRestore.id + '.part'));
    }
    await finish(await post(verify,{}),'verify','failed');
    const report = await get('/api/v1/monitoring');
    incident = report.alerts.find(row => row.code === 'backup_job' && !row.resolved);
    assert(incident && report.backupAt !== item.created,'Fehlgeschlagene Archivprüfung im Monitoring nicht berücksichtigt.');
    const failed = await find(id);
    assert(failed.available && failed.valid === false && iso(failed.verified));
    await post(restore,body,409);
  } finally {
    if (replacement) await unlink(zip);
    await rename(saved,zip);
  }
  assert.equal(await fileHash(zip),item.sha256);
  const checked = await finish(await post(verify,{}),'verify');
  assert.equal(checked.backupId,id);
  const report = await get('/api/v1/monitoring');
  assert(report.alerts.some(row => row.id === incident.id && row.resolved));
  assert.equal(Date.parse(report.backupAt),Date.parse(item.created));
  const valid = await find(id);
  assert(valid.valid === true && iso(valid.verified) && valid.sha256 === item.sha256 && valid.available);
  await post(restore,{ sha256:item.sha256 },400);
  await post(restore,{ ...body,sha256:hash('falscher Prüfwert') },409);
  console.log('Sicherungsverlauf, Zugriffsschutz, fehlende und beschädigte Datei sowie erneute Prüfung bestätigt.');
  return { item,restore,body,verify };
}

async function restoreArchive(initial,archive,trashId) {
  const { item,restore,body,verify } = archive;
  await upload('2.0-SNAPSHOT',later);
  const started = await post(restore,body);
  // Bei sehr schnellen Restores kann der erste Job bis zum zweiten Request bereits beendet sein.
  const probe = await api('POST',verify,[409,202],admin,{});
  const job = await finish(started,'restore');
  if (probe) {
    const next = await finish(probe,'verify');
    assert(Date.parse(next.started) >= Date.parse(job.finished),'Gleichzeitig ausgeführte Sicherungsaufträge.');
  }
  assert(job.backupId === item.id && isAbsolute(job.target) && samePath(job.target,join(initial.restoreRoot,job.id)));
  const target = await realpath(job.target);
  assert(samePath(target,job.target) && !samePath(target,data));
  assert((await secret(join(target,'connections.key'))) === originalKey,'Abweichender Verbindungsschlüssel.');
  assert((await secret(join(target,'postgres.secret'))) !== originalPG,'PostgreSQL-Kennwort wurde übernommen.');
  await regular(join(target,'postgres','PG_VERSION'));
  await missing(join(target,'postgres','postmaster.pid'));
  await missing(join(target,'source.zip'));
  await missing(join(initial.restoreRoot,'.' + job.id + '.part'));
  await regular(marker(target));
  const targetStore = await readFile(marker(target),'utf8');
  assert(/^[a-f0-9-]{36}$/.test(targetStore) && targetStore !== originalStore, 'Eigenständige Zuordnung des Ziels fehlt.');
  assert.equal(await readFile(marker(data),'utf8'),originalStore,'Zuordnung des Quellbestands verändert.');
  for (const content of [shared,deleted,snapshot]) {
    const digest = hash(content);
    const file = objectPath(target,digest);
    const restored = await regular(file);
    assert.equal(restored.nlink,1,'Wiederhergestellte Datei ist mit einem anderen Bestand verknüpft.');
    assert.equal(await fileHash(file),digest);
  }
  for (const content of [orphan,later]) await missing(objectPath(target,hash(content)));
  const root = join(target,'objects');
  let objects = 0;
  for (const dir of await readdir(root,{ withFileTypes:true })) {
    if (dir.name === '.depot-store') continue;
    assert(dir.isDirectory() && /^[a-f0-9]{2}$/.test(dir.name));
    for (const entry of await readdir(join(root,dir.name),{ withFileTypes:true })) {
      assert(entry.isFile() && /^[a-f0-9]{64}$/.test(entry.name) && entry.name.startsWith(dir.name));
      assert.equal(await fileHash(join(root,dir.name,entry.name)),entry.name);
      objects++;
    }
  }
  assert.equal(objects,item.objects,'Abweichende Objektzahl nach Wiederherstellung.');
  assert((await secret(join(data,'connections.key'))) === originalKey,'Quellschlüssel verändert.');
  if (sourcePG) assert((await secret(join(data,'postgres.secret'))) === originalPG,'Quellkennwort verändert.');
  assert((await request('GET',artifact('2.0-SNAPSHOT'),200,admin)).buffer.equals(later));
  await request('GET',artifact('1.2'),404,admin);
  assert((await get('/api/v1/trash?q=' + run)).items.some(row => row.id === trashId));
  const final = await state();
  assert(final.jobs.some(row => row.id === job.id && row.status === 'success'));
  for (const [rows,key] of [[final.jobs,'started'],[final.items,'created']]) {
    assert(rows.every((row,i) => iso(row[key]) && (!i || Date.parse(rows[i-1][key]) >= Date.parse(row[key]))),
      'Zeitliche Sortierung im Verlauf fehlerhaft.');
  }
  console.log('Separates Restore-Ziel, ' + objects + ' Objektprüfsummen, Schlüssel und unveränderte Live-Daten bestätigt.');
}

try {
  const initial = await schedule();
  const trashId = await populate();
  const archive = await verifyArchive(initial);
  await restoreArchive(initial,archive,trashId);
} finally { await logout(admin); }
console.log('Sicherungs-QS bestanden (' + checks + ' HTTP-Antworten).');
