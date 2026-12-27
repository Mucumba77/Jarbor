// Node 24, isolated loopback fixture only. Leaves one local repository.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD.
// Set DEPOT_QA_SLOW=1 after qa/remote.mjs to require real remote/cache/stale and slow results.
// Optional two-stage run: node qa/performance.mjs pause, restart Jarbor, node qa/performance.mjs restart.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const env = process.env, mode = process.argv[2] ?? 'normal'
assert(['normal', 'pause', 'restart'].includes(mode) && process.argv.length <= 3)
assert(env.DEPOT_QA_FIXTURE === '1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_DATA && isAbsolute(env.DEPOT_DATA))
assert(env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && env.NODE_USE_ENV_PROXY !== '1' &&
    ![...process.execArgv, env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')))
const server = new URL(env.DEPOT_URL)
assert(['http:', 'https:'].includes(server.protocol) && ['127.0.0.1', '[::1]'].includes(server.hostname) &&
    !server.username && !server.password && !server.search && !server.hash && server.pathname === '/')
const data = await realpath(env.DEPOT_DATA)
assert((await lstat(join(data, 'objects', '.depot-store'))).isFile())
const hash = input => createHash('sha256').update(input).digest('hex')
const tmp = fileURLToPath(new URL('../tmp/', import.meta.url))
const proof = join(tmp, 'qa-performance-' + hash(data + server.origin).slice(0, 20) + '.json')
const api = '/api/v1/', monitor = api + 'monitoring', action = monitor + '/index'
const adminAccount = { username: env.DEPOT_USERNAME, password: env.DEPOT_PASSWORD }
const reader = { username: 'qa-index-' + randomUUID().slice(0, 8), password: randomUUID(), role: 'scoped' }
let admin

async function request(method, path, status, body, cookie = admin, ui = true) {
    const url = new URL(path, server)
    assert.equal(url.origin, server.origin)
    const json = body !== undefined && !Buffer.isBuffer(body)
    const reply = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { ...(cookie ? { Cookie: cookie } : {}), Origin: server.origin, ...(ui ? { 'X-Depot-UI': '1' } : {}),
            ...(json ? { 'Content-Type': 'application/json' } : {}) },
        body: json ? JSON.stringify(body) : body })
    const bytes = Buffer.from(await reply.arrayBuffer())
    assert.equal(reply.status, status, method + ' ' + path + ' → ' + reply.status + ', erwartet ' + status)
    if (path === api + 'auth/login') {
        const session = reply.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))
        assert(session)
        return session.split(';')[0]
    }
    if (status === 204) assert.equal(bytes.length, 0)
    if (status === 200) return JSON.parse(bytes)
}
const get = path => request('GET', path, 200)
const login = ({ username, password }) => request('POST', api + 'auth/login', 204, { username, password }, '')
const pause = paused => request('POST', action, 204, { paused })
const count = n => Number.isSafeInteger(n) && n >= 0

async function change(paused) {
    const name = paused ? 'PAUSE_INDEX' : 'RESUME_INDEX'
    const latest = async () => (await get(api + 'activities?limit=1&action=' + name)).items[0]
    const previous = await latest()
    await pause(paused)
    const event = await latest()
    assert(event && event.id !== previous?.id && event.action === name)
    assert.equal(event.actor, adminAccount.username)
    await pause(paused)
    assert.deepEqual(await latest(), event, 'Wiederholung erzeugte einen doppelten Protokolleintrag.')
}

async function read() {
    const report = await get(monitor)
    const p = report.performance, i = p.index
    assert(report.ready && report.storeReady && Number.isFinite(Date.parse(report.started)))
    assert.equal(typeof i.paused, 'boolean')
    assert([i.total, i.pending, i.failed, i.partial].every(count))
    assert(i.pending + i.failed + i.partial <= i.total)
    return report
}

async function compareHistory(report) {
    const p = report.performance
    assert.equal(p.windowMinutes, 60)
    assert.equal(p.slowThresholdMs, 1000)
    const from = new Date(Date.parse(report.time) - p.windowMinutes * 60000).toISOString()
    const params = new URLSearchParams({ limit: 100, from })
    const history = []
    for (;;) {
        const page = await get(api + 'retrievals?' + params)
        history.push(...page.items.filter(row => ['GET', 'HEAD'].includes(row.method)))
        assert(history.length <= page.maxEntries)
        if (!page.next) break
        params.set('before', page.next)
    }
    assert.equal(p.requests, history.length)
    for (const [field, outcome] of Object.entries({ hits: 'CACHE', remote: 'REMOTE', stale: 'STALE', offline: 'OFFLINE' })) {
        assert.equal(p.cache[field], history.filter(row =>
            row.outcome === outcome && row.status >= 200 && row.status < 300).length, field)
    }
    const slow = history.filter(r => r.durationMs >= p.slowThresholdMs).sort((a, b) => b.durationMs - a.durationMs)
    assert.equal(p.slowCount, slow.length)
    assert.deepEqual(p.slow.map(r => r.durationMs), slow.slice(0, 5).map(r => r.durationMs))
    assert.equal(new Set(p.slow.map(r => r.requestId)).size, p.slow.length)
    for (const row of p.slow) {
        const entry = slow.find(r => r.requestId === row.requestId)
        assert(entry)
        const { requestId, time, repo, method, status, durationMs, outcome } = entry
        assert.deepEqual(row, { requestId, time, repo, method, status, durationMs, outcome })
    }
    if (env.DEPOT_QA_SLOW === '1') {
        assert(p.cache.hits && p.cache.remote && p.cache.offline && p.cache.stale && p.slow.length, 'Zuerst qa/remote.mjs ausführen.')
    }
    console.log('Abgleich mit Abrufdiagnose', p.requests, 'Abrufe,', p.slowCount, 'langsam', p.cache)
}

async function access() {
    await request('GET', monitor, 401, undefined, '')
    await request('POST', action, 401, { paused: true }, '')
    await request('POST', action, 403, { paused: true }, admin, false)
    await request('POST', api + 'users', 201, reader)
    try {
        const cookie = await login(reader)
        try {
            await request('GET', monitor, 403, undefined, cookie)
            await request('POST', action, 403, { paused: true }, cookie)
        } finally { await request('POST', api + 'auth/logout', 204, undefined, cookie) }
    } finally { await request('DELETE', api + 'users/' + reader.username, 204) }
    for (const invalid of [{}, { paused: null }, { paused: 'true' }, { paused: 1 }, { paused: [] }, { paused: true, extra: 1 }]) {
        await request('POST', action, 400, invalid)
    }
    assert.equal((await read()).performance.index.paused, false)
}

const binary = Buffer.from('Jarbor QA index target')
const group = repo => 'com.firma.' + repo
const path = (repo, name, ext) => group(repo).replaceAll('.', '/') + '/' + name + '/1/' + name + '-1.' + ext
const upload = (repo, name, ext, bytes) =>
    request('PUT', '/artifactory/' + repo + '/' + path(repo, name, ext), 201, Buffer.from(bytes))
const usage = repo => get(api + 'artifacts/usage?' + new URLSearchParams({
    repo, path: path(repo, 'target', 'jar'), sha256: hash(binary), view: 'poms'
}))
async function stage(repo) {
    await request('POST', api + 'repositories', 201, { key: repo, type: 'local', policy: 'release' })
    await upload(repo, 'target', 'jar', binary)
    for (const [name, version] of [['consumer', '1'], ['range', '[1,2)']]) {
        await upload(repo, name, 'pom', '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>' +
            '<groupId>' + group(repo) + '</groupId><artifactId>' + name + '</artifactId><version>1</version>' +
            '<dependencies><dependency><groupId>' + group(repo) + '</groupId><artifactId>target</artifactId>' +
            '<version>' + version + '</version></dependency></dependencies></project>')
    }
    await upload(repo, 'broken', 'pom', '<project><broken>')
}

async function drained() {
    const end = performance.now() + 45000
    for (;;) {
        const { index } = (await read()).performance
        assert.equal(index.paused, false)
        if (!index.pending) return index
        assert(performance.now() < end, 'POM-Index bleibt stehen')
        await sleep(200)
    }
}

async function run() {
    const report = await read()
    await compareHistory(report)
    const restarting = mode === 'restart'
    let fixture, restore = false
    try {
        if (restarting) {
            assert((await lstat(proof)).isFile())
            fixture = JSON.parse(await readFile(proof, 'utf8'))
            assert.match(fixture.repo, /^qa-perf-[0-9a-f]{8}$/)
            assert(Date.parse(report.started) > Date.parse(fixture.started), 'Jarbor noch nicht neu gestartet.')
        } else {
            assert.equal(report.performance.index.paused, false, 'Nur bei laufendem Index beginnen.')
            await access()
            const before = await drained()
            restore = true
            await change(true)
            assert.deepEqual((await read()).performance.index, { ...before, paused: true })
            fixture = { repo: 'qa-perf-' + randomUUID().slice(0, 8), before, started: report.started }
            await stage(fixture.repo)
        }
        const { before, repo } = fixture
        const pending = { ...before, total: before.total + 3, pending: 3, paused: true }
        assert.deepEqual((await read()).performance.index, pending)
        await sleep(2600) // Allow at least one scheduling cycle, including after a restart.
        assert.deepEqual((await read()).performance.index, pending)
        assert.equal((await usage(repo)).pomCount, 0)
        if (mode === 'pause') {
            await mkdir(tmp, { recursive: true })
            await writeFile(proof, JSON.stringify(fixture), { flag: 'wx', mode: 0o600 })
            restore = false
            console.log(repo, 'Index bleibt pausiert, drei offene POMs. Nach Neustart node qa/performance.mjs restart ausführen.')
            return
        }
        await change(false)
        restore = false
        const done = await drained()
        assert.deepEqual(done, { ...before, total: pending.total, failed: before.failed + 1, partial: before.partial + 1 })
        const found = await usage(repo)
        assert.equal(found.pomCount, 1)
        assert.equal(found.poms[0].repo, repo)
        assert.equal(found.poms[0].path, path(repo, 'consumer', 'pom'))
        if (restarting) await unlink(proof)
        console.log(repo, mode, 'Pause, Fortschritt, Fortsetzung, Teil- und Fehlerfälle sowie Verwendung OK.')
    } finally { if (restore) await pause(false) }
}

const status = await get(api + 'auth/status')
assert(status.local && !status.setup && !status.authenticated)
admin = await login(adminAccount)
try {
    const ops = await get(api + 'operations')
    assert(ops.ready && !ops.externalDatabase && isAbsolute(ops.dataPath) && await realpath(ops.dataPath) === data)
    assert.equal((await get(api + 'overview')).role, 'admin')
    await run()
} finally { await request('POST', api + 'auth/logout', 204) }
