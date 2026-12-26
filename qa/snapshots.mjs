// Node 24, nur gegen eine isolierte, lokal eingerichtete Depot-Testinstanz.
// Zwei lokale Quellen, eine virtuelle Gruppe und ihre Testdateien bleiben erhalten.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'

const server = new URL(process.env.DEPOT_URL ?? 'http://127.0.0.1:8181')
assert(['http:', 'https:'].includes(server.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(server.hostname) &&
    !server.username && !server.password && !server.hash && !server.search &&
    server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.')
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.')

const id = randomUUID().slice(0, 12)
const [a, b, group] = ['a', 'b', 'group'].map(key => 'qa-snap-' + key + '-' + id)
const artifact = 'probe-' + id
const coordinates = '<groupId>com.firma.qa</groupId><artifactId>' + artifact + '</artifactId>'
const base = '/com/firma/qa/' + artifact
const snapshot = base + '/1.0-SNAPSHOT'
const meta = '/maven-metadata.xml'
const artifactUrl = (repo, path) => '/artifactory/' + repo + path
const file = (version, suffix) => snapshot + '/' + artifact + '-' + version + suffix
const digest = (algo, bytes) => createHash(algo).update(bytes).digest('hex')
let cookie
let checks = 0

async function request(method, path, status, data) {
    const headers = {}
    if (cookie) headers.Cookie = cookie
    if (method === 'POST' || method === 'PUT') {
        headers['X-Depot-UI'] = '1'
        headers.Origin = server.origin
    }
    if (method === 'POST' && data) {
        headers['Content-Type'] = 'application/json'
        data = JSON.stringify(data)
    }
    if (method === 'PUT') {
        headers['Content-Type'] = 'application/octet-stream'
        headers['X-Checksum-Sha256'] = digest('sha256', data)
    }
    const response = await fetch(new URL(path, server), {
        method, headers, body: data, redirect: 'error', signal: AbortSignal.timeout(15000)
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(response.status, status, method + ' ' + path + ' → ' + response.status + ', erwartet ' + status)
    checks++
    return { bytes, headers: response.headers }
}

async function repository(definition) {
    const result = await request('POST', '/api/v1/repositories', 201, definition)
    const actual = JSON.parse(result.bytes.toString())
    assert.equal(actual.key, definition.key)
    if (definition.members) assert.deepEqual(actual.members, definition.members)
}

const put = (repo, path, data) => request('PUT', artifactUrl(repo, path), 201, data)

async function verify(repo, path, source, expected) {
    const url = artifactUrl(repo, path)
    const { bytes, headers } = await request('GET', url, 200)
    assert.equal(headers.get('X-Depot-Source'), source, url)
    if (expected !== undefined) assert.deepEqual(bytes, Buffer.from(expected), url)
    const head = await request('HEAD', url, 200)
    assert.equal(head.headers.get('X-Depot-Source'), source, url)
    assert.equal(head.headers.get('Content-Length'), String(bytes.length))
    for (const hash of ['sha1', 'sha256']) {
        const value = digest(hash, bytes)
        assert.equal(headers.get('X-Checksum-' + hash), value, url)
        assert.equal(head.headers.get('X-Checksum-' + hash), value, url)
        const sidecar = await request('GET', url + '.' + hash, 200)
        assert.equal(sidecar.headers.get('X-Depot-Source'), source, url)
        assert.equal(sidecar.bytes.toString().trim(), value, url + '.' + hash)
    }
    return bytes.toString()
}

// Ein gültiges leeres ZIP/JAR mit unterscheidbarem Archivkommentar.
function jar(label) {
    const comment = Buffer.from(label)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(comment.length, 20)
    return Buffer.concat([end, comment])
}

function publication(repo, build, sources) {
    const timestamp = '20260101.12000' + build
    const updated = timestamp.replace('.', '')
    const version = '1.0-' + timestamp + '-' + build
    const label = repo + '-' + version
    const parts = [
        ['.pom', '<project><modelVersion>4.0.0</modelVersion>' + coordinates +
            '<version>1.0-SNAPSHOT</version><name>' + label + '</name></project>'],
        ['.jar', jar(label)]
    ]
    if (sources) parts.push(['-sources.jar', jar(label + '-sources')])
    const entries = parts.map(([suffix]) =>
        '<snapshotVersion>' + (suffix === '-sources.jar' ? '<classifier>sources</classifier>' : '') +
        '<extension>' + suffix.split('.').at(-1) + '</extension><value>' + version +
        '</value><updated>' + updated + '</updated></snapshotVersion>').join('')
    const xml = '<metadata modelVersion="1.1.0">' + coordinates + '<version>1.0-SNAPSHOT</version>' +
        '<versioning><snapshot><timestamp>' + timestamp + '</timestamp><buildNumber>' + build +
        '</buildNumber></snapshot><lastUpdated>' + updated + '</lastUpdated><snapshotVersions>' +
        entries + '</snapshotVersions></versioning></metadata>'
    return { repo, version, parts, xml }
}

async function stage({ repo, version, parts }) {
    for (const [suffix, data] of parts) await put(repo, file(version, suffix), data)
}

async function resolved({ repo, version, parts }) {
    const xml = await verify(group, snapshot + meta, repo)
    const values = Array.from(xml.matchAll(/<value>([^<]+)<\/value>/g), m => m[1])
    assert.deepEqual(values, parts.map(() => version), 'Unerwartete Snapshot-Versionen')
    for (const [suffix, data] of parts) await verify(group, file(version, suffix), repo, data)
}

function versionList(version) {
    return '<metadata>' + coordinates + '<versioning><latest>' + version +
        '</latest><versions><version>' + version + '</version></versions>' +
        '<lastUpdated>20260101120002</lastUpdated></versioning></metadata>'
}

async function versions(repo, source, expected) {
    const xml = await verify(repo, base + meta, source)
    const values = Array.from(xml.matchAll(/<version>([^<]+)<\/version>/g), m => m[1])
    assert.deepEqual(values, expected, 'Die Versionsliste in ' + repo + ' ist unvollständig oder falsch sortiert.')
    assert.equal(xml.match(/<latest>([^<]+)<\/latest>/)?.[1], expected.at(-1))
}

const login = await request('POST', '/api/v1/auth/login', 204, { username, password })
cookie = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(cookie, 'Sitzungscookie fehlt.')
try {
    for (const key of [a, b]) await repository({ key, type: 'local', policy: 'snapshot' })
    await repository({ key: group, type: 'virtual', members: [a, b] })

    const first = publication(a, 1, false)
    const other = publication(b, 1, true)
    await stage(other)
    await put(b, snapshot + meta, other.xml)
    await stage(first)
    // A hat gleichnamige Dateien, aber noch keine eigenen Versionsmetadaten.
    await resolved(other)

    await put(a, snapshot + meta, first.xml)
    await resolved(first)
    const missing = file(first.version, '-sources.jar')
    await verify(b, missing, b, other.parts.at(-1)[1])
    for (const suffix of ['', '.sha1', '.sha256']) {
        const path = artifactUrl(group, missing + suffix)
        await request('GET', path, 404)
        await request('HEAD', path, 404)
    }
    console.log('Quellenauswahl und fehlender sources-Klassifikator geprüft.')

    const next = publication(a, 2, true)
    await stage(next)
    await put(a, snapshot + meta, next.xml)
    // Ein später eintreffender älterer Stand darf die neue Version nicht verdrängen.
    await request('PUT', artifactUrl(a, snapshot + meta), 409, first.xml)
    await resolved(next)
    console.log('Neue Snapshot-Version mit POM, JAR, Quellen und Prüfsummen geprüft.')

    const parallel = ['1.9-SNAPSHOT', '1.10-SNAPSHOT']
    await Promise.all(parallel.map(version => put(a, base + meta, versionList(version))))
    // Maven reicht die Prüfsummen seiner eigenen XML-Datei nach. Inzwischen
    // enthält der gespeicherte Stand bereits beide Veröffentlichungen.
    for (const version of parallel) {
        for (const hash of ['sha1', 'md5']) {
            await put(a, base + meta + '.' + hash, digest(hash, versionList(version)))
        }
    }
    await request('PUT', artifactUrl(a, base + meta + '.sha1'), 409, digest('sha1', 'unbekannt'))
    await versions(a, a, parallel)
    await put(b, base + meta, versionList('1.0-SNAPSHOT'))
    await versions(group, 'merged', ['1.0-SNAPSHOT', ...parallel])
    console.log('Parallele Versionslisten lokal und virtuell mit Prüfsummen geprüft.')
} finally {
    await request('POST', '/api/v1/auth/logout', 204)
}
console.log('Depot-Snapshots: ' + checks + ' HTTP-Prüfungen bestanden. Test-ID ' + id)
