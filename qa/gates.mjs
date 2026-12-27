// Node 24. Nur für eine entbehrliche, isolierte Jarbor-Instanz mit lokalem PostgreSQL.
// Angelegte Repositories, Artefakte und Buildberichte bleiben dort für die Nachprüfung.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,realpath} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const data=await realpath(env.DEPOT_DATA), marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile() && marker.nlink===1)
const run='qa-gate-'+randomUUID().slice(0,8), source=run+'-stage', target='qa-gate-local'
const api='/api/v1/', builds=api+'builds'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const file=(repo,path)=>'/artifactory/'+repo+'/'+path
const secrets=[env.DEPOT_PASSWORD], tokens=[]
let checks=0,admin

async function request(method,path,status,body,auth=admin,extra={}){
  assert(path.startsWith(api)||path.startsWith('/artifactory/'))
  const json=body!==undefined&&!Buffer.isBuffer(body)
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(30000),redirect:'error',
    headers:{...(json?{'Content-Type':'application/json'}:{}),...auth,...extra},
    body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert([status].flat().includes(response.status),method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  assert(!secrets.some(secret=>bytes.includes(secret)),'Vertrauliche Daten in einer HTTP-Antwort.')
  if([204,304].includes(response.status)||method==='HEAD')assert.equal(bytes.length,0)
  return {bytes,status:response.status,headers:response.headers,json:()=>JSON.parse(bytes.toString())}
}
const get=async(path,auth)=>(await request('GET',path,200,undefined,auth)).json()
const post=async(path,body,status=201,auth)=>(await request('POST',path,status,body,auth)).json()
async function issue(role,repo){
  const token=await post(api+'tokens',{name:run+'-'+role,days:1,role,repo})
  assert(token.token&&token.id)
  secrets.push(token.token)
  tokens.push(token.id)
  return {Authorization:'Bearer '+token.token}
}
async function connect(){
  const state=await get(api+'auth/status')
  assert(state.local&&!state.setup&&!state.authenticated)
  const ui={Origin:base,'X-Depot-UI':'1'}
  const login=await request('POST',api+'auth/login',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},ui)
  const cookie=login.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
  assert(cookie)
  admin={...ui,Cookie:cookie}
  secrets.push(cookie.split('=')[1])
  const ops=await get(api+'operations')
  assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
  const overview=await get(api+'overview')
  assert.equal(overview.role,'admin')
  const existing=overview.repositories.find(r=>r.key===target)
  if(existing)assert(existing.enabled&&existing.type==='local'&&existing.policy==='release')
  else await post(api+'repositories',{key:target,type:'local',policy:'release'})
}

function artifact(name,ext,content){
  const bytes=Buffer.from(content)
  const path='org/qa/'+name+'/1.0/'+name+'-1.0.'+ext
  const ref={module:'org.qa:'+name+':1.0',repo:source,path,sha256:digest(bytes)}
  return {bytes,ref}
}
const jar=artifact(run,'jar',Buffer.concat([Buffer.from(run),Buffer.from([0,127,255])]))
const pom=artifact(run,'pom','<project><modelVersion>4.0.0</modelVersion><groupId>org.qa</groupId><artifactId>'+
  run+'</artifactId><version>1.0</version></project>')
const dependency=artifact(run+'-helper','jar',run+' dependency')
const twin=artifact(run+'-twin','jar',jar.bytes)
const metadata='org/qa/'+run+'/maven-metadata.xml'
async function checkFile(repo,{ref,bytes}){
  const actual=await request('GET',file(repo,ref.path),200)
  assert.deepEqual(actual.bytes,bytes)
  assert.equal(actual.headers.get('x-checksum-sha256'),ref.sha256)
  assert.equal(digest(actual.bytes),ref.sha256)
}
async function missing(repo,path){
  await request('GET',file(repo,path),404)
}
async function register(){
  await post(api+'repositories',{key:source,type:'local',policy:'release'})
  for(const item of [jar,pom,dependency,twin]){
    await request('PUT',file(source,item.ref.path),201,item.bytes)
    await checkFile(source,item)
  }
  const info=await post(builds,{name:run,number:'1',artifacts:[jar.ref,pom.ref],dependencies:[dependency.ref]})
  assert(info.build.id&&info.build.promotions===0&&info.build.artifacts===2)
  return builds+'/'+info.build.id
}

const sha256=jar.ref.sha256
const checked=(checks,item=jar)=>{
  const result=checks.files.find(f=>f.repo===source && f.path===item.ref.path)
  assert(result && result.sha256===item.ref.sha256)
  assert.equal(typeof result.reason,'string')
  assert.equal(typeof result.blockReason,'string')
  assert(result.revision)
  return result
}
const now=Date.now()
let scanTime=now-120000
const report=(fields={})=>({
  scanner:'qa-scanner',scannedAt:new Date(scanTime+=1000).toISOString(),
  licenses:['Apache-2.0','MIT'],vulnerabilities:[],...fields
})
const finding=severity=>({id:'QA-TEST-'+severity,severity})
const preview=(build,auth=admin)=>post(build+'/preview',{targetRepo:target},200,auth)
const promote=(build,plan,status,auth=admin)=>request('POST',build+'/promote',status,
  {targetRepo:target,revision:plan.revision},auth)
async function assertUnpublished(build){
  await missing(target,jar.ref.path)
  await missing(target,pom.ref.path)
  await missing(target,metadata)
  const detail=await get(build)
  assert.equal(detail.build.promotions,0)
  assert.deepEqual(detail.promotions,[])
}

async function validation(build,reader,deployer){
  const path=build+'/checks'
  const checks=await get(path)
  const overview=await get(api+'overview')
  assert(overview.writable.includes(source)&&!overview.writable.includes(target))
  assert(overview.releaseWritable.includes(target)&&!overview.releaseWritable.includes(source))
  assert(overview.releaseProtected.includes(target)&&!overview.releaseProtected.includes(source))
  const permission=path=>post(api+'permissions/check',{username:overview.name,repo:target,path},200)
  const rights=await permission(jar.ref.path)
  assert(rights.deploy && rights.remove && !rights.overwrite)
  assert(rights.reasons.some(reason=>reason.includes('über Builds')))
  for(const path of [jar.ref.path+'.sha256',metadata]){
    const managed=await permission(path)
    assert(!managed.deploy && !managed.overwrite && !managed.remove)
  }
  const readonly=await get(api+'overview',reader)
  assert(!readonly.writable.includes(target)&&!readonly.releaseWritable.includes(target))
  assert(readonly.releaseProtected.includes(target)&&!readonly.releaseProtected.includes(source))
  for(const key of readonly.releaseProtected){
    assert(readonly.repositories.some(repo=>repo.key===key&&repo.type==='local'),'Schutzhinweis nur für sichtbare lokale Ziele.')
  }
  assert(checks.targets.includes(target),'DEPOT_RELEASE_REPOS muss qa-gate-local enthalten.')
  assert(checks.deniedLicenses.includes('GPL-3.0-only'),'DEPOT_DENIED_LICENSES muss GPL-3.0-only enthalten.')
  assert.equal(checks.maxAgeDays,30)
  assert.equal(checks.status,'missing')
  assert.equal(checks.files.length,2)
  for(const item of [jar,pom]){
    const f=checked(checks,item)
    assert.equal(f.revision,'missing')
    assert.equal(f.report,null)
    assert.equal(f.status,'missing')
    assert.equal(f.blockReason,'')
  }
  const sample=report()
  const upload={sha256,revision:'missing',report:sample}
  const block={sha256,revision:'missing',blockReason:'Abnahme ausstehend'}
  await request('GET',path,401,undefined,{})
  await request('POST',path,403,upload,{Cookie:admin.Cookie})
  await request('POST',build+'/decision',403,block,{Cookie:admin.Cookie})
  for(const actor of [reader,deployer]){
    const view=await get(path,actor)
    assert.equal(view.status,'missing')
    await request('POST',path,403,upload,actor)
    await request('POST',build+'/decision',403,block,actor)
  }
  for(const wrong of ['bad',dependency.ref.sha256,digest('not a build output')]){
    await request('POST',path,400,{...upload,sha256:wrong})
    await request('POST',build+'/decision',400,{...block,sha256:wrong})
  }
  const invalid=[
    {scanner:''},{scanner:'x'.repeat(81)},{scannedAt:'invalid'}, {licenses:'MIT'},
    {scannedAt:new Date(now+86400000).toISOString()},{licenses:['MIT','MIT']},{licenses:['MIT OR Apache-2.0']},
    {licenses:Array.from({length:101},(_,i)=>'LicenseRef-Test-'+i)},
    {vulnerabilities:[{id:'QA-TEST',severity:'unspecified'}]},
    {vulnerabilities:[finding('medium'),finding('medium')]},
    {vulnerabilities:Array.from({length:1001},(_,i)=>({id:'QA-'+i,severity:'low'}))}
  ]
  for(const fields of invalid)await request('POST',path,400,{...upload,report:{...sample,...fields}})
  for(const blockReason of ['  ','x'.repeat(241),'bad\nreason'])await request('POST',build+'/decision',400,{...block,blockReason})
  assert.deepEqual(await get(path),checks)
  await request('POST',build+'/preview',409,{targetRepo:target})
  await assertUnpublished(build)
  console.log('Prüfstatus, Build-Ausgaben, Eingabegrenzen, Administration und Sitzungsschutz OK.')
}

async function protectedWrites(){
  const path=file(target,jar.ref.path)
  await request('PUT',path,403,jar.bytes)
  await request('PUT',path+'/checksum',403,undefined,admin,
    {'X-Checksum-Deploy':'true','X-Checksum-Sha256':sha256})
  for(const action of ['copy','move']){
    const body={action,repo:source,path:jar.ref.path,scope:'version',targetRepo:target,targetPath:jar.ref.path}
    await request('POST',api+'artifacts/preview',403,body)
    await request('POST',api+'artifacts/apply',403,{...body,revision:'0'.repeat(64)})
  }
  await missing(target,jar.ref.path)
  await checkFile(source,jar)
  console.log('Geschütztes Ziel verweigert Direkt-Upload, Prüfsummen-Deploy, Kopieren und Verschieben.')
}

async function exercise(build,reader,deployer){
  const second=await post(builds,{name:run,number:'2',artifacts:[twin.ref]})
  const shared=builds+'/'+second.build.id+'/checks'
  const checks=build+'/checks', decision=build+'/decision'
  let state=await get(checks)
  const submit=async(item,snapshot,report)=>post(checks,
    {sha256:item.ref.sha256,revision:checked(snapshot,item).revision,report},200)
  const scan=async(spec,expected,item=jar)=>{
    const before=checked(state,item)
    state=await submit(item,state,spec)
    const current=checked(state,item)
    assert.equal(current.status,expected)
    assert.notEqual(current.revision,before.revision)
    assert.equal(current.report.scanner,spec.scanner)
    assert.equal(Date.parse(current.report.scannedAt),Date.parse(spec.scannedAt))
    assert.deepEqual([...current.report.licenses].sort(),[...spec.licenses].sort())
    assert.deepEqual(current.report.vulnerabilities,spec.vulnerabilities)
  }
  const decide=async(blockReason,item=jar)=>{
    const before=checked(state,item)
    state=await post(decision,{sha256:item.ref.sha256,revision:before.revision,blockReason},200)
    const current=checked(state,item)
    assert.equal(current.blockReason,blockReason)
    assert.notEqual(before.revision,current.revision)
    assert.deepEqual(current.report,before.report)
  }
  const blocked=async status=>{
    assert.equal(state.status,status)
    await request('POST',build+'/preview',409,{targetRepo:target})
    await assertUnpublished(build)
  }

  await scan(report(),'passed',pom)
  await blocked('missing')
  await scan(report({scannedAt:new Date(now-32*86400000).toISOString()}),'expired')
  await blocked('expired')
  for(const vulnerabilities of ['high','critical','unknown']){
    await scan(report({vulnerabilities:[finding(vulnerabilities)]}),'blocked')
    await blocked('blocked')
  }
  for(const licenses of [[],['GPL-3.0-only','MIT'],['gpl-3.0-ONLY'],['NOASSERTION'],['UNKNOWN'],['NONE']]){
    await scan(report({licenses}),'blocked')
    await blocked('blocked')
  }
  await scan(report({vulnerabilities:[finding('low')]}),'passed')
  assert.equal(state.status,'passed')
  const same=checked(await get(shared),twin)
  assert.equal(same.revision,checked(state).revision)
  assert.deepEqual(same.report,checked(state).report)
  await request('POST',checks,409,{sha256,revision:checked(state).revision,
    report:report({scannedAt:new Date(now-3600000).toISOString()})})
  assert.deepEqual(await get(checks),state)
  console.log('Alter, Schwachstellen, Lizenzen, ältere Berichte und SHA-256 über zwei Builds OK.')

  // Both writers submit the very same prior revision. Exactly one update may win.
  const original=checked(state)
  const drafts=['scanner-a','scanner-b'].map(scanner=>report({scanner}))
  const attempts=await Promise.all(drafts.map(report=>request('POST',checks,[200,409],{
    sha256,revision:original.revision,report})))
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409])
  state=await get(checks)
  const winner=attempts.findIndex(r=>r.status===200)
  assert.equal(checked(state).report.scanner,drafts[winner].scanner)
  assert.deepEqual(state,attempts[winner].json())
  await request('POST',decision,409,{sha256,revision:original.revision,blockReason:'Veraltete Entscheidung'})
  const approved=await preview(build)
  await decide('Rückfrage an das Freigabeteam')
  await blocked('blocked')
  await promote(build,approved,409)
  await assertUnpublished(build)
  assert.equal((await get(shared)).status,'blocked')
  await scan(report({vulnerabilities:[finding('medium')]}),'blocked')
  assert.equal(checked(state).blockReason,'Rückfrage an das Freigabeteam')
  await decide('')
  assert.equal(state.status,'passed')
  await promote(build,approved,409)
  const renewed=await preview(build)
  await scan(report(),'passed')
  await promote(build,renewed,409)
  await assertUnpublished(build)
  const valid=await preview(build)
  await scan(report({licenses:['GPL-3.0-only']}),'blocked',pom)
  await blocked('blocked')
  await promote(build,valid,409)
  await assertUnpublished(build)
  // Clearing an administrative hold cannot override a failing scanner policy.
  await decide('Zusätzlicher manueller Stopp',pom)
  await decide('',pom)
  await blocked('blocked')
  await scan(report(),'passed',pom)
  assert.equal(state.status,'passed')
  assert.equal((await get(checks,reader)).status,'passed')
  const publicView=await get(checks,reader)
  for(const f of publicView.files){
    for(const obj of [f,f.report])assert(!('actor' in obj)&&!('username' in obj),'Administratorkennung im Bericht.')
  }
  console.log('Gleichzeitige Berichte, manuelle Sperre über Neuscan, Vorschau und atomare POM-Sperre OK.')

  await protectedWrites()
  await request('POST',build+'/preview',403,{targetRepo:target},reader)
  const plan=await preview(build,deployer)
  assert.equal(plan.count,2)
  assert.deepEqual([...plan.paths].sort(),[jar.ref.path,pom.ref.path].sort())
  const result=(await promote(build,plan,200,deployer)).json()
  assert.equal(result.count,2)
  assert.equal(result.targetRepo,target)
  assert.equal(result.bytes,jar.bytes.length+pom.bytes.length)
  for(const item of [jar,pom]){
    await checkFile(source,item)
    await checkFile(target,item)
  }
  await missing(target,dependency.ref.path)
  assert((await request('GET',file(target,metadata),200)).bytes.includes('1.0'))
  assert.equal((await get(build)).build.promotions,1)
  await decide('Weitere Freigaben anhalten')
  assert.equal((await get(shared)).status,'blocked')
  // A release gate controls future publication, not access to an existing release.
  await checkFile(target,jar)
  await request('POST',builds+'/'+second.build.id+'/preview',409,{targetRepo:target})
  await missing(target,twin.ref.path)
  console.log('Unveränderte Binärdatei und POM publiziert. Eine spätere Sperre verhindert weitere Freigaben, vorhandene Downloads bleiben lesbar.')

  const remove={action:'delete',repo:target,path:jar.ref.path,scope:'version'}
  const trashPlan=await post(api+'artifacts/preview',remove,200)
  assert(trashPlan.warnings.some(w=>w.includes('nicht wiederhergestellt')),'Löschvorschau muss vor gesperrter Wiederherstellung warnen.')
  const removed=await post(api+'artifacts/apply',{...remove,revision:trashPlan.revision},200)
  assert(removed.trashId)
  await request('POST',api+'trash/'+removed.trashId+'/restore',403,{})
  await missing(target,jar.ref.path)
  await missing(target,pom.ref.path)
  await checkFile(source,jar)
  console.log('Wiederherstellung im geschützten Ziel verweigert, Original unverändert.')
}

try{
  await connect()
  const build=await register()
  const reader=await issue('read',''), deployer=await issue('deploy',target)
  await validation(build,reader,deployer)
  await exercise(build,reader,deployer)
}finally{
  try{
    for(const id of tokens)await request('DELETE',api+'tokens/'+id,204)
  }finally{if(admin)await request('POST',api+'auth/logout',204,{})}
}
console.log(checks+' HTTP-Prüfungen zur Release-Freigabe bestanden.')
