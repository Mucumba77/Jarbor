// Node 24 + JDK keytool. Nur für eine isolierte, lokal eingerichtete QA-Instanz.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
// Jarbor: localhost:18444 in DEPOT_HOSTS und DEPOT_PRIVATE_HOSTS freigeben.
// Optional DEPOT_PROXIES=http://127.0.0.1:18445 in Jarbor und im Testprozess.
// Ohne weitere Clients starten. Die Abbruchprüfung kontrolliert den temporären Objektspeicher.
// Die Test-Repositories verbleiben offline in der Instanz. Das temporäre Zertifikat wird entfernt.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { lstat, mkdtemp, readdir, readFile, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer as httpServer, get as httpGet } from 'node:http'
import { createServer as httpsServer, get as httpsGet } from 'node:https'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

const env = process.env
assert(env.DEPOT_QA_FIXTURE === '1', 'Nur mit DEPOT_QA_FIXTURE=1 auf einer isolierten QA-Instanz ausführen.')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && env.NODE_USE_ENV_PROXY !== '1' &&
    ![...process.execArgv,env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')))
assert(env.DEPOT_DATA && isAbsolute(env.DEPOT_DATA), 'Den absoluten Datenpfad der QA-Instanz angeben.')
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_URL, 'Zugang zur lokalen QA-Instanz fehlt.')
const depot = new URL(env.DEPOT_URL)
assert(['http:', 'https:'].includes(depot.protocol) &&
    ['127.0.0.1', '[::1]', 'localhost'].includes(depot.hostname) &&
    !depot.username && !depot.password && !depot.hash && !depot.search &&
    depot.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.')

const certificate = 'fixture.pem'
const profiles = join(env.DEPOT_DATA, 'certificates')
const target = join(profiles, certificate)
assert((await lstat(profiles)).isDirectory(), 'Der Zertifikatsordner muss bereits vorhanden und lokal sein.')
const proxy = 'http://127.0.0.1:18445'
const useProxy = (env.DEPOT_PROXIES ?? '').split(',').map(p => p.trim()).includes(proxy)
const base = 'https://localhost:18444/'
const run = randomUUID().slice(0, 12)
const source = auth => ({
    key: 'qa-' + auth + '-' + run, type: 'remote', url: base + auth + '/',
    auth, secret: randomUUID(), certificate, metadataSeconds: 1, negativeSeconds: 2,
    retries: 1, staleOnError: true, timeoutSeconds: 5
})
const basic = { ...source('basic'), username: 'fixture' }
const bearer = { ...source('bearer'), proxy: useProxy ? proxy : '' }
const expectedAuth = {
    basic: 'Basic ' + Buffer.from(basic.username + ':' + basic.secret).toString('base64'),
    bearer: 'Bearer ' + bearer.secret
}
const route = '/api/v1/repositories'
const file = name => 'org/example/' + name + '/1/' + name + '-1.pom'
const metadata = 'org/example/sample/maven-metadata.xml'
const restricted = 'org/example/restricted/maven-metadata.xml'
const xml = '<metadata><groupId>org.example</groupId><artifactId>sample</artifactId>' +
    '<versioning><latest>1</latest><versions><version>1</version></versions></versioning></metadata>'
const pom = name => '<project><modelVersion>4.0.0</modelVersion><groupId>org.example</groupId>' +
    '<artifactId>' + name + '</artifactId><version>1</version></project>'
const sha256 = value => createHash('sha256').update(value).digest('hex')
const cold = 'cold-' + run
const cut = 'cut-' + run
const complete = pom(cut) + '<!--' + 'x'.repeat(131072) + '-->'
const partial = complete.slice(0, 65536)
const coldArrived = Promise.withResolvers()
const coldRelease = Promise.withResolvers()
const chunkSent = Promise.withResolvers()
const disconnect = Promise.withResolvers()
const servers = []
const sockets = new Set()
const seen = new Map()
const arrived = Promise.withResolvers()
const release = Promise.withResolvers()
const createdRepos = []
const requests = (repo, path) => seen.get('/' + repo.auth + '/' + path) ?? []
let tunnels = 0
let checks = 0
let cookie

async function request(method, path, status, data) {
    const headers = {}
    if (cookie) headers.Cookie = cookie
    if (method !== 'GET') {
        headers['X-Depot-UI'] = '1'
        headers.Origin = depot.origin
        headers['Content-Type'] = 'application/json'
    }
    const response = await fetch(new URL(path, depot), {
        method, headers, body: JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(20000)
    })
    const body = await response.text()
    assert(![basic.secret, bearer.secret, expectedAuth.basic].some(s => body.includes(s)),
        'Zugangsdaten der Quelle in einer API-Antwort.')
    assert([status].flat().includes(response.status), method + ' ' + path + ' → ' + response.status + ', erwartet ' + status)
    checks++
    return { body, headers: response.headers, status: response.status }
}

function fixture(req, res) {
    const calls = seen.get(req.url) ?? []
    calls.push(performance.now())
    seen.set(req.url, calls)
    const [, auth, , , name] = req.url.split('/')
    const status = (code, headers = {}) => res.writeHead(code, headers).end()
    if (req.method !== 'GET') return status(405)
    if (!expectedAuth[auth] || req.headers.authorization !== expectedAuth[auth]) return status(401)
    if (name === 'missing') return status(404)
    if (name === 'busy' && calls.length === 1) return status(503)
    if (name === 'rate' && calls.length === 1) return status(429, { 'Retry-After': '1' })
    if (name === 'later') return status(429, { 'Retry-After': '20' })
    if (name === 'sample' && calls.length > 1) return status(503)
    if (name === 'restricted' && calls.length > 1) return status(401)
    if (name === cut && calls.length <= 1 + basic.retries) {
        // Announce the full length without supplying a checksum. The client must
        // reject premature EOF, including when a second attempt is interrupted.
        res.writeHead(200, {
            'Content-Length': Buffer.byteLength(complete), 'Content-Type': 'application/xml', Connection: 'close'
        })
        res.write(partial, () => {
            chunkSent.resolve(true)
            disconnect.promise.then(() => res.destroy())
        })
        return
    }
    const body = name === cut ? complete :
        name === 'sample' || name === 'restricted' ? xml.replace('sample', name) : pom(name)
    const send = () => res.writeHead(200, {
        'Content-Type': 'application/xml', 'Content-Length': Buffer.byteLength(body),
        'X-Checksum-Sha256': sha256(body)
    }).end(body)
    if (name === cold) {
        coldArrived.resolve(true)
        coldRelease.promise.then(send)
    } else if (name === 'race') {
        arrived.resolve(true)
        release.promise.then(send)
    } else send()
}

function track(socket) {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
}

async function listen(server, port) {
    servers.push(server)
    server.on('connection', track)
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
}

// Nur ein fest verdrahteter Tunnel zwischen den beiden lokalen QA-Ports.
async function startProxy() {
    const server = httpServer((_, res) => res.writeHead(405).end())
    server.on('connect', (req, client, head) => {
        if (req.url !== 'localhost:18444') return client.end('HTTP/1.1 403 Forbidden\r\n\r\n')
        const peer = connect(18444, '127.0.0.1', () => {
            tunnels++
            client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
            if (head.length) peer.write(head)
            client.pipe(peer).pipe(client)
        })
        track(peer)
        client.on('close', () => peer.destroy())
        peer.on('close', () => client.destroy())
    })
    await listen(server, 18445)
}

async function changeDuringFetch() {
    const path = file('race')
    const url = '/artifactory/' + bearer.key + '/' + path
    const pending = request('GET', url, 409)
    try {
        // Erst nach Eingang beim Ursprung umschalten. Dessen Antwort bleibt
        // bis zur bestätigten Änderung blockiert, unabhängig vom Systemtempo.
        assert.equal(await Promise.race([arrived.promise, pending]), true,
            'Der Abruf hat die Testquelle nicht erreicht.')
        const patch = await request('PATCH', route + '/' + bearer.key, 200, { offline: true })
        assert.equal(JSON.parse(patch.body).offline, true)
    } finally {
        release.resolve()
        await pending
    }
    await request('GET', '/artifactory/api/storage/' + bearer.key + '/' + path, 404)
    await request('GET', url, 404)
    assert.equal(requests(bearer, path).length, 1, 'Veralteter Abruf darf nicht wiederholt werden.')
    const cached = await request('GET', '/artifactory/' + bearer.key + '/' + file('probe'), 200)
    assert.equal(cached.body, pom('probe'))
    assert.equal(requests(bearer, file('probe')).length, 2, 'Offline keine weitere Anfrage an die Quelle.')
}

async function coldReleaseBurst() {
    const path = file(cold)
    const matches = async (source, modules = false) => {
        const query = new URLSearchParams({repo: basic.key, source, kind:'release', folder:'org/example',fileName:cold})
        const result = await request('GET','/api/v1/artifacts'+(modules?'/modules':'')+'?'+query,200)
        return JSON.parse(result.body)
    }
    assert.equal((await matches('remote')).total,0)
    assert.equal((await matches('remote',true)).total,0)
    const storage = '/artifactory/api/storage/' + basic.key + '/' + path
    await request('GET', storage, 404)
    assert.equal(requests(basic, path).length, 0)
    const url = new URL('/artifactory/' + basic.key + '/' + path, depot)
    const get = depot.protocol === 'https:' ? httpsGet : httpGet
    const started = performance.now()
    // One socket per client. Keep the upstream response pending until all
    // 50 HTTP requests have been written and the first upstream GET has arrived.
    const sent = Array.from({ length: 50 }, () => Promise.withResolvers())
    const replies = sent.map(ready => new Promise((resolve, reject) => {
        const client = get(url, {
            agent: false, headers: { Cookie: cookie }, signal: AbortSignal.timeout(20000)
        }, res => {
            const chunks = []
            res.on('data', chunk => chunks.push(chunk))
            res.once('error', reject)
            res.once('end', () => resolve({
                body: Buffer.concat(chunks).toString('utf8'), status: res.statusCode,
                headers: res.headers, ms: performance.now() - started
            }))
        })
        client.once('finish', () => ready.resolve())
        client.once('error', reject)
    }))
    const all = Promise.all(replies)
    try {
        const barrier = Promise.all([...sent.map(s => s.promise), coldArrived.promise]).then(() => true)
        assert.equal(await Promise.race([barrier, all.then(() => false)]), true, 'Keine kalte Quelle erreicht.')
        await request('GET', storage, 404)
        assert.equal(requests(basic, path).length, 1)
    } finally {
        coldRelease.resolve()
        await Promise.allSettled(replies)
    }
    const results = await all
    const expected = sha256(pom(cold))
    for (const result of results) {
        assert.equal(result.status, 200)
        assert.equal(result.body, pom(cold))
        assert.equal(result.headers['x-checksum-sha256'], expected)
        assert.equal(result.headers['x-depot-source'], basic.key)
        checks++
    }
    const info = JSON.parse((await request('GET', storage, 200)).body)
    assert.equal(info.checksums.sha256, expected)
    assert.equal((await matches('local')).total,0)
    assert.equal((await matches('remote')).items[0].sha256,expected)
    assert.equal((await matches('remote',true)).items[0].artifactId,cold)
    console.log('Quellenfilter für leeren und gefüllten Remote-Cache in Datei- und Modulansicht OK')
    assert.equal(requests(basic, path).length, 1, 'Bei 50 kalten GETs genau ein Abruf an der Quelle.')
    const ms = results.map(r => Math.round(r.ms)).sort((a,b) => a-b)
    console.log('50 gleichzeitige GETs, einmaliger HTTPS-Abruf, 50 korrekte Antworten. ' +
        'Ab gemeinsamem Start in ms · p50 ' + ms[24] + ', p95 ' + ms[47] + ', Maximum ' + ms[49])
}

async function interruptedRelease() {
    const path = file(cut)
    const storage = '/artifactory/api/storage/' + basic.key + '/' + path
    const url = '/artifactory/' + basic.key + '/' + path
    const root = join(env.DEPOT_DATA, 'objects')
    const parts = async () => (await readdir(root)).filter(name => /^upload-.*\.part$/.test(name)).sort()
    const before = await parts()
    const missing = async body => {
        const hash = sha256(body)
        await assert.rejects(lstat(join(root, hash.slice(0,2), hash)), { code: 'ENOENT' })
    }
    await request('GET', storage, 404)
    await missing(complete)
    await missing(partial)
    const transfer = request('GET', url, 502)
    try {
        assert.equal(await Promise.race([chunkSent.promise, transfer.then(() => false)]), true)
        await request('GET', storage, 404)
    } finally {
        disconnect.resolve()
        await transfer
    }
    assert.equal(requests(basic, path).length, 1 + basic.retries)
    await request('GET', storage, 404)
    assert.deepEqual(await parts(), before)
    await missing(complete)
    await missing(partial)
    const recovered = await request('GET', url, 200)
    assert.equal(sha256(recovered.body), sha256(complete))
    assert.equal(recovered.headers.get('X-Checksum-Sha256'), sha256(complete))
    assert.equal(JSON.parse((await request('GET', storage, 200)).body).checksums.sha256, sha256(complete))
    assert.equal(requests(basic, path).length, 2 + basic.retries)
    await missing(partial)
    assert.deepEqual(await parts(), before)
    console.log('Abbruch nach 64 KiB, kein Teilergebnis, keine temporären Reste, erneuter Download OK.')
}

async function exercise() {
    const untrusted = await request('POST', route + '/test', [200, 502], {
        repository: { ...basic, certificate: '', retries: 0 }, path: file('untrusted')
    })
    if (untrusted.status === 200) assert.equal(JSON.parse(untrusted.body).ok, false)
    assert.equal(requests(basic, file('untrusted')).length, 0,
        'Ohne Zertifikatsprofil darf die selbstsignierte Testquelle keinen HTTP-Aufruf erhalten.')
    for (const repo of [basic, bearer]) {
        const path = file('probe')
        const probe = await request('POST', route + '/test', 200, { repository: repo, path })
        const result = JSON.parse(probe.body)
        assert.equal(result.ok, true, repo.auth + ' Probe fehlgeschlagen.')
        assert.equal(result.status, 200)
        assert(Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0)
        assert.equal(requests(repo, path).length, 1)
        const created = await request('POST', route, 201, repo)
        createdRepos.push(repo.key)
        assert.equal(JSON.parse(created.body).key, repo.key)
        await request('GET', '/artifactory/api/storage/' + repo.key + '/' + path, 404)
        for (let i = 0; i < 2; i++) {
            const answer = await request('GET', '/artifactory/' + repo.key + '/' + path, 200)
            assert.equal(answer.body, pom('probe'))
            assert.equal(requests(repo, path).length, 2, 'Probe darf keinen Cache-Eintrag anlegen.')
        }
    }
    if (useProxy) assert(tunnels > 0, 'Kein CONNECT über die konfigurierte lokale Testverbindung.')
    await request('GET', '/api/v1/overview', 200)
    console.log('Basic, Bearer, Zertifikatsprofil und Probe ohne Caching OK. CONNECT: ' +
        (useProxy ? tunnels + ' Verbindungen' : 'nicht konfiguriert'))
    await coldReleaseBurst()
    await interruptedRelease()

    const get = (path, status) => request('GET', '/artifactory/' + basic.key + '/' + path, status)
    for (const name of ['busy', 'rate']) {
        const path = file(name)
        const answer = await get(path, 200)
        assert.equal(answer.body, pom(name))
        const calls = requests(basic, path)
        assert.equal(calls.length, 2, name + ' muss genau einmal wiederholt werden.')
        if (name === 'rate') assert(calls[1] - calls[0] >= 900, 'Retry-After nicht eingehalten.')
    }
    await changeDuringFetch()
    const allowed = await get(restricted, 200)
    assert.equal(allowed.body, xml.replace('sample', 'restricted'))
    const before = await get(metadata, 200)
    assert.equal(before.body, xml)
    assert.notEqual(before.headers.get('X-Depot-Cache'), 'stale')
    await get(file('missing'), 404)
    await get(file('missing'), 404)
    assert.equal(requests(basic, file('missing')).length, 1, '404 muss vorübergehend gespeichert werden.')
    await sleep(2200)
    await get(file('missing'), 404)
    assert.equal(requests(basic, file('missing')).length, 2, '404-Frist abgelaufen.')
    const stale = await get(metadata, 200)
    assert.equal(stale.headers.get('X-Depot-Cache'), 'stale')
    assert.equal(stale.body, xml)
    assert.equal(stale.headers.get('X-Checksum-Sha256'), sha256(xml))
    assert.equal(requests(basic, metadata).length, 3, 'Nach abgelaufenen Metadaten genau eine Wiederholung.')
    const denied = await get(restricted, 502)
    assert.match(denied.body, /HTTP 401/, 'Die Ursache der abgewiesenen Quellanmeldung fehlt.')
    assert.notEqual(denied.headers.get('X-Depot-Cache'), 'stale')
    assert.equal(requests(basic, restricted).length, 2, 'Kein Retry nach HTTP 401.')
    await get(file('later'), 429)
    await get(file('later'), 429)
    assert.equal(requests(basic, file('later')).length, 1, 'Auch der zweite Client muss Retry-After beachten.')
}

const temp = await mkdtemp(join(tmpdir(), 'depot-https-'))
const pfx = join(temp, 'server.p12')
const passphrase = randomUUID()
const keytool = env.JAVA_HOME
    ? join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool')
    : 'keytool'
const runKeytool = args => promisify(execFile)(keytool, [
    ...args, '-alias', 'fixture', '-keystore', pfx, '-storetype', 'PKCS12',
    '-storepass:env', 'QA_PFX_PASS'
], { env: { ...env, QA_PFX_PASS: passphrase }, windowsHide: true })
let ownProfile
try {
    const login = await request('POST', '/api/v1/auth/login', 204,
        { username: env.DEPOT_USERNAME, password: env.DEPOT_PASSWORD })
    cookie = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
    assert(cookie, 'QA-Anmeldung ohne Sitzungscookie.')
    const ops = JSON.parse((await request('GET', '/api/v1/operations', 200)).body)
    assert(ops.ready && isAbsolute(ops.dataPath) &&
        await realpath(ops.dataPath) === await realpath(env.DEPOT_DATA), 'Falscher Datenordner für die QA-Instanz.')
    const overview = JSON.parse((await request('GET', '/api/v1/overview', 200)).body)
    assert.equal(overview.role, 'admin')
    assert(overview.allowedHosts.includes('localhost:18444'), 'Fixture muss in DEPOT_HOSTS stehen.')
    await runKeytool(['-genkeypair', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '1',
        '-dname', 'CN=localhost', '-ext', 'SAN=dns:localhost', '-noprompt'])
    const { stdout } = await runKeytool(['-exportcert', '-rfc'])
    const pem = new X509Certificate(stdout).toString()
    await writeFile(target, pem, { flag: 'wx', mode: 0o600 })
    ownProfile = pem
    await listen(httpsServer({ pfx: await readFile(pfx), passphrase }, fixture), 18444)
    if (useProxy) await startProxy()
    await exercise()
} finally {
    for (const server of servers) server.close()
    for (const socket of sockets) socket.destroy()
    await unlink(pfx).catch(error => { if (error.code !== 'ENOENT') throw error })
    await rmdir(temp)
    // Keep the cached source identity intact, detach only the temporary test certificate.
    const cleanup = await Promise.allSettled(createdRepos.map(async key => {
        const path = route + '/' + key
        const offline = JSON.parse((await request('PATCH', path, 200, { offline: true })).body)
        const updated = await request('PUT', path, 200, { ...offline, certificate: '' })
        const result = JSON.parse(updated.body)
        assert(result.offline && !result.certificate && result.hasSecret)
    }))
    if (cookie) await request('POST', '/api/v1/auth/logout', 204)
    for (const result of cleanup) if (result.status === 'rejected') throw result.reason
    if (ownProfile && (await readFile(target, 'utf8')) === ownProfile) await unlink(target)
}
console.log('Remote-QS: ' + checks + ' HTTP-Prüfungen bestanden. Test-ID ' + run)
