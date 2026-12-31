// Node 24, nur lokal und seriell auf einer isolierten Testinstanz mit DEPOT_QA_FIXTURE=1.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const { DEPOT_QA_FIXTURE, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && username && password,'Lokale Testinstanz und Zugangsdaten erforderlich.');
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/',
  'DEPOT_URL muss eine lokale Basis-URL sein.');
const key = 'qa-monitor-' + randomUUID().slice(0,8), group = key + '-group';
const repositories = '/api/v1/repositories', tokens = '/api/v1/tokens';
const markers = { path:randomUUID(), query:randomUUID(), header:randomUUID(), body:randomUUID() };
const hidden = [password, Buffer.from(username + ':' + password).toString('base64')];
const file = 'com/firma/qa/' + markers.path + '/1.0/example-1.0.jar';
const artifact = repo => '/artifactory/' + repo + '/' + file;
const bytes = Buffer.alloc(1537,markers.body);
const digest = createHash('sha256').update(bytes).digest('hex');
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
let checks = 0;
async function request(method, url, code, auth = {}, body, headers = {}, ui = true) {
  const endpoint = new URL(url,server);
  assert.equal(endpoint.origin,server.origin);
  const json = body != null && !Buffer.isBuffer(body);
  const write = method !== 'GET' && method !== 'HEAD';
  const response = await fetch(endpoint,{ method,redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{ ...auth,...headers,...(write ? { Origin:server.origin } : {}),
      ...(write && ui ? { 'X-Depot-UI':'1' } : {}),...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(body) : body });
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,code,method + ' ' + endpoint.pathname.split('/').slice(0,4).join('/') + ' unerwarteter Status');
  assert(!hidden.some(value => buffer.includes(value)),'Vertrauliche Daten in einer HTTP-Antwort.');
  checks++;
  return { headers:response.headers, buffer, id:response.headers.get('x-request-id') };
}
async function api(method, url, code, auth, body) {
  const { buffer } = await request(method,url,code,auth,body);
  if (!buffer.length || code >= 400) return;
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort.'); }
}
const status = await api('GET','/api/v1/auth/status',200);
assert(status.local && !status.setup && !status.authenticated);
const login = await request('POST','/api/v1/auth/login',204,{}, { username,password });
const session = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
assert(session,'Sitzungscookie fehlt.');
const admin = { Cookie:session.split(';')[0] };
hidden.push(admin.Cookie.split('=')[1]);
const get = url => api('GET',url,200,admin);
const put = (url,body,code = 204) => api('PUT',url,code,admin,body);
const post = (url,body,code = 201) => api('POST',url,code,admin,body);
async function eventually(fn,message,timeout = 10000) {
  const end = Date.now() + timeout;
  do {
    const result = await fn();
    if (result) return result;
    await sleep(200);
  } while (Date.now() < end);
  throw new Error(message);
}

const monitor = '/api/v1/monitoring', settings = monitor + '/settings', summary = monitor + '/summary';
const metrics = monitor + '/metrics', health = '/api/v1/health/', storage = '/api/v1/storage';
const ack = id => monitor + '/alerts/' + encodeURIComponent(id) + '/ack';
const other = artifact(key).replaceAll('1.0','1.1');
const traffic = ['requests','errors4xx','errors5xx','downloads','uploads','sentBytes','receivedBytes'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const repo = (state,name = key) => state.repositories.find(row => row.key === name);
const redact = text => assert(!Object.values(markers).some(value => text.includes(value)),
  'Pfad, Anfrageparameter, Kopfzeile oder Nutzdaten aus einer Testanfrage in der Überwachung.');
async function read() {
  const state = await get(monitor);
  redact(JSON.stringify(state));
  assert(iso(state.time) && iso(state.started) && Date.parse(state.time) >= Date.parse(state.started));
  assert(typeof state.version === 'string' && state.version && count(state.uptimeSeconds));
  assert(['ok','warning','critical'].includes(state.status) && state.ready && state.storeReady);
  assert(Number.isFinite(state.databaseMs) && state.databaseMs >= 0);
  assert(state.cpuPercent === null || (Number.isFinite(state.cpuPercent) && state.cpuPercent >= 0 && state.cpuPercent <= 100));
  assert(state.heapBytes > 0 && state.heapBytes <= state.heapMaxBytes && state.threads > 0);
  assert(state.totalBytes > 0 && state.freeBytes >= 0 && state.freeBytes <= state.totalBytes);
  assert(state.backupAt === null || iso(state.backupAt));
  assert.equal(state.series.length,60);
  assert(state.series.every((b,i) => iso(b.time) && count(b.requests) && count(b.errors4xx) && count(b.errors5xx)
    && (!i || Date.parse(b.time)-Date.parse(state.series[i-1].time) === 60000)));
  for (const row of [state,...state.repositories]) {
    for (const field of traffic) assert(count(row[field]),'Ungültiger Zähler ' + field);
  }
  assert(state.errors.length <= 200 && state.errors.every(e => iso(e.time) && e.requestId && e.message
    && e.status >= 400 && e.status < 600 && e.durationMs >= 0 && ['api','maven','auth'].includes(e.area)));
  assert(state.alerts.every(a => a.id && a.message && a.code && iso(a.opened)
    && ['warning','critical'].includes(a.severity) && (a.resolved === null || iso(a.resolved))
    && (a.acknowledged === null || iso(a.acknowledged) && a.acknowledgedBy)));
  assert.equal(state.unread,state.alerts.filter(a => !a.resolved && !a.acknowledged).length);
  return state;
}
async function publicStatus() {
  for (const kind of ['live','ready']) {
    const result = await api('GET',health + kind,200);
    assert(result.status === 'up' && Object.keys(result).length === 1,'Öffentlicher Gesundheitsstatus gibt Zusatzdaten aus.');
  }
}
async function isolation() {
  const first = await read();
  await publicStatus();
  const reduced = await get(summary);
  assert(reduced.unread === first.unread && reduced.status === first.status);
  const result = await request('GET',metrics,200,admin);
  assert.match(result.headers.get('content-type'),/^text\/plain|^application\/openmetrics-text/);
  const text = result.buffer.toString();
  redact(text);
  assert(/^depot_up\s+1(?:\.0+)?\s*$/m.test(text));
  const values = new Map(text.split('\n').filter(line => line.startsWith('depot_')).map(line => line.split(/\s+/)));
  assert(Number(values.get('depot_database_connections_max')) > 0, 'Hikari-Poolgrenze fehlt');
  assert(Number(values.get('depot_database_connection_acquire_count_total')) > 0, 'Keine gemessene Ausleihe');
  const expected = { http_requests_total:first.requests,http_errors_4xx_total:first.errors4xx,
    http_errors_5xx_total:first.errors5xx,downloads_total:first.downloads,uploads_total:first.uploads,
    sent_bytes_total:first.sentBytes,received_bytes_total:first.receivedBytes };
  for (const [field,count] of Object.entries(expected)) {
    assert.equal(Number(values.get('depot_' + field)),count,'Abweichender Prometheus-Zähler ' + field);
  }
  const after = await read();
  assert.equal(after.requests,first.requests,'Abfragen der Überwachung verfälschen den Verkehr.');
  assert.equal(after.errors4xx,first.errors4xx);
  assert.equal(after.errors5xx,first.errors5xx);
  return after;
}
async function access(token,initial) {
  const visitor = { Authorization:'Bearer ' + token };
  const unknown = ack(randomUUID());
  for (const url of [monitor,summary,metrics,'/api/v1/operations']) {
    await request('GET',url,401);
    await request('GET',url,403,visitor);
  }
  await request('PUT',settings,403,visitor,initial);
  await request('PUT',settings,403,admin,initial,{},false);
  await request('POST',unknown,403,visitor,{});
  await request('POST',unknown,403,admin,{}, {},false);
  await post(unknown,{},404);
  const denied = await request('GET','/api/v1/users',401);
  const refused = await request('POST','/api/v1/auth/login',403,{}, { username,password },{},false);
  const state = await read();
  for (const [response,code] of [[denied,401],[refused,403]]) {
    assert(response.id && state.errors.some(e => e.requestId === response.id && e.status === code),
      'Frühe Ablehnung fehlt im Fehlerprotokoll.');
  }
  assert.equal(state.settings.revision,initial.revision);
}

const limits = ['heapPercent','diskPercent','quotaPercent','failures','backupHours'];
let original, current;
async function update(changes) {
  const revised = { ...current,...changes };
  await put(settings,revised);
  const previous = current;
  current = (await get(monitor)).settings;
  assert(current.revision && current.revision !== previous.revision,'Revision wurde nicht aktualisiert.');
  for (const field of limits) assert.equal(current[field],revised[field],field);
}
async function thresholds() {
  for (const [name,values] of Object.entries({
    heapPercent:[0,101,12.5],diskPercent:[0,101,'50'],quotaPercent:[0,101,null],
    failures:[0,10001,1.5],backupHours:[-1,8761,2.5]
  })) for (const bad of values) await put(settings,{ ...original,[name]:bad },400);
  assert.equal((await read()).settings.revision,original.revision);
  await update({ heapPercent:100,diskPercent:100,quotaPercent:50,failures:10000,backupHours:0 });
  await put(settings,original,409);
  console.log('Gesundheitsstatus, Messwerte, Zugriffsschutz, Prometheus und Grenzwertprüfung bestanden.');
}

function delta(row,before,expected) {
  for (const field of traffic) assert.equal(row[field]-before[field],expected[field] ?? 0,'Differenz bei ' + field);
}
async function transfers(visitor) {
  const before = await read();
  const path = artifact(key);
  await request('PUT',path,201,admin,bytes);
  const content = await request('GET',path,200,visitor);
  assert(content.buffer.equals(bytes));
  const etag = content.headers.get('etag');
  assert(etag);
  await request('HEAD',path,200,admin);
  await request('GET',path,304,admin,undefined,{ 'If-None-Match':etag });
  const sidecar = await request('GET',path + '.sha256',200,admin);
  assert.equal(sidecar.buffer.toString(),digest);
  await request('PUT',path + '.sha256',201,admin,Buffer.from(digest));
  await request('PUT',other,201,admin,Buffer.alloc(0),{ 'X-Checksum-Deploy':'true','X-Checksum-Sha256':digest });
  const missing = await request('GET',path + '.missing?q=' + markers.query,404,visitor,undefined,{ 'X-QA':markers.header });
  const conflict = await request('PUT',path,409,admin,Buffer.from(markers.body));
  const parallel = 8;
  await Promise.all(Array.from({ length:parallel },async () => {
    const hit = await request('GET',path,200,visitor);
    assert(hit.buffer.equals(bytes),'Falscher Inhalt bei parallelem Abruf.');
  }));
  const viaGroup = await request('GET',artifact(group),200,visitor);
  assert(viaGroup.buffer.equals(bytes) && viaGroup.headers.get('x-depot-source') === key);
  const after = await eventually(async () => {
    const state = await read();
    return repo(state)?.requests >= 9 + parallel && repo(state,group)?.requests >= 1 && state;
  },'Repository-Zähler fehlen.');
  const expected = { requests:9 + parallel,uploads:2,downloads:1 + parallel,
    receivedBytes:bytes.length,sentBytes:bytes.length * (parallel + 1),errors4xx:2 };
  const local = repo(after);
  assert(local.type === 'local' && local.enabled && local.files === 2 && local.bytes === bytes.length*2);
  assert(repo(before) && repo(before,group),'Neue Repositories fehlen vor dem ersten Zugriff.');
  delta(local,repo(before),expected);
  delta(repo(after,group),repo(before,group),{ requests:1,downloads:1,sentBytes:bytes.length });
  delta(after,before,{ ...expected,requests:expected.requests+1,downloads:expected.downloads+1,sentBytes:expected.sentBytes+bytes.length });
  for (const [res,code,method] of [[missing,404,'GET'],[conflict,409,'PUT']]) {
    const errors = after.errors.filter(e => e.requestId === res.id);
    assert(res.id && errors.length === 1 && errors[0].repo === key && errors[0].status === code &&
      errors[0].area === 'maven' && errors[0].method === method,'Fehler fehlt oder wurde doppelt protokolliert.');
  }
  assert(after.series.reduce((sum,b) => sum + b.requests,0) >= 10 + parallel);
  assert(after.series.reduce((sum,b) => sum + b.errors4xx,0) >= 2);
  console.log('HTTP-Differenzen, parallele Abrufe, Gruppen, Prüfsummen, 304, Fehlerzuordnung und Schutz der Testmarker geprüft.');
}

const active = (state,code,repo) => state.alerts.filter(a => a.code === code && a.repo === repo && !a.resolved);
async function quota(limit) {
  const row = repo(await get(storage));
  assert(row?.key === key);
  await put(storage + '/quota',{ repo:key,quotaBytes:limit,revision:row.revision });
}
async function incidents(visitor) {
  const limit = 4 * bytes.length;
  await quota(limit+1);
  assert.equal(active(await read(),'quota',key).length,0,'Aufrundung hat zu früh gewarnt.');
  await quota(limit);
  const opened = await read();
  assert.equal(repo(opened).quotaBytes,limit);
  const alarms = active(opened,'quota',key);
  assert.equal(alarms.length,1);
  const first = alarms[0];
  assert(!first.acknowledged && opened.unread > 0 && opened.status !== 'ok');
  const brief = await get(summary);
  assert.equal(brief.unread,opened.unread);
  assert.equal(brief.status,opened.status);
  await request('POST',ack(first.id),403,visitor,{});
  await request('POST',ack(first.id),403,admin,{}, {},false);
  await post(ack(first.id),{},204);
  await post(ack(first.id),{},409);
  const marked = await read();
  assert.notEqual(marked.status,'ok','Die Quittierung beseitigt die Ursache nicht.');
  const stillOpen = active(marked,'quota',key);
  assert.equal(stillOpen.length,1);
  assert(stillOpen[0].id === first.id && iso(stillOpen[0].acknowledged) &&
    stillOpen[0].acknowledgedBy === username,'Quittierung hat den Vorfall unzulässig beendet.');
  assert.equal(marked.unread,opened.unread - 1);
  assert.equal((await get(summary)).unread,marked.unread);
  await quota(0);
  const clear = await read();
  assert.equal(active(clear,'quota',key).length,0);
  assert(clear.alerts.some(a => a.id === first.id && iso(a.resolved) && iso(a.acknowledged)));
  await quota(limit);
  const recurring = active(await read(),'quota',key);
  assert.equal(recurring.length,1);
  assert(recurring[0].id !== first.id && !recurring[0].acknowledged,'Quittierung wurde auf einen neuen Vorfall übertragen.');
  await quota(0);
  assert.equal(active(await read(),'quota',key).length,0);
  await post(ack(recurring[0].id),{},409);
  console.log('Exakte Quotengrenze, Quittierung, Entlastung und erneuter Vorfall geprüft.');
}

let local,virtual,credential,completed = false;
async function toggle(enabled) {
  local = await api('PATCH',repositories + '/' + key,200,admin,{ revision:local.revision,enabled });
  assert.equal(local.enabled,enabled);
}
async function failures() {
  await toggle(false);
  try {
    const before = await read();
    assert.equal(repo(before).enabled,false);
    const hit = await request('GET',artifact(key),503,admin);
    const after = await read();
    delta(repo(after),repo(before),{ requests:1,errors5xx:1 });
    assert.equal(after.errors5xx,before.errors5xx+1);
    assert(after.errors.some(e => e.requestId === hit.id && e.repo === key && e.status === 503));
    assert(after.series.some(b => b.errors5xx > 0));
    await update({ failures:1 });
    const alert = active(await read(),'failures','');
    assert.equal(alert.length,1);
    await update({ failures:10000 });
    const clear = await read();
    assert(clear.alerts.some(a => a.id === alert[0].id && a.resolved));
    console.log('503, HTTP-Fehlerfenster und Auflösung nach Grenzwertänderung geprüft.');
  } finally { await toggle(true); }
}

async function cleanup() {
  if (credential) await request('DELETE',tokens + '/' + credential.id,204,admin);
  if (virtual) await request('DELETE',repositories + '/' + group + '?revision=' + virtual.revision,204,admin);
  if (!local) return;
  if (!local.enabled) await toggle(true);
  await quota(0);
  for (const url of [artifact(key),other]) {
    const file = url.slice(('/artifactory/' + key + '/').length);
    const found = await get('/api/v1/artifacts?repo=' + key + '&q=' + encodeURIComponent(file.split('/').pop()));
    if (!found.items.some(item => item.repo === key && item.path === file)) continue;
    const spec = { action:'delete',repo:key,path:file,scope:'file' };
    const { revision } = await post('/api/v1/artifacts/preview',spec,200);
    await post('/api/v1/artifacts/apply',{ ...spec,revision },200);
  }
  // Nur der in diesem Lauf neu angelegte Testbestand ist zur Bereinigung zulässig.
  const spec = { mode:'trash',repo:key,days:0 };
  const plan = await post(storage + '/preview',spec,200);
  if (plan.count) {
    assert(plan.count <= 2 && plan.items.every(item => item.repo === key));
    const result = await post(storage + '/apply',{ ...spec,revision:plan.revision,confirm:'LÖSCHEN' },200);
    assert.equal(result.failed,0);
  }
  await request('DELETE',repositories + '/' + key + '?revision=' + local.revision,204,admin);
  if (completed) {
    const fresh = await post(repositories,{ key,type:'local',policy:'release' });
    try {
      const clean = repo(await read());
      assert(clean && !clean.files && !clean.bytes && traffic.every(field => clean[field] === 0),
        'Neu angelegtes Repository hat Zähler des Vorgängers übernommen.');
    } finally { await request('DELETE',repositories + '/' + key + '?revision=' + fresh.revision,204,admin); }
  }
}

try {
  assert.equal((await get('/api/v1/overview')).role,'admin');
  original = current = (await isolation()).settings;
  credential = await post(tokens,{ name:key,role:'read',days:1,repo:'',prefix:'' });
  assert(credential.id && credential.token);
  hidden.push(credential.token);
  const visitor = { Authorization:'Bearer ' + credential.token };
  await access(credential.token,original);
  await thresholds();
  local = await post(repositories,{ key,type:'local',policy:'release' });
  virtual = await post(repositories,{ key:group,type:'virtual',members:[key] });
  await transfers(visitor);
  await incidents(visitor);
  await failures();
  await isolation();
  completed = true;
} finally {
  try {
    if (original && current.revision !== original.revision) {
      await put(settings,{ ...original,revision:current.revision });
      const restored = (await get(monitor)).settings;
      for (const field of limits) assert.equal(restored[field],original[field]);
    }
  } finally {
    try { await cleanup(); }
    finally { await request('POST','/api/v1/auth/logout',204,admin,{}); }
  }
}
console.log('Monitoring-QS bestanden (' + checks + ' HTTP-Antworten).');
