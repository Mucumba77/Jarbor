// Node 24, only on an isolated local Depot QA instance. Leaves the UI fixture, removes its scoped user.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME, DEPOT_PASSWORD. No remote repositories.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { lstat, realpath, readFile, rename } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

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
const id='qa-pom-'+randomUUID().slice(0,8),group='com.firma.'+id,root=group.replaceAll('.','/')
const [release,stage,snap,virtual]=['release','stage','snap','virtual'].map(s=>id+'-'+s)
const auth={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const user={username:id,password:randomUUID(),role:'scoped'}
const api='/api/v1/',endpoint=api+'artifacts/pom-source?',repos=api+'repositories'
const hash=content=>createHash('sha256').update(content).digest('hex')
const address=({repo,path,sha256})=>({repo,path,sha256})
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const get=(url,code=200,cookie)=>request('GET',url,code,undefined,cookie)
const source=(entry,status=200,cookie)=>get(endpoint+new URLSearchParams(address(entry)),status,cookie)
const detail=({repo,path},status=200,cookie)=>get(api+'artifacts/detail?'+new URLSearchParams({repo,path}),status,cookie)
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
  await directory(env.DEPOT_DATA)
  await directory(objects)
  const marker=await lstat(join(objects,'.depot-store'))
  assert(marker.isFile()&&marker.nlink===1)
  await idle()
  await request('POST',api+'users',201,user)
  created=true
  reader=await login(user)
  for(const key of [release,stage,snap])await request('POST',repos,201,{key,type:'local',policy:'mixed'})
  await request('POST',repos,201,{key:virtual,type:'virtual',members:[release,stage]})
}

const objects=join(env.DEPOT_DATA,'objects')
const absent=path=>assert.rejects(lstat(path),{code:'ENOENT'})
async function directory(path){
  assert((await lstat(path)).isDirectory()&&relative(path,await realpath(path))==='','Unsicheres Testverzeichnis.')
}
async function idle(){
  const backup=await get(api+'backups')
  assert(!backup.enabled&&!backup.busy&&(await get(api+'storage')).days===0)
  assert(!['running','cancelling'].includes((await get(api+'storage/integrity')).job?.status))
}
async function upload(repo,path,bytes){
  assert([release,stage,snap].includes(repo)&&path.startsWith(root+'/'))
  const content=Buffer.from(bytes)
  await request('PUT','/artifactory/'+repo+'/'+path,201,content)
  return {repo,path,sha256:hash(content),size:content.length}
}
function put(repo,version,bytes,{name='fachmodul',stamp=version,suffix='.pom'}={}){
  return upload(repo,root+'/'+name+'/'+version+'/'+name+'-'+stamp+suffix,bytes)
}
async function verify(file,text,encoding='UTF-8',cookie){
  const answer=await source(file,200,cookie)
  const {text:actual,...fields}=answer
  assert.deepEqual(fields,{...file,encoding})
  assert(actual===text,'Quelltext nicht unverändert bei '+file.path)
}
async function reference(file,pom,cookie){
  const info=await detail(file,200,cookie)
  assert.equal(info.item.sha256,file.sha256)
  assert.deepEqual([info.pomPath,info.pomSha256],[pom?.path??null,pom?.sha256??null])
}

async function invalid(pom,jar){
  const params=address(pom)
  for(const key of Object.keys(params)){
    const missing={...params}
    delete missing[key]
    await get(endpoint+new URLSearchParams(missing),400)
    const duplicate=new URLSearchParams(params)
    duplicate.append(key,params[key])
    await get(endpoint+duplicate,400)
  }
  await get(endpoint+new URLSearchParams({...params,q:'extra'}),400)
  await source(pom,401,'')
  await source({...pom,repo:virtual},400)
  await source({...pom,path:'/'+pom.path},400)
  await source({...pom,path:pom.path.replace('/1.0/','/1.0//')},400)
  await source({...pom,path:pom.path.replace('.pom','-missing.pom')},404)
  await source({...pom,sha256:'0'.repeat(64)},409)
  for(const sha256 of ['','not-a-hash','a'.repeat(63),'F'.repeat(64),'g'.repeat(64)])await source({...pom,sha256},400)
  await source(jar,400)
  const arbitrary=await upload(release,root+'/beispiel.pom','Keine Maven-Koordinaten')
  await source(arbitrary,400)
}

async function access(pom,jar,text){
  const otherText='Andere Quelle '+id
  const alternate=await put(stage,'1.0',otherText)
  await verify(alternate,otherText)
  await source({...pom,sha256:alternate.sha256},409)
  await source(pom,404,reader)
  const grant=prefix=>request('POST',api+'permissions',201,
    {subjectType:'user',subject:id,repo:release,prefix,level:'read'})
  await grant(root+'/fachmodul/1.01')
  await source(pom,404,reader)
  await source({...pom,sha256:'0'.repeat(64)},404,reader)
  const rule=await grant(root+'/fachmodul/1.0')
  await reference(jar,pom,reader)
  await verify(pom,text,'UTF-8',reader)
  await source(alternate,404,reader)
  await request('DELETE',api+'permissions/'+rule.id,204)
  await source(pom,404,reader)
  await detail(jar,404,reader)
  const config=(await get(api+'overview')).repositories.find(r=>r.key===stage)
  const off=await request('PUT',repos+'/'+stage,200,{...config,enabled:false})
  await source(alternate,503)
  await request('PUT',repos+'/'+stage,200,{...off,enabled:true,excludes:[group]})
  await source(alternate,404)
  await verify(pom,text)
}

async function encodings(){
  const file=(version,bytes)=>put(release,version,bytes,{name:'zeichensatz'})
  const prefix=charset=>'<?xml version="1.0" encoding="'+charset+'"?>\r\n'
  const original='<project>\r\n\t<name>München &amp; 東京 🧭</name>\r</project>\n'
  const utf8=prefix('UTF-8')+original
  const bom=Buffer.concat([Buffer.from([239,187,191]),Buffer.from(utf8)])
  await verify(await file('1',bom),utf8)
  for(const end of ['LE','BE']){
    const charset='UTF-16'+end
    for(const marked of [true,false]){
      const text=prefix(marked?'UTF-16':charset)+original
      const bytes=Buffer.from((marked?'\uFEFF':'')+text,'utf16le')
      if(end==='BE')bytes.swap16()
      await verify(await file(end+(marked?'-bom':'-xml'),bytes),text,charset)
    }
  }
  const latin=prefix('ISO-8859-1')+'<name>Größe</name>'
  await verify(await file('2',Buffer.from(latin,'latin1')),latin,'ISO-8859-1')
  const ascii=prefix('US-ASCII')+'<name>Example</name>'
  await verify(await file('3',ascii),ascii,'US-ASCII')
  const euro=prefix('windows-1252')+'<name>10 €</name>'
  await verify(await file('4',Buffer.from(euro.replace('€','\x80'),'latin1')),euro,'windows-1252')
  const unreadable=[Buffer.from([0xc3,0x28]),Buffer.from('a\u0000b'),Buffer.from('a\u000bb'),
    Buffer.from([255,254,1]),Buffer.from(prefix('US-ASCII')+'ä'),Buffer.from(prefix('X-UNSUPPORTED')+'<x/>')]
  for(const [i,bytes] of unreadable.entries())await source(await file('bad-'+i,bytes),415)
  const unclosed='<project>\r\n\t<name>Unvollständig ohne XML-Auswertung & raw\n'
  await verify(await file('5',unclosed),unclosed)
  const maxBytes=2*1024*1024
  const body=utf8+' '.repeat(maxBytes-Buffer.byteLength(utf8))
  assert.equal(Buffer.byteLength(body),maxBytes)
  await verify(await file('grenze',body),body)
  await source(await file('zu-gross',body+' '),413)
}

async function missingObject(){
  // Move only an object known to be new and owned by this invocation. Never edit a datastore row.
  const text='<project><!-- '+randomUUID()+' --></project>'
  const digest=hash(text),file=join(objects,digest.slice(0,2),digest),saved=file+'.'+id
  try{await directory(dirname(file))}catch(e){if(e.code!=='ENOENT')throw e}
  await absent(file)
  const entry=await put(release,'1.0',text,{name:'leseprobe'})
  assert.equal(entry.sha256,digest)
  await verify(entry,text)
  await idle()
  await directory(objects)
  await directory(dirname(file))
  const stat=await lstat(file,{bigint:true})
  assert(stat.isFile()&&stat.nlink===1n&&relative(file,await realpath(file))==='')
  assert.equal(hash(await readFile(file)),digest)
  await absent(saved)
  await rename(file,saved)
  try{
    await source(entry,503)
    await absent(file)
  }finally{
    await directory(objects)
    await directory(dirname(file))
    const current=await lstat(saved,{bigint:true})
    assert(current.isFile()&&current.nlink===1n&&current.ino===stat.ino&&current.dev===stat.dev)
    assert.equal(hash(await readFile(saved)),digest)
    await absent(file)
    await rename(saved,file)
  }
  await verify(entry,text)
}

function xml(version,description){
  return ['<?xml version="1.0" encoding="UTF-8"?>','<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>','  <groupId>'+group+'</groupId>','  <artifactId>fachmodul</artifactId>',
    '  <version>'+version+'</version>','  <description>'+description+'</description>','</project>'].join('\r\n')
}
async function fixture(){
  const text=xml('1.0','Größe &amp; Qualität · &lt;Beispiel&gt;')
  const jar=await put(release,'1.0',id+'-binary',{suffix:'.jar'})
  await reference(jar,null)
  const pom=await put(release,'1.0',text)
  await reference(jar,pom)
  await reference(pom,pom)
  await verify(pom,text)
  const extra=xml('1.0','Zusätzlicher Classifier')
  const classified=await put(release,'1.0',extra,{suffix:'-client.pom'})
  await verify(classified,extra)
  const lines=xml('1.1','Leseprobe').split('\r\n')
  const close=lines.pop()
  while(lines.length<419)lines.push('  <!-- Abschnitt '+(lines.length+1)+' -->')
  lines[199]='  <!-- '+ 'A'.repeat(24000)+' Zeilenende-200 -->'
  lines[389]='  <!-- Prüfmarke-390 -->'
  lines.push(close)
  const long=lines.join('\n')
  await verify(await put(release,'1.1',long),long)
  const orphan=await put(release,'1.2',id+'-without-pom',{suffix:'.jar'})
  await reference(orphan,null)
  return {pom,jar,text}
}
async function snapshots(){
  const version='2.0-SNAPSHOT'
  const builds=[]
  for(const stamp of ['2.0-20260120.081500-1','2.0-20260120.101500-2']){
    const text=xml(version,'Zeitstempel '+stamp)
    const pom=await put(snap,version,text,{stamp})
    const jar=await put(snap,version,id+stamp,{stamp,suffix:'.jar'})
    const sources=await put(snap,version,id+'-source-'+stamp,{stamp,suffix:'-sources.jar'})
    builds.push({pom,jar,sources,text})
  }
  for(const {pom,jar,sources,text} of builds){
    await reference(jar,pom)
    await reference(sources,pom)
    await verify(pom,text)
  }
  await source({...builds[0].pom,sha256:builds[1].pom.sha256},409)
  const plain=await put(snap,version,xml(version,'Erste Fassung'))
  const jar=await put(snap,version,id+'-snapshot',{suffix:'.jar'})
  await reference(jar,plain)
  const replacement=xml(version,'Zweite Fassung')
  const updated=await put(snap,version,replacement)
  await source(plain,409)
  await reference(jar,updated)
  await verify(updated,replacement)
  await reference(builds[0].jar,builds[0].pom)
}

try{
  await setup()
  const {pom,jar,text}=await fixture()
  await invalid(pom,jar)
  await access(pom,jar,text)
  await snapshots()
  await encodings()
  await missingObject()
  console.log('DEPOT_POM_ID='+id)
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
console.log(checks+' HTTP-Prüfungen zum POM-Quelltext bestanden.')
