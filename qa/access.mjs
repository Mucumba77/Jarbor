// Node 24, nur gegen eine isolierte lokale Depot-Instanz ausführen.
// Testdateien bleiben unter com/firma/qa. Alle erzeugten Tokens werden widerrufen.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD müssen gesetzt sein.');
const basic = (user, secret) => 'Basic ' + Buffer.from(user + ':' + secret).toString('base64');
const admin = basic(username, password);

const run = randomUUID().slice(0, 12);
const overview = '/api/v1/overview';
const tokens = '/api/v1/tokens';
const release = 'libs-release-local';
const snapshots = 'libs-snapshot-local';
const group = 'com/firma/qa';
const artifact = 'access-' + run;
const path = version => `${group}/${artifact}/${version}/${artifact}-${version}.pom`;
const local = (repo, file) => `/artifactory/${repo}/${file}`;
const releaseUrl = local(release, path('1.0'));
const snapshotUrl = local(snapshots, path('1.1-SNAPSHOT'));
const pom = version => `<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId><artifactId>${artifact}</artifactId><version>${version}</version></project>`;
const bytes = pom('1.0');
const sha = (algorithm, body) => createHash(algorithm).update(body).digest('hex');
const pending = new Set();
let checks = 0;

async function request(method, url, expected, auth, body, headers = {}) {
  const response = await fetch(new URL(url, server), {
    method, body, headers: { ...headers, ...(auth ? { Authorization: auth } : {}) },
    redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  const result = await response.text();
  assert.equal(response.status, expected, `${method} ${url}: HTTP ${response.status}, erwartet ${expected}`);
  checks++;
  return { headers: response.headers, result };
}

async function issue(role, repo = '', prefix = '') {
  const spec = { name: 'qa-' + role + '-' + run, role, days: 1, repo, prefix };
  const res = await request('POST', tokens, 201, admin, JSON.stringify(spec),
    { 'Content-Type': 'application/json' });
  const { id, token } = JSON.parse(res.result);
  assert(typeof id === 'string' && id, 'Token-ID fehlt');
  pending.add(id);
  assert(typeof token === 'string' && token && token !== password, 'Diensttoken fehlt');
  return { id, token: 'Bearer ' + token, basic: basic('depot', token) };
}

async function revoke(id) {
  await request('DELETE', tokens + '/' + encodeURIComponent(id), 204, admin);
  pending.delete(id);
}

try {
  await request('GET', overview, 401);
  const { result } = await request('GET', overview, 200, admin);
  assert.equal(JSON.parse(result).role, 'admin');
  const users = '/api/v1/users';
  const accounts = JSON.parse((await request('GET', users, 200, admin)).result);
  assert(accounts.length && accounts.every(account => Object.keys(account).sort().join(',') === 'role,username'),
    'Die Benutzerliste darf nur Rollen und Benutzernamen enthalten.');
  const anonymous = await request('GET', releaseUrl, 401);
  assert.match(anonymous.headers.get('www-authenticate') ?? '', /^Basic\b/i);
  const reader = await issue('read');
  const writer = await issue('deploy', release, 'com/firma');
  await request('GET', overview, 200, reader.basic);
  await request('GET', tokens, 403, reader.token);
  await request('GET', tokens, 403, writer.token);
  await request('GET', users, 403, reader.basic);
  await request('GET', users, 403, writer.token);

  await request('PUT', releaseUrl, 403, reader.token, bytes);
  await request('PUT', snapshotUrl, 403, writer.token, pom('1.1-SNAPSHOT'));
  const sibling = releaseUrl.replace('/com/firma/', '/com/firmabc/');
  await request('PUT', sibling, 403, writer.token, bytes.replace('com.firma.qa', 'com.firmabc.qa'));
  for (const url of [releaseUrl, snapshotUrl, sibling]) {
    await request('GET', url, 404, admin);
  }
  await request('PUT', local(snapshots, path('1.0')), 409, admin, bytes);
  await request('PUT', local(release, path('1.1-SNAPSHOT')), 409, writer.token, pom('1.1-SNAPSHOT'));

  for (const algorithm of ['sha256', 'sha1']) {
    await request('PUT', releaseUrl, 409, writer.token, bytes,
      { ['X-Checksum-' + algorithm]: sha(algorithm, 'anderer Inhalt') });
    await request('GET', releaseUrl, 404, admin);
  }
  const hash = sha('sha256', bytes);
  await request('PUT', releaseUrl, 201, writer.basic, bytes,
    { 'X-Checksum-Sha256': hash, 'X-Checksum-Sha1': sha('sha1', bytes) });
  const changed = bytes + '\n';
  await request('PUT', releaseUrl, 409, writer.token, changed,
    { 'X-Checksum-Sha256': sha('sha256', changed) });
  assert.equal((await request('GET', releaseUrl, 200, reader.token)).result, bytes);
  await request('PUT', releaseUrl + '.sha256', 403, reader.token, hash);
  await request('PUT', releaseUrl + '.sha256', 409, writer.token, sha('sha256', changed));
  await request('PUT', releaseUrl + '.sha256', 201, writer.token, hash);
  assert.equal((await request('GET', releaseUrl + '.sha256', 200, reader.token)).result.trim(), hash);
  const head = await request('HEAD', releaseUrl, 200, reader.token);
  assert.equal(head.result, '');
  assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(bytes)));
  assert.equal(head.headers.get('x-checksum-sha256'), hash);
  await request('GET', local(snapshots, path('1.0')), 404, reader.token);

  const snapshot = pom('1.1-SNAPSHOT');
  await request('PUT', snapshotUrl, 201, admin, snapshot);
  assert.equal((await request('GET', snapshotUrl, 200, reader.token)).result, snapshot);
  await request('HEAD', snapshotUrl, 200, reader.token);
  await request('GET', local(release, path('1.1-SNAPSHOT')), 404, reader.token);

  await revoke(writer.id);
  const next = local(release, path('1.2'));
  await request('PUT', next, 401, writer.token, pom('1.2'));
  await request('GET', next, 404, reader.token);
  await revoke(reader.id);
  await request('GET', releaseUrl, 401, reader.basic);
  await request('HEAD', snapshotUrl, 401, reader.token);
  console.log(`Depot-Zugriff: ${checks} HTTP-Prüfungen bestanden. Testartefakt: ${artifact}`);
} finally {
  const cleanup = await Promise.allSettled([...pending].map(revoke));
  assert(cleanup.every(item => item.status === 'fulfilled'), 'Testtokens konnten nicht alle widerrufen werden.');
}
