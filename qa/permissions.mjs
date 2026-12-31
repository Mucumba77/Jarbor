// Node 24, ausschließlich für eine isolierte, lokal eingerichtete Depot-Testinstanz.
// Die eigenen POMs und ihre beiden lokalen Repositories bleiben als Prüfdaten erhalten.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD müssen gesetzt sein.');
const run = 'qa-acl-' + randomUUID().slice(0, 8);
const users = '/api/v1/users', repos = '/api/v1/repositories', overview = '/api/v1/overview';
const alpha = run + '-alpha', beta = run + '-beta', virtual = run + '-virtual';
const prefix = 'com/firma/qa/' + run;
const allowed = prefix + '/core';
const peer = allowed + 'x';
const artifact = (folder, version = '1.0') => folder + '/' + run + '/' + version + '/' + run + '-' + version + '.pom';
const pom = (folder, source, version = '1.0') => '<project><modelVersion>4.0.0</modelVersion><groupId>'
  + folder.replaceAll('/', '.') + '</groupId><artifactId>' + run + '</artifactId><version>'
  + version + '</version><name>' + source + '</name></project>';
const metadata = allowed + '/' + run + '/maven-metadata.xml';
const versions = v => '<metadata><groupId>' + allowed.replaceAll('/', '.') + '</groupId><artifactId>'
  + run + '</artifactId><versioning><versions><version>' + v + '</version></versions></versioning></metadata>';
const sha = body => createHash('sha256').update(body).digest('hex');
const path = (repo, file) => '/artifactory/' + repo + '/' + file;
const storage = (repo, file) => '/artifactory/api/storage/' + repo + '/' + file;
const basic = ({ username, password }) => ({ Authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64') });
const user = role => ({ username: run + '-' + role, role, password: randomUUID() });
const pendingUsers = new Set();
const secrets = new Set([password]);
let checks = 0;

async function request(method, url, status, auth, body, extra) {
  const json = body != null && typeof body === 'object';
  const endpoint = new URL(url, server);
  assert(endpoint.origin === server.origin);
  const response = await fetch(endpoint, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {
      ...auth, ...extra, ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(!auth?.Authorization && !['GET', 'HEAD'].includes(method)
        ? { Origin: server.origin, 'X-Depot-UI': '1' } : {})
    },
    body: json ? JSON.stringify(body) : body
  });
  const text = await response.text();
  assert(![...secrets].some(s => text.includes(s)), 'Vertrauliche Daten in einer HTTP-Antwort.');
  assert.equal(response.status, status, method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + status);
  checks++;
  return { headers: response.headers, text };
}
async function api(method, url, status, auth, body) {
  const { text } = await request(method, url, status, auth, body);
  if (!text || status >= 400) return;
  try { return JSON.parse(text); }
  catch { throw new Error('Ungültige JSON-Antwort für ' + method + ' ' + url); }
}
const read = (url, auth) => api('GET', url, 200, auth);
const get = (repo, file, status, auth) => request('GET', path(repo, file), status, auth);
const put = (repo, file, status, auth, body, headers) => request('PUT', path(repo, file), status, auth, body, headers);
async function login(account) {
  const { headers } = await request('POST', '/api/v1/auth/login', 204, {}, {
    username: account.username, password: account.password
  });
  const cookie = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
  assert(cookie, 'Sitzungscookie fehlt');
  return { Cookie: cookie.split(';')[0] };
}
const initial = await read('/api/v1/auth/status');
assert(initial.local && !initial.setup && !initial.authenticated);
const admin = await login({ username, password });
assert.equal((await read(overview, admin)).role, 'admin');
async function createUser(account) {
  secrets.add(account.password);
  await request('POST', users, 201, admin, account);
  pendingUsers.add(account.username);
  return login(account);
}
async function removeUser(account) {
  assert(pendingUsers.has(account.username));
  await request('DELETE', users + '/' + account.username, 204, admin);
  pendingUsers.delete(account.username);
}

async function fixtures() {
  for (const key of [alpha, beta]) {
    await api('POST', repos, 201, admin, { key, type:'local', policy:'mixed' });
    await put(key, artifact(allowed), 201, admin, pom(allowed, key));
    await put(key, metadata, 201, admin, versions(key === alpha ? '1.0' : '2.0'));
  }
  await put(alpha, artifact(peer), 201, admin, pom(peer, alpha));
  return api('POST', repos, 201, admin, { key:virtual, type:'virtual', members:[beta, alpha] });
}

const groups = '/api/v1/groups', perms = '/api/v1/permissions', tokens = '/api/v1/tokens';
const account = user('scoped');
const team = { name:run + '-team', description:'Paketentwicklung', members:[account.username] };
const rule = (repo, level, grantPrefix = allowed, group = false) => ({
  subjectType:group ? 'group' : 'user', subject:group ? team.name : account.username,
  repo, level, prefix:grantPrefix
});
const pendingTokens = new Set();
let hasGroup = false, groupRepo;
async function grant(config) {
  const saved = await api('POST', perms, 201, admin, config);
  assert(saved.id && typeof saved.id === 'string');
  for (const [k,v] of Object.entries(config)) assert.equal(saved[k], v);
  return saved;
}
const ours = async () => (await read(perms, admin)).filter(p => [team.name, account.username].includes(p.subject));
const revoke = async permission => request('DELETE', perms + '/' + encodeURIComponent(permission.id), 204, admin);
const members = async () => (await read(groups, admin)).find(g => g.name === team.name);
const updateGroup = (g, changes, status = 200) =>
  api('PUT', groups + '/' + team.name, status, admin, { ...g, ...changes });
async function deleteGroup(g) {
  await request('DELETE', groups + '/' + team.name + '?revision=' + g.revision, 204, admin);
  hasGroup = false;
}
const inspect = (repo, file) =>
  api('POST', perms + '/check', 200, admin, { username:account.username, repo, path:file });
async function rights(repo, file, read, deploy = false, overwrite = false) {
  const actual = await inspect(repo, file);
  assert.deepEqual([actual.read, actual.deploy, actual.overwrite, actual.manage], [read, deploy, overwrite, false]);
  assert(Array.isArray(actual.reasons) && actual.reasons.every(x => typeof x === 'string'));
  if (read) assert(actual.reasons.length, 'Auskunft ohne wirksame Regel');
  return actual;
}
async function issue(role, limit = allowed) {
  const data = await api('POST', tokens, 201, admin, {
    name:run + '-' + role, role, owner:account.username, repo:alpha, prefix:limit, days:1
  });
  pendingTokens.add(data.id);
  assert(data.token && data.id);
  secrets.add(data.token);
  assert((await read(tokens, admin)).some(t => t.id === data.id && t.owner === account.username));
  return { id:data.id, bearer:{ Authorization:'Bearer ' + data.token }, basic:basic({ username:'depot', password:data.token }) };
}
async function revoked(token) {
  await request('GET', overview, 401, token.bearer);
  await request('GET', overview, 401, token.basic);
  assert(!(await read(tokens, admin)).some(t => t.id === token.id));
  pendingTokens.delete(token.id);
}
const changeRole = (role, previousRole, status = 204) =>
  request('PUT', users + '/' + account.username, status, admin, { role, previousRole });
const search = (auth, q = run) => read('/api/v1/artifacts?q=' + q, auth);
const jfSearch = (auth, query) => read('/artifactory/api/search/' + query, auth);

async function baseline(session) {
  for (const url of [users, groups, perms, tokens]) await request('GET', url, 403, session);
  await request('POST', groups, 403, session, team);
  await request('POST', perms, 403, session, rule(alpha, 'read'));
  await request('POST', perms + '/check', 403, session, { username:account.username, repo:alpha, path:artifact(allowed) });
  await request('PUT', users + '/' + account.username, 403, session, { role:'read', previousRole:'scoped' });
  const info = await read(overview, session);
  assert.equal(info.role, 'scoped');
  assert.deepEqual(info.writable, []);
  assert(!info.repositories.length && !info.events.length);
  assert.equal((await search(session)).total, 0);
  assert.deepEqual(await read('/artifactory/api/repositories', session), []);
  await rights(alpha, artifact(allowed), false);
  await get(alpha, artifact(allowed), 404, session);
  await put(alpha, artifact(allowed), 403, session, pom(allowed, alpha));
  await request('POST', groups, 400, admin, { ...team, description:'a'.repeat(241) });
  await request('POST', perms, 400, admin, rule(virtual, 'deploy'));
  await request('POST', perms, 400, admin, rule(alpha, 'read', 'a'.repeat(1501)));
  console.log('Individuelles Konto ohne Freigaben und geschützte Verwaltung geprüft.');
}

async function visibility(session) {
  const file = artifact(allowed), blocked = artifact(peer);
  const direct = await grant(rule(alpha, 'read'));
  await request('POST', perms, 409, admin, rule(alpha, 'deploy'));
  await rights(alpha, file, true);
  await rights(alpha, blocked, false);
  assert.equal((await get(alpha, file, 200, basic(account))).text, pom(allowed, alpha));
  await get(virtual, file, 404, session);
  await put(alpha, file, 403, session, pom(allowed, alpha));
  const via = await grant(rule(virtual, 'read', ''));
  const result = await rights(virtual, file, true);
  assert.deepEqual(result.sources, [alpha]);
  const hit = await get(virtual, file, 200, session);
  assert.equal(hit.headers.get('x-depot-source'), alpha);
  assert.equal(hit.text, pom(allowed, alpha));
  assert.equal((await get(virtual, metadata, 200, session)).text, versions('1.0'));
  assert.equal((await get(virtual, metadata + '.sha256', 200, session)).text.trim(), sha(versions('1.0')));
  const info = await read(overview, session);
  assert(!info.repositories.some(repo => repo.key === beta));
  assert.equal(info.repositories.find(repo => repo.key === alpha).count, 2);
  assert.deepEqual(info.repositories.find(repo => repo.key === virtual).members, [alpha]);
  assert(!info.events.some(e => e.repo === beta || e.path === blocked));
  const listed = await request('GET', '/artifactory/api/repositories?limit=1&offset=0', 200, session);
  assert.equal(listed.headers.get('x-total-count'), '2');
  const items = await search(session);
  assert.equal(items.total, 2);
  assert(items.items.every(item => item.repo === alpha && item.path.startsWith(allowed + '/')));
  const page = await read('/api/v1/artifacts?repo=' + virtual + '&limit=1&offset=1', session);
  assert.equal(page.total, 2);
  assert.deepEqual(page.items, items.items.slice(1,2));
  assert.equal((await jfSearch(session, 'artifact?name=' + run)).results.length, 1);
  assert.equal((await jfSearch(session, 'checksum?sha256=' + sha(pom(peer, alpha)))).results.length, 0);
  for (const [repo, name] of [[alpha,blocked], [beta,file], [virtual,blocked]]) {
    await get(repo, name, 404, session);
    await get(repo, name + '.sha256', 404, session);
    await request('HEAD', path(repo, name), 404, session);
    await request('GET', storage(repo, name), 404, session);
  }
  const folder = await read(storage(alpha, prefix), session);
  assert.deepEqual(folder.children.map(child => child.uri), ['/core']);
  await revoke(direct);
  await get(virtual, file, 404, session);
  await get(virtual, metadata, 404, session);
  await revoke(via);
  console.log('Direkte und virtuelle Lesewege, Metadaten, Speicheransicht, Übersicht und Suche geprüft.');
}

// Ein regulärer Maven-Upload ist noch nicht abgeschlossen, wenn die Gruppe geändert wird.
async function withdrawDuringUpload(session, group) {
  const file = artifact(allowed, '2.1');
  const bytes = Buffer.from(pom(allowed, alpha, '2.1'));
  const transport = server.protocol === 'https:' ? https : http;
  let updated;
  const status = await new Promise((resolve, reject) => {
    const req = transport.request(new URL(path(alpha, file), server), {
      method:'PUT', signal:AbortSignal.timeout(15000), headers:{
        ...session, 'X-Depot-UI':'1', Origin:server.origin,
        'Content-Length':bytes.length, Expect:'100-continue'
      }
    }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.once('continue', () => {
      req.write(bytes.subarray(0, 40), () => {
        updateGroup(group, { members:[] }).then(changed => {
          updated = changed;
          req.end(bytes.subarray(40));
        }, error => req.destroy(error));
      });
    });
    req.flushHeaders();
  });
  assert(updated, 'Upload wurde nicht begonnen');
  assert.equal(status, 403, 'Widerruf während eines Uploads wurde ignoriert');
  checks++;
  await get(alpha, file, 404, admin);
  return updated;
}

async function inheritance(session) {
  const initial = await api('POST', groups, 201, admin, team);
  hasGroup = true;
  assert(initial.revision > 0);
  assert.deepEqual(initial.members, team.members);
  await request('PUT', groups + '/' + team.name, 400, admin, team);
  await request('POST', groups, 409, admin, team);
  const fromTeam = await grant(rule(alpha, 'deploy', allowed, true));
  const personal = await grant(rule(alpha, 'read', peer));
  assert.deepEqual((await read(overview, session)).writable, [alpha]);
  await rights(alpha, artifact(allowed), true, true);
  await rights(alpha, artifact(peer), true);
  const limited = await issue('deploy', allowed + '/' + run + '/3.0');
  const reader = await issue('read');
  await get(alpha, artifact(allowed), 200, reader.bearer);
  await get(beta, artifact(allowed), 404, reader.basic);
  await put(alpha, artifact(allowed, '3.0'), 403, reader.bearer, pom(allowed, alpha, '3.0'));
  await put(alpha, artifact(allowed, '4.0'), 403, limited.basic, pom(allowed, alpha, '4.0'));
  await put(alpha, artifact(allowed, '3.0'), 201, limited.bearer, pom(allowed, alpha, '3.0'));
  await put(alpha, artifact(peer), 403, session, pom(peer, alpha));
  const changed = await withdrawDuringUpload(session, initial);
  assert(changed.revision > initial.revision);
  await updateGroup(initial, { description:'Veraltet' }, 409);
  await request('DELETE', groups + '/' + team.name + '?revision=' + initial.revision, 409, admin);
  await get(alpha, artifact(allowed), 404, session);
  await get(alpha, artifact(allowed), 404, reader.basic);
  await put(alpha, artifact(allowed, '3.0'), 403, limited.bearer, pom(allowed, alpha, '3.0'));
  await get(alpha, artifact(peer), 200, session);
  assert.deepEqual((await read(overview, session)).writable, []);
  await updateGroup(changed, { members:team.members });
  await get(alpha, artifact(allowed), 200, reader.basic);
  await revoke(personal);
  await get(alpha, artifact(peer), 404, session);
  await put(alpha, artifact(allowed, '4.0'), 404, session, '', {
    'X-Checksum-Deploy':'true', 'X-Checksum-Sha256':sha(pom(peer, alpha))
  });
  await get(alpha, artifact(allowed, '4.0'), 404, admin);
  await put(alpha, metadata, 201, session, versions('3.0'));
  const snap = artifact(allowed, '1.1-SNAPSHOT');
  const current = pom(allowed, alpha, '1.1-SNAPSHOT'), next = current + '\n';
  await put(alpha, snap, 201, session, current);
  await put(alpha, snap, 403, session, next);
  assert.equal((await get(alpha, snap, 200, admin)).text, current);
  const replacement = await grant(rule(alpha, 'overwrite'));
  await rights(alpha, snap, true, true, true);
  await put(alpha, snap, 201, session, next);
  await put(alpha, artifact(allowed), 409, session, pom(allowed, alpha) + '\n');
  await revoke(replacement);
  await put(alpha, snap, 403, session, current);
  assert.equal((await get(alpha, snap, 200, admin)).text, next);
  await deleteGroup(await members());
  assert(!(await ours()).some(p => p.id === fromTeam.id));
  await get(alpha, snap, 404, session);
  console.log('Vererbung, Sitzungs- und Tokenrechte, Prüfsummen-Deploy, Snapshot-Ersatz und Release-Schutz geprüft.');
  return [limited, reader];
}

async function lifecycle(session, issued) {
  const recreated = await api('POST', groups, 201, admin, team);
  hasGroup = true;
  await get(alpha, artifact(allowed), 404, session);
  await grant(rule(alpha, 'deploy', allowed, true));
  const individual = await grant(rule(beta, 'read'));
  await changeRole('read', 'deploy', 409);
  await changeRole('read', 'scoped');
  await request('GET', overview, 401, session);
  for (const token of issued) await revoked(token);
  assert(!(await ours()).some(p => p.id === individual.id));
  assert.deepEqual((await members()).members, team.members);
  await get(beta, artifact(allowed), 200, basic(account));
  await put(alpha, artifact(allowed, '5.0'), 403, basic(account), pom(allowed, alpha, '5.0'));
  await request('POST', perms, 400, admin, rule(alpha, 'read'));
  await changeRole('scoped', 'read');
  await get(beta, artifact(allowed), 404, basic(account));
  await get(alpha, artifact(allowed), 200, basic(account));
  await rights(alpha, artifact(allowed, '5.0'), true, true);
  const finalSession = await login(account);
  const bound = await issue('read');
  await grant(rule(beta, 'read'));
  await removeUser(account);
  await request('GET', overview, 401, finalSession);
  await revoked(bound);
  const cleaned = await members();
  assert.deepEqual(cleaned.members, []);
  assert(cleaned.revision > recreated.revision);
  assert(!(await ours()).some(p => p.subjectType === 'user'));
  const sameName = await createUser({ ...account, password:randomUUID() });
  await get(alpha, artifact(allowed), 404, sameName);
  await get(beta, artifact(allowed), 404, sameName);
  await deleteGroup(cleaned);
  await removeUser(account);
  console.log('Rollenwechsel, Löschung und Wiederanlage ohne Übernahme alter Rechte geprüft.');
}

try {
  groupRepo = await fixtures();
  const session = await createUser(account);
  await baseline(session);
  await visibility(session);
  const issued = await inheritance(session);
  await lifecycle(session, issued);
} finally {
  for (const id of pendingTokens) {
    if ((await read(tokens, admin)).some(t => t.id === id)) await request('DELETE', tokens + '/' + id, 204, admin);
  }
  if (hasGroup) await deleteGroup(await members());
  if (pendingUsers.has(account.username)) await removeUser(account);
  if (groupRepo) await request('DELETE', repos + '/' + virtual + '?revision=' + groupRepo.revision, 204, admin);
  await request('POST', '/api/v1/auth/logout', 204, admin, {});
}
console.log('Depot-Berechtigungen: ' + checks + ' HTTP-Prüfungen bestanden. Prüfdaten: ' + run);
