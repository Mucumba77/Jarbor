// Node 24, nur gegen eine isolierte, lokal eingerichtete Depot-Testinstanz.
// Eigene lokale Repositories, virtuelle Gruppe und Testdaten bleiben erhalten.
// Die Tests verändern nur die in diesem Lauf angelegten Maven-Koordinaten.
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
const [source, target, backup, group] = ['source', 'target', 'backup', 'group'].map(key => 'qa-life-' + key + '-' + id)
const artifact = 'probe-' + id
const coordinates = '<groupId>com.firma.qa</groupId><artifactId>' + artifact + '</artifactId>'
const base = 'com/firma/qa/' + artifact
const meta = '/maven-metadata.xml'
const artifactUrl = (repo, path) => '/artifactory/' + repo + '/' + path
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
    for (const hash of ['sha1', 'sha256', 'md5']) {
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

function publication(number, snapshot = false) {
    const version = number + (snapshot ? '-SNAPSHOT' : '')
    const actual = snapshot ? number + '-20260101.120001-1' : version
    const dir = base + '/' + version
    const prefix = dir + '/' + artifact + '-' + actual
    const pom = '<project><modelVersion>4.0.0</modelVersion>' + coordinates +
        '<version>' + version + '</version></project>'
    const files = new Map([
        [prefix + '.pom', pom],
        [prefix + '.jar', jar(actual)],
        [prefix + '-sources.jar', jar(actual + '-sources')]
    ])
    if (snapshot) {
        const entries = ['.pom', '.jar', '-sources.jar'].map(suffix =>
            '<snapshotVersion>' + (suffix === '-sources.jar' ? '<classifier>sources</classifier>' : '') +
            '<extension>' + suffix.split('.').at(-1) + '</extension><value>' + actual +
            '</value><updated>20260101120001</updated></snapshotVersion>').join('')
        files.set(dir + meta, '<metadata modelVersion="1.1.0">' + coordinates + '<version>' + version +
            '</version><versioning><snapshot><timestamp>20260101.120001</timestamp><buildNumber>1</buildNumber>' +
            '</snapshot><lastUpdated>20260101120001</lastUpdated><snapshotVersions>' + entries +
            '</snapshotVersions></versioning></metadata>')
    }
    return { version, path: prefix + '.jar', files, snapshot, dir }
}

const releases = [publication('1.9'), publication('1.10')]
const snapshots = [publication('2.9', true), publication('2.10', true)]
const all = [...releases, ...snapshots]
const latestRelease = items => items.findLast(item => !item.snapshot)?.version

async function publish(items, additions = items) {
    for (const { files } of additions) {
        for (const [path, content] of files) await put(source, path, content)
    }
    const xml = '<metadata>' + coordinates + '<versioning><latest>' + items.at(-1).version +
        '</latest><release>' + latestRelease(items) + '</release><versions>' +
        items.map(item => '<version>' + item.version + '</version>').join('') +
        '</versions><lastUpdated>20260101120001</lastUpdated></versioning></metadata>'
    await put(source, base + meta, xml)
}

async function absent(repo, path) {
    const url = artifactUrl(repo, path)
    for (const suffix of ['', '.sha1', '.sha256', '.md5']) await request('GET', url + suffix, 404)
    await request('HEAD', url, 404)
}

async function contents(repo, item, provider = repo) {
    for (const [path, content] of item.files) {
        if (provider) await verify(repo, path, provider, content)
        else await absent(repo, path)
    }
}

async function index(repo, expected) {
    if (!expected.length) return absent(repo, base + meta)
    const xml = await verify(repo, base + meta, repo === group ? 'merged' : repo)
    assert.equal(xml.match(/<groupId>([^<]+)<\/groupId>/)?.[1], 'com.firma.qa', repo)
    assert.equal(xml.match(/<artifactId>([^<]+)<\/artifactId>/)?.[1], artifact, repo)
    assert.deepEqual(Array.from(xml.matchAll(/<version>([^<]+)<\/version>/g), m => m[1]),
        expected.map(item => item.version), repo)
    assert.equal(xml.match(/<latest>([^<]+)<\/latest>/)?.[1], expected.at(-1).version, repo)
    assert.equal(xml.match(/<release>([^<]+)<\/release>/)?.[1], latestRelease(expected), repo)
    assert.match(xml, /<lastUpdated>\d{14}<\/lastUpdated>/, repo)
    return xml
}

async function post(route, data, status = 200) {
    const { bytes } = await request('POST', '/api/v1/' + route, status, data)
    if (status === 200) return JSON.parse(bytes.toString())
}

const preview = (spec, status) => post('artifacts/preview', spec, status)
const restore = (id, status) => post('trash/' + encodeURIComponent(id) + '/restore', {}, status)

async function plan(action, item, repo, targetRepo) {
    const spec = { action, repo, path: item.path, scope: 'version', targetRepo }
    const info = await preview(spec)
    assert(info.revision && typeof info.revision === 'string')
    assert.equal(info.count, item.files.size)
    assert.deepEqual(info.paths.toSorted(), [...item.files.keys()].toSorted())
    const size = [...item.files.values()].reduce((sum, data) => sum + Buffer.byteLength(data), 0)
    assert.equal(info.bytes, size)
    assert(Array.isArray(info.warnings))
    return { ...spec, revision: info.revision }
}

async function apply(spec, item) {
    const result = await post('artifacts/apply', spec)
    assert.equal(result.count, item.files.size)
    if (spec.action === 'copy') assert(!result.trashId)
    else assert(result.trashId && typeof result.trashId === 'string')
    return result.trashId
}

async function lifecycle(item, previousTargets) {
    const remaining = all.filter(other => other !== item)
    const retained = item.snapshot ? snapshots[0] : releases[0]
    const destination = [...previousTargets, item]
    const copy = await plan('copy', item, source, backup)
    await contents(backup, item, null)
    await index(backup, previousTargets)
    await apply(copy, item)
    await preview(copy, 409)
    await contents(backup, item)
    await index(backup, destination)
    await contents(source, item)
    const sourceXml = await index(source, all)

    // Nach dem Verschieben muss das virtuelle Repository die neue physische Quelle liefern.
    const move = await plan('move', item, source, target)
    const moveId = await apply(move, item)
    await contents(source, item, null)
    await contents(source, retained)
    const remainingXml = await index(source, remaining)
    // Ein parallel laufender Maven-Client hat den alten Index vor dem Verschieben gelesen.
    await request('PUT', artifactUrl(source, base + meta), 409, sourceXml)
    assert.equal(await index(source, remaining), remainingXml)
    await contents(target, item)
    await index(target, destination)
    await contents(group, item, target)
    await index(group, all)
    if (!item.snapshot) {
        await request('PUT', artifactUrl(source, item.path), 409, jar('reserved'))
        await contents(source, item, null)
        await index(source, remaining)
    }
    assert.equal((await restore(moveId)).count, item.files.size)
    await contents(source, item)
    await contents(target, item)
    await index(source, all)
    const targetXml = await index(target, destination)
    await contents(group, item, source)

    // Bei leerem Bestand muss auch der Index samt Prüfsummen verschwinden.
    const deleteId = await apply(await plan('delete', item, target), item)
    await contents(target, item, null)
    const afterDelete = await index(target, previousTargets)
    await request('PUT', artifactUrl(target, base + meta), 409, targetXml)
    assert.equal(await index(target, previousTargets), afterDelete)
    if (item.snapshot) {
        // Nur die POM ist inzwischen belegt. Ein Restore darf keine anderen Dateien verknüpfen.
        const [pom, content] = item.files.entries().next().value
        const occupied = content + '\n'
        await put(target, pom, occupied)
        const before = await index(target, previousTargets)
        await restore(deleteId, 409)
        await verify(target, pom, target, occupied)
        for (const path of item.files.keys()) if (path !== pom) await absent(target, path)
        assert.equal(await index(target, previousTargets), before)
        const remove = { action: 'delete', repo: target, path: pom, scope: 'file' }
        const { revision } = await preview(remove)
        assert.equal((await post('artifacts/apply', { ...remove, revision })).count, 1)
    }
    assert.equal((await restore(deleteId)).count, item.files.size)
    await contents(target, item)
    await index(target, destination)
    await contents(source, retained)
    await index(source, all)
    console.log(item.version + ' mit Kopie, Verschieben, Löschen, Papierkorb und Maven-Auflösung geprüft.')
}

const login = await request('POST', '/api/v1/auth/login', 204, { username, password })
cookie = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(cookie, 'Sitzungscookie fehlt.')
try {
    for (const key of [source, target, backup]) await repository({ key, type: 'local', policy: 'mixed' })
    await repository({ key: group, type: 'virtual', members: [source, target] })
    await publish(releases)
    const stale = await plan('move', releases[1], source, target)
    // Nur die übergeordnete Versionsliste ändert sich, alle Release-Dateien bleiben gleich.
    await publish(all, snapshots)
    const original = await index(source, all)
    await post('artifacts/apply', stale, 409)
    await contents(source, releases[1])
    await contents(target, releases[1], null)
    await index(target, [])
    assert.equal(await index(source, all), original)

    for (const path of [base + meta, snapshots[1].dir + meta, releases[1].path + '.sha1']) {
        await preview({ repo: source, action: 'delete', path, scope: 'file' }, 400)
    }
    for (const path of snapshots[1].files.keys()) {
        if (!path.endsWith(meta)) await preview({ repo: source, action: 'delete', path, scope: 'file' }, 409)
    }
    await contents(source, snapshots[1])
    assert.equal(await index(source, all), original)
    await lifecycle(releases[1], [])
    await lifecycle(snapshots[1], [releases[1]])
} finally {
    await request('POST', '/api/v1/auth/logout', 204)
}
console.log('Depot-Versionsverwaltung: ' + checks + ' HTTP-Prüfungen bestanden. Test-ID ' + id)
