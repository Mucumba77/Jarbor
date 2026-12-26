// Node 24, JDK 21, Maven und Gradle. Nur auf einer isolierten lokalen Testinstanz.
// DEPOT_URL, DEPOT_USERNAME und DEPOT_PASSWORD des Testadministrators setzen.
// Entfernt eigene Freigaben, Token und Konto. Die Testartefakte bleiben erhalten.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const server = new URL(process.env.DEPOT_URL)
assert(['http:', 'https:'].includes(server.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(server.hostname) &&
    !server.username && !server.password && !server.hash && !server.search &&
    server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.')
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD fehlen.')

const owner = 'qa-build-' + randomUUID().slice(0, 12)
const prefix = 'com/firma/qa'
const releases = 'libs-release-local'
const snapshots = 'libs-snapshot-local'
const group = 'maven-public'
const remote = 'central-proxy'
const users = '/api/v1/users'
const permissions = '/api/v1/permissions'
const tokens = '/api/v1/tokens'
const file = (repo, path) => '/artifactory/' + repo + '/' + path
const digest = data => createHash('sha256').update(data).digest('hex')
const rules = new Map()
let checks = 0
let created = false
let issued
let ownerAuth
let admin

async function request(method, path, status, auth, data) {
    const headers = { ...auth }
    if (!headers.Authorization && !['GET', 'HEAD'].includes(method)) {
        headers['X-Depot-UI'] = '1'
        headers.Origin = server.origin
    }
    if (data && typeof data === 'object') {
        headers['Content-Type'] = 'application/json'
        data = JSON.stringify(data)
    } else if (method === 'PUT') {
        headers['Content-Type'] = 'application/octet-stream'
    }
    const response = await fetch(server.origin + path, {
        method, headers, body: data, redirect: 'error', signal: AbortSignal.timeout(20000)
    })
    const body = Buffer.from(await response.arrayBuffer())
    assert.equal(response.status, status, method + ' ' + path + ' → HTTP ' + response.status + ', erwartet ' + status)
    checks++
    return { headers: response.headers, body, json: () => JSON.parse(body.toString()) }
}

async function grant(repo, level = 'read', path = '') {
    const rule = (await request('POST', permissions, 201, admin,
        { subjectType: 'user', subject: owner, repo, level, prefix: path })).json()
    assert(rule.id, 'Freigabe ohne ID')
    rules.set(repo, rule.id)
}

async function remove(repo) {
    assert(rules.has(repo))
    await request('DELETE', permissions + '/' + encodeURIComponent(rules.get(repo)), 204, admin)
    rules.delete(repo)
}

async function revoke() {
    await request('DELETE', tokens + '/' + encodeURIComponent(issued.id), 204, admin)
    issued = null
}

async function pilot(token) {
    // Keine Admin-Anmeldung, JVM-Optionen oder sonstigen Umgebungsgeheimnisse erben.
    const allowed = new Set([
        'PATH', 'JAVA_HOME', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE',
        'HOMEPATH', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT',
        'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL', 'OS', 'NUMBER_OF_PROCESSORS'
    ])
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())))
    env.DEPOT_URL = server.origin
    env.DEPOT_TOKEN = token
    const redact = text => text.replaceAll(token, '<token>')
        .replaceAll(Buffer.from('admin:' + token).toString('base64'), '<basic>')
    let output
    try {
        const { stdout } = await promisify(execFile)(process.execPath,
            [fileURLToPath(new URL('pilot.mjs', import.meta.url))],
            { env, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 1800000 })
        output = stdout
    } catch (error) {
        throw new Error(redact([error.message, error.stdout, error.stderr].join('\n')).slice(-8000))
    }
    process.stdout.write(redact(output))
    const artifact = output.match(/Artefakt (depot-probe-[a-f0-9]{12})\b/)?.[1]
    assert(artifact, 'Der Maven-Pilot hat keine Test-ID gemeldet.')
    return artifact
}

async function hidden(repo, path) {
    for (const suffix of ['', '.sha1', '.sha256']) {
        for (const method of ['GET', 'HEAD']) {
            const response = await request(method, file(repo, path + suffix), 404, ownerAuth)
            for (const header of ['x-checksum-sha256', 'x-depot-source']) {
                assert(!response.headers.has(header), 'Metadaten trotz fehlendem Leserecht: ' + header)
            }
        }
    }
}

async function metadata(path, releaseVisible) {
    const url = file(group, path)
    const result = await request('GET', url, 200, ownerAuth)
    const xml = result.body.toString()
    assert(xml.includes('<version>1.0.1-SNAPSHOT</version>'), 'Zulässiger Snapshot fehlt.')
    assert.equal(xml.includes('<version>1.0.0</version>'), releaseVisible, 'Falsche Release-Sichtbarkeit')
    if (!releaseVisible) assert(!xml.includes('1.0.0'), 'Release noch über einen Metadatenwert sichtbar.')
    const sidecar = await request('GET', url + '.sha256', 200, ownerAuth)
    assert.equal(sidecar.body.toString().trim(), digest(result.body))
    assert.equal(result.headers.get('x-checksum-sha256'), digest(result.body))
}

async function checkSibling() {
    // Der benachbarte Gruppenname hat dieselben Anfangszeichen wie die erteilte Freigabe.
    const root = prefix + 'x/' + owner
    const coords = '<groupId>com.firma.qax</groupId><artifactId>' + owner + '</artifactId>'
    const pom = '<project><modelVersion>4.0.0</modelVersion>' + coords + '<version>1</version></project>'
    const xml = '<metadata>' + coords + '<versioning><versions><version>1</version></versions></versioning></metadata>'
    for (const [path, body] of [[root + '/1/' + owner + '-1.pom', pom], [root + '/maven-metadata.xml', xml]]) {
        const url = file(releases, path)
        await request('PUT', url, 201, admin, body)
        assert.equal((await request('GET', url, 200, admin)).body.toString(), body)
        for (const repo of [releases, group]) await hidden(repo, path)
        await request('PUT', url, 403, ownerAuth, body)
        await request('PUT', url + '.sha256', 403, ownerAuth, digest(body))
    }
}

async function verifyRevocations(artifact) {
    const root = prefix + '/' + artifact
    const release = root + '/1.0.0/' + artifact + '-1.0.0.jar'
    const versions = root + '/maven-metadata.xml'
    const snapshot = root + '/1.0.1-SNAPSHOT/maven-metadata.xml'
    const jar = await request('GET', file(group, release), 200, ownerAuth)
    assert.equal(jar.headers.get('x-depot-source'), releases)
    await metadata(versions, true)

    await remove(group)
    await hidden(group, release)
    await hidden(group, versions)
    await hidden(group, snapshot)
    assert.equal(digest((await request('GET', file(releases, release), 200, ownerAuth)).body), digest(jar.body))
    await grant(group)
    await metadata(versions, true)

    await remove(releases)
    for (const repo of [releases, group]) await hidden(repo, release)
    await hidden(releases, versions)
    await metadata(versions, false)
    await request('GET', file(group, snapshot), 200, ownerAuth)
    await request('GET', '/artifactory/api/storage/' + releases + '/' + release, 404, ownerAuth)
    const results = (await request('GET', '/artifactory/api/search/checksum?sha256=' + digest(jar.body),
        200, ownerAuth)).json().results
    assert(!results.some(item => item.uri.endsWith('/' + releases + '/' + release)))
    await request('PUT', file(releases, release + '.sha256'), 403, ownerAuth, digest(jar.body))
    await request('PUT', file(releases, versions), 403, ownerAuth, '<metadata/>')

    const plugin = 'org/apache/maven/plugins/maven-compiler-plugin/3.13.0/maven-compiler-plugin-3.13.0.jar'
    await request('HEAD', file(group, plugin), 200, ownerAuth)
    await remove(remote)
    await hidden(remote, plugin)
    await hidden(group, plugin)

    const technicalBasic = { Authorization: 'Basic ' + Buffer.from('admin:' + issued.token).toString('base64') }
    await request('GET', file(group, snapshot), 200, technicalBasic)
    await revoke()
    await request('GET', file(group, snapshot), 401, ownerAuth)
    await request('GET', file(group, snapshot), 401, technicalBasic)
}

const initial = (await request('GET', '/api/v1/auth/status', 200)).json()
assert(initial.local && !initial.setup, 'Lokale Testinstanz mit Administratorkonto benötigt.')
const login = await request('POST', '/api/v1/auth/login', 204, {}, { username, password })
const cookie = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))
assert(cookie, 'QA-Anmeldung ohne Sitzungscookie.')
admin = { Cookie: cookie.split(';')[0] }
try {
    const overview = (await request('GET', '/api/v1/overview', 200, admin)).json()
    assert.equal(overview.role, 'admin')
    assert(overview.privateGroups.includes('com.firma'), 'Private QA-Gruppe fehlt.')
    assert.deepEqual(overview.repositories.find(r => r.key === group)?.members, [releases, snapshots, remote])
    await request('POST', users, 201, admin, { username: owner, password: randomUUID(), role: 'scoped' })
    created = true
    await grant(releases, 'deploy', prefix)
    await grant(snapshots, 'deploy', prefix)
    await grant(group)
    await grant(remote)
    issued = (await request('POST', tokens, 201, admin,
        { name: owner + '-token', owner, role: 'deploy', repo: '', prefix: '', days: 1 })).json()
    assert(issued.id && issued.token, 'Fehlendes Testtoken oder fehlende ID.')
    ownerAuth = { Authorization: 'Bearer ' + issued.token }
    await checkSibling()
    const artifact = await pilot(issued.token)
    await verifyRevocations(artifact)
} finally {
    const cleanup = await Promise.allSettled([...(issued ? [revoke()] : []), ...[...rules.keys()].map(remove)])
    if (created) await request('DELETE', users + '/' + owner, 204, admin)
    await request('POST', '/api/v1/auth/logout', 204, admin)
    assert(cleanup.every(item => item.status === 'fulfilled'), 'Testtoken oder Freigaben konnten nicht entfernt werden.')
}
console.log('Scoped-Maven-QS: ' + checks + ' HTTP-Prüfungen zusätzlich zum Pilotlauf. Testkonto ' + owner + ' entfernt.')
