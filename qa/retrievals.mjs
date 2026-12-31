// Node 24, disposable loopback installation only. No public downloads.
// DEPOT_QA_RETRIEVAL_REMOTE=1 additionally runs qa/remote.mjs once with its own prerequisites.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lookup} from 'node:dns/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'

const env=process.env
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD,
  'Nur für eine isolierte, lokal eingerichtete QS-Instanz mit Administrationskonto.')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(x=>x.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.hash && !server.search && server.pathname==='/')
if(server.hostname==='localhost'||env.DEPOT_QA_RETRIEVAL_REMOTE==='1'){
  const resolved=await lookup('localhost',{all:true})
  assert(resolved.length && resolved.every(r=>['127.0.0.1','::1'].includes(r.address)))
}
const run='qa-get-'+randomUUID().slice(0,8)
const api='/api/v1/', url=api+'retrievals', repos=api+'repositories'
const a=run+'-a', b=run+'-b', group=run+'-group', off=run+'-off', filtered=run+'-filtered'
const remote=run+'-remote', empty=run+'-empty', guest={username:run,role:'scoped',password:randomUUID()}
const actor='Abruf-QS %_! '+run, marker=randomUUID(), fakeId=randomUUID()
const privateGroup='com.firma.'+run, prefix=privateGroup.replaceAll('.','/')+'/core'
const file=prefix+'/1.0/core-1.0+qa.jar', meta=prefix+'/maven-metadata.xml'
const dir=prefix+'/2.0-SNAPSHOT/', snap=dir+'core-2.0-20260101.120000-8.jar'
const missing=prefix+'/missing.txt', plain=prefix+'/3.0-SNAPSHOT/core-3.0-SNAPSHOT.jar'
const digest=(v,algo='sha256')=>createHash(algo).update(v).digest('hex')
const secrets=[env.DEPOT_PASSWORD,guest.password,marker]
const query=params=>'?'+new URLSearchParams(params)
const maven=(key,path)=>'/artifactory/'+key+'/'+path
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const outcomes=['LOCAL','CACHE','OFFLINE','REMOTE','STALE','MERGED','MISS','DENIED','ERROR']
const results=['LOCAL','CACHE','OFFLINE','REMOTE','STALE','MISS','NEGATIVE','OFFLINE_MISS','DENIED',
  'DISABLED','FILTERED','PRIVATE','ERROR','ACCEPTED']
let admin,member,ci,tokenId,created=false,checks=0,groupDef

async function request(method,path,status,body,auth=admin,extra={}){
  const target=new URL(path,server)
  assert.equal(target.origin,server.origin)
  const json=body!=null&&!Buffer.isBuffer(body)
  const headers={...auth,...extra,...(json?{'Content-Type':'application/json'}:{}),
    ...(['GET','HEAD'].includes(method)||auth?.Authorization?{}:{'X-Depot-UI':'1',Origin:server.origin})}
  const response=await fetch(target,{method,headers,body:json?JSON.stringify(body):body,
    redirect:'error',signal:AbortSignal.timeout(30000)})
  const raw=Buffer.from(await response.arrayBuffer())
  assert(!secrets.some(secret=>raw.includes(secret)),'Vertraulicher Wert in einer HTTP-Antwort.')
  if(path.startsWith(url))assert(!/https?:\/\/|authorization:|DEPOT_SESSION_|127\.0\.0\.1|localhost:18444/i.test(raw.toString()),
    'Abrufdiagnose enthält interne Adressen oder Anmeldeinformationen.')
  assert.equal(response.status,status,method+' '+target.pathname+' → HTTP '+response.status+', erwartet '+status)
  checks++
  return {headers:response.headers,raw}
}
async function json(method,path,status,body,auth){
  const {raw}=await request(method,path,status,body,auth)
  if(status>=400||!raw.length)return
  try{return JSON.parse(raw.toString())}catch{throw new Error('Ungültiges JSON in '+method+' '+path)}
}
const get=(path,auth=admin,status=200)=>json('GET',path,status,undefined,auth)
const post=(path,body)=>json('POST',path,201,body)
const remove=path=>request('DELETE',path,204)
const local=(key,opts={})=>post(repos,{key,type:'local',policy:'mixed',...opts})
const upload=(key,path,content)=>request('PUT',maven(key,path),201,Buffer.from(content))
const page=(filters={},auth=admin,status=200)=>get(url+query(filters),auth,status)
const exportPath=id=>url+'/'+id+'/export.json'
const ids=items=>items.map(row=>row.requestId)
const steps=row=>row.steps.map(s=>[s.repo,s.result,...(s.metadata?['meta']:[])])
async function login(username,password){
  const {headers}=await request('POST',api+'auth/login',204,{username,password},{})
  const session=headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
  assert(session)
  const Cookie=session.split(';')[0]
  secrets.push(Cookie.split('=')[1])
  return {Cookie}
}
function validEntry(row){
  for(const name of ['id','requestId','time'])assert.equal(typeof row[name],'string')
  assert.match(row.id,/^[1-9]\d*$/)
  assert.match(row.requestId,uuid)
  assert(Number.isFinite(Date.parse(row.time)))
  assert(['token','account'].includes(row.identity))
  assert(['GET','HEAD'].includes(row.method))
  assert(Number.isSafeInteger(row.durationMs)&&row.durationMs>=0)
  assert(Number.isInteger(row.status)&&row.status>=100&&row.status<=599)
  assert.equal(typeof row.virtual,'boolean')
  assert.equal(typeof row.stale,'boolean')
  assert(outcomes.includes(row.outcome))
  assert(['DIRECT','FIRST','SNAPSHOT','METADATA','MERGE'].includes(row.rule))
  for(const name of ['actor','repo','path','checksum','source','sha256'])assert.equal(typeof row[name],'string')
  assert.match(row.sha256,/^([0-9a-f]{64})?$/)
  assert(Array.isArray(row.steps))
  for(const s of row.steps){
    assert(['local','remote','virtual'].includes(s.type))
    assert(s.repo && Number.isSafeInteger(s.revision) && s.revision>0)
    assert.match(s.instanceId,uuid)
    assert.equal(typeof s.metadata,'boolean')
    assert(results.includes(s.result))
    assert.equal(typeof s.access,'string')
    assert(s.access.trim())
  }
}
function validPage(data){
  assert.equal(data.retentionDays,30)
  assert.equal(data.maxEntries,100000)
  assert.equal(new Set(ids(data.items)).size,data.items.length)
  assert(data.next===null || (typeof data.next==='string' && data.next))
  data.items.forEach((row,i)=>{
    validEntry(row)
    if(i>0)assert(BigInt(data.items[i-1].id)>BigInt(row.id))
  })
}
async function entry(requestId){
  assert.match(requestId,uuid)
  for(let n=0;;n++){
    const data=await page({requestId})
    validPage(data)
    if(!data.items.length && n<20){await sleep(100);continue}
    assert.deepEqual(ids(data.items),[requestId])
    assert.equal(data.next,null)
    return data.items[0]
  }
}
async function fetchFile(repo,path,status,expected,opts={}){
  const method=opts.method??'GET', auth=opts.auth??admin
  const {headers,raw}=await request(method,maven(repo,path)+(opts.query??''),status,undefined,auth,opts.headers)
  const requestId=headers.get('X-Request-Id')
  assert.notEqual(requestId,fakeId)
  const row=await entry(requestId)
  const checksum=expected.checksum??''
  const base=checksum?path.slice(0,-checksum.length-1):path
  const who=auth===ci?actor:auth===member?guest.username:env.DEPOT_USERNAME
  const fields={repo,path:base,status,method,checksum,actor:who,identity:auth===ci?'token':'account',
    virtual:repo===group,stale:false,...expected}
  for(const [key,value] of Object.entries(fields))
    assert.deepEqual(row[key],value,repo+' '+path+' '+key+' ('+row[key]+' statt '+value+')')
  if(status===200||status===304){
    assert.equal(row.source,headers.get('X-Depot-Source'))
    if(!checksum)assert.equal(row.sha256,headers.get('X-Checksum-Sha256'))
    if(method==='GET' && status===200 && !checksum)assert.equal(row.sha256,digest(raw))
  }
  if(method==='HEAD'||status===304)assert.equal(raw.length,0)
  if(opts.steps)assert.deepEqual(steps(row),opts.steps)
  return {row,headers,raw}
}
async function prepare(){
  const state=await get(api+'auth/status',{})
  assert(state.local&&!state.setup&&!state.authenticated)
  await page({}, {},401)
  admin=await login(env.DEPOT_USERNAME,env.DEPOT_PASSWORD)
  const info=await get(api+'overview')
  assert.equal(info.role,'admin')
  assert(info.privateGroups.includes('com.firma'))
  await local(a)
  await local(b)
  await local(off,{enabled:false})
  await local(filtered,{excludes:[privateGroup]})
  await local(empty)
  // CI allows only the loopback TLS fixture. A default standalone installation uses its
  // configured Central endpoint solely as an offline record and never fetches from it.
  const loopback=info.allowedHosts.includes('localhost:18444')
  if(env.DEPOT_QA_RETRIEVAL_REMOTE==='1') assert(loopback,'Lokale HTTPS-Testquelle fehlt in DEPOT_HOSTS.')
  const offlineUrl=loopback?'https://localhost:18444/offline/':'https://repo.maven.apache.org/maven2/'
  const remoteRepo=await post(repos,{key:remote,type:'remote',offline:true,url:offlineUrl})
  assert.equal(remoteRepo.offline,true)
  groupDef=await post(repos,{key:group,type:'virtual',members:[a,b]})
  await post(api+'users',guest)
  created=true
  member=await login(guest.username,guest.password)
  const token=await post(api+'tokens',{name:actor,role:'read',owner:guest.username,days:1,repo:'',prefix:''})
  tokenId=token.id
  secrets.push(token.token)
  ci={Authorization:'Bearer '+token.token}
  await upload(a,file,a)
  await upload(b,file,b)
  await upload(b,plain,b)
  const coords='<groupId>'+privateGroup+'</groupId><artifactId>core</artifactId>'
  const xml=v=>'<metadata>'+coords+'<versioning><latest>'+v+'</latest><versions><version>'+v+
    '</version></versions></versioning></metadata>'
  const stamp='<metadata modelVersion="1.1.0">'+coords+'<version>2.0-SNAPSHOT</version>'+
    '<versioning><snapshot><timestamp>20260101.120000</timestamp><buildNumber>8</buildNumber></snapshot>'+
    '<lastUpdated>20260101120000</lastUpdated></versioning></metadata>'
  await upload(a,meta,xml('1.0'))
  await upload(b,meta,xml('1.1'))
  await upload(b,snap,b)
  for(const key of [a,b])await upload(key,dir+'maven-metadata.xml',stamp)
  await get(api+'artifacts/detail'+query({repo:a,path:file}))
  await get('/artifactory/api/storage/'+group+'/'+file)
  const unauth=await request('GET',maven(a,file),401,undefined,{})
  assert.deepEqual((await page({requestId:unauth.headers.get('X-Request-Id')})).items,[])
  assert.deepEqual((await page({q:run})).items,[],'Uploads und Kataloglesevorgänge sind keine Abrufe.')
}
async function members(keys){
  groupDef=await json('PUT',repos+'/'+group,200,{...groupDef,members:keys})
}
async function diagnostics(){
  const localHit={rule:'DIRECT',outcome:'LOCAL',source:a,sha256:digest(a)}
  const first=await fetchFile(a,file,200,localHit,{
    query:query({note:marker}),headers:{'X-Request-Id':fakeId,'User-Agent':marker},
    steps:[[a,'LOCAL']]})
  const id=first.row.requestId
  assert.equal(first.raw.toString(),a)
  assert.equal(first.row.steps[0].type,'local')
  assert.deepEqual((await page({requestId:fakeId})).items,[])
  const exported=await request('GET',exportPath(id),200)
  assert.match(exported.headers.get('Content-Type'),/^application\/json/)
  assert.match(exported.headers.get('Content-Disposition')||'',/attachment/)
  assert.deepEqual(JSON.parse(exported.raw.toString()),first.row)
  for(const [auth,status] of [[{},401],[member,403],[ci,403]]){
    await page({requestId:id},auth,status)
    await get(exportPath(id),auth,status)
  }
  await get(exportPath(randomUUID()),admin,404)
  await fetchFile(a,file,200,localHit,{method:'HEAD'})
  await fetchFile(a,file,304,localHit,{headers:{'If-None-Match':first.headers.get('ETag')}})
  for(const checksum of ['sha1','md5','sha256','sha512']){
    const result=await fetchFile(a,file+'.'+checksum,200,{...localHit,checksum})
    assert.equal(result.raw.toString(),digest(a,checksum))
  }
  const exact=await page({repo:a,path:file})
  assert.equal(exact.items.length,7)
  assert.equal((await page({repo:a,path:file+'.sha1'})).items.length,0)
  assert.equal((await page({repo:a,path:file,method:'HEAD'})).items.length,1)
  assert.equal((await page({repo:a,status:304})).items.length,1)
  const miss={source:'',sha256:'',rule:'DIRECT',outcome:'MISS'}
  await fetchFile(a,missing,404,miss,{steps:[[a,'MISS']]})
  await fetchFile(run+'-unknown',file,404,miss,{steps:[]})
  await fetchFile(off,file,503,{...miss,outcome:'ERROR'},{steps:[[off,'DISABLED']]})
  for(const [key,reason] of [[filtered,'FILTERED'],[remote,'PRIVATE']]){
    await fetchFile(key,file,404,{...miss,outcome:'DENIED'},{steps:[[key,reason]]})
  }
  await fetchFile(remote,'org/public/'+run+'/1/'+run+'-1.jar',404,miss,{steps:[[remote,'OFFLINE_MISS']]})
  const old=await fetchFile(empty,missing,404,miss)
  await remove(repos+'/'+empty+query({revision:old.row.steps[0].revision}))
  await local(empty)
  const fresh=await fetchFile(empty,missing,404,miss)
  assert.notEqual(fresh.row.steps[0].instanceId,old.row.steps[0].instanceId)
  assert.deepEqual(await get(exportPath(old.row.requestId)),old.row)
  console.log('GET, HEAD, 304, Prüfsummen, Fehler, Quellenwechsel, JSON und Admin-Grenze geprüft.')
}
async function groups(){
  const accepted=[group,'ACCEPTED']
  const first={rule:'FIRST',outcome:'LOCAL',source:a,sha256:digest(a)}
  const original=await fetchFile(group,file,200,first,{steps:[accepted,[a,'LOCAL']]})
  assert.equal(original.row.steps[0].type,'virtual')
  assert.equal(original.row.steps[0].revision,groupDef.revision)
  const merge=await fetchFile(group,meta,200,{rule:'MERGE',outcome:'MERGED',source:'merged'},
    {steps:[accepted,[a,'LOCAL'],[b,'LOCAL']]})
  for(const v of ['1.0','1.1'])assert(merge.raw.toString().includes('<version>'+v+'</version>'))
  for(const source of [a,b]){
    assert.deepEqual(ids((await page({repo:group,source,path:meta})).items),[merge.row.requestId])
  }
  await fetchFile(group,dir+'maven-metadata.xml',200,{rule:'FIRST',outcome:'LOCAL',source:a},
    {steps:[accepted,[a,'LOCAL']]})
  const incomplete=await fetchFile(group,snap,404,{rule:'SNAPSHOT',outcome:'MISS',source:'',sha256:''},
    {steps:[accepted,[a,'LOCAL','meta'],[a,'MISS']]})
  assert.deepEqual((await page({requestId:incomplete.row.requestId,source:a})).items,[])
  await fetchFile(group,plain,200,{rule:'SNAPSHOT',outcome:'LOCAL',source:b,sha256:digest(b)},
    {steps:[accepted,[a,'MISS','meta'],[b,'MISS','meta'],[a,'MISS'],[b,'LOCAL']]})
  await members([b,a])
  await fetchFile(group,snap,200,{rule:'SNAPSHOT',outcome:'LOCAL',source:b,sha256:digest(b)},
    {steps:[accepted,[b,'LOCAL','meta'],[b,'LOCAL']]})
  const reordered=await fetchFile(group,file,200,{...first,source:b,sha256:digest(b)})
  assert.notEqual(original.row.steps[0].revision,reordered.row.steps[0].revision)
  assert.equal(original.row.steps[0].instanceId,reordered.row.steps[0].instanceId)
  assert.deepEqual(await get(exportPath(original.row.requestId)),original.row)
  await members([a,empty])
  await fetchFile(group,meta,200,{rule:'METADATA',outcome:'LOCAL',source:a},
    {steps:[accepted,[a,'LOCAL'],[empty,'MISS']]})
  await members([off,filtered,empty,a])
  const visited=await fetchFile(group,file,200,first,
    {steps:[accepted,[off,'DISABLED'],[filtered,'FILTERED'],[empty,'MISS'],[a,'LOCAL']]})
  for(const source of [off,filtered,empty])
    assert.deepEqual((await page({requestId:visited.row.requestId,source})).items,[])
  await members([a,b])
  console.log('Virtuelle Priorität, Merge, Einzelmetadaten, Snapshot-Bindung und historische Revisionen geprüft.')
}
async function rights(){
  await fetchFile(a,file,404,{outcome:'DENIED',source:'',sha256:''},{auth:member,steps:[[a,'DENIED']]})
  const grant=(repo,path=prefix)=>post(api+'permissions',{subjectType:'user',subject:guest.username,
    repo,prefix:path,level:'read'})
  await grant(group)
  await grant(a,prefix+'2')
  const rule=await grant(b)
  const first=await fetchFile(group,file,200,{outcome:'LOCAL',source:b,sha256:digest(b)},
    {auth:ci,steps:[[group,'ACCEPTED'],[a,'DENIED'],[b,'LOCAL']]})
  assert(first.row.steps[2].access.includes(guest.username))
  assert(first.row.steps[2].access.includes(prefix))
  assert.deepEqual(ids((await page({actor:actor.toUpperCase(),repo:group})).items),[first.row.requestId])
  const selected={requestId:first.row.requestId,repo:group}
  assert.deepEqual((await page({...selected,source:b,actor:'%_!',q:'%_!'})).items,[first.row])
  for(const wrong of [{actor:'A_ruf-QS'},{actor:'A%ruf-QS'},{q:'A_ruf-QS'},{q:'A%ruf-QS'},{source:a}]){
    const data=await page({...selected,...wrong})
    assert.deepEqual(data.items,[])
    assert.equal(data.next,null)
  }
  // An account or token may not inspect its own request through the administrative history.
  for(const auth of [member,ci]){
    await page(selected,auth,403)
    await get(exportPath(first.row.requestId),auth,403)
  }
  await remove(api+'permissions/'+rule.id)
  await fetchFile(b,file,404,{outcome:'DENIED',source:'',sha256:''},{auth:ci})
  assert.deepEqual(await get(exportPath(first.row.requestId)),first.row)
  await page({},ci,403)
  await page({},member,403)
  console.log('Konten, Token, Pfadgrenzen, aktueller Entzug und historischer Freigabegrund geprüft.')
}
async function filters(){
  const queryPath=prefix+'/cursor.txt'
  const make=async()=>{
    const result=await request('GET',maven(a,queryPath),404)
    return result.headers.get('X-Request-Id')
  }
  const createdIds=[]
  for(let n=0;n<34;n++)createdIds.unshift(await make())
  await entry(createdIds[0])
  const filter={repo:a,path:queryPath}
  const head=await page(filter)
  validPage(head)
  assert.equal(head.items.length,30)
  assert(head.next)
  const initial=await page({...filter,limit:100})
  validPage(initial)
  assert.deepEqual(ids(initial.items),createdIds)
  assert.equal(initial.next,null)
  const added=await make()
  await entry(added)
  const tail=await page({...filter,before:head.next})
  validPage(tail)
  assert.equal(tail.next,null)
  assert.deepEqual(ids(head.items.concat(tail.items)),createdIds)
  const row=initial.items[10]
  const combined={...filter,requestId:row.requestId,method:'GET',status:404,outcome:'MISS',
    actor:env.DEPOT_USERNAME.toUpperCase(),from:row.time}
  for(const q of ['CURSOR.TXT',a.toUpperCase(),row.requestId.slice(4,19),env.DEPOT_USERNAME.toUpperCase()])
    assert.deepEqual(ids((await page({...combined,q})).items),[row.requestId])
  for(const wrong of [{repo:b},{source:a},{path:file},{method:'HEAD'},{status:200},{outcome:'ERROR'},
    {actor:'absent-'+run},{q:'absent-'+run},{q:'%'},{q:'_ursor.txt'},{q:'['}])
    assert.deepEqual((await page({...combined,...wrong})).items,[])
  assert.deepEqual((await page({requestId:row.requestId,to:row.time})).items,[])
  assert.deepEqual(ids((await page({requestId:row.requestId,from:row.time})).items),[row.requestId])
  for(const invalid of [{q:'a'.repeat(512)},{actor:'a'.repeat(129)},{path:'a'.repeat(1501)},
    {repo:'UPPER'},{source:'bad/key'},{requestId:'1-1-1-1-1'},{outcome:'UNDEFINED'},{method:'POST'},
    {status:99},{status:600},{status:'3xx'},{limit:0},{limit:101},{before:0},{before:'9223372036854775808'},
    {from:'yesterday'},{to:'not-a-time'},{from:'2026-03-01T00:00:00Z',to:'2026-02-01T00:00:00Z'},
    {offset:1},{actor:'bad\nname'},[['limit','1'],['limit','2']]])await page(invalid,admin,400)
  await get(exportPath('invalid-id'),admin,400)
  console.log('Filter, Zeitgrenzen, neue Abrufe zwischen Cursorseiten und ungültige Parameter geprüft.')
}
async function remoteHistory(){
  // Reuse the standard loopback TLS fixture. Its own cleanup detaches the certificate and forces
  // both repos offline. Scope all later reads by the unique keys from that successful invocation.
  const script=fileURLToPath(new URL('./remote.mjs',import.meta.url))
  const {stdout}=await promisify(execFile)(process.execPath,[script],{windowsHide:true})
    .catch(()=>{throw new Error('Lokale HTTPS-Prüfung fehlgeschlagen. Voraussetzungen aus qa/remote.mjs prüfen.')})
  const match=stdout.match(/Remote-QS: (\d+) HTTP-Prüfungen bestanden\. Test-ID ([a-f0-9]{8}-[a-f0-9]{3})/)
  assert(match,'Kein bestätigter Ergebnisbericht der HTTPS-Prüfung.')
  const basic='qa-basic-'+match[2], bearer='qa-bearer-'+match[2]
  const pom=name=>'org/example/'+name+'/1/'+name+'-1.pom'
  const metadata=name=>'org/example/'+name+'/maven-metadata.xml'
  const rows=async(repo,path)=>{
    const data=await page({repo,path})
    validPage(data)
    for(const item of data.items){
      assert.equal(item.steps.length,1)
      assert.equal(item.steps[0].repo,repo)
      assert.equal(item.steps[0].type,'remote')
      assert.equal(item.source,item.status===200?repo:'')
    }
    return data.items.reverse().map(r=>[r.status,r.outcome,r.steps[0].result,r.stale])
  }
  const fresh=[200,'REMOTE','REMOTE',false], cached=[200,'CACHE','CACHE',false]
  const miss=[404,'MISS','MISS',false], limited=[429,'ERROR','ERROR',false]
  for(const key of [basic,bearer]){
    const path=pom('probe')
    // changeDuringFetch in remote.mjs also reads the bearer repository's cached POM offline.
    const expected=key===bearer?[fresh,cached,[200,'OFFLINE','OFFLINE',false]]:[fresh,cached]
    assert.deepEqual(await rows(key,path),expected)
    await fetchFile(key,path,200,{rule:'DIRECT',source:key,outcome:'OFFLINE'},{steps:[[key,'OFFLINE']]})
  }
  for(const name of ['busy','rate'])assert.deepEqual(await rows(basic,pom(name)),[fresh])
  assert.deepEqual(await rows(basic,pom('missing')),[miss,[404,'MISS','NEGATIVE',false],miss])
  assert.deepEqual(await rows(basic,metadata('sample')),[fresh,[200,'STALE','STALE',true]])
  assert.deepEqual(await rows(basic,metadata('restricted')),[fresh,[502,'ERROR','ERROR',false]])
  assert.deepEqual(await rows(basic,pom('later')),[limited,limited])
  assert.deepEqual(await rows(bearer,pom('race')),[[409,'ERROR','ERROR',false],[404,'MISS','OFFLINE_MISS',false]])
  console.log('Lokales HTTPS, regulärer und negativer Cache, Offline, Retry, 429, veraltete Daten und Konflikt geprüft.')
  console.log('Unterlauf qa/remote.mjs · '+match[1]+' weitere HTTP-Antworten · '+match[2])
}
try{
  await prepare()
  await diagnostics()
  await groups()
  await rights()
  await filters()
  if(env.DEPOT_QA_RETRIEVAL_REMOTE==='1')await remoteHistory()
}finally{
  try{
    if(tokenId)await remove(api+'tokens/'+tokenId)
  }finally{
    try{
      if(created)await remove(api+'users/'+guest.username)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{})
    }
  }
}
console.log('Abrufdiagnose · '+checks+' geprüfte HTTP-Antworten · '+run)
