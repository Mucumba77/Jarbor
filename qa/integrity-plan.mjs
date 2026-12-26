// Node 24, seriell auf einer isolierten lokalen Wegwerf-Instanz mit deaktivierten Automatiken.
// DEPOT_QA_FIXTURE=1, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME, DEPOT_PASSWORD.
// Während der Prüfung keine weiteren Zugriffe oder Sicherungen. Keinen vorhandenen Bestand verändern.
// DEPOT_QA_INTEGRITY_TIMER=1 aktiviert zusätzlich einen echten Lauf zum nächstmöglichen sicheren Termin.
// Nur direkt nach der Einrichtung auf leerer Instanz mit einem Administrator starten.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createReadStream } from 'node:fs';
import { lstat, realpath, rename } from 'node:fs/promises';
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
const run = 'qa-plan-' + randomUUID().slice(0,12), prefix = 'com/firma/qa/' + run + '/';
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
  const codes = Array.isArray(code) ? code : [code];
  assert(codes.includes(response.status),method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + code);
  checks++;
  assert(![password,reader.password,credentials.Authorization,admin?.Cookie].some(s => s && buffer.includes(s)),
    'Vertrauliche Daten in einer HTTP-Antwort.');
  if (response.status >= 400) return;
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

const schedule = api + '/schedule', history = api + '/history', monitor = '/api/v1/monitoring';
const archived = id => history + '/' + id + '/export.json';
const timer = process.env.DEPOT_QA_INTEGRITY_TIMER === '1';
const settings = ({revision,enabled,time,weekday}) => ({revision,enabled,time,weekday});
const put = (body,code = 200,auth) => request('PUT',schedule,code,body,auth);
const stampNow = async () => Date.parse((await get('/api/v1/operations')).time);
const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
let initial, latest;
function checkPlan(plan) {
  assert.match(plan.revision,uuid);
  assert.match(plan.time,validTime);
  assert.equal(typeof plan.enabled,'boolean');
  assert(Number.isInteger(plan.weekday) && plan.weekday >= 0 && plan.weekday <= 7);
  assert(plan.zone && typeof plan.zone === 'string');
  if (initial) assert.equal(plan.zone,initial.zone);
  if (!plan.enabled) return assert.equal(plan.next,null);
  assert(stamp(plan.next));
  const local = clock(Date.parse(plan.next),plan.zone);
  assert.equal(local.time,plan.time);
  if (plan.weekday) assert.equal(local.weekday,plan.weekday);
}
function clock(epoch,zone) {
  const format = new Intl.DateTimeFormat('en-GB',{timeZone:zone,weekday:'short',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const values = Object.fromEntries(format.formatToParts(new Date(epoch)).map(p => [p.type,p.value]));
  const weekday = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(values.weekday)+1;
  assert(weekday >= 1 && weekday <= 7);
  return {time:values.hour + ':' + values.minute,weekday};
}
async function configure(changes) {
  const before = latest, body = {...settings(before),...changes};
  latest = await put(body);
  checkPlan(latest);
  assert.notEqual(latest.revision,before.revision);
  assert.deepEqual(settings(latest),{...body,revision:latest.revision});
  assert.deepEqual(await get(schedule),latest);
  return latest;
}
async function reset() {
  const state = await get(schedule);
  assert.equal(state.revision,latest.revision,'Fremde Zeitplanänderung, kein Überschreiben.');
  if (state.enabled || state.time !== initial.time || state.weekday !== initial.weekday) {
    await configure({enabled:false,time:initial.time,weekday:initial.weekday});
  }
}
async function setup() {
  const auth = await get('/api/v1/auth/status');
  assert(auth.local && !auth.setup && !auth.authenticated);
  admin = await post('/api/v1/auth/login',{username,password},204);
  assert.deepEqual(await get(users),[{username,role:'admin'}],'Nur eine frische QS-Instanz mit einem Administrator verwenden.');
  const ops = await get('/api/v1/operations');
  assert(ops.ready && isAbsolute(ops.dataPath) && relative(data,await realpath(ops.dataPath)) === '');
  await directory(data);
  await directory(objects);
  await regular(join(objects,'.depot-store'));
  const backups = await get('/api/v1/backups');
  assert(!backups.busy && !backups.enabled);
  const stats = await get(storage);
  assert(stats.days === 0 && stats.objectBytes === 0 && stats.activeBytes === 0 && !stats.trashCount
    && stats.freeBytes >= 256 * 1024 ** 2,'Leere isolierte Instanz ohne Automatik erforderlich.');
  assert.equal(await current(),null);
  assert.deepEqual(await get(history),{items:[]});
  const defaults = await get(schedule);
  assert.equal(defaults.enabled,false);
  checkPlan(defaults);
  assert.deepEqual(await get(schedule,200,credentials),defaults);
  initial = latest = defaults;
  await post(users,reader,201);
  created = true;
  await post('/api/v1/repositories',{key:run,type:'local',policy:'mixed'},201);
}
async function access() {
  const body = settings(initial), unknown = randomUUID();
  for (const [auth,code] of [[{},401],[basic(reader),403]]) {
    await get(schedule,code,auth);
    await put(body,code,auth);
    await get(history,code,auth);
    await get(archived(unknown),code,auth);
  }
  await request('PUT',schedule,403,body,admin,false);
  await get(archived(unknown),404);
  await get(schedule + '?time=12:00',400);
  await get(history + '?limit=100',400);
  for (const field of Object.keys(body)) {
    const incomplete = {...body};
    delete incomplete[field];
    await put(incomplete,400);
  }
  for (const invalid of [{extra:true},{weekday:-1},{weekday:8},{weekday:1.5},{weekday:'1'},{weekday:null},
    {enabled:1},{enabled:'true'},{time:'24:00'},{time:'23:60'},{time:'1:00'},{time:'00:00:00'},
    {time:' 01:05'},{time:null},{revision:'falsch'}]) await put({...body,...invalid},400);
  await put({...body,revision:randomUUID()},409);
  assert.deepEqual(await get(schedule),initial);
  const race = await Promise.all(['00:00','23:59'].map((time,i) =>
    put({...body,time,weekday:i ? 7 : 1},[200,409])));
  assert.equal(race.filter(Boolean).length,1,'Dieselbe Revision darf genau einmal angenommen werden.');
  latest = race.find(Boolean);
  checkPlan(latest);
  assert.notEqual(latest.revision,initial.revision);
  assert.deepEqual(await get(schedule),latest);
  await put(body,409);
  const now = await stampNow();
  const far = clock(now + 4 * 3600000,initial.zone);
  await configure({enabled:true,time:far.time,weekday:0});
  assert(Date.parse(latest.next) > now);
  await configure({enabled:true,time:far.time,weekday:far.weekday});
  assert(Date.parse(latest.next) > now);
  await configure({enabled:false,time:'00:00',weekday:1});
  await configure({enabled:false,time:'23:59',weekday:7});
  await reset();
  assert.equal(await current(),null);
  console.log('Werkzustand, Rollen, Eingaben, konkurrierende Revisionen sowie täglicher und wöchentlicher Zeitplan geprüft.');
}
async function completed(started,expected = 'completed') {
  const deadline = Date.now()+120000;
  let job = started;
  while (active(job)) {
    assert(Date.now() < deadline,'Prüfung ohne Abschluss.');
    await sleep(30);
    job = await current();
    assert.equal(job.id,started.id);
  }
  validate(job);
  assert.equal(job.status,expected);
  return job;
}
function summary(job,scheduled = false) {
  const {id,status,started,finished,total,checked,bytesRead,errors,message} = job;
  return {id,status,started,finished,total,checked,bytesRead,errors,message,scheduled};
}
async function records() {
  const {items} = await get(history);
  assert(items.length <= 30 && items.length === new Set(items.map(item => item.id)).size);
  for (const [index,row] of items.entries()) {
    assert(!('issues' in row) && !active(row) && stamp(row.finished) && typeof row.scheduled === 'boolean');
    if (index) assert(Date.parse(items[index-1].finished) >= Date.parse(row.finished));
  }
  return items;
}
async function archiveLimit() {
  const runs = [];
  for (let i=0;i<31;i++) {
    const job = await completed(await start());
    assert.deepEqual([job.checked,job.bytesRead,job.errors],[1,256,0]);
    runs.unshift(job);
    if (!i) {
      assert.deepEqual(await get(archived(job.id)),job);
      await get(archived(job.id),403,basic(reader));
      await get(archived(job.id) + '?download=1',400);
    }
    if (i===29) assert.deepEqual(await records(),runs.map(job => summary(job)));
  }
  assert.deepEqual(await records(),runs.slice(0,30).map(job => summary(job)));
  await get(archived(runs[30].id),404);
  assert.deepEqual(await get(archived(runs[29].id)),runs[29]);
  await get(report(runs[29].id),404);
  assert.deepEqual(await get(report(runs[0].id)),runs[0]);
  assert.deepEqual(await get(archived(runs[0].id)),runs[0]);
  console.log('31 Prüfungen, Grenze von 30 Berichten, Reihenfolge, geschützter Export und bisherige API geprüft.');
}
async function realTimer() {
  const before = await records(), now = await stampNow();
  const due = Math.ceil((now + 35000)/60000)*60000;
  const local = clock(due,initial.zone);
  const plan = await configure({enabled:true,time:local.time,weekday:0});
  assert.equal(Date.parse(plan.next),due,'Servertermin weicht vom gewählten Termin ab.');
  console.log('Warte auf den echten Zeitplan um ' + local.time + ' (' + plan.zone + ').');
  const end = Date.now() + (due-now) + 85000;
  await sleep(Math.max(0,due-now-3000));
  let rows;
  do {
    rows = await records();
    if (rows[0].id !== before[0].id) break;
    await sleep(1000);
  } while (Date.now() < end);
  assert.notEqual(rows[0].id,before[0].id,'Kein zeitgesteuerter Lauf gestartet.');
  const job = await current();
  validate(job);
  assert.deepEqual(rows[0],summary(job,true));
  assert.deepEqual(rows.slice(1),before.slice(0,-1));
  assert.equal(job.status,'completed');
  assert.equal(job.errors,0);
  assert(Date.parse(job.started) >= due && Date.parse(job.started) < due+85000);
  assert.deepEqual(await get(archived(job.id)),job);
  const progress = await get(schedule);
  checkPlan(progress);
  assert(Date.parse(progress.next) > due+20*3600000 && Date.parse(progress.next) < due+28*3600000);
  latest = progress;
  await reset();
  assert.equal((await records())[0].id,job.id);
  console.log('Echter automatischer Start, Herkunft im Verlauf und nächster Termin geprüft.');
}
async function alarm(code,expected) {
  const state = await get(monitor), rows = state.alerts.filter(row => row.code === code && row.resolved === null);
  assert.equal(rows.length,expected ? 1 : 0,'Offene Meldungen für ' + code);
  if (rows.length) {
    const row = rows[0];
    assert.match(row.id,uuid);
    assert(stamp(row.opened) && row.message && !row.repo && state.status !== 'ok');
    return row;
  }
}
async function defect(item) {
  await alarm('integrity',false);
  await alarm('integrity_job',false);
  // Sichern und zurücklegen, niemals löschen oder die DB bzw. den Speichermarker verändern.
  const saved = item.file + '.' + run;
  await original(item);
  await absent(saved);
  await rename(item.file,saved);
  let broken, alert;
  try {
    broken = await completed(await start());
    assert.equal(broken.errors,1);
    assert.deepEqual(broken.issues,[{sha256:item.sha256,repo:run,path:item.path,trash:false,references:1,reason:'missing'}]);
    assert.deepEqual((await records())[0],summary(broken));
    assert.deepEqual(await get(archived(broken.id)),broken);
    alert = await alarm('integrity',true);
    assert.equal(alert.acknowledged,null);
    await post(monitor + '/alerts/' + alert.id + '/ack',{},204);
    const acknowledged = await alarm('integrity',true);
    assert.equal(acknowledged.id,alert.id);
    assert.equal(acknowledged.acknowledgedBy,username);
    await absent(item.file);
  } finally {
    await directory(objects);
    await directory(dirname(item.file));
    assert.equal((await regular(saved)).ino,item.ino);
    assert.equal(await digest(saved),item.sha256);
    await absent(item.file);
    await rename(saved,item.file);
    await original(item);
  }
  assert.equal((await alarm('integrity',true)).id,alert.id);
  for (let i=0;i<4;i++) await create('cancel-' + i,16 * 1024 ** 2);
  const started = await start();
  const stop = await post(cancel(started.id),{},202);
  assert.equal(stop.id,started.id);
  const cancelled = await completed(stop,'cancelled');
  assert.deepEqual((await records())[0],summary(cancelled));
  assert.deepEqual(await get(archived(cancelled.id)),cancelled);
  assert.equal((await alarm('integrity',true)).id,alert.id);
  await alarm('integrity_job',false);
  const clean = await completed(await start());
  assert.deepEqual([clean.errors,clean.checked,clean.bytesRead],[0,5,256 + 64 * 1024 ** 2]);
  assert.deepEqual((await records()).slice(0,3),[summary(clean),summary(cancelled),summary(broken)]);
  await alarm('integrity',false);
  await alarm('integrity_job',false);
  assert(stamp((await get(monitor)).alerts.find(row => row.id === alert.id)?.resolved));
  await get(report(broken.id),404);
  assert.deepEqual(await get(archived(broken.id)),broken);
  await post(api + '/' + broken.id + '/repair/preview',{sha256:item.sha256,backupId:randomUUID()},404);
  console.log('Fehleralarm, Quittierung, Abbruch, Entwarnung durch fehlerfreien Lauf und historischer Bericht geprüft.');
}
try {
  await setup();
  await access();
  const item = await create('alarm');
  await archiveLimit();
  if (timer) await realTimer();
  await defect(item);
} finally {
  try {
    if (initial) await reset();
  } finally {
    try {
      if (created) await request('DELETE',users + '/' + reader.username,204);
    } finally {
      if (admin) await post('/api/v1/auth/logout',{},204);
    }
  }
}
console.log('Depot-Prüfplan: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
