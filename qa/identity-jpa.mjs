// Node 24. Disposable loopback fixture only. No external repositories or permanent uploads.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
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

const run = 'qa-id-' + randomUUID().slice(0, 12)
const owner = run + '-user', group = run + '-group', repo = run + '-local'
const original = randomUUID(), passwords = [randomUUID(), randomUUID()]
const secrets = new Set([password, original, ...passwords])
const tokens = new Set()
let admin, accountCreated, groupCreated, repository, checks = 0

async function request(method, path, expected, body, auth = admin) {
  const url = new URL('/api/v1/' + path, server)
  assert.equal(url.origin, server.origin)
  const response = await fetch(url, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{...auth, Origin:server.origin, 'X-Depot-UI':'1', ...(body && {'Content-Type':'application/json'})},
    body:JSON.stringify(body)
  })
  const text = await response.text()
  assert([expected].flat().includes(response.status), method + ' ' + path + ' → HTTP ' + response.status + ', erwartet ' + expected)
  assert(![...secrets].some(s => text.includes(s)) && !/"(?:password_?hash|digest)"\s*:/i.test(text),
    'Vertrauliche Daten in einer HTTP-Antwort.')
  checks++
  let result
  if (text && response.ok) {
    try { result = JSON.parse(text) } catch { throw new Error('Ungültige JSON-Antwort für ' + path) }
  }
  return {status:response.status, result, headers:response.headers}
}
const get = async (path, auth) => (await request('GET', path, 200, undefined, auth)).result
const team = async () => (await get('groups')).find(g => g.name === group)
const basic = secret => ({Authorization:'Basic ' + Buffer.from(owner + ':' + secret).toString('base64')})
function session({headers}) {
  const cookie = headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=[^;]+;/.test(s))
  assert(cookie, 'Sitzungscookie fehlt')
  const Cookie = cookie.split(';')[0]
  secrets.add(Cookie.split('=')[1])
  return {Cookie}
}
const login = async (username, password) => session(await request('POST', 'auth/login', 204, {username, password}, {}))
const role = (role, expected) => request('PUT', 'users/' + owner.toUpperCase(), expected, {previousRole:'scoped', role})
async function issue(name, expected) {
  const {status, result} = await request('POST', 'tokens', expected, {name, owner, repo, role:'deploy', prefix:'', days:1})
  if (status === 400) return
  assert(result)
  assert.deepEqual(Object.keys(result).sort(), ['id','token'])
  assert(result.id && result.token)
  tokens.add(result.id)
  secrets.add(result.token)
  secrets.add(createHash('sha256').update(result.token).digest('hex'))
  return {Authorization:'Bearer ' + result.token}
}

async function setup() {
  const account = {username:owner, password:original, role:'scoped'}
  const creations = await Promise.all([0,1].map(async () => {
    const {status} = await request('POST', 'users', [201,409], account)
    if (status === 201) accountCreated = true
    return status
  }))
  assert.deepEqual(creations.sort(), [201,409])
  repository = (await request('POST', 'repositories', 201, {key:repo, type:'local', policy:'mixed'})).result
  const initial = (await request('POST', 'groups', 201, {name:group, description:'Start', members:[owner]})).result
  groupCreated = true
  const edits = await Promise.all(['A','B'].map(description =>
    request('PUT', 'groups/' + group, [200,409], {...initial, description})))
  assert.deepEqual(edits.map(e => e.status).sort(), [200,409])
  const saved = await team()
  assert.deepEqual(saved, edits.find(e => e.status === 200).result)
  assert(saved.revision > initial.revision)
  assert.deepEqual(saved.members, [owner])

  const rule = {subject:owner, subjectType:'user', repo, prefix:''}
  const grants = await Promise.all(['deploy','overwrite'].map(level =>
    request('POST', 'permissions', [201,409], {...rule, level})))
  assert.deepEqual(grants.map(g => g.status).sort(), [201,409])
  // Deletion is independent of publication even for the same recipient and prefix.
  await request('POST', 'permissions', 201, {...rule, level:'remove'})
  await request('POST', 'permissions', 201, {...rule, subject:group, subjectType:'group', level:'read'})
  return saved
}

async function changePassword() {
  const sessions = [await login(owner.toUpperCase(), original), await login(owner, original)]
  // Depending on scheduling, a stale request fails in the filter, recheck or conditional UPDATE.
  const changes = await Promise.all(passwords.map((newPassword, i) =>
    request('POST', 'auth/password', [204,401,403,409], {currentPassword:original, newPassword}, sessions[i])))
  assert.equal(changes.filter(c => c.status === 204).length, 1)
  const winner = changes.findIndex(c => c.status === 204)
  const current = session(changes[winner])
  for (const old of sessions) await request('GET', 'overview', 401, undefined, old)
  for (const stale of [original, passwords[1-winner]]) await request('GET', 'overview', 401, undefined, basic(stale))
  assert.equal((await get('overview', basic(passwords[winner]))).name, owner)
  assert.deepEqual((await get('overview', current)).removable, [repo])
  return current
}

async function changeRole(current, saved) {
  const bound = await issue(run + '-bound', 201)
  await role('scoped', 204)
  assert.deepEqual((await get('overview', current)).writable, [repo])
  const tokenView = await get('overview', bound)
  assert.deepEqual(tokenView.writable, [repo])
  assert.deepEqual(tokenView.removable, [])
  const listed = (await get('tokens')).find(t => tokens.has(t.id))
  assert.equal(listed.owner, owner)
  assert.match(listed.expires, /^\d{4}-\d{2}-\d{2}T/)
  assert(Date.parse(listed.expires) > Date.now())
  assert.deepEqual(Object.keys(listed).sort(), ['expires','id','name','owner','prefix','repo','role'])

  // Issuance may precede the role change or fail its scoped-owner check. No token may survive.
  const roles = ['deploy','read']
  const [updates, concurrent] = await Promise.all([
    Promise.all(roles.map(next => role(next, [204,409]))),
    issue(run + '-race', [201,400])
  ])
  assert.deepEqual(updates.map(r => r.status).sort(), [204,409])
  const winner = roles[updates.findIndex(r => r.status === 204)]
  assert.deepEqual((await get('users')).filter(u => u.username === owner), [{username:owner, role:winner}])
  assert.deepEqual(await team(), saved)
  assert.equal((await get('auth/status', current)).authenticated, false)
  await request('GET', 'overview', 401, undefined, current)
  await request('GET', 'overview', 401, undefined, bound)
  if (concurrent) await request('GET', 'overview', 401, undefined, concurrent)
  else await issue(run + '-after', 400)
  assert(!(await get('tokens')).some(t => t.owner === owner || tokens.has(t.id)))
  const rules = (await get('permissions')).filter(p => p.repo === repo)
  assert.deepEqual(rules.map(p => p.subject), [group])
  const audit = (await get('activities?q=' + run)).items
  for (const action of ['CREATE_USER','UPDATE_GROUP','CHANGE_PASSWORD','UPDATE_ROLE'])
    assert.equal(audit.filter(e => e.action === action).length, 1, action)
  assert.equal(audit.filter(e => e.action === 'GRANT').length, 3)
  assert.equal(audit.filter(e => e.action === 'CREATE_TOKEN').length, tokens.size)
}

const status = await get('auth/status')
assert(status.local && !status.setup && !status.authenticated)
admin = await login(username, password)
try {
  assert.equal((await get('overview')).role, 'admin')
  const saved = await setup()
  await changeRole(await changePassword(), saved)
} finally {
  try {
    if (accountCreated) await request('DELETE', 'users/' + owner, 204)
    if (groupCreated) await request('DELETE', 'groups/' + group + '?revision=' + (await team()).revision, 204)
    if (tokens.size) for (const t of await get('tokens')) {
      if (tokens.has(t.id)) await request('DELETE', 'tokens/' + t.id, 204)
    }
    if (repository) await request('DELETE', 'repositories/' + repo + '?revision=' + repository.revision, 204)
  } finally {
    await request('POST', 'auth/logout', 204, {})
  }
}
console.log('Identity-JPA: ' + checks + ' HTTP-Prüfungen bestanden. Konkurrenz, Rechte, Sitzungen, Tokens und Audit geprüft.')
