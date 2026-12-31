// Node 24. Run only on an isolated local Jarbor fixture. No upstream or provider requests.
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

const run = 'qa-security-' + randomUUID().slice(0, 12)
const account = {username:run, password:randomUUID(), role:'read'}
const credentials = {username, password}
const basic = (user, secret) => ({Authorization:'Basic ' + Buffer.from(user + ':' + secret).toString('base64')})
const admin = basic(username, password)
const browser = {Origin:server.origin, 'Sec-Fetch-Site':'same-origin', 'X-Depot-UI':'1'}
const forwarded = {Forwarded:'for=127.0.0.1'}
const api = '/api/v1/', status = api + 'auth/status', overview = api + 'overview'
const login = api + 'auth/login', logout = api + 'auth/logout'
const secrets = new Set([password, account.password, admin.Authorization])
const requests = new Set()
let created, tokenId, session, checks = 0

async function request(method, path, expected, headers = {}, body) {
  const url = new URL(path, server)
  assert.equal(url.origin, server.origin)
  const response = await fetch(url, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{...headers, ...(body && {'Content-Type':'application/json'})},
    body:JSON.stringify(body)
  })
  const text = await response.text()
  assert.equal(response.status, expected, method + ' ' + path + ' → HTTP ' + response.status + ', erwartet ' + expected)
  assert(![...secrets].some(s => text.includes(s)), 'Zugangsdaten in der HTTP-Antwort.')
  const h = response.headers
  const id = h.get('x-request-id')
  assert(id && !requests.has(id), 'Fehlende oder doppelte Request-ID')
  requests.add(id)
  assert.equal(h.get('x-content-type-options'), 'nosniff')
  assert.match(h.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
  if (path.startsWith(api) || path.startsWith('/artifactory/')) assert.match(h.get('cache-control') ?? '', /\bno-store\b/i)
  const challenge = path.startsWith('/artifactory/') && expected === 401 && !headers['Sec-Fetch-Site']
  if (challenge) assert.match(h.get('www-authenticate') ?? '', /^Basic\b.*charset="UTF-8"/i)
  else assert(!h.has('www-authenticate'), 'Unerwartete Browser-Anmeldeaufforderung')
  const cookies = h.getSetCookie()
  if (expected !== 204 || (path !== login && path !== logout)) assert(!cookies.length, 'Unerwartete Sitzung für ' + path)
  if ([400,401,403].includes(expected) && method !== 'HEAD') {
    assert.match(h.get('content-type') ?? '', /^application\/json/i)
    assert.match(text, /"message"\s*:\s*"[^"]+"/)
    const error = JSON.parse(text)
    assert.deepEqual(error.errors, [{status:expected, message:error.message}])
  }
  checks++
  return {text, cookies, csrf:h.get('x-csrf-token')}
}

const get = (path, code, auth) => request('GET', path, code, auth)
const post = (path, code, auth, body) => request('POST', path, code, auth, body)
async function read(path, headers) {
  const {text} = await get(path, 200, headers)
  try { return JSON.parse(text) } catch { throw new Error('Ungültige JSON-Antwort für ' + path) }
}
async function signIn(body, prior = {}) {
  const current = await get(status, 200, {...prior, 'X-Depot-CSRF':'fetch'})
  if(prior.Cookie) assert(current.csrf)
  else assert(!current.csrf)
  const {cookies} = await post(login, 204, {...browser, ...prior,
    ...(current.csrf && {'X-CSRF-TOKEN':current.csrf})}, body)
  const cookie = cookies.find(c => /^DEPOT_SESSION_\d+=[^;]+;/.test(c))
  assert(cookie && /;\s*HttpOnly\b/i.test(cookie) && /;\s*SameSite=Strict\b/i.test(cookie), 'Sitzungscookie fehlt oder ist ungeschützt')
  if (server.protocol === 'https:') assert(/;\s*Secure\b/i.test(cookie))
  secrets.add(cookie.split(';')[0].split('=')[1])
  const Cookie = cookie.split(';')[0]
  const {csrf} = await get(status, 200, {...browser, Cookie, 'X-Depot-CSRF':'fetch'})
  assert(csrf, 'CSRF-Header für die angemeldete Oberfläche fehlt')
  secrets.add(csrf)
  return {Cookie, 'X-CSRF-TOKEN':csrf}
}

// Operational data must only be available through Jarbor's own protected routes.
async function noManagementRoutes(headers, expected) {
  for (const path of ['/actuator', '/actuator/health', '/actuator/metrics']) {
    await get(path, expected, headers)
  }
}

async function anonymous() {
  await noManagementRoutes({}, 401)
  const initial = await read(status)
  assert(initial.local && !initial.setup && !initial.authenticated)
  const {text} = await get('/', 200)
  const entry = text.match(/src="(\/assets\/[A-Za-z0-9_-]+\.js)"/)?.[1]
  assert(entry, 'Einstiegsskript fehlt')
  for (const path of ['/index.html', '/jarbor-icon.svg', '/jarbor.svg', entry]) await get(path, 200)
  for (const path of [overview, api + 'users', status + '/extra', api + 'health/live/extra', '/login'])
    await get(path, 401, {'Sec-Fetch-Site':'same-origin'})
  await post(api + 'auth/password', 401, browser, {})
  await post(login, 400, browser, [credentials])
  await post(login, 403, {Origin:server.origin}, credentials)
  await post(login, 403, {...browser, Origin:'https://example.invalid'}, credentials)
  await post(login, 403, {...browser, 'Sec-Fetch-Site':'same-site'}, credentials)
  await post(login, 401, browser, {username:run, password:account.password})
  await post(api + 'auth/setup', 403, {...browser, ...forwarded}, account)
  for (const headers of [forwarded, {'X-Forwarded-For':'127.0.0.1'}]) {
    assert.equal((await read(status, headers)).local, false)
    await get(api + 'health/live', 401, headers)
  }
  assert.equal((await read(api + 'health/live')).status, 'up')
  await get(api + 'health/ready', 401, forwarded)
  await request('HEAD', api + 'health/live', 401)
  const maven = '/artifactory/libs-release-local/com/firma/qa/' + run + '/1/' + run + '-1.pom'
  await get(maven, 401)
  await request('HEAD', maven, 401, {Authorization:'Bearer ' + randomUUID()})
  await get(maven, 401, {'Sec-Fetch-Site':'same-origin'})
  await get(overview, 401, {Authorization:'Basic ' + Buffer.from('missing-colon').toString('base64')})
  await get(overview, 401, basic(run, randomUUID()))
  await get(overview, 401, {Authorization:'Bearer ' + randomUUID()})
}

async function protectedRoutes() {
  session = await signIn(credentials)
  await noManagementRoutes(session, 404)
  const view = await read(overview, session)
  assert.equal(view.role, 'admin')
  assert.equal((await read(status, session)).authenticated, true)
  assert.equal((await read(status, admin)).authenticated, false)
  assert.equal((await read(api + 'health/live', {...session, ...forwarded})).status, 'up')
  await get(overview, 401, {...session, Authorization:'Bearer ' + randomUUID()})
  await get(overview, 401, {...session, ...basic(run, randomUUID())})
  assert.equal((await read(overview, session)).role, 'admin')

  const check = api + 'permissions/check'
  const repo = view.repositories.find(r => r.type === 'local')?.key
  assert(repo, 'Lokales Repository für die Rechteauskunft fehlt')
  const query = {username:view.name, repo, path:'com/firma/qa/' + run + '/1/' + run + '-1.pom'}
  await post(check, 403, session, query)
  await post(check, 403, {...browser, Cookie:session.Cookie}, query)
  await post(check, 403, {...browser, ...session, 'X-CSRF-TOKEN':'invalid'}, query)
  await post(check, 403, {'X-Depot-UI':'1', Cookie:session.Cookie}, query)
  await post(check, 403, {...browser, ...session, Origin:'null'}, query)
  await post(check, 403, {...browser, ...session, 'Sec-Fetch-Site':'cross-site'}, query)
  await post(check, 403, {...admin, Origin:'https://example.invalid'}, query)
  await post(check, 200, {...browser, ...session}, query)
  await post(check, 200, admin, query)
  await post(api + 'auth/password', 403, {...browser, ...admin}, {})
  await post(logout, 403, session, {})
  assert.equal((await read(status, session)).authenticated, true)

  await post(api + 'users', 201, admin, account)
  created = true
  for (const [endpoint, body, message] of [
    ['tokens', {}, 'Ungültiger Token-Antrag'],
    ['tokens', {name:run, role:'read', days:366}, 'Ungültiger Token-Antrag'],
    ['groups', {name:'-invalid', members:[]}, 'Ungültiger Gruppenname']
  ]) {
    const invalid = await post(api + endpoint, 400, {...browser, ...session}, body)
    assert.equal(JSON.parse(invalid.text).message, message)
  }
  const {text} = await post(api + 'tokens', 201, admin, {name:run, role:'read', days:1})
  let token
  try { ({id:tokenId, token} = JSON.parse(text)) } catch { throw new Error('Token-Antwort ungültig') }
  assert(tokenId && token)
  secrets.add(token)
  const bearer = {Authorization:'Bearer ' + token}
  assert.equal((await read(overview, basic('maven', token))).role, 'read')
  assert.equal((await read(overview, {...session, ...bearer})).role, 'read')
  await get(api + 'users', 403, {...session, ...bearer})
  await get(api + 'health/live', 403, {...bearer, ...forwarded})
  await post(check, 403, bearer, query)
  assert.equal((await read(overview, session)).role, 'admin')

  const old = session
  session = await signIn({username:account.username, password:account.password}, {Cookie:old.Cookie})
  await noManagementRoutes(session, 404)
  assert(session.Cookie !== old.Cookie, 'Anmeldung muss die Sitzungs-ID wechseln')
  await post(logout, 403, {...browser, Cookie:session.Cookie, 'X-CSRF-TOKEN':old['X-CSRF-TOKEN']}, {})
  await get(overview, 401, old)
  assert.equal((await read(overview, session)).role, 'read')
  for (const path of ['users','groups','permissions','tokens','storage','settings','operations','webhooks',
    'monitoring/summary','backups','maintenance']) await get(api + path, 403, session)
  await post(check, 403, {...browser, ...session}, query)
  for (const endpoint of ['tokens','groups']) await post(api + endpoint, 403, {...browser, ...session}, {})
  await post(logout, 204, {...browser, ...session}, {})
  await get(overview, 401, session)
  session = undefined
  assert.equal((await read(overview, bearer)).role, 'read')
  await request('DELETE', api + 'tokens/' + tokenId, 204, admin)
  tokenId = undefined
  await get(overview, 401, bearer)
}

await anonymous()
try {
  await protectedRoutes()
} finally {
  const cleanup = []
  if (session) cleanup.push(post(logout, 204, {...browser, ...session}, {}))
  if (tokenId) cleanup.push(request('DELETE', api + 'tokens/' + tokenId, 204, admin))
  if (created) cleanup.push(request('DELETE', api + 'users/' + run, 204, admin))
  const results = await Promise.allSettled(cleanup)
  assert(results.every(r => r.status === 'fulfilled'), 'QS-Zugänge konnten nicht vollständig entfernt werden')
}
console.log('Spring Security: ' + checks + ' HTTP-Prüfungen bestanden. Browser, Basic, Bearer, Maven und Verwaltungsrechte geprüft.')
