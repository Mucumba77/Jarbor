// Node 24, JDK 21, Chrome, playwright-core und axe-core. Nur auf isolierten QA-Instanzen.
// Nur für die Testinstanz den lokalen Anbieter mit DEPOT_PRIVATE_HOSTS=localhost:18444 zulassen.
// DEPOT_OIDC_ISSUER=https://localhost:18444/oidc, DEPOT_OIDC_ORIGIN=DEPOT_URL,
// DEPOT_OIDC_CLIENT_ID=jarbor-qa, DEPOT_OIDC_CERTIFICATE=oidc.pem, DEPOT_OIDC_SECRET
// als dediziertes Testgeheimnis. DEPOT_OIDC_GROUPS={"engineering":"qa-oidc"}.
// Die Anmeldung verwendet einen lokalen simulierten Identitätsdienst, keine echten Konten.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto'
import {lstat,mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {withReceiver} from './fixtures/receiver.mjs'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const data=await realpath(env.DEPOT_DATA), marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile() && marker.nlink===1)
const secret=env.DEPOT_OIDC_SECRET, client='jarbor-qa', issuer='https://localhost:18444/oidc'
assert(secret && secret.length>=16,'Dediziertes Testgeheimnis für den lokalen OIDC-Client fehlt.')
const require=createRequire(import.meta.url), {chromium}=require('playwright-core')
const folder=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','oidc-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'review-'))
console.log(out)

const api='/api/v1/', start=base+api+'auth/oidc/start', callback=base+api+'auth/oidc/callback'
const group='qa-oidc', repo='qa-oidc-'+randomUUID().slice(0,8), prefix='org/qa/team'
const asset='/artifactory/'+repo+'/'+prefix+'/app/1/app-1.jar'
const subject=randomUUID(), kid=randomUUID()
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const wrong=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey
const jwks={keys:[{...publicKey.export({format:'jwk'}),kid,use:'sig',alg:'RS256'}]}
const discovery={
  issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',
  response_types_supported:['code'],grant_types_supported:['authorization_code'],subject_types_supported:['public'],
  scopes_supported:['openid','groups'],token_endpoint_auth_methods_supported:['client_secret_basic'],
  id_token_signing_alg_values_supported:['RS256'],code_challenge_methods_supported:['S256']
}
const grants=new Map(), codes=new Map(), states=new Set(), nonces=new Set()
const sensitive=[secret,env.DEPOT_PASSWORD]
let admin,ownGroup=false,providerError,checks=0,exchanges=0
function privateResponse(data){
  assert(!sensitive.some(s=>data.includes(s)),'Geheimnis in HTTP-Antwort.')
}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
function identity({nonce,mode}){
  const issued=Math.floor(Date.now()/1000)
  const claims={iss:issuer,aud:client,sub:subject,iat:issued,exp:issued+600,nonce,
    groups:['engineering','unmapped'],preferred_username:env.DEPOT_USERNAME}
  if(mode==='issuer')claims.iss=issuer+'/other'
  if(mode==='audience')claims.aud='other-qa-client'
  if(mode==='expired'){claims.iat-=3600;claims.exp-=3600}
  if(mode==='nonce')claims.nonce=randomUUID()
  if(mode==='no-groups')claims.groups=[]
  if(mode==='unmapped')claims.groups=['unmapped']
  const value=encode({alg:'RS256',kid,typ:'JWT'})+'.'+encode(claims)
  const jwt=value+'.'+sign('RSA-SHA256',Buffer.from(value),mode==='signature'?wrong:privateKey).toString('base64url')
  sensitive.push(jwt)
  return jwt
}
function authorize(url,mode){
  assert.equal(url.origin+url.pathname,discovery.authorization_endpoint)
  const p=url.searchParams
  assert.equal(p.get('response_type'),'code')
  assert.equal(p.get('client_id'),client)
  assert.equal(p.get('redirect_uri'),callback)
  assert.deepEqual(p.get('scope').split(' ').sort(),['groups','openid'])
  assert(!p.has('client_secret') && !p.has('code_verifier'))
  assert.equal(p.get('code_challenge_method'),'S256')
  const nonce=p.get('nonce'),state=p.get('state'),challenge=p.get('code_challenge')
  assert(nonce&&nonce.length>=20&&!nonces.has(nonce))
  assert(state&&state.length>=20&&!states.has(state))
  assert(challenge&&/^[A-Za-z0-9_-]{43}$/.test(challenge))
  nonces.add(nonce)
  states.add(state)
  const code=randomUUID()
  codes.set(code,{nonce,mode,challenge})
  sensitive.push(code)
  const dest=new URL(callback)
  dest.searchParams.set('state',mode==='state'?randomUUID():state)
  if(mode==='denied')dest.searchParams.set('error','access_denied')
  else dest.searchParams.set('code',code)
  return dest
}
async function provider(req,res){
  const respond=payload=>res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(payload))
  try{
    assert(!req.headers.cookie)
    if(req.method==='GET'){
      assert(!req.headers.authorization)
      if(req.url==='/oidc/.well-known/openid-configuration')return respond(discovery)
      if(req.url==='/oidc/jwks')return respond(jwks)
      assert.fail('Unerwarteter OIDC-Endpunkt')
    }
    assert.equal(req.method,'POST')
    assert.equal(req.url,'/oidc/token')
    assert.match(req.headers['content-type'],/^application\/x-www-form-urlencoded\b/)
    const encoded=new URLSearchParams({secret}).toString().slice('secret='.length)
    assert(req.headers.authorization==='Basic '+Buffer.from(client+':'+encoded).toString('base64'),'Ungültige OIDC-Clientauthentifizierung.')
    const parts=[]
    for await(const part of req)parts.push(part)
    const p=new URLSearchParams(Buffer.concat(parts).toString())
    assert.equal(p.get('grant_type'),'authorization_code')
    assert(!p.has('client_secret'))
    assert.equal(p.get('redirect_uri'),callback)
    const params=codes.get(p.get('code'))
    assert(params&&codes.delete(p.get('code')),'Fehlender oder wiederholter Testcode.')
    const verifier=p.get('code_verifier')
    assert(verifier&&verifier.length>=43&&verifier.length<=128)
    assert(createHash('sha256').update(verifier).digest('base64url')===params.challenge,'PKCE-Abgleich fehlgeschlagen.')
    exchanges++
    const access=randomUUID()
    sensitive.push(access)
    const tokens={token_type:'Bearer',access_token:access,expires_in:600,id_token:identity(params)}
    if(params.mode==='missing-access') delete tokens.access_token
    if(params.mode==='missing-id') delete tokens.id_token
    if(params.mode==='duplicate-token'){
      const json=JSON.stringify(tokens)
      return res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
        .end(json.slice(0,-1)+',"id_token":'+JSON.stringify(tokens.id_token)+'}')
    }
    respond(tokens)
  }catch(err){
    providerError??=err
    res.writeHead(400).end()
  }
}

async function request(method,path,status,body){
  const binary=Buffer.isBuffer(body)
  assert(path.startsWith(api)||path===asset)
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(20000),redirect:'error',
    headers:{Origin:base,'X-Depot-UI':'1',...(binary?{}:{'Content-Type':'application/json'}),...admin},
    body:binary?body:JSON.stringify(body)})
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status)
  const bytes=Buffer.from(await response.arrayBuffer())
  privateResponse(bytes)
  checks++
  if(path===api+'auth/login'){
    const cookie=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
    assert(cookie)
    admin={Cookie:cookie}
    sensitive.push(cookie.split('=')[1])
  }
  if(bytes.length)return JSON.parse(bytes.toString())
}
const get=path=>request('GET',api+path,200)
async function grant(level='read'){
  const p=await request('POST',api+'permissions',201,{subjectType:'group',subject:group,repo,level,prefix})
  assert(p.id)
  grants.set(p.id,p)
  return p
}
async function revoke(p){
  assert(grants.has(p.id))
  await request('DELETE',api+'permissions/'+p.id,204)
  grants.delete(p.id)
}
async function createGroup(){
  await request('POST',api+'groups',201,{name:group,description:repo,members:[]})
  ownGroup=true
}
async function deleteGroup(){
  const team=(await get('groups')).find(g=>g.name===group)
  assert(ownGroup&&team?.description===repo&&!team.members.length)
  await request('DELETE',api+'groups/'+group+'?revision='+team.revision,204)
  ownGroup=false
  grants.clear() // Group deletion also deletes its permission rules.
}
async function setup(){
  const state=await get('auth/status')
  assert(state.local&&!state.setup&&!state.authenticated&&state.oidc,'Eine eingerichtete lokale OIDC-Testinstanz ist erforderlich.')
  await request('POST',api+'auth/login',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD})
  const ops=await get('operations')
  assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
  assert.equal((await get('overview')).role,'admin')
  assert(!(await get('groups')).some(g=>g.name===group),'Die lokale Testgruppe muss frei sein.')
  await createGroup()
  await request('POST',api+'repositories',201,{key:repo,type:'local',policy:'release'})
  await request('PUT',asset,201,Buffer.from(repo))
}
async function cleanup(){
  try{
    for(const rule of grants.values())await revoke(rule)
    if(ownGroup)await deleteGroup()
  }finally{if(admin)await request('POST',api+'auth/logout',204,{})}
}

async function local(ctx,path,status,checkContent=true){
  const u=new URL(path,base)
  assert(u.origin===base)
  const response=await ctx.request.get(u.href,{maxRedirects:0,timeout:30000})
  if(providerError)throw providerError
  assert.equal(response.status(),status,'GET '+u.pathname+' → HTTP '+response.status())
  if(checkContent)privateResponse(await response.body())
  checks++
  return response
}
async function failedAuth(browser,mode){
  const ctx=await browser.newContext()
  try{
    const first=await local(ctx,start,302,false)
    const dest=authorize(new URL(first.headers().location),mode)
    const before=exchanges
    const result=await local(ctx,dest,302,false)
    const redirect=new URL(result.headers().location,base)
    assert(redirect.href===base+'/?oidc=error','Fehlerhafte Anmeldung muss auf eine neutrale Fehlerseite führen.')
    assert.equal(exchanges-before,['state','denied'].includes(mode)?0:1)
    await local(ctx,api+'overview',401)
    const state=await (await local(ctx,api+'auth/status',200)).json()
    assert(!state.authenticated)
  }finally{await ctx.close()}
}
async function assertRevoked(ctx){
  await local(ctx,api+'overview',401)
  await local(ctx,asset,401)
}
async function rejectedCallback(ctx,dest){
  const before=exchanges
  const result=await local(ctx,dest,302,false)
  assert.equal(new URL(result.headers().location,base).href,base+'/?oidc=error')
  assert.equal(exchanges,before,'Ungebundener oder verbrauchter Callback darf keinen Code-Austausch starten')
  await local(ctx,api+'overview',401)
}

async function loginAgain(ctx,name,other){
  const first=await local(ctx,start,302,false)
  const dest=authorize(new URL(first.headers().location),'login')
  const loginCookie=async browser=>(await browser.cookies(base)).find(c=>c.name.endsWith('JarborLogin'))
  const binding=await loginCookie(ctx)
  assert(binding && binding.httpOnly && binding.sameSite==='Lax')
  if(other){
    assert.equal(await loginCookie(other),undefined)
    await rejectedCallback(other,dest) // No binding cookie.
    await local(other,start,302,false)
    const foreign=await loginCookie(other)
    assert(foreign && foreign.value!==binding.value)
    await rejectedCallback(other,dest) // Binding belongs to a different flow.
  }
  const response=await local(ctx,dest,302,false)
  if(other){
    // Even the original binding must be unusable after the callback succeeded.
    await other.addCookies([binding])
    await rejectedCallback(other,dest)
    await other.clearCookies()
    console.log('Fehlende, fremde und bereits verwendete Browserbindung abgewiesen.')
  }
  assert(new URL(response.headers().location,base).href===base+'/')
  const me=await (await local(ctx,api+'overview',200)).json()
  assert.equal(me.name,name)
  assert.equal(me.role,'scoped')
  assert.equal(await (await local(ctx,asset,200)).text(),repo)
}
async function groupLifecycle(browser,name){
  const previous=await browser.newContext(),fresh=await browser.newContext()
  try{
    await loginAgain(previous,name,fresh)
    await deleteGroup()
    await assertRevoked(previous)
    await failedAuth(browser,'login') // IdP still sends engineering, but its local group is absent.
    await createGroup()
    await grant()
    await assertRevoked(previous)
    await loginAgain(fresh,name)
    await assertRevoked(previous)
    await failedAuth(browser,'unmapped')
    await assertRevoked(fresh)
    console.log('Gruppenlöschung widerruft Sitzungen. Wiederanlage erfordert erneute Anmeldung. Fremdgruppen bleiben ohne Zugriff.')
  }finally{await previous.close();await fresh.close()}
}
async function loginView(page,width){
  await page.goto(base)
  await page.locator('#username').waitFor()
  const link=page.getByRole('link',{name:'Mit Firmenkonto anmelden',exact:true})
  await link.waitFor()
  assert.equal(await link.getAttribute('href'),api+'auth/oidc/start')
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({path:join(out,width+'-anmeldung.png')})
  const result=await page.evaluate(async()=>({
    overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
    violations:(await window.axe.run(document.querySelector('main'),{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
    })).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])
  }))
  assert(!result.overflow)
  assert.deepEqual(result.violations,[])
  return link
}
async function interactive(browser){
  const contexts=[]
  for(const [width,height] of [[1440,940],[390,844],[320,700]]){
    const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
      isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
    contexts.push(ctx)
    await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
    let dest,approval
    await ctx.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url())
      // Playwright does not route the second URL of an HTTP redirect. Fetch the
      // real /start response with this context's cookie jar, then navigate to
      // the simulated consent page separately. No global TLS exception.
      if(u.href===start){
        try{
          const first=await local(ctx,start,302,false)
          approval=new URL(first.headers().location)
          assert(approval.origin+approval.pathname===discovery.authorization_endpoint)
          return await route.fulfill({contentType:'text/html',body:'<title>QA OIDC</title>'})
        }catch(e){providerError??=e;return route.abort()}
      }
      if(u.origin===base)return route.continue()
      // Only the IdP's consent page is simulated in the browser. The server
      // itself must contact discovery, token and JWKS over certificate-checked TLS.
      if(u.origin+u.pathname===discovery.authorization_endpoint&&req.method()==='GET'){
        try{
          dest=authorize(u,'login')
          return await route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA IdP</title><a href="'+
            dest.href.replaceAll('&','&amp;')+'">Freigeben</a>'})
        }catch(e){providerError??=e}
      }
      return route.abort()
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(20000)
    const button=await loginView(page,width)
    if(width!==1440){await ctx.close();continue}
    const startResponse=page.waitForResponse(r=>r.url()===start)
    await button.focus()
    await page.keyboard.press('Enter')
    await startResponse
    if(providerError)throw providerError
    await page.waitForURL(start)
    await page.goto(approval.href)
    await page.getByText('Freigeben').waitFor()
    const redirect=page.waitForResponse(r=>r.url().startsWith(callback+'?'))
    await page.getByText('Freigeben').click()
    const response=await redirect
    if(providerError)throw providerError
    assert.equal(response.status(),302)
    assert(new URL(response.headers().location,base).href===base+'/','Anmeldung wurde nicht angenommen.')
    await page.locator('.workspace').waitFor()
    const view=await (await local(ctx,api+'overview',200)).json()
    assert.equal(view.role,'scoped')
    assert.equal(view.federated,true)
    assert.match(view.name,/^oidc:/)
    assert.deepEqual(view.repositories.map(r=>r.key),[repo])
    assert.equal(await (await local(ctx,asset,200)).text(),repo)
    await local(ctx,api+'users',403)
    await local(ctx,api+'webhooks',403)
    assert.equal((await (await local(ctx,api+'auth/status',200)).json()).authenticated,true)
    assert(!await page.locator('a[href="#users"]').count())
    assert(!await page.getByRole('button',{name:'Passwort ändern'}).count())
    console.log('Anmeldung im Browser mit PKCE, Nonce, RS256, TLS und beschränkter Gruppenzuordnung OK.')
  }
  return contexts[0]
}

async function run(browser){
  const rule=await grant()
  const active=await interactive(browser)
  try{
    console.log('Login-Seite bei 1440, 390 und 320 Pixeln mit axe geprüft.')
    await revoke(rule)
    await local(active,asset,404)
    assert.equal((await (await local(active,api+'overview',200)).json()).repositories.length,0)
    const deploy=await grant('deploy')
    await local(active,asset,200)
    const write=async(path,status)=>{
      const result=await sessionRequest(active, 'put', base+path,{data:Buffer.from(repo),headers:{Origin:base,'X-Depot-UI':'1'},maxRedirects:0})
      assert.equal(result.status(),status,'OIDC-Ablage mit Gruppenrecht')
      checks++
    }
    const candidate=asset.replace('/app/1/app-1.jar','/app/2/app-2.jar')
    await write(candidate,201)
    await write(candidate.replace('/team/','/outside/'),403)
    await revoke(deploy)
    await grant()
    await write(candidate.replace('/app/2/app-2.jar','/app/3/app-3.jar'),403)
    await local(active,candidate,200)
    console.log('Lesen, Ablage und Pfadgrenzen, Rechteentzug und Neuerteilung in der laufenden Sitzung OK.')
    for(const mode of ['state','denied','issuer','audience','expired','nonce','signature','missing-access','missing-id','duplicate-token']){
      await failedAuth(browser,mode)
      // A rejected login may not change the groups of a valid session.
      await local(active,asset,200)
    }
    console.log('Nicht abgeschlossene oder ungültige Anmeldungen blieben ohne Rechte.')
    const name=(await (await local(active,api+'overview',200)).json()).name
    await failedAuth(browser,'no-groups')
    await assertRevoked(active)
    await groupLifecycle(browser,name)
    await assertRevoked(active)
    assert.equal((await get('overview')).role,'admin')
    console.log('Nach gültigem Identitätsnachweis ohne zugeordnete Gruppen alte Sitzung ungültig. Lokale Administration verfügbar.')
  }finally{await active.close()}
}
try{
  await setup()
  await withReceiver({data,certificate:'oidc.pem',port:18444,receive:provider},async()=>{
    const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
      env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
    try{await run(browser)}finally{await browser.close()}
  })
}finally{await cleanup()}
if(providerError)throw providerError
console.log(checks+' HTTP-Prüfungen und '+exchanges+' OIDC-Code-Austausche bestanden.')
