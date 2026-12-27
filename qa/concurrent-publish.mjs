// Node 24, nur für eine isolierte lokale QA-Instanz ohne weitere Uploads.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
// Ein lokales Test-Repository bleibt zur Kontrolle in der Instanz.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const env = process.env
assert(env.DEPOT_QA_FIXTURE === '1', 'Nur mit DEPOT_QA_FIXTURE=1 auf einer isolierten QA-Instanz ausführen.')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && env.NODE_USE_ENV_PROXY !== '1' &&
    ![...process.execArgv, env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')))
assert(env.DEPOT_DATA && isAbsolute(env.DEPOT_DATA) && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_URL)
const depot = new URL(env.DEPOT_URL)
assert(['http:', 'https:'].includes(depot.protocol) && ['127.0.0.1', '[::1]'].includes(depot.hostname) &&
    !depot.username && !depot.password && !depot.hash && !depot.search && depot.pathname === '/')
const objects = join(env.DEPOT_DATA, 'objects')
assert((await lstat(objects)).isDirectory() && (await lstat(join(objects, '.depot-store'))).isFile())
const parts = async () => (await readdir(objects)).filter(name => name.endsWith('.part'))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const repo = 'qa-publish-' + randomUUID().slice(0, 8)
const api = '/api/v1/'
const headers = { Origin: depot.origin, 'X-Depot-UI': '1' }
const waves = 5, width = 8

async function request(path, method = 'GET', body, extraHeaders) {
    const response = await fetch(new URL(path, depot), {
        method, body, duplex: 'half', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { ...headers, ...extraHeaders }
    })
    return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) }
}

async function control(path, method = 'GET', status = 200, data) {
    const reply = await request(api + path, method, JSON.stringify(data), { 'Content-Type': 'application/json' })
    assert.equal(reply.status, status, method + ' ' + path + ' → ' + reply.status)
    return status === 200 ? JSON.parse(reply.bytes) : reply.headers
}

async function publish(wave) {
    const bytes = randomBytes(128 * 1024)
    const hash = sha256(bytes)
    const object = join(objects, hash.slice(0, 2), hash)
    const paths = Array.from({ length: width }, (_, i) => {
        const id = 'module-' + i, version = '1.' + wave
        return '/artifactory/' + repo + '/com/firma/qa/' + id + '/' + version + '/' + id + '-' + version + '.jar'
    })
    assert.deepEqual(await parts(), [])
    await assert.rejects(lstat(object), { code: 'ENOENT' })
    // Let every writer reach Storage.store before any can publish the shared object.
    const release = Promise.withResolvers()
    async function* upload() {
        yield bytes.subarray(0, -1)
        await release.promise
        yield bytes.subarray(-1)
    }
    const replies = Promise.allSettled(paths.map(path => request(path, 'PUT', upload(), {
        'X-Checksum-Sha256': hash, 'Content-Length': String(bytes.length)
    })))
    let active = 0
    try {
        const deadline = performance.now() + 10000
        while ((active = (await parts()).length) < width && performance.now() < deadline) await sleep(10)
        await assert.rejects(lstat(object), { code: 'ENOENT' })
    } finally {
        release.resolve()
        await replies
    }
    const results = (await replies).map(result => {
        if (result.status === 'rejected') throw result.reason
        return result.value
    })
    assert.deepEqual(results.map(r => r.status), Array(width).fill(201), 'PUT-Welle ' + wave)
    assert.equal(active, width, 'Uploads haben sich nicht vollständig überschnitten')
    for (const [i, reply] of results.entries()) {
        const info = JSON.parse(reply.bytes)
        assert.equal('/artifactory/' + info.repo + info.path, paths[i])
        assert.equal(info.checksums.sha256, hash)
    }
    assert((await lstat(object)).isFile())
    assert.equal(sha256(await readFile(object)), hash)
    assert.deepEqual(await parts(), [])

    // A genuine content conflict must still fail and leave every reference intact.
    const changed = randomBytes(bytes.length)
    const overwrite = await request(paths[0], 'PUT', changed, { 'X-Checksum-Sha256': sha256(changed) })
    assert.equal(overwrite.status, 409)
    const downloads = await Promise.all(paths.map(path => request(path)))
    for (const reply of downloads) {
        assert.equal(reply.status, 200)
        assert.equal(reply.headers.get('X-Depot-Source'), repo)
        assert.equal(reply.headers.get('X-Checksum-Sha256'), hash)
        assert.equal(sha256(reply.bytes), hash)
        assert(reply.bytes.equals(bytes))
    }
    assert.deepEqual(await parts(), [])
}

const status = await control('auth/status')
assert(status.local && !status.setup && !status.authenticated)
const login = await control('auth/login', 'POST', 204, { username: env.DEPOT_USERNAME, password: env.DEPOT_PASSWORD })
headers.Cookie = login.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(headers.Cookie, 'QA-Anmeldung ohne Sitzungscookie.')
try {
    const ops = await control('operations')
    assert(ops.ready && !ops.externalDatabase && isAbsolute(ops.dataPath) &&
        await realpath(ops.dataPath) === await realpath(env.DEPOT_DATA), 'Falsche QA-Instanz.')
    assert.equal((await control('overview')).role, 'admin')
    await control('repositories', 'POST', 201, { key: repo, type: 'local', policy: 'release' })
    for (let wave = 1; wave <= waves; wave++) await publish(wave)
    console.log(ops.version, repo, waves + ' × ' + width + ' parallele Erstablagen, alle GETs und SHA-256 korrekt, Releases geschützt, keine .part-Dateien.')
} finally {
    await control('auth/logout', 'POST', 204)
}
