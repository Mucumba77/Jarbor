// Node 24. Local disposable fixture only. No upstreams, downloads or shared repositories.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'

const { DEPOT_QA_FIXTURE, DEPOT_URL, DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env
assert(DEPOT_QA_FIXTURE === '1' && username && password, 'Lokale QS-Instanz mit Adminzugang erforderlich.')
const server = new URL(DEPOT_URL)
assert(['http:', 'https:'].includes(server.protocol) && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && server.pathname === '/' && !server.username && !server.password && !server.search && !server.hash)
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && process.env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv, process.env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')))
if (server.hostname === 'localhost') {
  const addresses = await lookup('localhost', {all:true})
  assert(addresses.length && addresses.every(x => ['127.0.0.1', '::1'].includes(x.address)))
}

const run = 'qa-jpa-' + randomUUID().slice(0, 12)
const a = run + '-a', b = run + '-b', group = run + '-group'
const own = new Set()
let cookie, tokenId, checks = 0

async function request(method, path, expected, body) {
  const url = new URL('/api/v1/' + path, server)
  assert.equal(url.origin, server.origin)
  const response = await fetch(url, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{ ...(cookie && {Cookie:cookie}), Origin:server.origin, 'X-Depot-UI':'1',
      ...(body && {'Content-Type':'application/json'}) },
    body:JSON.stringify(body)
  })
  const text = await response.text()
  assert([expected].flat().includes(response.status), method + ' ' + path + ' → HTTP ' + response.status + ', erwartet ' + expected)
  assert(!text.includes(password), 'Passwort in Antwort')
  checks++
  if (path === 'auth/login') {
    cookie = response.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
    assert(cookie, 'Sitzungscookie fehlt')
  }
  return {status:response.status, result:text && response.ok ? JSON.parse(text) : undefined}
}
const get = async path => (await request('GET', path, 200)).result
const repo = async key => (await get('overview')).repositories.find(r => r.key === key)
const usage = async key => (await get('storage')).repositories.find(r => r.key === key)
const put = (r, changes, status = 200) => request('PUT', 'repositories/' + r.key, status, {...r, ...changes})
const quota = (r, quotaBytes, status = 204) =>
  request('PUT', 'storage/quota', status, {repo:r.key, revision:r.revision, quotaBytes})
async function create(body) {
  const {result} = await request('POST', 'repositories', 201, body)
  own.add(body.key)
  assert.equal(result.key, body.key)
  assert(!('instanceId' in result || 'credential' in result || 'options' in result))
  return result
}
async function drop(r, status = 204) {
  assert(own.has(r.key))
  await request('DELETE', 'repositories/' + r.key + '?revision=' + r.revision, status)
  if (status === 204) own.delete(r.key)
}

async function revisions() {
  const body = {key:a, type:'local', policy:'mixed', description:'Ausgangsstand'}
  const initial = await create(body)
  assert.equal(initial.revision, 1)
  await request('POST', 'repositories', 409, body)
  const before = await usage(a)
  assert.equal(before.quotaBytes, 0)
  assert(before.revision)
  const limits = [4096, 8192]
  const writes = await Promise.all(limits.map(limit => quota(before, limit, [204, 409])))
  assert.deepEqual(writes.map(r => r.status).sort(), [204, 409])
  const saved = await usage(a)
  assert.equal(saved.quotaBytes, limits[writes.findIndex(r => r.status === 204)])
  assert.notEqual(saved.revision, before.revision)
  assert.equal((await repo(a)).revision, initial.revision)

  const names = ['Entwurf A', 'Entwurf B']
  const edits = await Promise.all(names.map(description => put(initial, {description}, [200, 409])))
  assert.deepEqual(edits.map(r => r.status).sort(), [200, 409])
  const winner = edits.findIndex(r => r.status === 200)
  const changed = edits[winner].result
  assert.equal(changed.description, names[winner])
  assert.equal(changed.revision, initial.revision + 1)
  assert.equal((await repo(a)).description, changed.description)
  const unchanged = (await put(changed, {})).result
  assert.equal(unchanged.revision, changed.revision + 1)
  const current = (await request('PATCH', 'repositories/' + a, 200,
    {revision:unchanged.revision, enabled:unchanged.enabled})).result
  assert.equal(current.revision, unchanged.revision + 1)
  assert.deepEqual(await usage(a), saved)
  await quota(before, 42, 409)
  const history = await get('activities?repo=' + a)
  assert.deepEqual(history.items.map(row => row.action), ['ENABLE', 'UPDATE_REPO', 'UPDATE_REPO', 'QUOTA', 'CREATE_REPO'])

  // Both writers address the same row but have independent revision tokens.
  const description = 'Konfiguration und Quote parallel'
  const limit = 12288
  const [edit] = await Promise.all([put(current, {description}), quota(saved, limit)])
  const persisted = await repo(a)
  const updatedQuota = await usage(a)
  assert.equal(persisted.description, description)
  assert.equal(persisted.revision, current.revision + 1)
  assert.equal(edit.result.revision, persisted.revision)
  assert.equal(updatedQuota.quotaBytes, limit)
  assert(updatedQuota.revision && updatedQuota.revision !== saved.revision)
  await put(current, {description:'veraltet'}, 409)
  await quota(saved, 42, 409)
  return {current:persisted, saved:updatedQuota}
}

async function references(current, saved) {
  await create({key:b, type:'local', policy:'release'})
  const virtual = await create({key:group, type:'virtual', members:[b, a]})
  assert.deepEqual((await repo(group)).members, [b, a])
  await drop(current, 409)
  const ordered = (await put(virtual, {members:[a, b]})).result
  assert.deepEqual(ordered.members, [a, b])
  await put(ordered, {members:[b, b]}, 400)
  await put(ordered, {members:[group]}, 400)
  assert.deepEqual((await repo(group)).members, [a, b])
  await drop(ordered)
  tokenId = (await request('POST', 'tokens', 201, {name:run, role:'deploy', repo:a, prefix:'', days:1})).result.id
  assert(tokenId)
  await drop(current, 409)
  await request('DELETE', 'tokens/' + tokenId, 204)
  tokenId = undefined
  await drop(current)
  assert.equal(await repo(a), undefined)
  const again = await create({key:a, type:'local', policy:'snapshot'})
  assert.equal(again.revision, current.revision + 1)
  const reset = await usage(a)
  assert.equal(reset.quotaBytes, 0)
  assert.notEqual(reset.revision, saved.revision)
  await drop(current, 409)
  await put(current, {description:'veraltet'}, 409)
  await quota(saved, 42, 409)
  assert.equal((await repo(a)).policy, 'snapshot')
  assert.deepEqual(await usage(a), reset)
}

const status = await get('auth/status')
assert(status.local && !status.setup && !status.authenticated)
await request('POST', 'auth/login', 204, {username, password})
try {
  assert.equal((await get('overview')).role, 'admin')
  const {current, saved} = await revisions()
  await references(current, saved)
} finally {
  try {
    if (tokenId) await request('DELETE', 'tokens/' + tokenId, 204)
    for (const key of [group, a, b]) if (own.has(key)) await drop(await repo(key))
  } finally {
    await request('POST', 'auth/logout', 204, {})
  }
}
console.log('Repository-JPA: ' + checks + ' HTTP-Prüfungen bestanden. Revisionen, Quoten, Audit, Reihenfolge und Referenzschutz geprüft.')
