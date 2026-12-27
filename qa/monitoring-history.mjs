// Node 24, isolated loopback fixture without other clients. Run prepare, restart Jarbor,
// then run restart. Uses DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const env = process.env, mode = process.argv[2]
assert(['prepare', 'restart'].includes(mode) && process.argv.length === 3)
assert(env.DEPOT_QA_FIXTURE === '1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv, env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')))
const server = new URL(env.DEPOT_URL)
assert(['http:', 'https:'].includes(server.protocol) && ['127.0.0.1', '[::1]'].includes(server.hostname) &&
  !server.username && !server.password && !server.search && !server.hash && server.pathname === '/')
const data = await realpath(env.DEPOT_DATA)
assert((await lstat(join(data, 'objects', '.depot-store'))).isFile())
const tmp = fileURLToPath(new URL('../tmp/', import.meta.url))
const key = createHash('sha256').update(data + server.origin).digest('hex').slice(0, 20)
const proof = join(tmp, 'qa-monitoring-history-' + key + '.json')
const api = '/api/v1/', monitor = api + 'monitoring', settings = monitor + '/settings'
const metrics = monitor + '/metrics', history = monitor + '/history'
const ui = { Origin: server.origin, 'X-Depot-UI': '1' }
const credentials = { username: env.DEPOT_USERNAME, password: env.DEPOT_PASSWORD }
const basic = Buffer.from(credentials.username + ':' + credentials.password).toString('base64')
const marker = randomUUID()
const secrets = [credentials.password, basic, marker]
let checks = 0, admin

async function request(method, path, status, body, auth = admin) {
  const url = new URL(path, server)
  assert.equal(url.origin, server.origin)
  const reply = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body) })
  const bytes = Buffer.from(await reply.arrayBuffer())
  assert.equal(reply.status, status, method + ' ' + url.pathname + ' → ' + reply.status + ', erwartet ' + status)
  assert(!secrets.some(value => bytes.includes(value)), 'Vertraulicher Wert in einer HTTP-Antwort.')
  if (status === 204) assert.equal(bytes.length, 0)
  if (status === 200) assert.match(reply.headers.get('cache-control') ?? '', /no-store/)
  checks++
  return { headers: reply.headers, text: bytes.toString(), json: () => JSON.parse(bytes) }
}
const get = async (path, auth) => (await request('GET', path, 200, undefined, auth)).json()
const put = (body, status = 204, auth) => request('PUT', settings, status, body, auth)
const count = n => Number.isSafeInteger(n) && n >= 0
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100
const iso = t => typeof t === 'string' && t.endsWith('Z') && Number.isFinite(Date.parse(t))
const dimensions = { '1h': [60, 60], '24h': [600, 144], '7d': [3600, 168], '30d': [21600, 120] }
const fields = ['cpuPercent', 'heapPercent', 'diskPercent', 'databaseMs', 'requests5m', 'errors5xx5m', 'alerts']

async function series(range) {
  const result = await get(history + (range ? '?range=' + range : ''))
  assert.equal(result.range, range ?? '24h')
  const [step, size] = dimensions[result.range]
  assert.equal(result.stepSeconds, step)
  assert.equal(result.points.length, size)
  assert(iso(result.time))
  const last = Math.floor(Date.parse(result.time) / (step * 1000))
  result.points.forEach((point, index) => {
    assert(iso(point.time) && count(point.samples))
    assert.equal(Date.parse(point.time), (last - size + index + 1) * step * 1000)
    assert.deepEqual(Object.keys(point).sort(), ['time', 'samples', ...fields].sort())
    if (!point.samples) {
      for (const field of fields) assert.equal(point[field], null, field + ' in Messlücke')
      return
    }
    assert(point.cpuPercent === null || percent(point.cpuPercent))
    assert(percent(point.heapPercent) && (point.diskPercent === null || percent(point.diskPercent)))
    assert(point.databaseMs === null || Number.isFinite(point.databaseMs) && point.databaseMs >= 0)
    assert([point.requests5m, point.errors5xx5m, point.alerts].every(count) && point.errors5xx5m <= point.requests5m)
  })
  return result.points
}

async function scrape(auth) {
  const { headers, text } = await request('GET', metrics, 200, undefined, auth)
  assert.match(headers.get('content-type'), /^text\/plain\s*;.*version=0\.0\.4/i)
  assert(text.endsWith('\n'))
  const types = new Map(), values = new Map()
  for (const line of text.slice(0, -1).split('\n')) {
    if (line.startsWith('# HELP ')) continue
    if (line.startsWith('# TYPE ')) {
      const match = line.match(/^# TYPE depot_([a-z0-9_]+) (counter|gauge)$/)
      assert(match && !types.has(match[1]))
      types.set(match[1], match[2])
    } else {
      const match = line.match(/^depot_([a-z0-9_]+) (\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/)
      assert(match && types.has(match[1]) && !values.has(match[1]) && Number.isFinite(Number(match[2])))
      values.set(match[1], Number(match[2]))
    }
  }
  assert.equal(types.size, values.size)
  for (const name of ['database_seconds', 'alerts_active', 'http_requests_5m', 'http_errors_5xx_5m', 'heap_percent',
    'disk_percent', 'threshold_cpu_percent', 'threshold_database_seconds', 'threshold_http_requests_5m']) {
    assert.equal(types.get(name), 'gauge', name)
  }
  for (const name of ['http_requests', 'http_errors_4xx', 'http_errors_5xx', 'downloads', 'uploads', 'sent_bytes', 'received_bytes']) {
    assert.equal(types.get(name + '_total'), 'counter', name)
  }
  const v = Object.fromEntries(values)
  assert.equal(v.up, 1)
  assert(percent(v.heap_percent) && percent(v.disk_percent))
  assert(count(v.http_requests_5m) && v.http_requests_5m <= v.http_requests_total)
  assert(count(v.http_errors_5xx_5m) && v.http_errors_5xx_5m <= v.http_errors_5xx_total)
  assert(count(v.alerts_active) && v.alerts_active >= v.alerts_unread)
  return v
}

async function access(initial) {
  const token = (await request('POST', api + 'tokens', 201, { name: 'qa-hist-' + key, role: 'read', days: 1 })).json()
  assert(token.id && token.token)
  secrets.push(token.token)
  const reader = { Authorization: 'Bearer ' + token.token }
  try {
    for (const path of [history, metrics]) {
      await request('GET', path, 401, undefined, {})
      await request('GET', path, 403, undefined, reader)
    }
    await put(initial, 403, reader)
    await put(initial, 403, { Cookie: admin.Cookie })
    await put(initial, 403, { ...admin, Origin: 'https://other.invalid' })
    for (const range of ['', '0', '6h', '31d', '1H', '1h%20', '1h&range=7d']) {
      await request('GET', history + '?range=' + range, 400)
    }
    await scrape({ Authorization: 'Basic ' + basic })
  } finally { await request('DELETE', api + 'tokens/' + token.id, 204) }
}

const active = report => report.alerts.filter(alert => alert.code === 'requests' && !alert.resolved)
const limits = { cpuPercent: 100, databaseMs: 60000, requests5m: 1000000000 }
async function thresholds(initial) {
  for (const [field, max] of Object.entries(limits)) {
    assert.equal(initial[field], 0, 'Frische Testinstanz ohne neue Grenzwerte erwartet.')
    for (const bad of [-1, max + 1, 0.1, '1', null, false]) await put({ ...initial, [field]: bad }, 400)
  }
  assert.deepEqual((await get(monitor)).settings, initial)
  await put({ ...initial, ...limits })
  await put(initial, 409)
  const high = (await get(monitor)).settings
  for (const [field, max] of Object.entries(limits)) assert.equal(high[field], max)
  const legacy = { ...high }
  for (const field of Object.keys(limits)) delete legacy[field]
  await put(legacy)
  const saved = (await get(monitor)).settings
  assert.notEqual(saved.revision, high.revision)
  assert.deepEqual(saved, { ...high, revision: saved.revision })
  const before = await scrape()
  assert.equal(before.threshold_http_requests_5m, limits.requests5m)
  assert.equal(before.threshold_database_seconds, 60)
  assert.equal(before.threshold_cpu_percent, 100)
  const target = before.http_requests_5m + 1
  await put({ ...saved, cpuPercent: 0, databaseMs: 1234, requests5m: target })
  assert.equal(active(await get(monitor)).length, 0)
  await get(api + 'overview?marker=' + marker)
  const report = await get(monitor)
  assert.equal(active(report).length, 1)
  const [alarm] = active(report)
  assert.equal(alarm.severity, 'warning')
  const measured = await scrape()
  assert.equal(report.requests5m, target)
  assert.equal(report.errors5xx5m, measured.http_errors_5xx_5m)
  assert.equal(report.activeAlerts, measured.alerts_active)
  assert(percent(report.heapPercent) && percent(report.diskPercent))
  assert.equal(measured.http_requests_5m, target)
  assert.equal(measured.threshold_http_requests_5m, target)
  assert.equal(measured.threshold_database_seconds, 1.234)
  assert.equal(measured.threshold_cpu_percent, 0)
  assert.equal(measured.alerts_active, report.alerts.filter(a => !a.resolved).length)
  await request('POST', monitor + '/alerts/' + alarm.id + '/ack', 204, {})
  const marked = await scrape()
  assert.equal(marked.alerts_active, measured.alerts_active)
  assert.equal(marked.alerts_unread, measured.alerts_unread - 1)
  await put({ ...report.settings, requests5m: 0 })
  const cleared = await get(monitor)
  assert.equal(active(cleared).length, 0)
  assert(cleared.alerts.some(a => a.id === alarm.id && iso(a.acknowledged) && iso(a.resolved)))
  await put({ ...cleared.settings, requests5m: 1 })
  const recurring = await get(monitor)
  assert.equal(active(recurring).length, 1)
  assert.notEqual(active(recurring)[0].id, alarm.id)
  assert.equal(recurring.requests, before.http_requests_total + 1, 'Monitoring verfälscht den Verkehr.')
  return recurring
}

const observations = points => points.reduce((n, p) => n + p.samples, 0)
async function nextSample(previous) {
  const deadline = performance.now() + 55000
  do {
    await sleep(1500)
    const points = await series('1h')
    if (observations(points) > previous) return points
  } while (performance.now() < deadline)
  throw new Error('Kein weiterer Messpunkt innerhalb von 55 Sekunden.')
}

async function prepare(first) {
  await access(first.settings)
  const report = await thresholds(first.settings)
  const start = await series('1h')
  await Promise.all([scrape(), scrape(), get(monitor), get(monitor + '/summary'), series('1h')])
  assert(observations(await series('1h')) <= observations(start) + 1, 'Mehrere Messpunkte durch Polling erzeugt.')
  const points = await nextSample(observations(start))
  const point = points.filter(p => p.samples).at(-1)
  assert(point.requests5m > 0 && point.alerts > 0)
  assert(points.some(p => p.samples === 0), 'Frische Instanz sollte Messlücken enthalten.')
  for (const range of [undefined, '24h', '7d', '30d']) {
    const aggregate = await series(range)
    const step = dimensions[range ?? '24h'][0] * 1000
    for (const p of points.filter(p => p.samples)) {
      const bucket = aggregate.find(a => Date.parse(a.time) === Math.floor(Date.parse(p.time) / step) * step)
      assert(bucket && bucket.samples >= p.samples)
      for (const field of fields) if (p[field] !== null) assert(bucket[field] !== null && bucket[field] >= p[field], field)
    }
  }
  assert.equal((await get(monitor)).requests, report.requests)
  await mkdir(tmp, { recursive: true })
  await writeFile(proof, JSON.stringify({ started: first.started, initial: first.settings, settings: report.settings,
    point, samples: observations(points) }), { flag: 'wx', mode: 0o600 })
}

async function restart(first) {
  assert((await lstat(proof)).isFile())
  const saved = JSON.parse(await readFile(proof, 'utf8'))
  assert(Date.parse(first.started) > Date.parse(saved.started), 'Jarbor noch nicht neu gestartet.')
  assert.deepEqual(first.settings, saved.settings)
  const existing = await series('1h')
  const retained = existing.find(p => p.time === saved.point.time)
  assert(retained && retained.samples >= saved.point.samples)
  for (const field of fields) if (saved.point[field] !== null) {
    assert(retained[field] !== null && retained[field] >= saved.point[field], field)
  }
  assert(observations(existing) >= saved.samples)
  const current = await nextSample(observations(existing))
  assert(current.filter(p => p.samples).at(-1).requests5m > 0)
  await put({ ...saved.initial, revision: first.settings.revision })
  const restored = await get(monitor)
  assert.deepEqual(restored.settings, { ...saved.initial, revision: restored.settings.revision })
  assert.equal(active(restored).length, 0)
  assert.equal((await scrape()).threshold_http_requests_5m, 0)
  await unlink(proof)
}

const status = await get(api + 'auth/status', {})
assert(status.local && !status.setup && !status.authenticated)
const login = await request('POST', api + 'auth/login', 204, credentials, ui)
const cookie = login.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(cookie)
secrets.push(cookie.split('=')[1])
admin = { ...ui, Cookie: cookie }
try {
  const ops = await get(api + 'operations')
  assert(ops.ready && !ops.externalDatabase && isAbsolute(ops.dataPath) && await realpath(ops.dataPath) === data)
  assert.equal((await get(api + 'overview')).role, 'admin')
  const first = await get(monitor)
  if (mode === 'prepare') await prepare(first)
  else await restart(first)
} finally { await request('POST', api + 'auth/logout', 204) }
console.log('Monitoring-Verlauf', mode, 'bestanden,', checks, 'HTTP-Antworten.')
