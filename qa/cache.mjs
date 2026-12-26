// Node 24, nur gegen eine isolierte lokale Depot-Instanz ausführen.
// Pro Durchlauf entsteht ein eigenes Remote-Repository. Es bleibt offline.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD müssen gesetzt sein.');
const admin = 'Basic ' + Buffer.from(username + ':' + password).toString('base64');

const central = 'https://repo.maven.apache.org/maven2/';
const remote = 'qa-cache-' + randomUUID().slice(0, 12);
const fixed = 'org/apiguardian/apiguardian-api/1.1.2/apiguardian-api-1.1.2.jar';
const sha256 = 'b509448ac506d607319f182537f0b35d71007582ec741832a1f111e5b5b70b38';
const internal = `com/firma/qa/${remote}/1.0/${remote}-1.0.jar`;
const repos = '/api/v1/repositories';
const overview = '/api/v1/overview';

async function request(path, status = 200, method = 'GET', body, authorization = admin) {
  const res = await fetch(new URL(path, server), {
    method, redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: authorization, ...(body && { 'Content-Type': 'application/json' }) },
    body: JSON.stringify(body)
  });
  assert.equal(res.status, status, `${method} ${path}: HTTP ${res.status}, erwartet ${status}`);
  return res;
}

async function files(repo, q) {
  const url = '/api/v1/artifacts?' + new URLSearchParams({ repo, q });
  return (await (await request(url)).json()).items.filter(item => item.path === q);
}

async function download(repo, source, authorization) {
  const res = await request(`/artifactory/${repo}/${fixed}`, 200, 'GET', undefined, authorization);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(bytes.length, 6806);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256);
  assert.equal(res.headers.get('x-checksum-sha256'), sha256);
  assert.equal(res.headers.get('x-depot-source'), source);
}

async function burst(repo, source) {
  // Für parallele Downloads wie in einem Build ein Lesetoken nutzen.
  const {token, id} = await (await request('/api/v1/tokens', 201, 'POST', {
    name: remote + '-' + repo, role: 'read', days: 1, repo: '', prefix: ''
  })).json();
  try {
    const checks = await Promise.allSettled(Array.from({ length: 50 }, () => download(repo, source, 'Bearer ' + token)));
    const failed = checks.filter(check => check.status === 'rejected');
    if (failed.length) throw new Error(`${repo}: ${failed.length}/50 Abrufe fehlgeschlagen`, { cause: failed[0].reason });
  } finally {
    await request('/api/v1/tokens/' + encodeURIComponent(id), 204, 'DELETE');
  }
}

async function onlyOne(repo) {
  const rows = await files(repo, fixed);
  assert.equal(rows.length, 1, repo + ' muss genau einen Cache-Eintrag enthalten');
  assert.equal(rows[0].sha256, sha256);
}

const initial = await (await request(overview)).json();
assert(initial.privateGroups.includes('com.firma'), 'Testgruppe ist nicht privat konfiguriert');
const byKey = key => initial.repositories.find(repo => repo.key === key);
const group = byKey('maven-public');
assert.equal(group?.type, 'virtual');
assert(group.members.includes('central-proxy'));
assert(group.members.every(key => key === 'central-proxy' || byKey(key)?.type === 'local'));
assert.equal(byKey('central-proxy').url, central);
assert.equal(byKey('central-proxy').offline, false);

const cold = (await files('central-proxy', fixed)).length === 0;
await burst('maven-public', 'central-proxy');
await onlyOne('central-proxy');
console.log(`maven-public: 50/50 identische Antworten, Cache vorher ${cold ? 'leer' : 'gefüllt'}.`);

// Bei Wiederholungen sichert die eigene Quelle erneut einen kalten Cache.
const created = await (await request(repos, 201, 'POST', { key: remote, type: 'remote', url: central })).json();
try {
  assert.equal(created.key, remote);
  assert.equal(created.url, central);
  assert.equal((await files(remote, fixed)).length, 0);
  if (cold) await download(remote, remote);
  else await burst(remote, remote);
  await onlyOne(remote);
  const { events } = await (await request(overview)).json();
  const cached = events.filter(e => e.repo === remote && e.action === 'CACHE' && e.path === fixed);
  assert.equal(cached.length, 1, 'Genau ein CACHE-Ereignis für die isolierte Quelle erwartet');
  for (const repo of ['maven-public', remote]) {
    await (await request(`/artifactory/${repo}/${internal}`, 404)).arrayBuffer();
    assert.equal((await files(repo, internal)).length, 0);
  }
} finally {
  const offline = await (await request(repos + '/' + remote, 200, 'PATCH', { offline: true })).json();
  assert.equal(offline.offline, true);
}
await download(remote, remote);
await (await request(`/artifactory/${remote}/${fixed.replace(/\.jar$/, '.pom')}`, 404)).arrayBuffer();
await onlyOne(remote);
console.log(`${remote}: Offline-Treffer und -Fehlversuch geprüft. Private Pfade ohne Cache-Eintrag.`);
// Der Blackbox-Test zählt Cache-Einträge und Ereignisse, keine HTTP-Anfragen am Ursprung.
