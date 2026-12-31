// Node 24, only on an isolated local Depot QA instance. Leaves the UI fixture, removes its scoped user.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD. No remote repositories.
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
const id='qa-use-'+randomUUID().slice(0,8).replaceAll(/112|900/g,'abc'),group='com.firma.'+id,root=group.replaceAll('.','/')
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
const metadata=(item,name,version='1.0',scopes=['compile'])=>({...item,groupId:group,artifactId:name,version,scopes})
const post=(path,body,status=200)=>request('POST',api+path,status,body)
const grant=(repo,prefix=root)=>post('permissions',{subjectType:'user',subject:id,repo,prefix,level:'read'},201)
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204)
const empty=(total,failed=0,partial=0)=>({total,pending:0,failed,partial})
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
async function publish(n,output,input,multi=false){
  const deps=input?[{...input,module:'client'}]:[]
  if(multi)deps.push({...input,module:'server'})
  const result=await post('builds',{name:id+'-werft',number:String(n),artifacts:[output],dependencies:deps},201)
  const {name,number,created,actor}=result.build
  return {id:result.build.id,name,number,created,actor}
}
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
const cmp=(a,b)=>a===b?0:a<b?-1:1
const timestamp=s=>s.slice(0,19)+s.slice(19,-1).replace('.','').padEnd(9,'0')
function expected(builds,poms,coverage,{view='builds',offset=0,limit=10}={}){
  const a=[...builds].sort((a,b)=>cmp(timestamp(b.created),timestamp(a.created))||cmp(a.id,b.id))
  const b=[...poms].sort((a,b)=>cmp(a.repo,b.repo)||cmp(a.path,b.path))
  return {buildCount:a.length,pomCount:b.length,coverage,
    builds:view==='builds'?a.slice(offset,offset+limit):[],poms:view==='poms'?b.slice(offset,offset+limit):[]}
}
async function check(file,builds,poms,coverage,options={},cookie){
  const actual=await usage(file,options,200,cookie)
  assert.deepEqual(actual,expected(builds,poms,coverage,options))
}
async function fixture(){
  const target=await put(release,'seekarten','1.8.2','.jar','Karten '+id)
  const copy=await upload(stage,target.path,'Karten '+id)
  assert.equal(target.sha256,copy.sha256)
  const dep=extra=>edge('seekarten','1.8.2',extra)
  const builds=[],poms=[]
  for(let i=1;i<=13;i++){
    const secret=i===13,name=secret?'leuchtturm':'kompass-'+String(i).padStart(2,'0')
    const scopes=i===1?['compile','provided','test']:['compile']
    let dependencies=dep(),extra=''
    if(i===1)dependencies+=dep(tag('scope','test'))+dep(tag('scope','provided')+tag('optional','true'))+dep()
    if(i===2){
      dependencies=edge('seekarten','${version.karten}')
      extra=tag('properties',tag('version.karten','1.8.2'))
    }
    if(i===3){
      dependencies=edge('seekarten','')
      extra=tag('dependencyManagement',tag('dependencies',dep()))
    }
    const descriptor=await pom(secret?hidden:release,name,dependencies,extra)
    poms.push(metadata(descriptor,name,'1.0',scopes))
    builds.push(await publish(secret?900:100+i,descriptor,target,i===1))
  }
  // Outputs alone, a different physical repository and a different path with the same bytes are not inputs here.
  const produced=await publish(201,target)
  const otherPath=await put(release,'daten','1.0','.jar','Karten '+id)
  const plain=await upload(release,root+'/readme.txt','Karten '+id)
  const binary=await put(stage,'paket','1')
  const alternate=await publish(202,binary,copy)
  await publish(203,binary,otherPath)
  const raw=await publish(204,binary,plain)
  assert(produced.id)
  return {target,copy,plain,alternate,raw,builds,poms}
}
async function lists({target,copy,plain,alternate,raw,builds,poms}){
  const coverage=await indexed(target)
  assert(coverage.total>=13)
  await check(target,builds,poms,coverage)
  await check(copy,[alternate],poms,coverage)
  await check(plain,[raw],[],coverage)
  // A file without Maven coordinates still has build evidence. Expanding it cannot produce a POM graph.
  const graph={transitiveCount:0,truncated:false,transitive:[]}
  assert.deepEqual(await usage(plain,{transitive:true}),{...expected([raw],[],coverage),...graph})
  assert.deepEqual(await usage(plain,{view:'transitive'}),{...expected([raw],[],coverage,{view:'transitive'}),...graph})
  // The text filter spans the repository and path, before sorting and pagination.
  const prefix=(release+'/'+root+'/kompass-').toUpperCase()
  await check(target,[],poms.slice(0,12),coverage,{view:'poms',q:'  '+prefix+'  ',offset:10,limit:2})
  for(const view of ['builds','poms']){
    for(const [offset,limit] of [[0,100],[0,1],[9,3],[10,10],[13,1],[99,100]])
      await check(target,builds,poms,coverage,{view,offset,limit})
    await check(target,[],[poms[11]],coverage,{view,q:'KoMpAsS-12'})
    await check(target,[],[poms[12]],coverage,{view,q:group+':leuchtturm:1.0'})
    await check(target,[],[poms[12]],coverage,{view,q:hidden})
    await check(target,[],poms.slice(0,12),coverage,{view,q:'kompass-'})
    await check(target,builds,[],coverage,{view,q:'WeRfT'})
    await check(target,[builds[11]],[],coverage,{view,q:'112'})
    for(const q of ['%','_','x'.repeat(511)])await check(target,[],[],coverage,{view,q})
  }
}

async function rights({target,builds,poms}){
  await usage(target,{},401,'')
  await usage(target,{},404,reader)
  await grant(release,root+'/seekarten/1.8.20')
  await usage({...target,sha256:'0'.repeat(64)},{},404,reader)
  const base=await grant(release,root+'/seekarten/1.8.2')
  await check(target,[],[],empty(0),{},reader)
  await grant(release,root+'/kompass-01')
  await check(target,[builds[0]],[poms[0]],empty(1),{view:'poms'},reader)
  await check(target,[builds[0]],[poms[0]],empty(1),{view:'builds'},reader)
  const broad=await grant(release)
  const visible=builds.slice(0,12),declared=poms.slice(0,12)
  for(const view of ['builds','poms']){
    await check(target,visible,declared,empty(12),{view,limit:10,offset:10},reader)
    await check(target,[],[],empty(12),{view,q:'leuchtturm'},reader)
    await check(target,[],[],empty(12),{view,q:'900'},reader)
  }
  const access=await grant(hidden)
  await check(target,builds,poms,empty(13),{view:'poms',limit:100},reader)
  await check(target,builds,poms,empty(13),{view:'builds',limit:100},reader)
  const config=(await get(api+'overview')).repositories.find(r=>r.key===hidden)
  const edit=(current,overrides)=>request('PUT',repos+'/'+hidden,200,{...current,...overrides})
  let current=await edit(config,{enabled:false})
  await usage(poms[12],{},503,reader)
  await check(target,visible,declared,empty(12),{},reader)
  current=await edit(current,{enabled:true,excludes:[group]})
  await usage(poms[12],{},404,reader)
  await check(target,visible,declared,empty(12),{view:'poms'},reader)
  await edit(current,{excludes:[]})
  await revoke(access)
  await check(target,visible,declared,empty(12),{},reader)
  await revoke(broad)
  await revoke(base)
  await usage(target,{},404,reader)
}

async function invalid(target){
  const params=address(target)
  for(const key of Object.keys(params)){
    const missing={...params}
    delete missing[key]
    await get(endpoint+new URLSearchParams(missing),400)
  }
  const full={...params,view:'poms',q:'x',offset:'0',limit:'10'}
  for(const key of Object.keys(full)){
    const duplicate=new URLSearchParams(full)
    duplicate.append(key,full[key])
    await get(endpoint+duplicate,400)
  }
  for(const bad of [{unknown:'x'},{view:'files'},{view:'POMS'},{view:''},{offset:-1},{offset:'x'},
    {limit:0},{limit:101},{limit:'x'},{q:'a\nb'},{q:'a'.repeat(512)},{repo:virtual},
    {sha256:'F'.repeat(64)},{sha256:'g'.repeat(64)},{sha256:'0'.repeat(63)},{path:'/'+target.path}])
    await usage(target,bad,400)
  await usage(target,{sha256:'0'.repeat(64)},409)
  await usage(target,{path:target.path.replace('.jar','-missing.jar')},404)
}

async function types(){
  // Give the reader an isolated view of the coverage calculation, including malformed and partial POMs.
  await grant(stage)
  const dep=(type,scope='compile',classifier='')=>edge('bibliothek','3',tag('type',type)+tag('scope',scope)
    +(classifier?tag('classifier',classifier):''))
  const rules=[['.jar',['compile','provided']],['-tests.jar',['test']],['-sources.jar',['runtime']],
    ['-javadoc.jar',['compile']],['-client.jar',['compile']],['-custom.jar',['provided']],['.zip',['test']]]
  const edges=dep('maven-plugin')+dep('ejb','provided')+dep('test-jar','test')+dep('java-source','runtime')
    +dep('javadoc')+dep('ejb-client')+dep('test-jar','provided','custom')+dep('zip','test')
  const good=await pom(stage,'typen',edges)
  const irrelevant=edge('bibliothek','3','',group+'.sibling')+edge('bibliothek','3.0')+edge('bibliothek-alt','3')
  await pom(stage,'fremd',irrelevant,tag('dependencyManagement',tag('dependencies',dep('jar'))))
  await put(stage,'kaputt','1','.pom','<project><broken>')
  const partial=await pom(stage,'teilweise',edge('bibliothek','[3,4)')+edge('bibliothek','${version.unbekannt}')
    +edge('bibliothek','')+edge('bibliothek','3',tag('scope','runtime')))
  await put(stage,'nebenanhang','1','-tests.pom',project('nebenanhang','1',dep('jar')))
  const coverage=empty(5,1,1) // The reader can also see kompass-01 from the earlier permission test.
  assert.deepEqual(await indexed(good,reader),coverage)
  for(const [suffix,scopes] of rules){
    const target=await put(stage,'bibliothek','3',suffix)
    const matching=[metadata(good,'typen','1.0',scopes)]
    if(suffix==='.jar')matching.push(metadata(partial,'teilweise','1.0',['runtime']))
    await check(target,[],matching,coverage,{view:'poms'},reader)
    await check(target,[],[],coverage,{view:'poms',q:'kaputt'},reader)
  }
}

async function lifecycle(){
  await grant(snap)
  const version='3.0-SNAPSHOT',module='lotse',consumer='schiff'
  const first=await put(snap,module,version,'.jar',id+'-first','3.0-20260120.081500-1')
  const second=await put(snap,module,version,'.jar',id+'-second','3.0-20260120.081500-10')
  const destination=await put(snap,module,version)
  const edges=edge(module,version)
  const descriptor=await pom(snap,consumer,edges,'',version)
  const expected=[metadata(descriptor,consumer,version)]
  const proof=await publish(301,descriptor,first)
  const old=await publish(302,descriptor,destination)
  const coverage=await indexed(first,reader)
  await check(first,[proof],expected,coverage,{view:'poms'},reader)
  await check(second,[],expected,coverage,{view:'poms'},reader)
  await check(destination,[old],expected,coverage,{},reader)
  const replacement=await put(snap,module,version,'.jar',id+'-replacement')
  await usage(destination,{},409,reader)
  await check(replacement,[],expected,coverage,{view:'poms'},reader)
  // The XML still names the same coordinates, but the selected bytes above have changed.
  const changed=await pom(snap,consumer,edge(module,'4.0-SNAPSHOT'),'',version)
  await usage(descriptor,{},409,reader)
  assert.deepEqual(await indexed(first,reader),coverage)
  await check(first,[proof],[],coverage,{view:'poms'},reader)
  const back=await pom(snap,consumer,edges,'',version)
  assert.notEqual(changed.sha256,back.sha256)
  assert.deepEqual(back,descriptor)
  await indexed(first,reader)
  await check(first,[proof],expected,coverage,{view:'poms'},reader)
  const trash=await remove(back)
  await usage(back,{},404,reader)
  await check(first,[proof],[],{...coverage,total:coverage.total-1},{view:'poms'},reader)
  await restore(trash)
  assert.deepEqual(await indexed(first,reader),coverage)
  await check(first,[proof],expected,coverage,{view:'poms'},reader)
  const removed=await remove(first)
  await usage(first,{},404,reader)
  await restore(removed)
  await check(first,[proof],expected,coverage,{},reader)
}
try{
  await setup()
  const data=await fixture()
  await lists(data)
  await invalid(data.target)
  await rights(data)
  await types()
  await lifecycle()
  const coverage=await indexed(data.target)
  assert(coverage.failed>=1&&coverage.partial>=1)
  await check(data.target,data.builds,data.poms,coverage,{view:'poms',limit:100})
  await check(data.target,data.builds,data.poms,coverage,{view:'builds',limit:100})
  console.log('DEPOT_USAGE_ID='+id)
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
console.log(checks+' HTTP-Prüfungen zur Verwendung bestanden.')
