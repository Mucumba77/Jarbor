// Node 24. Isolated QA server only. Creates its own repositories, test files and one temporary account.
// No external downloads. The dedicated remote stays offline from its creation.
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'

const env=process.env
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD,
  'Isolierte lokale Testinstanz und eingerichtetes Administrationskonto nötig.')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(x=>x.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.hash && !server.search && server.pathname==='/')
if(server.hostname==='localhost'){
  const resolved=await lookup('localhost',{all:true})
  assert(resolved.length && resolved.every(r=>['127.0.0.1','::1'].includes(r.address)))
}

const id='qa-deps-'+randomUUID().slice(0,8)
const [origin,library,other,remote,group]=['root','library','copy','offline','virtual'].map(s=>id+'-'+s)
const groupId='org.depot.qa.'+id
const prefix=groupId.replaceAll('.','/')
const api='/api/v1/', repos=api+'repositories'
const account={username:id,role:'scoped',password:randomUUID()}
const sensitive=[env.DEPOT_PASSWORD,account.password]
const sha256=value=>createHash('sha256').update(value).digest('hex')
const query=params=>'?'+new URLSearchParams(params)
let checks=0, admin, reader, created=false, tokenId

async function request(method,path,status,body,auth=admin){
  const target=new URL(path,server)
  assert.equal(target.origin,server.origin)
  const json=body!=null && !Buffer.isBuffer(body)
  const headers={...auth,...(json?{'Content-Type':'application/json'}:{}),
    ...(method==='GET'?{}:{Origin:server.origin,'X-Depot-UI':'1'})}
  const response=await fetch(target,{method,headers,body:json?JSON.stringify(body):body,
    redirect:'error',signal:AbortSignal.timeout(30000)})
  const text=await response.text()
  assert(!sensitive.some(s=>text.includes(s)),'Geheimnis in einer HTTP-Antwort.')
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  return {headers:response.headers,text}
}
async function json(method,path,status,body,auth){
  const {text}=await request(method,path,status,body,auth)
  if(status>=400 || !text.length)return
  try{return JSON.parse(text)}catch{throw new Error('Ungültiges JSON in '+method+' '+path)}
}
async function login(username,password){
  const {headers}=await request('POST',api+'auth/login',204,{username,password},{})
  const session=headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
  assert(session)
  const Cookie=session.split(';')[0]
  sensitive.push(Cookie.split('=')[1])
  return {Cookie}
}
const get=(path,auth=admin)=>json('GET',path,200,undefined,auth)
const post=(path,body)=>json('POST',path,201,body)
const dependencies=(repo,path,status=200,auth=admin)=>
  json('GET',api+'artifacts/dependencies'+query({repo,path}),status,undefined,auth)
const local=key=>post(repos,{key,type:'local',policy:'mixed'})
const put=(repo,path,data)=>request('PUT','/artifactory/'+repo+'/'+path,201,Buffer.from(data))
const grant=(repo,path)=>post(api+'permissions',{subjectType:'user',subject:id,repo,prefix:path,level:'read'})
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204)
const path=(artifact,version='1.0',suffix='.pom',stamp=version)=>
  prefix+'/'+artifact+'/'+version+'/'+artifact+'-'+stamp+suffix
const tag=(name,value)=>'<'+name+'>'+value+'</'+name+'>'
const gav=(artifact,version='1.0',group=groupId)=>tag('groupId',group)+tag('artifactId',artifact)
  +(version?tag('version',version):'')
const dep=(artifact,version='1.0',extra='',group=groupId)=>tag('dependency',gav(artifact,version,group)+extra)
const list=xml=>tag('dependencies',xml)
const pom=(artifact,extra='',version='1.0')=>'<project xmlns="http://maven.apache.org/POM/4.0.0">'
  +'<modelVersion>4.0.0</modelVersion>'+gav(artifact,version)+extra+'</project>'
const variable=name=>'$'+'{'+name+'}'
const root=path('app'), target=path('core'), secondary=path('core','1.0.1')
const core=pom('core',list(dep('app')))
const child=pom('core',list(dep('limited')),'1.0.1')
const rootPom=pom('app',
  '<properties><lib.version>1.0</lib.version><lib.name>core</lib.name></properties>'
  +tag('dependencyManagement',list(dep('core',variable('lib.version'))+dep('only-managed','5.0')))
  +list(dep(variable('lib.name'),'','',variable('project.groupId'))
    +dep('tools',variable('project.version'),'<type>test-jar</type><classifier>tests</classifier>'
      +'<scope>test</scope><optional>true</optional><exclusions><exclusion>'+gav('skip','')+'</exclusion></exclusions>')
    +dep('binary')+dep('versionless','')+dep('unresolved',variable('unavailable'))
    +dep('range','[1.0,2.0)')+dep('outside','9.0'))
  +tag('profiles',tag('profile','<id>fixture</id>'+list(dep('profile-only'))))
  +tag('build',tag('plugins',tag('plugin',gav('plugin')+list(dep('plugin-only'))))))
const edge=(result,name)=>{
  const found=result.dependencies.filter(d=>d.artifactId===name)
  assert.equal(found.length,1,'Direkte Kante '+name)
  return found[0]
}
const place=(repo,path,content)=>({repo,path,sha256:sha256(content)})
const verifyRoot=(result,repo,artifact,version,file,data)=>{
  const {dependencies,notes,...fields}=result
  assert.deepEqual(fields,{repo,path:file,sha256:sha256(data),groupId,artifactId:artifact,version})
  assert(Array.isArray(notes)&&notes.every(n=>typeof n==='string'))
  assert(Array.isArray(dependencies))
}
const empty=(result,name)=>{
  const d=edge(result,name)
  assert.deepEqual(d.locations,[])
  assert.equal(d.more,false)
}

async function prepare(){
  const state=await get(api+'auth/status',{})
  assert(state.local && !state.setup && !state.authenticated)
  admin=await login(env.DEPOT_USERNAME,env.DEPOT_PASSWORD)
  const info=await get(api+'overview')
  assert.equal(info.role,'admin')
  await local(origin)
  await local(library)
  await local(other)
  const offlineUrl=info.allowedHosts.includes('localhost:18444')?'https://localhost:18444/offline/':'https://repo.maven.apache.org/maven2/'
  const offline=await post(repos,{key:remote,type:'remote',offline:true,url:offlineUrl})
  assert.equal(offline.offline,true)
  await post(repos,{key:group,type:'virtual',members:[remote,origin,library,other]})
  await put(origin,root,rootPom)
  await put(origin,path('app','1.0','-sources.jar'),'classified binary')
  await put(library,target,core)
  await put(library,secondary,child)
  await put(library,path('binary','1.0','.jar'),'no companion POM')
  await put(library,path('tools'),pom('tools'))
  await put(library,path('tools','1.0','-tests.jar'),'test binary')
  await put(library,path('range'),pom('range'))
  await put(library,path('versionless'),pom('versionless'))
  await put(library,path('unresolved'),pom('unresolved'))
  await put(library,path('outside','9.0.1'),pom('outside','','9.0.1'))
  await put(other,target,pom('core'))
}

async function direct(){
  const binary=path('app','1.0','-sources.jar')
  const result=await dependencies(origin,binary)
  verifyRoot(result,origin,'app','1.0',root,rootPom)
  assert.deepEqual(await dependencies(origin,root),result)
  assert.equal(result.dependencies.length,7,'Nur direkte Abhängigkeiten aus dem Projekt')
  const managed=edge(result,'core')
  assert.equal(managed.managed,true)
  assert.equal(managed.scope,'compile')
  assert.equal(managed.type,'jar')
  assert.equal(managed.version,'1.0')
  assert.equal(managed.groupId,groupId)
  assert.equal(managed.optional,false)
  assert.equal(managed.classifier,'')
  assert.equal(managed.more,false)
  assert.deepEqual([...managed.locations].sort((a,b)=>a.repo.localeCompare(b.repo)),
    [place(other,target,pom('core')),place(library,target,core)])
  const tools=edge(result,'tools')
  assert.equal(tools.version,'1.0')
  assert.equal(tools.classifier,'tests')
  assert.equal(tools.type,'test-jar')
  assert.equal(tools.scope,'test')
  assert.equal(tools.optional,true)
  assert.equal(tools.managed,false)
  assert.deepEqual(tools.exclusions,[groupId+':skip'])
  assert.deepEqual(tools.locations,[place(library,path('tools'),pom('tools'))])
  for(const name of ['binary','versionless','unresolved','range','outside'])empty(result,name)
  assert.equal(edge(result,'versionless').version,'')
  const follow=await dependencies(library,target)
  verifyRoot(follow,library,'core','1.0',target,core)
  assert.equal(follow.dependencies.length,1)
  assert.deepEqual(edge(follow,'app').locations,[place(origin,root,rootPom)])
  await dependencies(library,path('binary','1.0','.jar'),404)
  await dependencies(origin,path('app','1.0','.jar'),404)
  await dependencies(group,root,400)
  await dependencies(remote,root,404)
  const cache=await get(api+'artifacts'+query({repo:remote}))
  assert.equal(cache.total,0)
  console.log('POM, Klassifizierer, lokale Versionsverwaltung, Ausschlüsse, Rückkante und leerer Offline-Cache geprüft.')
}

async function visibility(){
  await post(api+'users',account)
  created=true
  reader=await login(account.username,account.password)
  const token=await post(api+'tokens',{name:id,role:'read',owner:id,days:1,repo:'',prefix:''})
  tokenId=token.id
  sensitive.push(token.token)
  const ci={Authorization:'Bearer '+token.token}
  await dependencies(origin,root,404,reader)
  await grant(group,prefix)
  await dependencies(origin,root,404,ci)
  const sourceRule=await grant(origin,prefix+'/app/1.0')
  const noAccess=await dependencies(origin,root,200,reader)
  empty(noAccess,'core')
  assert(!JSON.stringify(noAccess).includes(library) && !JSON.stringify(noAccess).includes(other))
  await grant(library,prefix+'/core/1.0.1')
  empty(await dependencies(origin,root,200,reader),'core')
  await dependencies(library,target,404,reader)
  await dependencies(library,secondary,200,reader)
  const exact=await grant(library,prefix+'/core/1.0')
  const allowed=await dependencies(origin,root,200,ci)
  assert.deepEqual(edge(allowed,'core').locations,[place(library,target,core)])
  empty(allowed,'tools')
  const definition=(await get(api+'overview')).repositories.find(r=>r.key===library)
  const edit=change=>json('PUT',repos+'/'+library,200,{...definition,...change})
  let updated=await edit({excludes:[groupId+'.core']})
  assert.deepEqual(edge(await dependencies(origin,root),'core').locations,[place(other,target,pom('core'))])
  empty(await dependencies(origin,root,200,reader),'core')
  await dependencies(library,target,404)
  updated=await edit({revision:updated.revision,enabled:false})
  empty(await dependencies(origin,root,200,reader),'core')
  await edit({revision:updated.revision})
  await dependencies(library,target,200,ci)
  await revoke(exact)
  empty(await dependencies(origin,root,200,ci),'core')
  await dependencies(library,target,404,ci)
  const copies=[]
  for(let n=0;n<8;n++){
    const key=id+'-more-'+n
    await local(key)
    await put(key,target,core)
    copies.push(key)
  }
  const all=edge(await dependencies(origin,root),'core')
  assert.equal(all.locations.length,8)
  assert.equal(new Set(all.locations.map(x=>x.repo)).size,8)
  assert.equal(all.more,true)
  const hidden=copies.find(key=>!all.locations.some(x=>x.repo===key))
  assert(hidden)
  await grant(hidden,prefix)
  const one=edge(await dependencies(origin,root,200,reader),'core')
  assert.deepEqual(one.locations,[place(hidden,target,core)])
  assert.equal(one.more,false)
  // The source itself sorts after the first eight repositories. It should still be first once it has this POM.
  await put(origin,target,core)
  const preferred=edge(await dependencies(origin,root),'core')
  assert.equal(preferred.locations.length,8)
  assert.deepEqual(preferred.locations[0],place(origin,target,core))
  assert.equal(preferred.more,true)
  assert.deepEqual(edge(await dependencies(origin,root,200,reader),'core'),one)
  for(const key of copies)if(key!==hidden)await grant(key,prefix)
  const eight=edge(await dependencies(origin,root,200,ci),'core')
  assert.deepEqual(eight.locations.map(x=>x.repo).sort(),[...copies].sort())
  assert.equal(eight.more,false)
  await grant(origin,prefix+'/core/1.0')
  const nine=edge(await dependencies(origin,root,200,reader),'core')
  assert.equal(nine.locations.length,8)
  assert.equal(nine.locations[0].repo,origin)
  assert.equal(nine.more,true)
  await revoke(sourceRule)
  await dependencies(origin,root,404,reader)
  await dependencies(origin,root,404,ci)
  console.log('Rechte, Quell- und Zielpräfix, Filter, Widerruf sowie Obergrenze erst nach Berechtigungsprüfung geprüft.')
}

async function snapshots(){
  const version='2.0-SNAPSHOT'
  const first='2.0-20260101.130000-1', last='2.0-20260101.140000-2'
  const stamped=(build,suffix='.pom')=>path('nightly',version,suffix,build)
  const firstPom=pom('nightly',list(dep('core')),version)
  const lastPom=pom('nightly',list(dep('tools')),version)
  await put(origin,stamped(first),firstPom)
  await put(origin,stamped(first,'-sources.jar'),'first')
  await put(origin,stamped(last,'.jar'),'second')
  await dependencies(origin,stamped(last,'.jar'),404)
  await put(origin,stamped(last),lastPom)
  const older=await dependencies(origin,stamped(first,'-sources.jar'))
  verifyRoot(older,origin,'nightly',version,stamped(first),firstPom)
  assert.equal(older.dependencies[0].artifactId,'core')
  const newer=await dependencies(origin,stamped(last,'.jar'))
  verifyRoot(newer,origin,'nightly',version,stamped(last),lastPom)
  assert.equal(newer.dependencies[0].artifactId,'tools')
  console.log('Getrennte zeitgestempelte Snapshots und fehlende Begleit-POM geprüft.')
}

async function parser(){
  const fixture=async(name,data,status)=>{
    const file=path(name)
    await put(origin,file,data)
    return dependencies(origin,file,status)
  }
  const simple='<project><modelVersion>4.0.0</modelVersion>'+gav('plain')+'</project>'
  assert.deepEqual((await fixture('plain',simple,200)).dependencies,[])
  await fixture('broken','<project><dependencies></project>',400)
  await fixture('wrong','<metadata/>',400)
  await fixture('wrong-ns','<project xmlns="urn:depot:other"/>',400)
  const foreign=await fixture('foreign',pom('foreign','<dependencies xmlns="urn:depot:other">'+dep('core')+'</dependencies>'),200)
  assert.deepEqual(foreign.dependencies,[])
  const cycle=tag('properties',tag('a',variable('b'))+tag('b',variable('a')))
  const loop=await fixture('cycle',pom('cycle',cycle+list(dep('core',variable('a')))),200)
  empty(loop,'core')
  assert(loop.notes.length)
  const localManagement=tag('dependencyManagement',list(
    dep('core','1.0','<scope>runtime</scope>')
    +dep('tools','8.0','<classifier>sources</classifier>')
    +dep('bom','2.1','<scope>import</scope><type>pom</type>')))
  const effective=await fixture('effective',pom('effective',localManagement+
    list(dep('core','1.0.1')+dep('tools','')+dep('bom','','<type>pom</type>'))),200)
  const explicit=edge(effective,'core')
  assert.equal(explicit.version,'1.0.1')
  assert.equal(explicit.managed,false)
  assert.equal(explicit.scope,'runtime')
  assert.deepEqual(explicit.locations,[place(library,secondary,child)])
  assert.equal(edge(effective,'tools').version,'')
  assert.equal(edge(effective,'bom').version,'')
  empty(effective,'tools')
  empty(effective,'bom')
  const family=await fixture('family','<project><modelVersion>4.0.0</modelVersion>'
    +tag('parent',gav('parent'))+tag('artifactId','family')
    +list(dep('core',variable('project.parent.version'),'',variable('project.groupId')))+'</project>',200)
  assert.equal(edge(family,'core').version,'1.0')
  assert.equal(edge(family,'core').groupId,groupId)
  assert(family.notes.length)
  const many=n=>list(Array.from({length:n},(_,i)=>dep('edge-'+i)).join(''))
  assert.equal((await fixture('limit',pom('limit',many(250)),200)).dependencies.length,250)
  await fixture('excess',pom('excess',many(251)),413)
  const padded=(name,length)=>pom(name,'<!--'+'x'.repeat(length-Buffer.byteLength(pom(name,'<!---->')))+'-->')
  await fixture('maximum',padded('maximum',2*1024*1024),200)
  await fixture('big',padded('big',2*1024*1024+1),413)
  console.log('POM ohne Namespace, XML-Fehler, zyklische Eigenschaften, 250/251 Kanten und 2-MiB-Grenze geprüft.')
}
try{
  await prepare()
  await direct()
  await visibility()
  await snapshots()
  await parser()
}finally{
  try{
    if(tokenId)await request('DELETE',api+'tokens/'+tokenId,204)
  }finally{
    try{
      if(created)await request('DELETE',api+'users/'+account.username,204)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{})
    }
  }
}
console.log('POM-Abhängigkeiten · '+checks+' geprüfte HTTP-Antworten · '+id)
