// Node 24, nur gegen eine lokal eingerichtete QS-Instanz. Eigene Artefakte bleiben erhalten.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const run = 'qa-file-' + randomUUID().slice(0, 8);
const source = run + '-source', target = run + '-target', other = run + '-other';
const root = 'com/firma/qa/' + run;
const folder = root + '/team';
const sibling = folder + '2';
const file = (version, parent = folder) => parent + '/' + run + '/' + version + '/' + run + '-' + version + '.pom';
const pom = (version, parent = folder) => '<project><modelVersion>4.0.0</modelVersion><groupId>'
  + parent.replaceAll('/', '.') + '</groupId><artifactId>' + run + '</artifactId><version>'
  + version + '</version></project>';
const hash = (bytes, algo = 'sha256') => createHash(algo).update(bytes).digest('hex');
const repos = '/api/v1/repositories', overview = '/api/v1/overview', users = '/api/v1/users';
const pendingUsers = new Set();
let checks = 0;

async function request(method, url, expected, auth, data, headers = {}) {
  const json = data != null && typeof data === 'object' && !Buffer.isBuffer(data);
  const endpoint = new URL(url, server);
  assert.equal(endpoint.origin, server.origin);
  const response = await fetch(endpoint, {
    method, redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{ ...auth, ...headers,
      ...(!['GET', 'HEAD'].includes(method) ? { Origin:server.origin, 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(data) : data
  });
  const text = await response.text();
  assert(!text.includes(password), 'Vertrauliche Daten in einer HTTP-Antwort.');
  assert.equal(response.status, expected, method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + expected);
  checks++;
  return { headers:response.headers, text };
}
async function api(method, url, status, auth, data) {
  const { text } = await request(method, url, status, auth, data);
  if (!text || status >= 400) return;
  try { return JSON.parse(text); }
  catch { throw new Error('Ungültige JSON-Antwort für ' + method + ' ' + url); }
}
async function login(username, password) {
  const { headers } = await request('POST', '/api/v1/auth/login', 204, {}, { username, password });
  const cookie = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
  assert(cookie, 'Sitzungscookie fehlt');
  return { Cookie:cookie.split(';')[0] };
}
const status = await api('GET', '/api/v1/auth/status', 200);
assert(status.local && !status.setup && !status.authenticated);
const admin = await login(username, password);
const read = (url, auth = admin, code = 200) => api('GET', url, code, auth);
assert.equal((await read(overview)).role, 'admin');
async function createUser(role) {
  const credentials = { username:run + '-' + role, password:randomUUID(), role };
  await request('POST', users, 201, admin, credentials);
  pendingUsers.add(credentials.username);
  return login(credentials.username, credentials.password);
}
const upload = (key, path, body, code = 201, auth = admin) =>
  request('PUT', '/artifactory/' + key + '/' + path, code, auth, body);
const get = (key, path, code = 200, auth = admin) =>
  request('GET', '/artifactory/' + key + '/' + path, code, auth);
async function verify(key, path, bytes) {
  const hit = await get(key, path);
  assert.equal(hit.text, bytes);
  assert.equal(hit.headers.get('x-checksum-sha256'), hash(bytes));
  assert.equal((await get(key, path + '.sha256')).text.trim(), hash(bytes));
}

const endpoint = '/api/v1/artifacts';
const browse = (route, repo, path, auth = admin, options = {}, code = 200) =>
  read(endpoint + '/' + route + '?' + new URLSearchParams({ repo, path, ...options }), auth, code);
const detail = (repo, path, auth, code) => browse('detail', repo, path, auth, {}, code);
const tree = (repo, path = '', auth, options) => browse('tree', repo, path, auth, options);
const preview = (spec, auth = admin, code = 200) => api('POST', endpoint + '/preview', code, auth, spec);
const apply = (spec, plan, auth = admin, code = 200) =>
  api('POST', endpoint + '/apply', code, auth, { ...spec, revision:plan.revision });
const trash = (auth = admin) => read('/api/v1/trash?offset=0&limit=50&q=' + run, auth);
const restore = (id, auth = admin, code = 200) =>
  api('POST', '/api/v1/trash/' + encodeURIComponent(id) + '/restore', code, auth, {});
const command = (action, repo, path, targetRepo, targetPath, scope = 'file') =>
  ({ action, repo, path, scope, targetRepo, targetPath });
const grant = (repo, level, prefix = folder) => api('POST', '/api/v1/permissions', 201, admin,
  { subjectType:'user', subject:run + '-scoped', repo, level, prefix });
const revoke = rule => request('DELETE', '/api/v1/permissions/' + rule.id, 204, admin);
const permissions = async path => api('POST', '/api/v1/permissions/check', 200, admin,
  { username:run + '-scoped', repo:source, path });
const version = '1.0', release = file(version), body = pom(version);
const hidden = file('1.0', sibling);
const virtual = run + '-virtual';
let scoped, tokenId, virtualRepo;

async function setup() {
  for (const key of [source, target, other]) await api('POST', repos, 201, admin, { key, type:'local', policy:'mixed' });
  virtualRepo = await api('POST', repos, 201, admin, { key:virtual, type:'virtual', members:[other,source] });
  await upload(source, release, body);
  await upload(source, hidden, pom('1.0', sibling));
  await upload(other, release, body + '\n');
  scoped = await createUser('scoped');
}

async function navigation() {
  await detail(source, release, scoped, 404);
  await grant(source, 'read');
  await grant(virtual, 'read', '');
  const top = await tree(source, '', scoped);
  assert.equal(top.total, 1);
  assert.equal(top.items[0].name, 'com');
  const branches = await tree(source, root, scoped);
  assert.equal(branches.total, 1);
  assert.deepEqual(branches.items.map(f => [f.name, f.path, f.folder]), [['team', folder, true]]);
  const pages = [];
  for (const offset of [0,1]) {
    const page = await tree(source, root, admin, { offset, limit:1 });
    assert.equal(page.total, 2);
    assert.equal(page.items.length, 1);
    pages.push(page.items[0].path);
  }
  assert.deepEqual(pages.sort(), [folder, sibling]);
  const dir = release.slice(0, release.lastIndexOf('/'));
  for (const [auth, visible] of [[scoped,source], [admin,other]]) {
    const listing = await tree(virtual, dir, auth);
    assert.equal(listing.total, 1);
    const hit = listing.items[0];
    assert.equal(hit.name, release.split('/').at(-1));
    assert.equal(hit.path, release);
    assert.equal(hit.folder, false);
    assert.equal(hit.item.repo, visible);
    assert.equal(hit.item.sha256, hash(visible === source ? body : body + '\n'));
  }
  await detail(source, hidden, scoped, 404);
  const data = await detail(source, release, scoped);
  assert.equal(data.item.path, release);
  assert.equal(data.item.repo, source);
  assert.equal(data.actor, username);
  assert.equal(data.action, 'UPLOAD');
  assert.equal(data.versionPath, dir);
  assert(data.coordinates.includes(run) && data.coordinates.includes(version));
  for (const algo of ['sha256','sha512','sha1','md5']) assert.equal(data.item[algo], hash(body, algo));
  assert.equal(data.canRemove, false);
  assert.equal((await trash(scoped)).total, 0);
  console.log('Baum mit Seitenwechsel, Rechtefilter, virtuelle Quellenauswahl und Details geprüft.');
}

function assertPlan(plan, paths, bytes) {
  assert(typeof plan.revision === 'string' && plan.revision.length > 0);
  assert.equal(plan.count, paths.length);
  assert.equal(plan.bytes, bytes);
  assert.deepEqual(plan.paths.toSorted(), paths.toSorted());
  assert(Array.isArray(plan.warnings));
}

async function transfers() {
  const copy = command('copy', source, release, target, release);
  await preview(copy, scoped, 403);
  const writer = await grant(target, 'deploy');
  assert((await detail(source, release, scoped)).canCopy);
  const plan = await preview(copy, scoped);
  assertPlan(plan, [release], Buffer.byteLength(body));
  await get(target, release, 404);
  await verify(source, release, body);
  await revoke(writer);
  await apply(copy, plan, scoped, 403);
  await get(target, release, 404);
  await grant(target, 'deploy');
  const result = await apply(copy, await preview(copy, scoped), scoped);
  assert.equal(result.count, 1);
  assert(!result.trashId);
  await verify(source, release, body);
  await verify(target, release, body);
  assert.equal((await detail(target, release)).action, 'COPY');
  await preview(copy, scoped, 409);

  const snapshot = '1.1-SNAPSHOT', evolving = file(snapshot);
  const old = pom(snapshot), current = old + '\n';
  await upload(source, evolving, old);
  const move = command('move', source, evolving, target, evolving);
  await preview(move, scoped, 403);
  const initial = await preview(move);
  await upload(source, evolving, current);
  await apply(move, initial, admin, 409);
  await verify(source, evolving, current);
  await get(target, evolving, 404);
  const refreshed = await preview(move);
  await upload(target, evolving, old);
  await apply(move, refreshed, admin, 409);
  await verify(source, evolving, current);
  await verify(target, evolving, old);
  const transfer = command('move', source, evolving, other, evolving);
  const moved = await apply(transfer, await preview(transfer));
  assert.equal(moved.count, 1);
  assert(moved.trashId);
  await get(source, evolving, 404);
  await verify(other, evolving, current);
  assert.equal((await detail(other, evolving)).action, 'MOVE');
  assert.equal((await trash(scoped)).total, 0);
  const entry = (await trash()).items.find(t => t.id === moved.trashId);
  assert.equal(entry.action, 'move');
  assert.equal(entry.repo, source);
  assert.equal(entry.count, 1);
  assert.equal((await restore(moved.trashId)).count, 1);
  await verify(source, evolving, current);
  await verify(other, evolving, current);
  console.log('Kopie und Verschieben, Widerruf zwischen Vorschau und Ausführung, Konflikte und Rückholung geprüft.');
}

async function removal() {
  const remove = command('delete', source, release);
  await preview(remove, scoped, 403);
  const erase = await grant(source, 'remove');
  const report = await permissions(release);
  assert(report.read && report.remove && !report.deploy);
  const info = await read(overview, scoped);
  assert(info.removable.includes(source) && !info.writable.includes(source));
  assert((await detail(source, release, scoped)).canRemove);
  await upload(source, file('8.0'), pom('8.0'), 403, scoped);
  const token = await api('POST', '/api/v1/tokens', 201, admin, {
    owner:run + '-scoped', role:'deploy', repo:'', prefix:'', days:1, name:run
  });
  tokenId = token.id;
  const ci = { Authorization:'Bearer ' + token.token };
  await get(source, release, 200, ci);
  await preview(remove, ci, 403);
  assert(!(await detail(source, release, ci)).canRemove);
  const plan = await preview(remove, scoped);
  assertPlan(plan, [release], Buffer.byteLength(body));
  await revoke(erase);
  await apply(remove, plan, scoped, 403);
  await verify(source, release, body);
  const next = await grant(source, 'remove');
  const result = await apply(remove, await preview(remove, scoped), scoped);
  assert.equal(result.count, 1);
  assert(result.trashId);
  await get(source, release, 404);
  await get(source, release + '.sha256', 404);
  await detail(source, release, admin, 404);
  await verify(target, release, body);
  const deleted = (await trash(scoped)).items.find(t => t.id === result.trashId);
  assert.equal(deleted.repo, source);
  assert.equal(deleted.actor, run + '-scoped');
  assert.equal(deleted.action, 'delete');
  assert.equal(deleted.bytes, Buffer.byteLength(body));
  assert.deepEqual(deleted.paths, [release]);
  assert(Number.isFinite(Date.parse(deleted.deleted)));
  assert.equal((await trash(ci)).total, 0);
  await upload(source, release, body + ' ', 409);
  await revoke(next);
  assert.equal((await trash(scoped)).total, 0);
  await grant(source, 'remove');
  assert.equal((await restore(result.trashId, scoped)).count, 1);
  await verify(source, release, body);
  assert.equal((await detail(source, release)).action, 'RESTORE');
  assert.equal((await trash(scoped)).total, 0);
  console.log('Eigenständiges Löschrecht, CI-Grenze, Papierkorb, Sperre gelöschter Releases und Restore geprüft.');
}

async function versions() {
  const dir = folder + '/' + run;
  const snapshot = '2.0-SNAPSHOT';
  const stamp = '2.0-20260101.120000-1';
  const path = dir + '/' + snapshot;
  const base = path + '/' + run + '-' + stamp;
  const binary = base + '.jar', manifest = base + '.pom', sources = base + '-sources.jar';
  const meta = path + '/maven-metadata.xml';
  const index = dir + '/maven-metadata.xml';
  const listing = '<metadata><groupId>' + folder.replaceAll('/', '.') + '</groupId>'
    + '<artifactId>' + run + '</artifactId><versioning><versions><version>1.0</version>'
    + '<version>2.0-SNAPSHOT</version></versions></versioning></metadata>';
  const xml = '<metadata modelVersion="1.1.0"><groupId>' + folder.replaceAll('/', '.') + '</groupId>'
    + '<artifactId>' + run + '</artifactId><version>' + snapshot + '</version>'
    + '<versioning><snapshot><timestamp>20260101.120000</timestamp><buildNumber>1</buildNumber></snapshot>'
    + '<lastUpdated>20260101120000</lastUpdated></versioning></metadata>';
  const files = new Map([[binary,'JAR-' + run], [manifest,pom(snapshot)], [meta,xml]]);
  for (const [file, bytes] of files) await upload(source, file, bytes);
  await upload(source, index, listing);
  const snapshotInfo = await detail(source, binary);
  assert.equal(snapshotInfo.versionPath, path);
  assert.equal(snapshotInfo.versionOnly, true);
  await preview(command('delete', source, binary), admin, 409);
  await preview(command('copy', source, meta, target, meta), admin, 400);
  await preview(command('delete', source, index), admin, 400);
  const operation = command('move', source, binary, target, undefined, 'version');
  const plan = await preview(operation);
  const total = () => [...files.values()].reduce((sum, value) => sum + Buffer.byteLength(value), 0);
  assertPlan(plan, [...files.keys()], total());
  files.set(sources, 'Quellen-' + run);
  await upload(source, sources, files.get(sources));
  await apply(operation, plan, admin, 409);
  for (const [file, bytes] of files) {
    await verify(source, file, bytes);
    await get(target, file, 404);
  }
  const finalPlan = await preview(operation);
  assertPlan(finalPlan, [...files.keys()], total());
  const moved = await apply(operation, finalPlan);
  assert.equal(moved.count, files.size);
  const reduced = (await get(source, index)).text;
  assert(reduced.includes('<version>1.0</version>') && !reduced.includes(snapshot));
  assert((await get(target, index)).text.includes('<version>' + snapshot + '</version>'));
  const record = (await trash()).items.find(t => t.id === moved.trashId);
  assert.equal(record.count, files.size);
  assert.equal(record.bytes, total());
  assert.deepEqual(record.paths.toSorted(), [...files.keys()].toSorted());
  for (const [file, bytes] of files) {
    await get(source, file, 404);
    await verify(target, file, bytes);
  }
  await upload(source, manifest, pom(snapshot) + ' ');
  await restore(moved.trashId, admin, 409);
  await verify(source, manifest, pom(snapshot) + ' ');
  await get(source, binary, 404);
  assert((await trash()).items.some(t => t.id === moved.trashId));
  const collision = command('delete', source, manifest);
  await apply(collision, await preview(collision));
  assert.equal((await restore(moved.trashId)).count, files.size);
  const updated = (await get(source, index)).text;
  assert(updated.includes('<version>2.0-SNAPSHOT</version>') && updated.includes('<version>1.0</version>'));
  assert.equal((await get(source, index + '.sha256')).text.trim(), hash(updated));
  for (const [file, bytes] of files) await verify(source, file, bytes);
  console.log('Vollständiger Snapshot mit POM, JAR, Quellen und Metadaten, Versionsänderung und Restore-Konflikt geprüft.');
}

async function repositoryLock() {
  const key = run + '-locked', path = file('4.0'), data = pom('4.0');
  const repo = await api('POST', repos, 201, admin, { key, type:'local', policy:'release' });
  await upload(key, path, data);
  const operation = command('move', key, path, target, path);
  const moved = await apply(operation, await preview(operation));
  await verify(target, path, data);
  await get(key, path, 404);
  await upload(key, path, data + ' ', 409);
  await request('DELETE', repos + '/' + key + '?revision=' + repo.revision, 409, admin);
  assert.equal((await restore(moved.trashId)).count, 1);
  await verify(key, path, data);
  console.log('Verschobene Releases und Repository mit aktiver Papierkorbreferenz geschützt.');
}

try {
  await setup();
  await navigation();
  await transfers();
  await removal();
  await versions();
  await repositoryLock();
} finally {
  if (tokenId) await request('DELETE', '/api/v1/tokens/' + tokenId, 204, admin);
  for (const name of pendingUsers) await request('DELETE', users + '/' + name, 204, admin);
  if (virtualRepo) await request('DELETE', repos + '/' + virtual + '?revision=' + virtualRepo.revision, 204, admin);
  await request('POST', '/api/v1/auth/logout', 204, admin, {});
}
console.log('Depot-Artefakte: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
