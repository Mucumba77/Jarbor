// Node 24, DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD.
// Isolated loopback fixture only. Leaves two local repositories, removes the temporary reader.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const env=process.env
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&env.DEPOT_DATA&&isAbsolute(env.DEPOT_DATA))
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'&&env.NODE_USE_ENV_PROXY!=='1'&&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(arg=>arg.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.search&&!server.hash&&server.pathname==='/')
if(server.hostname==='localhost'){
  const resolved=await lookup('localhost',{all:true})
  assert(resolved.length&&resolved.every(r=>['127.0.0.1','::1'].includes(r.address)))
}

const count=150,api='/api/v1/',id='qa-backlog-'+randomUUID().slice(0,8)
const staging=id+'-stage',repo=id+'-test',groupId='com.firma.'+id,prefix=groupId.replaceAll('.','/')
const artifactId='fahrplan',version='1.0-SNAPSHOT'
const adminAccount={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const user={username:id,password:randomUUID(),role:'scoped'}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const binary=Buffer.from('Fahrplan-Bibliothek '+id)
const target={repo,path:prefix+'/kalender/1.0/kalender-1.0.jar',sha256:hash(binary)}
let admin,reader,created=false,checks=0

async function request(method,path,status,body,cookie=admin){
  const url=new URL(path,server)
  assert.equal(url.origin,server.origin)
  const json=body!==undefined&&!Buffer.isBuffer(body)
  const response=await fetch(url,{method,signal:AbortSignal.timeout(30000),redirect:'error',
    headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:server.origin,'X-Depot-UI':'1'}),
      ...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  assert(![adminAccount.password,user.password,admin,reader].some(s=>s&&bytes.includes(s)),'Geheimnis in einer HTTP-Antwort.')
  if(path===api+'auth/login'){
    const cookie=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
    assert(cookie)
    return cookie.split(';')[0]
  }
  if(bytes.length&&path.startsWith(api)){
    assert.match(response.headers.get('content-type')||'',/^application\/json\b/i)
    return JSON.parse(bytes.toString())
  }
}
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const post=(path,body,status=200)=>request('POST',api+path,status,body)
const usage=(params={})=>request('GET',api+'artifacts/usage?'+new URLSearchParams({...target,view:'poms',...params}),
  200,undefined,reader)
const grant=repo=>post('permissions',{subjectType:'user',subject:id,repo,prefix,level:'read'},201)
async function setup(){
  const status=await request('GET',api+'auth/status',200)
  assert(status.local&&!status.setup&&!status.authenticated)
  admin=await login(adminAccount)
  assert.equal((await request('GET',api+'overview',200)).role,'admin')
  const ops=await request('GET',api+'operations',200)
  assert(ops.ready&&isAbsolute(ops.dataPath)&&relative(env.DEPOT_DATA,await realpath(ops.dataPath))==='')
  const marker=await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))
  assert(marker.isFile()&&marker.nlink===1)
  await post('users',user,201)
  created=true
  reader=await login(user)
  for(const key of [staging,repo])await post('repositories',{key,type:'local',policy:'mixed'},201)
  await grant(repo)
  await request('PUT','/artifactory/'+repo+'/'+target.path,201,binary)
}

// Timestamped POMs from one snapshot version can all be copied in one transaction.
// Different bytes and scopes detect accidental merging of identical GAVs.
async function stage(){
  const expected=[]
  for(let n=1;n<=count;n++){
    const stamp='1.0-20260120.'+String(100000+Math.floor(n/60)*100+n%60)+'-'+n
    const path=[prefix,artifactId,version,artifactId+'-'+stamp+'.pom'].join('/')
    const scope=['runtime','compile','test'][n%3]
    const bytes=Buffer.from('<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>'+
      '<groupId>'+groupId+'</groupId><artifactId>'+artifactId+'</artifactId><version>'+version+'</version>'+
      '<name>Fahrplan '+n+'</name><dependencies><dependency><groupId>'+groupId+'</groupId>'+
      '<artifactId>kalender</artifactId><version>1.0</version><scope>'+scope+'</scope></dependency></dependencies></project>')
    await request('PUT','/artifactory/'+staging+'/'+path,201,bytes)
    expected.push({repo,path,sha256:hash(bytes),groupId,artifactId,version,scopes:[scope]})
  }
  return expected
}

function assertCounts(report,total,pending=0){
  assert.deepEqual(report.coverage,{total,pending,failed:0,partial:0})
  assert.equal(report.pomCount,total-pending)
  assert.equal(report.buildCount,0)
  assert.deepEqual(report.builds,[])
}

async function waitForIndex(){
  const start=performance.now()
  let firstPending,remaining=count,polls=0
  do{
    const result=await usage({limit:1})
    const pending=result.coverage.pending
    assert(Number.isInteger(pending)&&pending>=0&&pending<=remaining)
    assertCounts(result,count,pending)
    firstPending??=pending
    remaining=pending
    polls++
    if(!pending)return {firstPending,polls,elapsed:Math.round(performance.now()-start)}
    await sleep(100)
  }while(performance.now()-start<60000)
  throw new Error('POM-Index nach 60 Sekunden unvollständig, offen '+remaining+' von '+count)
}

async function verifyPages(expected){
  for(const limit of [10,100]){
    const all=[]
    for(let offset=0;offset<count;offset+=limit){
      const report=await usage({offset,limit})
      assertCounts(report,count)
      assert.deepEqual(report.poms,expected.slice(offset,offset+limit))
      all.push(...report.poms)
    }
    assert.deepEqual(all,expected)
    const end=await usage({offset:count,limit})
    assertCounts(end,count)
    assert.deepEqual(end.poms,[])
  }
  const hidden=await usage({q:staging})
  assert.deepEqual(hidden,{buildCount:0,pomCount:0,builds:[],poms:[],coverage:{total:count,pending:0,failed:0,partial:0}})
}

try{
  await setup()
  const grantStage=await grant(staging)
  const start=performance.now()
  const expected=await stage()
  const uploaded=performance.now()
  const prepared=await waitForIndex()
  await request('DELETE',api+'permissions/'+grantStage.id,204)
  const empty=await usage()
  assertCounts(empty,0)
  assert.deepEqual(empty.poms,[])
  const copy={action:'copy',scope:'version',repo:staging,targetRepo:repo,path:expected[0].path}
  const preview=await post('artifacts/preview',copy)
  assert.equal(preview.count,count)
  const applyStart=performance.now()
  const copied=await post('artifacts/apply',{...copy,revision:preview.revision})
  const committed=performance.now()
  assert.equal(copied.count,count)
  const indexed=await waitForIndex()
  const pages=performance.now()
  await verifyPages(expected)
  console.log(count+' POMs, Upload '+Math.round(uploaded-start)+' ms, danach bis vollständiger Quellindex '+prepared.elapsed+' ms')
  console.log('Atomare Kopie '+Math.round(committed-applyStart)+' ms, danach bis vollständiger Zielindex '+indexed.elapsed+
    ' ms, erste Abfrage '+indexed.firstPending+' offen, '+indexed.polls+' Abfragen im Abstand von mindestens 100 ms')
  console.log('Alle Treffer mit Seitengrößen 10 und 100 geprüft in '+Math.round(performance.now()-pages)+' ms, '+repo)
}finally{
  try{
    if(reader)await request('POST',api+'auth/logout',204,{},reader)
  }finally{
    try{
      if(created)await request('DELETE',api+'users/'+id,204)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{},admin)
    }
  }
}
console.log(checks+' HTTP-Prüfungen zum POM-Rückstand bestanden.')
