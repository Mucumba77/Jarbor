// Node 24, nur gegen eine lokal eingerichtete Depot-Testinstanz ausführen.
// Die QA-Konten werden entfernt. Ein POM bleibt unter com/firma/qa.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const server = new URL(process.env.DEPOT_URL ?? 'http://127.0.0.1:8181')
assert(['http:', 'https:'].includes(server.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(server.hostname) &&
    !server.username && !server.password && !server.hash && !server.search &&
    server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.')
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.')

const id = randomUUID().slice(0, 12)
const auth = '/api/v1/auth/'
const users = '/api/v1/users'
const overview = '/api/v1/overview'
const temporary = new Set()
const account = role => ({ username: 'qa-' + role + '-' + id, role, password: randomUUID() })
const basic = ({ username, password }) => ({
    Authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
})
let checks = 0

async function request(method, path, status, headers = {}, data) {
    const json = data !== undefined && typeof data !== 'string'
    const response = await fetch(new URL(path, server), {
        method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: {
            ...headers,
            ...(method !== 'GET' && !headers.Authorization ?
                { 'X-Depot-UI': '1', Origin: server.origin } : {}),
            ...(json ? { 'Content-Type': 'application/json' } : {})
        },
        body: json ? JSON.stringify(data) : data
    })
    const body = await response.text()
    assert.equal(response.status, status, method + ' ' + path + ' → ' + response.status + ', erwartet ' + status)
    checks++
    return { body, headers: response.headers }
}

async function read(path, session) {
    return JSON.parse((await request('GET', path, 200, session)).body)
}

function sessionFrom({ headers }) {
    const field = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=[^;]+;/.test(s))
    assert(field && /;\s*HttpOnly\b/i.test(field) && /;\s*SameSite=Strict\b/i.test(field),
        'Sitzungscookie mit HttpOnly und SameSite=Strict fehlt.')
    return { Cookie: field.split(';')[0] }
}

async function login({ username, password }) {
    const result = await request('POST', auth + 'login', 204, {}, { username, password })
    const session = sessionFrom(result)
    assert.equal((await read(auth + 'status', session)).authenticated, true)
    return session
}

async function revoked(session) {
    assert.equal((await read(auth + 'status', session)).authenticated, false)
    await request('GET', overview, 401, session)
}

const initial = await read(auth + 'status')
assert(initial.local && !initial.setup && !initial.authenticated,
    'Ein bereits eingerichtetes lokales Testsystem wird benötigt.')
const admin = await login({ username, password })
assert.equal((await read(overview, admin)).role, 'admin')

async function create(user) {
    await request('POST', users, 201, admin, user)
    temporary.add(user.username)
}

async function remove(name) {
    assert(temporary.has(name), 'Nur selbst erzeugte Konten löschen.')
    await request('DELETE', users + '/' + name, 204, admin)
    temporary.delete(name)
}

try {
    const reader = account('read')
    const writer = account('deploy')
    const spare = account('admin')
    const blocked = { username: 'qa-setup-' + id, password: randomUUID() }
    await request('POST', auth + 'setup', 409, {}, blocked)
    await request('POST', users, 400, admin, { ...reader, password: 'kurz' })
    for (const user of [reader, writer, spare]) await create(user)
    await request('POST', users, 409, admin, { ...reader, username: reader.username.toUpperCase() })

    const list = await read(users, admin)
    assert(!list.some(user => user.username === blocked.username))
    for (const user of [reader, writer, spare]) {
        assert.deepEqual(list.find(entry => entry.username === user.username),
            { username: user.username, role: user.role })
    }
    const secondAdmin = await login(spare)
    await request('DELETE', users + '/' + spare.username, 409, secondAdmin)
    await remove(spare.username)
    await revoked(secondAdmin)

    const readSession = await login(reader)
    const writeSession = await login(writer)
    for (const [user, session] of [[reader, readSession], [writer, writeSession]]) {
        assert.equal((await read(overview, session)).role, user.role)
        await request('GET', users, 403, session)
        await request('GET', '/api/v1/tokens', 403, session)
    }
    const artifact = 'accounts-' + id
    const target = '/artifactory/libs-release-local/com/firma/qa/' + artifact + '/1/' + artifact + '-1.pom'
    const pom = '<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId>' +
        '<artifactId>' + artifact + '</artifactId><version>1</version></project>'
    await request('PUT', target, 403, readSession, pom)
    await request('PUT', target, 403, basic(reader), pom)
    await request('PUT', target, 201, basic(writer), pom)
    assert.equal((await request('GET', target, 200, readSession)).body, pom)
    assert.equal((await request('GET', target, 200, basic(reader))).body, pom)

    const otherDevice = await login(reader)
    const next = { ...reader, password: randomUUID() }
    const result = await request('POST', auth + 'password', 204, readSession,
        { currentPassword: reader.password, newPassword: next.password })
    const renewed = sessionFrom(result)
    assert(renewed.Cookie !== readSession.Cookie, 'Passwortwechsel hat die Sitzungs-ID nicht erneuert.')
    await revoked(readSession)
    await revoked(otherDevice)
    assert.equal((await read(overview, renewed)).name, reader.username)
    await request('GET', target, 401, basic(reader))
    await request('GET', target, 200, basic(next))
    await request('POST', auth + 'logout', 204, renewed)
    await revoked(renewed)

    await remove(writer.username)
    await revoked(writeSession)
    await request('GET', target, 401, basic(writer))
    // Ein erneut vergebener Name darf die gelöschte Sitzung nicht reaktivieren.
    await create({ ...writer, password: randomUUID(), role: 'read' })
    await revoked(writeSession)
} finally {
    const cleanup = await Promise.allSettled([...temporary].map(remove))
    await request('POST', auth + 'logout', 204, admin)
    await revoked(admin)
    assert(cleanup.every(item => item.status === 'fulfilled'),
        'Konten konnten nicht entfernt werden: ' + [...temporary].join(', '))
}
console.log('Konten, Rollen und Sitzungen: ' + checks + ' HTTP-Prüfungen bestanden. Test-ID ' + id)
