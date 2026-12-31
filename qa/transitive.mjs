// Node 24, only on an isolated local Depot QA instance. Leaves the UI fixture, removes its scoped user.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD. No remote repositories.
// DEPOT_TRANSITIVE_LIMIT=1 checks the traversal and serialized-edge limits independently of depth.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { createHash, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'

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
const id='qa-tr-'+randomUUID().slice(0,8),group='com.firma.'+id,root=group.replaceAll('.','/')
const [release,stage,snap,virtual,hidden]=['release','stage','snap','virtual','hidden'].map(s=>id+'-'+s)
const auth={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const user={username:id,password:randomUUID(),role:'scoped'}
const api='/api/v1/',endpoint=api+'artifacts/usage?',repos=api+'repositories'
const hash=content=>createHash('sha256').update(content).digest('hex')
const address=({repo,path,sha256})=>({repo,path,sha256})
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const get=(url,code=200,cookie)=>request('GET',url,code,undefined,cookie)
const usage=(entry,options={},status=200,cookie)=>get(endpoint+new URLSearchParams({...address(entry),...options}),status,cookie)
let admin,reader,created=false,checks=0

async function request(method,path,status,body,cookie=admin){
  const url=new URL(path,server)
  assert.equal(url.origin,server.origin)
  const json=body!==undefined&&!Buffer.isBuffer(body)
  const response=await fetch(url,{method,signal:AbortSignal.timeout(20000),redirect:'error',
    headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:server.origin,'X-Depot-UI':'1'}),
      ...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  assert(![auth.password,user.password,admin,reader].some(s=>s&&bytes.includes(s)),'Geheimnis in einer HTTP-Antwort.')
  if(path.startsWith(endpoint)){
    assert(!bytes.includes(env.DEPOT_DATA)&&!bytes.includes(JSON.stringify(env.DEPOT_DATA).slice(1,-1)))
    if(status===200)assert.match(response.headers.get('content-type')||'',/^application\/json\b/i)
  }
  if(status>=400||!path.startsWith(api))return
  if(path===api+'auth/login'){
    const cookie=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
    assert(cookie)
    return cookie.split(';')[0]
  }
  if(bytes.length)return JSON.parse(bytes.toString())
}

async function setup(){
  const status=await get(api+'auth/status')
  assert(status.local&&!status.setup&&!status.authenticated)
  admin=await login(auth)
  assert.equal((await get(api+'overview')).role,'admin')
  const ops=await get(api+'operations')
  assert(ops.ready&&isAbsolute(ops.dataPath)&&relative(env.DEPOT_DATA,await realpath(ops.dataPath))==='')
  const marker=await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))
  assert(marker.isFile()&&marker.nlink===1)
  await request('POST',api+'users',201,user)
  created=true
  reader=await login(user)
  for(const key of [release,stage,snap,hidden])await request('POST',repos,201,{key,type:'local',policy:'mixed'})
  await request('POST',repos,201,{key:virtual,type:'virtual',members:[release,stage]})
}

const tag=(name,value)=>'<'+name+'>'+value+'</'+name+'>'
const gav=(name,version,groupId=group)=>tag('groupId',groupId)+tag('artifactId',name)+(version?tag('version',version):'')
const edge=(name,version,extra='',groupId)=>tag('dependency',gav(name,version,groupId)+extra)
const project=(name,version,edges='',extra='')=>'<project xmlns="http://maven.apache.org/POM/4.0.0">'+
  tag('modelVersion','4.0.0')+gav(name,version)+extra+tag('dependencies',edges)+'</project>'
const post=(path,body,status=200)=>request('POST',api+path,status,body)
const grant=(repo,prefix=root)=>post('permissions',{subjectType:'user',subject:id,repo,prefix,level:'read'},201)
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204)
async function upload(repo,path,bytes){
  assert([release,stage,snap,hidden].includes(repo)&&path.startsWith(root+'/'))
  const content=Buffer.from(bytes)
  await request('PUT','/artifactory/'+repo+'/'+path,201,content)
  return {repo,path,sha256:hash(content)}
}
function put(repo,name,version,suffix='.jar',content,stamp=version){
  const path=root+'/'+name+'/'+version+'/'+name+'-'+stamp+suffix
  return upload(repo,path,content??repo+'/'+path)
}
const pom=(repo,name,edges='',extra='',version='1.0')=>
  put(repo,name,version,'.pom',project(name,version,edges,extra))
async function remove(file){
  const spec={action:'delete',repo:file.repo,path:file.path,scope:'file'}
  const {revision}=await post('artifacts/preview',spec)
  const result=await post('artifacts/apply',{...spec,revision})
  assert.equal(result.count,1)
  assert(result.trashId)
  return result.trashId
}
async function restore(trash){
  const result=await post('trash/'+trash+'/restore',{})
  assert.equal(result.count,1)
}

// The index is asynchronous. All checks use committed, independent HTTP reads and a bounded wait.
async function indexed(file,cookie){
  for(let n=0;n<150;n++){
    const {coverage}=await usage(file,{},200,cookie)
    for(const field of ['total','pending','failed','partial'])assert(Number.isSafeInteger(coverage[field])&&coverage[field]>=0)
    if(!coverage.pending)return coverage
    await sleep(250)
  }
  throw new Error('POM-Index blieb unvollständig.')
}

const ref=(item,artifactId,version='1.0',options={})=>({...item,groupId:group,artifactId,version,
  scope:'compile',optional:false,extension:'jar',classifier:'',...options})
const scope=value=>tag('scope',value)
const optional=tag('optional','true')
const type=value=>tag('type',value)
const classifier=value=>tag('classifier',value)
const dep=(name,extra='')=>edge(name,'1.0',extra)
const exclude=(name,groupId=group)=>tag('exclusions',tag('exclusion',tag('groupId',groupId)+tag('artifactId',name)))
const entry=async(repo,name,edges,options={},version='1.0',extra='')=>
  ref(await pom(repo,name,edges,extra,version),name,version,options)
const compare=(a,b)=>a===b?0:a<b?-1:1
const order=(a,b)=>compare(a[0].repo,b[0].repo)||compare(a[0].path,b[0].path)
const view='transitive'
const chain=(target,options={},status=200,cookie)=>usage(target,{view,...options},status,cookie)

async function check(target,paths,{cookie,q,limit=10,offset=0,truncated=false,direct,coverage}={}){
  const options={limit,offset}
  if(q!==undefined)options.q=q
  const report=await chain(target,options,200,cookie)
  assert.deepEqual(report.builds,[])
  assert.deepEqual(report.poms,[])
  assert.equal(report.buildCount,0)
  assert.equal(report.truncated,truncated)
  if(direct!==undefined)assert.equal(report.pomCount,direct)
  if(coverage)assert.deepEqual(report.coverage,coverage)
  assert.equal(report.transitiveCount,paths.length)
  assert.deepEqual(report.transitive,[...paths].sort(order).slice(offset,offset+limit).map(steps=>({steps})))
  return report
}

async function fixture(){
  const target=await put(release,'gezeiten','1.2.0')
  const depTarget=edge('gezeiten','1.2.0',scope('runtime'))
  const tides=await entry(stage,'pegel',depTarget,{scope:'runtime'})
  const deep=await entry(stage,'wasserstand',dep('pegel'))
  const restricted=await entry(hidden,'lotse',depTarget,{scope:'runtime'})
  const onlyViaHidden=await entry(release,'lotsenportal',dep('lotse'))
  const publicPaths=[[deep,tides]]
  for(let i=1;i<=12;i++){
    const name='hafen-'+String(i).padStart(2,'0')
    const projectScope=['compile','test','provided','runtime'][i%4]
    const direct=i<=6,mid=direct?'pegel':'wasserstand'
    const xml=dep(mid,scope(projectScope)+(i===12?optional:''))
    const root=await entry(release,name,xml,{scope:projectScope,optional:i===12})
    publicPaths.push(direct?[root,tides]:[root,deep,tides])
  }
  const all=[...publicPaths,[onlyViaHidden,restricted]]
  const coverage=await indexed(target)
  const base=await usage(target)
  assert.deepEqual(base,{buildCount:0,pomCount:2,coverage,builds:[],poms:[]})
  const flags={transitiveCount:all.length,truncated:false,transitive:[]}
  assert.deepEqual(await usage(target,{transitive:false}),base)
  assert.deepEqual(await usage(target,{transitive:true}),{...base,...flags})
  const declarations=await usage(target,{view:'poms'})
  assert.deepEqual(await usage(target,{view:'poms',transitive:true}),{...declarations,...flags})
  const first=await check(target,all,{direct:2,coverage})
  assert.deepEqual(await chain(target),first)
  assert.deepEqual(await chain(target,{transitive:true}),first)
  for(const [offset,limit] of [[0,100],[0,1],[9,4],[10,10],[14,1],[999,100]]){
    await check(target,all,{limit,offset,direct:2,coverage})
  }
  // Root-only filters do not cut off necessary intermediate layers or match ancestors.
  await check(target,publicPaths.slice(1),{q:'HaFeN-',limit:100,direct:0,coverage})
  const prefix=(release+'/'+root+'/hafen-').toUpperCase()
  await check(target,publicPaths.slice(1),{q:'  '+prefix+'  ',offset:10,limit:2,direct:0,coverage})
  await check(target,[publicPaths[12]],{q:group+':hafen-12:1.0',direct:0,coverage})
  await check(target,[publicPaths[0]],{q:stage,direct:1,coverage})
  await check(target,[publicPaths[0]],{q:'wasserstand',direct:0,coverage})
  for(const q of ['pegel','%','_','x'.repeat(511)])await check(target,[],{q,coverage})
  return {target,tides,publicPaths,all}
}

async function rights({target,tides,publicPaths,all}){
  await chain(target,{},401,'')
  await chain(target,{},404,reader)
  const access=await grant(release)
  const checked=(paths,direct,total,more={})=>check(target,paths,{cookie:reader,limit:100,direct,
    coverage:{total,pending:0,partial:0,failed:0},...more})
  await checked([],0,13)
  await grant(stage,root+'/pegel-2')
  await checked([],0,13)
  const intermediate=await grant(stage,root+'/pegel')
  await checked(publicPaths.slice(1,7),1,14)
  const visible=await grant(stage)
  await checked(publicPaths,1,15)
  await checked([],0,15,{q:'lotsenportal'})
  await checked(publicPaths,1,15,{offset:10,limit:10})
  const secret=await grant(hidden)
  await checked(all,2,16)
  await revoke(secret)
  await checked(publicPaths,1,15)
  const config=(await get(api+'overview')).repositories.find(r=>r.key===stage)
  const edit=(current,overrides)=>request('PUT',repos+'/'+stage,200,{...current,...overrides})
  let current=await edit(config,{enabled:false})
  await chain(tides,{},503,reader)
  await checked([],0,13)
  current=await edit(current,{enabled:true,excludes:[group]})
  await chain(tides,{},404,reader)
  await checked([],0,13)
  await edit(current,{excludes:[]})
  await checked(publicPaths,1,15)
  await revoke(visible)
  await revoke(intermediate)
  await checked([],0,13)
  await revoke(access)
  await chain(target,{sha256:'0'.repeat(64)},404,reader)
}

async function invalid(target){
  const params={...address(target),view,transitive:'true',q:'Hafen',offset:'0',limit:'10'}
  for(const key of Object.keys(params)){
    const repeated=new URLSearchParams(params)
    repeated.append(key,params[key])
    await get(endpoint+repeated,400)
    if(Object.hasOwn(address(target),key)){
      repeated.delete(key)
      await get(endpoint+repeated,400)
    }
  }
  for(const bad of [{unknown:1},{view:'indirect'},{view:''},{transitive:''},{transitive:'0'},{transitive:'yes'},
    {transitive:false},{q:'a\nb'},{q:'x'.repeat(512)},{offset:-1},{limit:0},{limit:101},{repo:virtual},
    {sha256:'F'.repeat(64)},{sha256:'0'.repeat(63)},{path:'/'+target.path}])await chain(target,bad,400)
  await chain(target,{sha256:'0'.repeat(64)},409)
  await chain(target,{path:target.path.replace('.jar','-missing.jar')},404)
}

// Only compile/runtime dependencies pass through an intermediate project.
// The first declaration in a reported chain can have broader scopes and can be optional.
async function selectors(){
  const target=await put(release,'strom','1.0')
  const root=await entry(stage,'netz',dep('strom',scope('runtime')),{scope:'runtime'})
  const result=[]
  for(const [name,extra] of [['test',scope('test')],['provided',scope('provided')],['optional',optional],
    ['system',scope('system')],['import',scope('import')],['unknown',scope('${extern}')]]){
    await pom(stage,'ausgang-'+name,dep('strom',extra))
    await pom(stage,'leser-'+name,dep('ausgang-'+name))
    const project=await entry(stage,'anfang-'+name,dep('netz',extra),
      extra===optional?{optional:true}:{scope:name})
    await pom(stage,'eltern-'+name,dep('anfang-'+name))
    if(['optional','test','provided'].includes(name))result.push([project,root])
  }
  for(const [name,extra,extension,suffix] of [
    ['testarchiv',type('test-jar'),'jar','tests'],['paket',type('war'),'war',''],
    ['projekt',type('pom'),'pom',''],['plattform',type('zip')+classifier('linux'),'zip','linux']
  ]){
    const first=await entry(stage,name,dep('netz',extra),{extension,classifier:suffix})
    result.push([first,root])
  }
  const exact=await entry(stage,'vorlage',dep('netz'))
  result.push([exact,root])
  for(const [index,extra] of [exclude('strom'),exclude('*'),exclude('strom','*'),exclude('*','*'),exclude('netz')].entries())
    await pom(stage,'sperre-'+index,dep('vorlage',extra))
  const passthrough=await entry(stage,'erlaubt',dep('vorlage',exclude('strom',group+'.fremd')))
  result.push([passthrough,exact,root])
  await pom(stage,'sperre-innen',dep('netz',exclude('strom')))
  await pom(stage,'sperre-aussen',dep('sperre-innen'))
  await pom(stage,'fremd',edge('netz','1.0.0')+edge('netz','1.0','',group+'.fremd')+
    edge('netz','[1.0,2.0)')+edge('netz','${version.unbekannt}'))
  const managed=await entry(stage,'verwaltet',edge('netz',''),{},'1.0',tag('dependencyManagement',tag('dependencies',dep('netz'))))
  result.push([managed,root])
  const coverage=await indexed(target)
  assert(coverage.partial>=2)
  await check(target,result,{limit:100,coverage})
}

async function alternatives(){
  const target=await put(release,'signal','1.0')
  const via=await entry(release,'kanal',dep('signal'))
  // A direct consumer is not listed. Its own users can still have an indirect path.
  const optionalDirect=await entry(release,'sender',dep('signal',optional)+dep('kanal'))
  const receiver=await entry(release,'empfang',dep('sender'))
  const direct=await entry(release,'funk',dep('kanal')+dep('signal'))
  const shortest=await entry(release,'kurz',dep('funk')+dep('sender'))
  // A cyclic POM at the target coordinates must never be reported as a consumer.
  await pom(stage,'signal',dep('kanal'))
  const cycle=await entry(release,'rund',dep('umlauf')+dep('kanal'))
  const other=await entry(release,'umlauf',dep('rund'))
  // The shorter path via 'kanal' is excluded for one upstream project.
  const left=await entry(release,'links',dep('funk'))
  const branch=await entry(release,'verteiler',dep('kanal')+dep('links'))
  const upstream=await entry(release,'abo',dep('verteiler',exclude('kanal')))
  const expected=[[receiver,optionalDirect,via],[shortest,direct],[cycle,via],[other,cycle,via],
    [left,direct],[branch,via],[upstream,branch,left,direct]]
  const coverage=await indexed(target)
  const result=await check(target,expected,{coverage,direct:3})
  assert.deepEqual(await chain(target),result)
  await check(target,[[upstream,branch,left,direct]],{q:':abo:',direct:0})
}

async function depth(){
  const target=await put(release,'basis','1.0')
  const paths=[]
  let name='basis',steps=[]
  for(let n=1;n<=8;n++){
    const current='ebene-'+n
    const node=await entry(release,current,dep(name))
    steps=[node,...steps]
    if(n>=2)paths.push(steps)
    name=current
  }
  await indexed(target)
  await check(target,paths,{direct:1,truncated:false})
  await pom(release,'neun-blockiert',dep(name,exclude('basis')))
  await indexed(target)
  await check(target,paths,{direct:1,truncated:false})
  await pom(release,'neun',dep(name))
  await indexed(target)
  await check(target,paths,{direct:1,truncated:true})
  const extended=await usage(target,{transitive:true})
  assert.equal(extended.truncated,true)
  assert.equal(extended.transitiveCount,7)
  assert.deepEqual(extended.transitive,[])
}

async function visitLimit(){
  const target=await put(release,'knoten','1.0')
  const direct=[],names=Array.from({length:7},(_,i)=>'ring-'+i)
  for(let i=0;i<4;i++)direct.push(await entry(release,'steg-'+i,dep('knoten')))
  // Four disjoint starts, followed by any non-empty permutation of seven distinct GAVs.
  // 4 * (7 + 42 + 210 + 840 + 2520 + 5040 + 5040) = 54,796 valid paths.
  // None can exceed eight steps. Only seven indirect consumers remain after deduplication.
  const projects=[]
  for(const name of names){
    const dependencies=[...direct.map(step=>step.artifactId),...names.filter(n=>n!==name)]
    projects.push(await entry(release,name,dependencies.map(n=>dep(n)).join('')))
  }
  const coverage=await indexed(target)
  const result=await chain(target)
  assert.deepEqual(result.coverage,coverage)
  assert.equal(result.truncated,true)
  assert.equal(result.pomCount,direct.length)
  assert.equal(result.transitiveCount,projects.length)
  assert.equal(result.transitive.length,projects.length)
  for(const [i,{steps}] of result.transitive.entries()){
    assert.equal(steps.length,2)
    assert.deepEqual(steps[0],projects[i])
    assert.deepEqual(steps[1],direct.find(step=>step.path===steps[1].path))
  }
  assert.deepEqual(await chain(target),result)
  console.log('Arbeitsgrenze mit elf POMs und 54.796 möglichen Pfaden, sieben eindeutige Treffer OK')
}

async function volumeLimit(){
  const target=await put(release,'volumen','1.0')
  const bridge=await put(release,'speicher','1.0')
  const middle=await entry(release,'speicher',dep('volumen'))
  // Keep the XML small. Expanding one property produces 100 distinct exclusions per
  // declaration and > 8 MiB of ASCII in aggregate, even without any JSON overhead.
  const properties=tag('properties',tag('unused.id','x'.repeat(940)))
  const exclusions=Array.from({length:100},(_,i)=>
    tag('exclusion',tag('groupId','org.unused')+tag('artifactId','${unused.id}-'+i))).join('')
  const declaration=dep('speicher',tag('exclusions',exclusions))
  const consumers=[]
  for(let n=0;n<100;n++){
    const name='volumen-'+String(n).padStart(3,'0')
    consumers.push(await entry(release,name,declaration,{},'1.0',properties))
  }
  assert(consumers.length*100*940>8*1024*1024)
  const coverage=await indexed(target)
  // Establish all 100 indexed references independently via the direct lookup on the bridge.
  const direct=await usage(bridge,{view:'poms',limit:100})
  assert.equal(direct.pomCount,consumers.length)
  assert.deepEqual(direct.poms.map(address),consumers.map(address))
  const result=await chain(target,{limit:100})
  const found=result.transitiveCount
  assert(found>0&&found<consumers.length)
  const expected=consumers.slice(0,found).map(first=>[first,middle])
  const repeated=await check(target,expected,{coverage,limit:100,direct:1,truncated:true})
  assert.deepEqual(repeated,result)
  console.log('8-MiB-Grenze bei '+found+' von '+consumers.length+' Verweisen, identisches Teilergebnis bestätigt')
}

async function lifecycle(){
  const version='2.0-SNAPSHOT'
  const first=await put(snap,'horizont',version,'-tests.jar',undefined,'2.0-20260120.081500-1')
  const later=await put(snap,'horizont',version,'-tests.jar',undefined,'2.0-20260120.081500-2')
  const binary=await put(snap,'horizont',version)
  const plain=await upload(snap,root+'/readme.txt','Keine Maven-Datei')
  const declaration=edge('horizont',version,type('test-jar'))
  const links=await entry(snap,'welle',declaration,{classifier:'tests'},version)
  const consumer=await entry(release,'marine',edge('welle',version))
  const all=[[consumer,links]]
  await indexed(first)
  await check(first,all,{direct:1})
  await check(later,all,{direct:1})
  await check(binary,[],{direct:0})
  await check(plain,[],{direct:0})

  // Two physical descriptors with the same GAV can support the same path. Count the consuming POM once.
  const second=await entry(stage,'welle',declaration,{classifier:'tests'},version)
  await indexed(first)
  const chosen=await chain(first)
  assert.equal(chosen.transitiveCount,1)
  assert.equal(chosen.pomCount,2)
  assert.equal(chosen.transitive.length,1)
  const steps=chosen.transitive[0].steps
  assert.deepEqual(steps,steps[1].repo===snap?[consumer,links]:[consumer,second])
  assert.deepEqual(await chain(first),chosen)
  const gone=await remove(second)
  await chain(second,{},404)
  await check(first,all,{direct:1})
  const changed=await entry(snap,'welle',edge('horizont',version),{},version)
  await chain(links,{},409)
  await indexed(first)
  await check(first,[],{direct:0})
  await check(binary,[[consumer,changed]],{direct:1})
  await restore(gone)
  await indexed(first)
  await check(first,[[consumer,second]],{direct:1})
  await check(binary,[[consumer,changed]],{direct:1})
  const original=await remove(first)
  await chain(first,{},404)
  await check(later,[[consumer,second]],{direct:1})
  await restore(original)
  await check(first,[[consumer,second]],{direct:1})
}
try{
  await setup()
  const data=await fixture()
  await invalid(data.target)
  await rights(data)
  await selectors()
  await alternatives()
  await depth()
  if(env.DEPOT_TRANSITIVE_LIMIT==='1'){
    await visitLimit()
    await volumeLimit()
  }
  await lifecycle()
  const coverage=await indexed(data.target)
  await check(data.target,data.all,{limit:100,coverage,direct:2})
  console.log('DEPOT_TRANSITIVE_ID='+id)
  console.log('Ziel '+data.target.repo+'/'+data.target.path)
}finally{
  try{
    if(reader)await request('POST',api+'auth/logout',204,{},reader)
  }finally{
    try{
      if(created)await request('DELETE',api+'users/'+id,204)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{})
    }
  }
}
console.log(checks+' HTTP-Prüfungen zu indirekten POM-Verweisen bestanden.')
