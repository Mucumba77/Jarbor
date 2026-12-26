// Node 24. Nur auf isolierten Testinstanzen. Eigene Artefakte bleiben erhalten.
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
const run = 'qa-repos-' + randomUUID().slice(0, 8);
const repos = '/api/v1/repositories';
const central = 'https://repo.maven.apache.org/maven2/';
const fixed = 'org/apiguardian/apiguardian-api/1.1.2/apiguardian-api-1.1.2.jar';
const hash = 'b509448ac506d607319f182537f0b35d71007582ec741832a1f111e5b5b70b38';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const first = run + '-a', second = run + '-b', group = run + '-group', remote = run + '-central';
const base = 'com/firma/qa/' + run;
const release = base + '/1.0/' + run + '-1.0.pom';
const snapshot = base + '/2.0-SNAPSHOT';
const stamp = '2.0-20260101.120000-1';
const jar = snapshot + '/' + run + '-' + stamp + '.jar';
const sources = jar.replace(/\.jar$/, '-sources.jar');
const metadata = snapshot + '/maven-metadata.xml';
const snapshotXml = `<metadata modelVersion="1.1.0">
  <groupId>com.firma.qa</groupId><artifactId>${run}</artifactId><version>2.0-SNAPSHOT</version>
  <versioning>
    <snapshot><timestamp>20260101.120000</timestamp><buildNumber>1</buildNumber></snapshot>
    <lastUpdated>20260101120000</lastUpdated>
    <snapshotVersions>
      <snapshotVersion><extension>jar</extension><value>${stamp}</value><updated>20260101120000</updated></snapshotVersion>
      <snapshotVersion><classifier>sources</classifier><extension>jar</extension><value>${stamp}</value><updated>20260101120000</updated></snapshotVersion>
    </snapshotVersions>
  </versioning>
</metadata>`;
const pom = repo => `<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId><artifactId>${run}</artifactId><version>1.0</version><name>${repo}</name></project>`;
const versions = version => `<metadata><groupId>com.firma.qa</groupId><artifactId>${run}</artifactId><versioning><versions><version>${version}</version></versions></versioning></metadata>`;
const fixtureSecret = randomUUID() + randomUUID();
const forbidden = [password, admin, fixtureSecret, Buffer.from('qa-user:' + fixtureSecret).toString('base64')];
let checks = 0;

async function request(method, url, expected, body, auth = admin) {
  const json = body != null && typeof body === 'object' && !Buffer.isBuffer(body);
  const response = await fetch(new URL(url, server), {
    method, redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: auth, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(body) : body
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const text = bytes.toString();
  const headers = response.headers;
  assert(!forbidden.some(s => text.includes(s) || [...headers.values()].some(h => h.includes(s))),
    'Die Antwort enthielt vertrauliche Daten.');
  assert.equal(response.status, expected, `${method} ${url}: HTTP ${response.status}, erwartet ${expected}`);
  checks++;
  return { headers, bytes, text };
}
async function api(method, url, code, body, auth) {
  const response = await request(method, url, code, body, auth);
  if (!response.text) return;
  try { return JSON.parse(response.text); }
  catch { throw new Error('Ungültige JSON-Antwort: ' + method + ' ' + url); }
}
const overview = auth => api('GET', '/api/v1/overview', 200, undefined, auth);
const path = (key, file) => '/artifactory/' + key + '/' + file;
const put = (key, file, body, code = 201, auth) => request('PUT', path(key, file), code, body, auth);
const get = (key, file, code = 200, auth) => request('GET', path(key, file), code, undefined, auth);
const create = (repo, code = 201, auth) => api('POST', repos, code, repo, auth);

async function expectSource(repo, file, source, expected) {
  const response = await get(repo, file);
  assert.equal(response.headers.get('x-depot-source'), source);
  assert.equal(response.headers.get('x-checksum-sha256'), sha256(expected));
  assert(response.bytes.equals(Buffer.from(expected)), 'Falsche Bytes aus dem virtuellen Repository');
}
const update = (repo, changes, code = 200, auth) =>
  api('PUT', repos + '/' + repo.key, code, { ...repo, ...changes }, auth);
const patch = (repo, changes, code = 200, auth) =>
  api('PATCH', repos + '/' + repo.key, code, { revision: repo.revision, ...changes }, auth);
const drop = (repo, code = 204, auth) =>
  request('DELETE', repos + '/' + repo.key + '?revision=' + repo.revision, code, undefined, auth);
const test = (repository, file, code = 200, auth) =>
  api('POST', repos + '/test', code, { repository, path: file }, auth);
const read = async key => (await overview()).repositories.find(repo => repo.key === key);
const grants = new Set();
async function grant(repo, role = 'deploy') {
  const { id, token } = await api('POST', '/api/v1/tokens', 201,
    { name: run, role, repo, prefix: 'com/firma/qa', days: 1 });
  grants.add(id);
  forbidden.push(token);
  return { id, auth: 'Bearer ' + token };
}
async function revoke(id) {
  await request('DELETE', '/api/v1/tokens/' + encodeURIComponent(id), 204);
  grants.delete(id);
}

async function configuration() {
  const key = run + '-empty';
  const initial = await create({key, type:'local', policy:'release', description:'Leeres Ziel'});
  assert.equal(initial.revision, 1);
  assert.equal(initial.enabled, true);
  assert.equal(initial.description, 'Leeres Ziel');
  await update(initial, { key: key + '-neu' }, 400);
  await update(initial, { type: 'virtual', members:[first] }, 400);
  await update(initial, { description:'x'.repeat(241) }, 400);
  await update(initial, { includes:['com/firma'] }, 400);
  await update(initial, { excludes:Array.from({length:33}, (_,i) => 'com.firma.a' + i) }, 400);
  const changed = await update(initial, { description:'Test für Revisionen', policy:'mixed' });
  assert(changed.revision > initial.revision);
  assert.equal(changed.policy, 'mixed');
  await update(initial, { description:'Veraltet' }, 409);
  await patch(initial, { enabled:false }, 409);
  await drop(initial, 409);
  const saved = await read(key);
  assert.equal(saved.description, changed.description);
  assert.equal(saved.enabled, true);
  assert.equal(saved.revision, changed.revision);

  const writer = await grant(key);
  await drop(saved, 409);
  await drop(saved, 403, writer.auth);
  await patch(saved, { enabled:false }, 403, writer.auth);
  await update(saved, { description:'Nicht erlaubt' }, 403, writer.auth);
  await create({key:run + '-no', type:'local', policy:'release'}, 403, writer.auth);
  await revoke(writer.id);
  const temp = await create({key:run + '-temp', type:'virtual', members:[key]});
  await drop(saved, 409);
  await drop(temp);
  const reader = await grant(key, 'read');
  await drop(saved);
  await revoke(reader.id);
  assert(!(await read(key)), 'Gelöschtes Repository ist weiterhin sichtbar');
  const recreated = await create({key, type:'local', policy:'release'});
  assert(recreated.revision > saved.revision);
  await drop(saved, 409);
  await update(saved, { description:'Veraltete Bearbeitung' }, 409);
  await drop(recreated);
  console.log('Repository-Verwaltung: Revision, Validierung, Rollen und Löschschutz geprüft.');
}

async function virtualRepositories() {
  const a = await create({key:first, type:'local', policy:'mixed', includes:['com.firma'],
    excludes:['com.firma.qa.gesperrt']});
  const b = await create({key:second, type:'local', policy:'mixed'});
  const members = [first, second];
  let g = await create({key:group, type:'virtual', members});
  await update(g, { members:[] }, 400);
  await update(g, { members:[first, first] }, 400);
  await update(g, { members:[group] }, 400);
  const writer = await grant(first);
  await put(first, release, pom(first), 201, writer.auth);
  await put(first, release.replace('/qa/', '/qa/gesperrt/'), pom(first), 403, writer.auth);
  await put(first, release.replace('/firma/', '/firmabc/'), pom(first), 403);
  await put(second, release, pom(second));
  await revoke(writer.id);
  await expectSource(group, release, first, pom(first));

  const blocked = await update(a, { excludes:['com.firma.qa'] });
  await get(first, release, 404);
  await get(first, release + '.sha256', 404);
  await request('GET', '/artifactory/api/storage/' + first + '/' + release, 404);
  const search = key => api('GET', '/api/v1/artifacts?repo=' + key + '&q=' + run, 200);
  assert.equal((await search(first)).total, 0);
  assert.equal((await search(group)).total, 1);
  assert.equal((await api('GET', '/artifactory/api/search/artifact?repos=' + first + '&name=' + run, 200)).results.length, 0);
  await expectSource(group, release, second, pom(second));
  const enabled = await update(blocked, { excludes:[] });
  const disabled = await patch(enabled, { enabled:false });
  assert.equal(disabled.enabled, false);
  await get(first, release, 503);
  await put(first, release, pom(first), 503);
  await request('GET', '/api/v1/artifacts?repo=' + first, 503);
  await expectSource(group, release, second, pom(second));
  await patch(disabled, { enabled:true });
  await expectSource(group, release, first, pom(first));

  g = await update(g, { includes:['com.firma'], excludes:['com.firma.qa'] });
  await get(group, release, 404);
  assert.equal((await search(group)).total, 0);
  g = await update(g, { members:[second, first], excludes:[] });
  assert.deepEqual((await read(group)).members, [second, first]);
  await expectSource(group, release, second, pom(second));
  await get(group, release + '.sha256').then(r => assert.equal(r.text.trim(), sha256(pom(second))));

  const aggregate = base + '/maven-metadata.xml';
  await put(first, aggregate, versions('1.10'));
  await put(second, aggregate, versions('1.9'));
  const merged = await get(group, aggregate);
  assert.match(merged.text, /<version>1\.9<\/version>[\s\S]*<version>1\.10<\/version>/);
  assert.equal((await get(group, aggregate + '.sha256')).text.trim(), sha256(merged.bytes));

  // Das erste Mitglied mit Snapshot-Metadaten bestimmt die zusammengehörigen Dateien.
  await put(second, metadata, snapshotXml);
  await put(second, metadata, snapshotXml.replaceAll('20260101', '20251231'), 409);
  await put(second, jar, 'Binärinhalt B');
  await put(first, metadata, snapshotXml);
  await put(first, jar, 'Binärinhalt A');
  await put(first, sources, 'Quellen A');
  await expectSource(group, metadata, second, snapshotXml);
  await expectSource(group, jar, second, 'Binärinhalt B');
  const storage = '/artifactory/api/storage/' + group + '/';
  assert.equal((await api('GET', storage + aggregate, 200)).checksums.sha256, sha256(merged.bytes));
  assert.equal((await api('GET', storage + jar, 200)).repo, second);
  assert(!(await api('GET', storage + snapshot + '/', 200)).children.some(entry => entry.uri.endsWith('-sources.jar')));
  await request('GET', storage + sources, 404);
  await get(group, sources, 404);
  await get(group, sources + '.sha256', 404);
  await expectSource(first, sources, first, 'Quellen A');
  g = await update(g, { members:[first] });
  await expectSource(group, sources, first, 'Quellen A');
  await drop(b, 409); // Nicht mehr in der Gruppe, aber mit Artefakten belegt.
  await drop(g);
  console.log('Virtuelle Gruppen: Priorität, Filter, Abschaltung, Metadaten und Snapshot-Kohärenz geprüft.');
}

async function credentials() {
  // Die Quelle ist ausschließlich für Konfigurationsprüfungen bestimmt.
  // Sie wird nie aufgerufen und bleibt während des Tests offline.
  const key = run + '-auth';
  const config = { key, type:'remote', url:central, offline:true, auth:'basic', username:'qa-user' };
  await create(config, 400);
  const initial = await create({ ...config, secret:fixtureSecret });
  assert(initial.offline && initial.hasSecret);
  assert(!('credential' in initial) && !('secret' in initial), 'API liefert vertrauliche Felder zurück');
  assert.equal(initial.auth, 'basic');
  assert.equal(initial.username, 'qa-user');
  const writer = await grant(first);
  const publicView = await overview(writer.auth);
  const masked = publicView.repositories.find(repo => repo.key === key);
  assert(masked && !masked.username && !masked.hasSecret && !masked.credential && !masked.secret);
  assert(!publicView.proxies.length && !publicView.certificates.length && !publicView.allowedHosts.length);
  await api('GET', '/artifactory/api/repositories', 200, undefined, writer.auth);
  await revoke(writer.id);
  const unchanged = await update(initial, { secret:'', description:'Geheimnis bleibt erhalten' });
  assert(unchanged.hasSecret && (await read(key)).hasSecret);
  await update(unchanged, { username:'another-user', secret:'' }, 400);
  await update(unchanged, { auth:'bearer', username:'', secret:'' }, 400);
  await update(unchanged, { url:central + 'org/', secret:'' }, 400);
  const rotated = randomUUID();
  forbidden.push(rotated);
  const bearer = await update(unchanged, { auth:'bearer', username:'', secret:rotated });
  assert.equal(bearer.auth, 'bearer');
  assert(bearer.hasSecret);
  const cleared = await update(bearer, { auth:'none', secret:'' });
  assert.equal(cleared.hasSecret, false);
  assert.equal((await read(key)).hasSecret, false);
  await drop(cleared);
  console.log('Authentifizierung: Setzen, Beibehalten, Wechsel und Entfernen der Testgeheimnisse ohne Quellenabruf geprüft.');
}

async function caching() {
  const basic = { key:remote, type:'remote', url:central, auth:'none', offline:true };
  const restricted = await grant(first);
  await test(basic, fixed, 403, restricted.auth);
  await revoke(restricted.id);
  for (const [field, invalid] of [
    ['metadataSeconds',0], ['metadataSeconds',86401], ['snapshotSeconds',0], ['snapshotSeconds',86401],
    ['negativeSeconds',-1], ['negativeSeconds',3601],
    ['timeoutSeconds',0], ['timeoutSeconds',121], ['retries',-1], ['retries',4],
    ['proxy',run + '-unknown'], ['certificate',run + '-unknown']
  ]) await create({ ...basic, [field]: invalid }, 400);

  const probe = await test(basic, fixed);
  assert(probe.ok && probe.status === 200 && probe.elapsedMs >= 0);
  assert.equal(typeof probe.message, 'string');
  assert(!(await read(remote)), 'Verbindungstest hat eine Quelle angelegt');
  let repo = await create(basic);
  await test(repo, release, 400);
  await test({ ...repo, excludes:['org.apiguardian'] }, fixed, 400);
  for (const [name, value] of Object.entries({
    metadataSeconds:120, snapshotSeconds:120, negativeSeconds:30, timeoutSeconds:30, retries:1, staleOnError:false
  })) assert.equal(repo[name], value, name);
  await get(remote, fixed, 404);
  assert.equal((await read(remote)).count, 0);
  for (const snapshotSeconds of [1, 86400]) {
    repo = await update(repo, { snapshotSeconds });
    assert.equal(repo.snapshotSeconds, snapshotSeconds);
    assert.equal(repo.metadataSeconds, 120);
  }
  const options = { metadataSeconds:300, snapshotSeconds:90, negativeSeconds:0, timeoutSeconds:45, retries:0, staleOnError:true };
  repo = await update(repo, options);
  const stored = await read(remote);
  for (const [name, value] of Object.entries(options)) assert.equal(stored[name], value, name);
  const old = repo;
  repo = await api('PATCH', repos + '/' + repo.key, 200, { offline:false }); // Client 0.2
  await patch(old, { offline:true }, 409);
  assert.equal(repo.offline, false);
  assert.equal(repo.auth, 'none');
  assert.equal(repo.hasSecret, false);
  await get(remote, release, 404); // com.firma ist intern reserviert.
  const fetched = await get(remote, fixed);
  assert.equal(sha256(fetched.bytes), hash);
  assert.equal(fetched.headers.get('x-depot-source'), remote);
  assert.equal((await read(remote)).count, 1);
  await update(repo, { url:central + 'org/' }, 409);
  await update(repo, { auth:'basic', username:'qa-user', secret:fixtureSecret, offline:true }, 409);
  repo = await patch(repo, { offline:true });
  assert.equal(repo.offline, true);
  assert.equal(repo.auth, 'none');
  assert.equal(sha256((await get(remote, fixed)).bytes), hash);
  await get(remote, fixed.replace(/\.jar$/, '.pom'), 404);
  await drop(repo, 409);
  console.log('Maven Central: Verbindungstest, Parameter, Offline-Abruf und Schutz des belegten Caches geprüft.');
}

try {
  const initial = await overview();
  assert.equal(initial.role, 'admin');
  assert(initial.privateGroups.includes('com.firma'), 'com.firma muss als interne Gruppe konfiguriert sein');
  assert(Array.isArray(initial.proxies) && Array.isArray(initial.certificates));
  assert(initial.repositories.every(repo => !repo.key.startsWith(run)), 'Testschlüssel bereits belegt');
  await configuration();
  await virtualRepositories();
  await credentials();
  await caching();
  console.log(`Depot-Repositories: ${checks} HTTP-Prüfungen bestanden. Testdaten: ${run}`);
} finally {
  const cleanup = await Promise.allSettled([...grants].map(revoke));
  assert(cleanup.every(item => item.status === 'fulfilled'), 'Testtokens konnten nicht alle widerrufen werden.');
}
