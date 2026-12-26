// Node 24, ausschließlich für eine isolierte, lokal eingerichtete Depot-QS-Instanz.
// DEPOT_QA_FIXTURE=1 nur auf wegwerfbaren Instanzen. Ändert vorübergehend die Haltefrist
// bei abgeschalteter Automatik und erfasst unzugeordnete Objekte. Fällige Löschfälle in OrphanRetention.java.
// Der Papierkorb wird ausschließlich für Repositorys dieses Laufs endgültig geleert.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';

const server = new URL(process.env.DEPOT_URL);
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && process.env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv,process.env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')));
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
if (server.hostname === 'localhost') {
  const resolved = await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r => ['127.0.0.1','::1'].includes(r.address)));
}
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const run = 'qa-space-' + randomUUID().slice(0, 8);
const repos = '/api/v1/repositories', overview = '/api/v1/overview', users = '/api/v1/users';
const base = 'com/firma/qa/' + run;
const file = (version, extension = 'jar') => base + '/' + version + '/' + run + '-' + version + '.' + extension;
const digest = data => createHash('sha256').update(data).digest('hex');
const bytes = (size, tag) => Buffer.alloc(size, run + '-' + tag);
const temporaryUser = { username:run, role:'deploy', password:randomUUID() };
let checks = 0, createdUser = false;

async function request(method, url, expected, auth, data, extra = {}) {
  const json = data != null && typeof data === 'object' && !Buffer.isBuffer(data);
  const endpoint = new URL(url, server);
  assert.equal(endpoint.origin, server.origin);
  const response = await fetch(endpoint, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{ ...auth, ...extra,
      ...(!['GET', 'HEAD'].includes(method) ? { Origin:server.origin, 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(data) : data
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  const codes = Array.isArray(expected) ? expected : [expected];
  assert(codes.includes(response.status), method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + codes);
  checks++;
  return { status:response.status, headers:response.headers, buffer };
}
async function api(method, url, code, auth, body) {
  const { status, buffer } = await request(method, url, code, auth, body);
  if (!buffer.length || status >= 400) return;
  assert(!buffer.includes(password) && !buffer.includes(temporaryUser.password), 'Vertrauliche Daten in einer HTTP-Antwort.');
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort für ' + method + ' ' + url); }
}
async function login({ username, password }) {
  const { headers } = await request('POST', '/api/v1/auth/login', 204, {}, { username, password });
  const cookie = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
  assert(cookie, 'Sitzungscookie fehlt');
  return { Cookie:cookie.split(';')[0] };
}
const status = await api('GET', '/api/v1/auth/status', 200);
assert(status.local && !status.setup && !status.authenticated);
const admin = await login({ username, password });
const read = (url, auth = admin, code = 200) => api('GET', url, code, auth);
const post = (url, body, code = 200, auth = admin) => api('POST', url, code, auth, body);
assert.equal((await read(overview)).role, 'admin');
const upload = (key, path, body, code = 201, extra) =>
  request('PUT', '/artifactory/' + key + '/' + path, code, admin, body, extra);
const get = (key, path, code = 200) => request('GET', '/artifactory/' + key + '/' + path, code, admin);
async function verify(key, path, expected) {
  const hit = await get(key, path);
  assert(hit.buffer.equals(expected), 'Inhalt weicht nach der Speicheraktion ab');
  assert.equal(hit.headers.get('x-checksum-sha256'), digest(expected));
}
const trash = () => read('/api/v1/trash?q=' + run);
const restore = (id, code = 200) => post('/api/v1/trash/' + encodeURIComponent(id) + '/restore', {}, code);
async function action(spec, code = 200) {
  const { revision } = await post('/api/v1/artifacts/preview', spec);
  return post('/api/v1/artifacts/apply', { ...spec, revision }, code);
}
async function remove(repo, path) {
  const { trashId } = await action({ action:'delete', scope:'file', repo, path });
  assert(trashId);
  return trashId;
}

const storage = '/api/v1/storage';
const fixture = process.env.DEPOT_QA_FIXTURE === '1';
const own = new Set();
const create = async suffix => {
  const key = run + '-' + suffix;
  await post(repos, { key, type:'local', policy:'mixed' }, 201);
  own.add(key);
  return key;
};
async function usage(key) {
  const row = (await read(storage)).repositories.find(row => row.key === key);
  assert(row && row.type === 'local' && row.revision);
  return row;
}
async function quota(key, quotaBytes, status = 204, previous) {
  assert(own.has(key));
  const { revision } = previous || await usage(key);
  await request('PUT', storage + '/quota', status, admin, { repo:key, quotaBytes, revision });
}
function held(stats) {
  for (const field of ['heldCount','heldBytes','untrackedCount','orphanDays'])
    assert(Number.isSafeInteger(stats[field]) && stats[field] >= 0, field);
  assert(stats.orphanDays >= 1 && stats.orphanDays <= 3650);
  assert(stats.heldCount >= stats.untrackedCount);
  assert(stats.nextEligibleAt === null || Number.isFinite(Date.parse(stats.nextEligibleAt)));
}
async function overviewStats() {
  const stats = await read(storage);
  held(stats);
  for (const field of ['eligibleCount','eligibleBytes'])
    assert(Number.isSafeInteger(stats[field]) && stats[field] >= 0, field);
  assert.equal(stats.heldCount + stats.eligibleCount, stats.orphanCount);
  assert.equal(stats.heldBytes + stats.eligibleBytes, stats.orphanBytes);
  if (stats.heldCount > stats.untrackedCount) assert(stats.nextEligibleAt);
  return stats;
}
async function preview(spec, code = 200) {
  const result = await post(storage + '/preview', spec, code);
  if (code === 200) {
    held(result);
    if (spec.mode === 'trash') assert.deepEqual([result.objects,result.freeBytes],[0,0]);
  }
  return result;
}
const selection = (repo, days = 0) => ({ mode:'trash', repo, days });
const orphans = { mode:'orphans', repo:'', days:0 };
async function purge(spec, plan, status = 200, confirm = 'LÖSCHEN') {
  assert(spec.mode === 'trash' ? own.has(spec.repo) :
    fixture && spec.mode === 'orphans' && spec.repo === '' && spec.days === 0);
  assert.equal(plan.objects,0,'Fällige Binärdateien nur im eigenen Wegwerfcluster entfernen.');
  const result = await post(storage + '/apply', { ...spec, revision:plan.revision, confirm }, status);
  if (status === 200) {
    for (const key of ['count', 'objects', 'freeBytes', 'heldCount', 'heldBytes']) assert.equal(result[key], plan[key], key);
    assert.equal(result.failed, 0);
  }
  return result;
}

async function management() {
  const key = await create('config');
  const stats = await overviewStats();
  for (const field of ['activeBytes','trashBytes','objectBytes','orphanBytes','freeBytes','orphanCount','trashCount','days']) {
    assert(Number.isSafeInteger(stats[field]) && stats[field] >= 0, field);
  }
  assert(stats.objectBytes >= stats.orphanBytes);
  assert(stats.lastRun === null || Number.isFinite(Date.parse(stats.lastRun)));
  assert.equal(typeof stats.lastResult, 'string');
  assert.equal(typeof stats.revision, 'string');
  assert(stats.repositories.every(r => ['local','remote'].includes(r.type)));
  const empty = await usage(key);
  assert.deepEqual([empty.activeBytes, empty.trashBytes, empty.trashCount, empty.quotaBytes], [0,0,0,0]);
  await post(users, temporaryUser, 201);
  createdUser = true;
  const writer = await login(temporaryUser);
  await read(storage, writer, 403);
  await request('PUT', storage + '/quota', 403, writer, { repo:key, quotaBytes:1, revision:empty.revision });
  await post(storage + '/preview', selection(key), 403, writer);
  await post(storage + '/apply', { ...selection(key), revision:'none', confirm:'LÖSCHEN' }, 403, writer);
  await post(storage + '/observe', {}, 403, writer);
  await request('PUT', storage + '/retention', 403, writer, { days:0, revision:stats.revision });
  await request('POST', '/api/v1/auth/logout', 204, writer, {});
  await post(storage + '/observe', { repo:key }, 400);
  for (const bad of [-1, 1.5, 2 ** 50 + 1]) await quota(key, bad, 400, empty);
  await quota(key, 2 ** 50);
  assert.equal((await usage(key)).quotaBytes, 2 ** 50);
  await quota(key, 5, 409, empty);
  await quota(key, 0);
  assert.equal((await usage(key)).quotaBytes, 0);
  await preview(selection(key, -1), 400);
  await preview(selection(key, 3651), 400);
  assert.equal((await preview(selection(key, 3650))).count, 0);
  if (fixture && stats.days === 0) {
    await retention(stats);
  }
  console.log('Speicherübersicht, Adminrechte, Quotenvalidierung und Revisionen geprüft.');
}

async function retention(initial) {
  const change = (revision, values, code) =>
    request('PUT', storage + '/retention', code, admin, { days:0, revision, ...values });
  const original = initial.orphanDays, confirm = 'AKTIVIEREN';
  const updated = original === 3650 ? 1 : 3650;
  for (const orphanDays of [0,-1,3651,1.5,'1',null])
    await change(initial.revision,{orphanDays,confirm},400);
  await change(initial.revision,{orphanDays:updated},400);
  await change(initial.revision,{orphanDays:updated,confirm:'NEIN'},400);
  await change(initial.revision,{days:1},400);
  assert.equal((await overviewStats()).revision,initial.revision);
  // The legacy request must preserve the newer, separately configured delay.
  const previous = await preview(orphans);
  let latest = initial;
  try {
    for (const orphanDays of [updated,updated === 1 ? 3650 : 1]) {
      await change(latest.revision,{orphanDays,confirm},204);
      latest = await overviewStats();
      assert.equal(latest.days,0);
      assert.equal(latest.orphanDays,orphanDays);
      assert.notEqual(latest.revision,initial.revision);
    }
    await change(initial.revision,{orphanDays:original,confirm},409);
    await change(latest.revision,{},204);
    const retained = await overviewStats();
    assert.equal(retained.days,0);
    assert.equal(retained.orphanDays,latest.orphanDays);
    latest = retained;
    if (!previous.objects) await purge(orphans,previous,409);
  } finally {
    if (latest.orphanDays !== original) await change(latest.revision,{orphanDays:original,confirm},204);
  }
  const restored = await overviewStats();
  assert.equal(restored.days,0);
  assert.equal(restored.orphanDays,original);
  console.log('Haltefrist 1–3650, Bestätigung, Revisionen und Kompatibilität mit älteren Clients geprüft.');
}

async function limits() {
  const key = await create('quota');
  const data = bytes(4096, 'same');
  const a = file('1.0'), b = file('1.1'), c = file('1.2');
  await quota(key, data.length * 2);
  await upload(key, a, data);
  await upload(key, a, data);
  assert.equal((await usage(key)).activeBytes, data.length);
  await upload(key, b, data);
  assert.equal((await usage(key)).activeBytes, data.length * 2);
  await quota(key, data.length * 2 - 1, 409);
  await upload(key, c, data, 507);
  await upload(key, c, '', 507, { 'X-Checksum-Deploy':'true', 'X-Checksum-Sha256':digest(data) });
  await get(key, c, 404);
  await verify(key, a, data);
  const id = await remove(key, a);
  const withTrash = await usage(key);
  assert.equal(withTrash.activeBytes, data.length);
  assert.equal(withTrash.trashBytes, data.length);
  assert.equal(withTrash.trashCount, 1);
  await upload(key, c, data);
  await restore(id, 507);
  assert((await trash()).items.some(row => row.id === id));
  await get(key, a, 404);
  await quota(key, 0);
  await restore(id);
  await verify(key, a, data);
  assert.equal((await usage(key)).activeBytes, data.length * 3);

  const snapRepo = await create('snapshot');
  const name = file('2.0-SNAPSHOT');
  await quota(snapRepo, 4096);
  await upload(snapRepo, name, data);
  const smaller = bytes(1001, 'smaller');
  await upload(snapRepo, name, smaller);
  assert.equal((await usage(snapRepo)).activeBytes, smaller.length);
  await upload(snapRepo, name, bytes(4097, 'large'), 507);
  await verify(snapRepo, name, smaller);
  await upload(snapRepo, name, data);
  await verify(snapRepo, name, data);
  console.log('Logische Quoten für identische Inhalte, Checksum-Deploy, Snapshot-Ersatz und Wiederherstellung geprüft.');
}

async function concurrentUploads() {
  const key = await create('parallel');
  await quota(key, 8192);
  const uploads = Array.from({ length:6 }, (_, index) =>
    ({ path:file('3.' + index), body:bytes(4096, 'parallel-' + index) }));
  const results = await Promise.all(uploads.map(item => upload(key, item.path, item.body, [201,507])));
  assert.equal(results.filter(r => r.status === 201).length, 2);
  assert.equal((await usage(key)).activeBytes, 8192);
  for (const [index, item] of uploads.entries()) {
    if (results[index].status === 201) await verify(key, item.path, item.body);
    else await get(key, item.path, 404);
  }
  console.log('Sechs gleichzeitige Uploads bei genau zwei verfügbaren Plätzen geprüft.');
}

async function transactions() {
  const src = await create('source'), dest = await create('target');
  const jar = file('4.0'), pom = file('4.0', 'pom');
  const binary = bytes(1024, 'version');
  const descriptor = Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId>'
    + '<artifactId>' + run + '</artifactId><version>4.0</version></project>');
  const index = base + '/maven-metadata.xml';
  await upload(src, jar, binary);
  await upload(src, pom, descriptor);
  const transfer = { repo:src, path:jar, targetRepo:dest, scope:'version' };
  await quota(dest, binary.length - 1);
  await action({ ...transfer, action:'copy', scope:'file' }, 507);
  // Beide Dateien würden passen, die automatisch erstellte Versionsliste nicht.
  await quota(dest, binary.length + descriptor.length);
  for (const type of ['copy', 'move']) {
    await action({ ...transfer, action:type }, 507);
    await verify(src, jar, binary);
    await verify(src, pom, descriptor);
    for (const path of [jar, pom, index]) await get(dest, path, 404);
    assert.equal((await usage(dest)).activeBytes, 0);
    assert.equal((await usage(src)).trashCount, 0);
  }
  await quota(dest, 0);
  const moved = await action({ ...transfer, action:'move' });
  assert.equal(moved.count, 2);
  await verify(dest, jar, binary);
  await verify(dest, pom, descriptor);
  const meta = await get(dest, index);
  assert(meta.buffer.toString().includes('<version>4.0</version>'));
  assert.equal((await usage(dest)).activeBytes, binary.length + descriptor.length + meta.buffer.length);
  const archived = await usage(src);
  assert.equal(archived.trashCount, 1);
  assert.equal(archived.trashBytes, binary.length + descriptor.length);
  const summary = await preview(selection(src));
  assert.deepEqual([summary.count, summary.files, summary.bytes, summary.objects, summary.freeBytes],
    [1, 2, archived.trashBytes, 0, 0]);
  assert.deepEqual([summary.heldCount,summary.heldBytes],[0,0]);
  await purge(selection(src), summary);
  await verify(dest, jar, binary);
  await verify(dest, pom, descriptor);
  console.log('Transaktionsgrenzen für Kopie, Verschieben, Maven-Index und gemeinsam genutzte Inhalte geprüft.');
}

async function collectOrphans() {
  if (!fixture) {
    console.log('Globale Bereinigung ohne DEPOT_QA_FIXTURE=1 ausgelassen.');
    return;
  }
  const key = await create('orphan');
  const path = file('5.0-SNAPSHOT');
  const obsolete = bytes(2317, 'obsolete'), live = bytes(1317, 'live');
  await upload(key, path, obsolete);
  const start = await overviewStats();
  await upload(key, path, live);
  const before = await overviewStats();
  assert.equal(before.heldCount,start.heldCount+1);
  assert.equal(before.heldBytes,start.heldBytes+obsolete.length);
  assert.equal(before.untrackedCount,start.untrackedCount);
  await preview({ ...orphans, repo:key }, 400);
  await preview({ ...orphans, days:1 }, 400);
  const plan = await preview(orphans);
  assert.deepEqual([plan.objects,plan.freeBytes],[before.eligibleCount,before.eligibleBytes]);
  for (const field of ['heldCount','heldBytes','untrackedCount','nextEligibleAt','orphanDays'])
    assert.equal(plan[field],before[field],field);
  // Tracking never purges, even when a previous run left untracked files.
  await post(storage + '/observe',{},204);
  const tracked = await overviewStats();
  assert.equal(tracked.untrackedCount,0);
  for (const field of ['objectBytes','orphanCount','orphanBytes','heldBytes','heldCount'])
    assert.equal(tracked[field],before[field],field);
  const protectedPlan = await preview(orphans);
  if (before.untrackedCount) {
    assert.notEqual(protectedPlan.revision,plan.revision);
    await purge(orphans,plan,409);
  }
  await post(storage + '/observe',{},204);
  assert.deepEqual(await preview(orphans),protectedPlan);
  assert.equal(protectedPlan.objects,0,'Die HTTP-Fixture muss frei von bereits fälligen Objekten sein.');
  await purge(orphans,protectedPlan);
  const after = await overviewStats();
  for (const field of ['activeBytes','trashBytes','objectBytes','orphanCount','orphanBytes','heldCount','heldBytes'])
    assert.equal(after[field],before[field],field);
  const returning = file('5.1-SNAPSHOT');
  await upload(key,returning,obsolete);
  const reused = await overviewStats();
  assert.equal(reused.heldCount,after.heldCount-1);
  assert.equal(reused.heldBytes,after.heldBytes-obsolete.length);
  assert.equal(reused.objectBytes,after.objectBytes);
  await purge(orphans,protectedPlan,409);
  await verify(key,returning,obsolete);
  await upload(key,returning,live);
  const released = await overviewStats();
  assert.equal(released.heldCount,after.heldCount);
  assert.equal(released.heldBytes,after.heldBytes);
  assert.equal(released.untrackedCount,0);
  await verify(key, path, live);
  console.log('Objektbeobachtung, geschützte Dateien und Referenzrückkehr mit Größenabgleich geprüft.');
}

// Die Bestätigung einer gültigen Vorschau trifft während eines Uploads ein.
// Der zweite Teil des Uploads wird erst nach Antwort auf die Bereinigung gesendet.
async function uploadDuringCleanup(key, name, data, spec, plan) {
  const transport = server.protocol === 'https:' ? https : http;
  let blocked = false;
  const status = await new Promise((resolve, reject) => {
    const req = transport.request(new URL('/artifactory/' + key + '/' + name, server), {
      method:'PUT', signal:AbortSignal.timeout(15000), headers:{
        ...admin, 'X-Depot-UI':'1', Origin:server.origin,
        'Content-Length':data.length, Expect:'100-continue'
      }
    }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.once('continue', () => {
      req.write(data.subarray(0, 100), () => {
        purge(spec, plan, 409).then(()=>fixture ? post(storage+'/observe',{},409) : undefined).then(() => {
          blocked = true;
          req.end(data.subarray(100));
        }, error => req.destroy(error));
      });
    });
    req.flushHeaders();
  });
  assert(blocked, 'Bereinigung während eines Uploads nicht blockiert');
  assert.equal(status, 201);
  checks++;
  await verify(key, name, data);
  assert.equal((await usage(spec.repo)).trashCount, plan.count);
}

async function permanentDeletion() {
  const left = await create('left'), right = await create('right');
  const a = file('6.0'), b = file('6.1');
  const shared = bytes(777, 'shared');
  const spec = selection(left);
  await upload(left, a, shared);
  await upload(left, b, shared);
  const one = await remove(left, a);
  const old = await preview(spec);
  assert.equal(old.count, 1);
  assert.equal(old.objects, 0);
  assert.equal(old.freeBytes, 0);
  assert.equal(old.heldCount, 0);
  await restore(one);
  await purge(spec, old, 409);
  await verify(left, a, shared);
  await verify(left, b, shared);

  const first = await remove(left, a);
  const second = await remove(left, b);
  assert.equal((await preview(selection(left, 1))).count, 0);
  const initial = await preview(spec);
  assert.equal(typeof initial.revision, 'string');
  assert.deepEqual([initial.count, initial.files, initial.bytes], [2, 2, 2 * shared.length]);
  assert.deepEqual([initial.heldCount, initial.heldBytes], [1, shared.length]);
  assert.deepEqual(initial.items.map(item => item.path).sort(), [a, b]);
  assert(initial.items.every(item => item.repo === left && item.bytes === shared.length
    && Number.isFinite(Date.parse(item.deleted))));
  await purge(spec, initial, 400, '');
  assert.equal((await usage(left)).trashCount, 2);

  // Während des Transfers ist die Vorschau noch aktuell, danach veraltet.
  await uploadDuringCleanup(right, a, shared, spec, initial);
  await purge(spec, initial, 409);
  assert.equal((await usage(left)).trashCount, 2);
  await verify(right, a, shared);
  const remaining = await remove(right, a);
  const updated = await preview(spec);
  assert.deepEqual([updated.count, updated.files, updated.objects, updated.freeBytes], [2, 2, 0, 0]);
  assert.deepEqual([updated.heldCount,updated.heldBytes],[0,0]);
  await purge(spec, updated);
  for (const id of [first,second]) await restore(id, 404);
  assert.equal((await usage(left)).trashBytes, 0);
  assert.equal((await usage(right)).trashCount, 1);
  const staleIndex = '<metadata><groupId>com.firma.qa</groupId><artifactId>' + run
    + '</artifactId><versioning><versions><version>6.0</version></versions></versioning></metadata>';
  await upload(left, base + '/maven-metadata.xml', staleIndex, 409);
  await get(left, base + '/maven-metadata.xml', 404);

  // Zu diesem Zeitpunkt existiert nur noch der Verweis im Papierkorb von right.
  await collectOrphans();
  await restore(remaining);
  await verify(right, a, shared);
  await remove(right, a);
  const last = await preview(selection(right));
  assert.equal(last.heldCount, 1);
  assert.equal(last.heldBytes, shared.length);
  const prior = await overviewStats();
  await purge(selection(right), last);
  const held = await overviewStats();
  assert.equal(held.heldCount,prior.heldCount+1);
  assert.equal(held.heldBytes,prior.heldBytes+shared.length);
  assert.equal(held.objectBytes,prior.objectBytes);
  assert.equal(held.untrackedCount,prior.untrackedCount);
  assert.equal((await usage(right)).trashCount, 0);
  await upload(left, a, bytes(777, 'different'), 409);
  await get(left, a, 404);
  await upload(left, a, shared);
  await verify(left, a, shared);
  await upload(right, a, bytes(777, 'another'), 409);
  await verify(left, a, shared);
  console.log('Endgültiges Löschen, Altersfilter, Bestätigung, veraltete Vorschau, Deduplizierung und Release-Schutz geprüft.');
}

async function pathClassification() {
  const key = await create('versions');
  // Für die Einstufung zählt nur das Versionsverzeichnis, nicht die Artefakt-ID.
  const module = run + '-SNAPSHOT';
  const release = 'com/firma/qa/' + module + '/7.0/' + module + '-7.0.jar';
  const snapshot = file('7.1-SNAPSHOT');
  const original = bytes(155, 'original'), changed = bytes(155, 'changed');
  await upload(key, release, original);
  await upload(key, snapshot, original);
  await remove(key, release);
  await remove(key, snapshot);
  const spec = selection(key);
  const plan = await preview(spec);
  assert.deepEqual([plan.count, plan.files, plan.heldCount, plan.heldBytes], [2, 2, 1, original.length]);
  await purge(spec, plan);
  await upload(key, release, changed, 409);
  await upload(key, release, original);
  await upload(key, snapshot, changed);
  await verify(key, release, original);
  await verify(key, snapshot, changed);
  console.log('Release unter einer Artefakt-ID mit Suffix -SNAPSHOT und echte Snapshot-Version getrennt geprüft.');
}

try {
  await management();
  await limits();
  await concurrentUploads();
  await transactions();
  await pathClassification();
  await permanentDeletion();
} finally {
  if (createdUser) await request('DELETE', users + '/' + temporaryUser.username, 204, admin);
  await request('POST', '/api/v1/auth/logout', 204, admin, {});
}
console.log('Depot-Speicher: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
