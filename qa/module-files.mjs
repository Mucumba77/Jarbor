// Node 24, only on an isolated local Depot QA instance. Leaves the UI fixture, removes its scoped user.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD. No remote repositories.
import assert from 'node:assert/strict'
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
const id='qa-mod-'+randomUUID().slice(0,8),group='com.firma.'+id,root=group.replaceAll('.','/')
const [release,stage,snap,snap2,hidden,virtual]=['release','stage','snap','snap2','blocked','virtual'].map(s=>id+'-'+s)
const auth={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const user={username:id,password:randomUUID(),role:'scoped'}
const api='/api/v1/',endpoint=api+'artifacts/module-files?',repos=api+'repositories'
const hash=content=>createHash('sha256').update(content).digest('hex')
const address=({repo,path,sha256})=>({repo,path,sha256})
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const get=(url,code=200,cookie)=>request('GET',url,code,undefined,cookie)
const list=(entry,options={},code=200,cookie)=>get(endpoint+new URLSearchParams({...address(entry),...options}),code,cookie)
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
  assert((await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))).isFile())
  await request('POST',api+'users',201,user)
  created=true
  reader=await login(user)
  const config={}
  for(const key of [release,stage,snap,snap2,hidden]){
    config[key]=await request('POST',repos,201,{key,type:'local',policy:'mixed'})
  }
  await request('POST',repos,201,{key:virtual,type:'virtual',members:[release,stage]})
  return config[hidden]
}

const gav=(module,version)=>'<groupId>'+group+'</groupId><artifactId>'+module+'</artifactId><version>'+version+'</version>'
function pom(module,version){
  const edges=module==='lieferung'&&version==='1.2'?'<dependencies><dependency>'+gav('paket','2.0')+'</dependency></dependencies>':''
  return '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>'+gav(module,version)+edges+'</project>'
}
async function put(repo,version,options={}){
  const {name='lieferung',stamp=version,classifier='',extension='jar',folder=root}=options
  const path=folder+'/'+name+'/'+version+'/'+name+'-'+stamp+(classifier?'-'+classifier:'')+'.'+extension
  assert([release,stage,snap,snap2,hidden].includes(repo)&&path.startsWith(root+'/'))
  const content=Buffer.from(options.content??(extension==='pom'?pom(name,version):repo+' '+path))
  await request('PUT','/artifactory/'+repo+'/'+path,201,content)
  return {repo,path,sha256:hash(content),size:content.length,classifier,extension}
}
async function pair(repo,version,options={}){
  return [await put(repo,version,options),await put(repo,version,{...options,extension:'pom'})]
}
async function fixture(){
  const files=await pair(release,'1.2')
  for(const classifier of ['sources','javadoc','tests','tests-sources','linux','win','mac','api','client','server'])
    files.push(await put(release,'1.2',{classifier}))
  files.push(await put(release,'1.2',{classifier:'native-linux-x86_64',extension:'tar.gz'}))
  files.push(await put(release,'1.2',{classifier:'client.legacy',extension:'jar.asc'}))
  const [previous]=await pair(release,'1.1')
  const [dependency]=await pair(release,'2.0',{name:'paket'})
  const second=await pair(stage,'1.2')
  const blocked=await put(hidden,'1.2',{classifier:'hidden'})
  // Similar names and coordinates must not match, even with full access.
  await put(release,'1.2',{name:'lieferung-api'})
  await put(release,'1.2',{folder:root+'/test'})
  await put(release,'1.20')
  const snapshots=[]
  for(const stamp of ['2.0-20260120.081500-1','2.0-20260120.101500-2']){
    const build=await pair(snap,'2.0-SNAPSHOT',{stamp})
    build.push(await put(snap,'2.0-SNAPSHOT',{stamp,classifier:'sources'}))
    snapshots.push(build)
  }
  const sibling=await pair(snap2,'2.0-SNAPSHOT',{stamp:'2.0-20260120.081500-1'})
  return {files,previous,dependency,second,blocked,snapshots,sibling}
}

// Sort independently of upload order. Embedded PG uses the C locale.
const compareText=(a,b)=>a===b?0:a<b?-1:1
function verify(result,items,first,offset=0,limit=100){
  const expected=[...items].sort((a,b)=>Number(b.repo===first)-Number(a.repo===first)
    ||compareText(a.repo,b.repo)||compareText(a.path,b.path))
  assert.deepEqual(Object.keys(result).sort(),['items','total'])
  assert.equal(result.total,expected.length)
  assert.deepEqual(result.items.map(({created,...file})=>{
    assert(typeof created==='string'&&created.endsWith('Z')&&Number.isFinite(Date.parse(created)))
    return file
  }),expected.slice(offset,offset+limit))
}
async function releaseFiles({files,second,blocked,previous,dependency},config){
  const [jar,descriptor]=files,combined=[...files,...second]
  const full={scope:'all',limit:100}
  verify(await list(jar),files,release,0,10)
  for(const entry of [descriptor,files[2],files.at(-1),files.at(-2)]){
    verify(await list(entry,{scope:'build',limit:100}),files,release)
  }
  verify(await list(jar,full),[...combined,blocked],release)
  const edit=(repo,options)=>request('PUT',repos+'/'+repo.key,200,{...repo,...options})
  const off=await edit(config,{enabled:false})
  verify(await list(jar,full),combined,release)
  await list(blocked,{},503)
  await edit(off,{enabled:true,excludes:[group]})
  await list(blocked,{},404)
  const all=await list(jar,full)
  verify(all,combined,release)
  verify(await list(second[0],full),combined,stage)
  verify(await list(second[1]),second,stage)
  for(const limit of [1,10,100]){
    const pages=[]
    for(let offset=0;offset<=combined.length+limit;offset+=limit){
      const slice=await list(jar,{scope:'all',offset,limit})
      verify(slice,combined,release,offset,limit)
      pages.push(...slice.items)
    }
    assert.deepEqual(pages,all.items)
  }
  verify(await list(jar,{q:'SOURCEs'}),files.filter(f=>f.classifier.endsWith('sources')),release)
  verify(await list(jar,{q:'x86_64'}),[files.at(-2)],release)
  verify(await list(jar,{q:'CLIENT.LEGACY.JAR.ASC'}),[files.at(-1)],release)
  verify(await list(jar,{q:'-StAgE'}),[],release)
  verify(await list(jar,{...full,q:'-StAgE'}),second,release)
  verify(await list(jar,{...full,q:'.pom'}),[descriptor,second[1]],release)
  for(const q of ['%',root,'hidden','x'.repeat(511)])verify(await list(jar,{...full,q}),[],release)
  const graph=await get(api+'artifacts/dependencies?'+new URLSearchParams({repo:release,path:descriptor.path}))
  assert.deepEqual(graph.dependencies.map(edge=>edge.artifactId),['paket'])
  assert.equal(graph.dependencies[0].locations[0].path,dependency.path.replace(/\.jar$/,'.pom'))
  assert.equal((await list(previous)).total,2)
}

async function snapshotFiles({snapshots,sibling}){
  const all=[...snapshots.flat(),...sibling]
  for(const build of [...snapshots,sibling]){
    for(const entry of build)verify(await list(entry),build,entry.repo)
    verify(await list(build[0],{scope:'all'}),all,build[0].repo)
  }
  verify(await list(snapshots[0][0],{scope:'all',q:'101500-2'}),snapshots[1],snap)
  // One build number is a prefix of another. Plain SNAPSHOT is also a separate build.
  const name='paket',version='3-SNAPSHOT'
  const first=await pair(snap,version,{name,stamp:'3-20260120.090000-1'})
  const tenth=await pair(snap,version,{name,stamp:'3-20260120.090000-10'})
  const plain=await pair(snap,version,{name})
  for(const build of [first,tenth,plain])verify(await list(build[0]),build,snap)
  const fresh=await put(snap,version,{name,content:'Ersetzt '+id})
  await list(plain[0],{},409)
  await list(plain[0],{scope:'all',q:'nichts'},409)
  verify(await list(fresh),[fresh,plain[1]],snap)
  verify(await list(fresh,{scope:'all'}),[fresh,plain[1],...first,...tenth],snap)
}

async function access({files,previous,second,snapshots,sibling}){
  const jar=files[0],alt=second[0],all={scope:'all',limit:100}
  const grant=(repo,prefix)=>request('POST',api+'permissions',201,
    {subjectType:'user',subject:id,repo,prefix,level:'read'})
  const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204)
  await list(jar,all,401,'')
  await list(jar,all,404,reader)
  await grant(release,root+'/lieferung/1.1')
  await list(jar,{sha256:'0'.repeat(64)},404,reader)
  assert.equal((await list(previous,{},200,reader)).total,2)
  const read=await grant(release,root+'/lieferung/1.2')
  verify(await list(jar,all,200,reader),files,release)
  verify(await list(jar,{...all,q:'stage'},200,reader),[],release)
  verify(await list(jar,{...all,offset:13,limit:2},200,reader),files,release,13,2)
  await list(alt,all,404,reader)
  const readStage=await grant(stage,root+'/lieferung')
  verify(await list(jar,{...all,offset:13,limit:2},200,reader),[...files,...second],release,13,2)
  await revoke(read)
  await list(jar,all,404,reader)
  verify(await list(alt,all,200,reader),second,stage)
  await revoke(readStage)
  await list(alt,{},404,reader)
  await grant(snap2,root)
  verify(await list(sibling[0],all,200,reader),sibling,snap2)
  await list(snapshots[0][0],all,404,reader)
}

async function invalid({files}){
  const jar=files[0],params=address(jar)
  for(const key of Object.keys(params)){
    const copy={...params}
    delete copy[key]
    await get(endpoint+new URLSearchParams(copy),400)
  }
  const full={...params,scope:'build',q:'x',offset:'0',limit:'10'}
  for(const key of Object.keys(full)){
    const duplicate=new URLSearchParams(full)
    duplicate.append(key,full[key])
    await get(endpoint+duplicate,400)
  }
  for(const bad of [{extra:'1'},{scope:'virtual'},{scope:'ALL'},{q:'a\nb'},{q:'a'.repeat(512)},
    {limit:0},{limit:101},{limit:'x'},{offset:-1},{offset:'x'},{sha256:jar.sha256.toUpperCase()},
    {sha256:'a'.repeat(63)},{sha256:'z'.repeat(64)},{repo:virtual}])await list(jar,bad,400)
  await list(jar,{sha256:'0'.repeat(64)},409)
  await list(jar,{path:jar.path.replace('.jar','-missing.jar')},404)
  const path=root+'/hinweis.txt',content=Buffer.from('QA '+id)
  await request('PUT','/artifactory/'+release+'/'+path,201,content)
  await list({repo:release,path,sha256:hash(content)},{},400)
}

try{
  const config=await setup()
  const data=await fixture()
  await releaseFiles(data,config)
  await snapshotFiles(data)
  await access(data)
  await invalid(data)
  console.log('DEPOT_MODULE_ID='+id)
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
console.log(checks+' HTTP-Prüfungen zur Moduldateiliste bestanden.')
