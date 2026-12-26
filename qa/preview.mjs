// Node 24, isolated Depot instance on loopback only. No public downloads.
// DEPOT_QA_PREVIEW_REMOTE=1 also runs the local TLS fixture from qa/remote.mjs once.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lookup} from 'node:dns/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:net'
import {once} from 'node:events'

const env=process.env, tls=env.DEPOT_QA_PREVIEW_REMOTE==='1'
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD,
  'Nur für eine isolierte, lokal eingerichtete QS-Instanz mit Administrationskonto.')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(x=>x.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.hash && !server.search && server.pathname==='/')
if(server.hostname==='localhost'||tls){
  const resolved=await lookup('localhost',{all:true})
  assert(resolved.length && resolved.every(r=>['127.0.0.1','::1'].includes(r.address)))
}
const run='qa-preview-'+randomUUID().slice(0,8)
const api='/api/v1/', repos=api+'repositories', endpoint=repos+'/preview'
const a=run+'-a', b=run+'-b', c=run+'-c', empty=run+'-empty'
const group=run+'-group', same=run+'-same', only=run+'-only', other=run+'-other'
const guest={username:run,role:'read',password:randomUUID()}, marker=randomUUID()
const privateGroup='com.firma.'+run, prefix=privateGroup.replaceAll('.','/')+'/core'
const file=prefix+'/1.0/core-1.0+qa.jar', meta=prefix+'/maven-metadata.xml'
const dir=prefix+'/2.0-SNAPSHOT/', snap=dir+'core-2.0-20260101.120000-8.jar'
const plain=prefix+'/3.0-SNAPSHOT/core-3.0-SNAPSHOT.jar'
const pub='org/example/'+run+'/1/'+run+'-1.jar'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const secrets=[env.DEPOT_PASSWORD,guest.password,marker]
const query=params=>'?'+new URLSearchParams(params)
const maven=(key,path)=>'/artifactory/'+key+'/'+path
let admin,reader,ci,tokenId,created=false,checks=0

async function request(method,path,status,body,auth=admin,options={}){
  const target=new URL(path,server)
  assert.equal(target.origin,server.origin)
  const json=body!=null&&!Buffer.isBuffer(body)
  const headers={...auth,...(json?{'Content-Type':'application/json'}:{}),
    ...(method==='GET'||auth?.Authorization||options.noUi?{}:{'X-Depot-UI':'1',Origin:server.origin}),
    ...options.headers}
  const response=await fetch(target,{method,headers,body:json?JSON.stringify(body):body,
    redirect:'error',signal:AbortSignal.timeout(30000)})
  const raw=Buffer.from(await response.arrayBuffer())
  assert(!secrets.some(secret=>raw.includes(secret)),'Vertraulicher Wert in einer HTTP-Antwort.')
  if(path===endpoint)assert(!/https?:\/\/|authorization:|DEPOT_SESSION_|127\.0\.0\.1|localhost:18444/i.test(raw.toString()),
    'Vorschau enthält interne Adressen oder Anmeldeinformationen.')
  assert.equal(response.status,status,method+' '+target.pathname+' → HTTP '+response.status+', erwartet '+status)
  checks++
  return raw
}
async function json(method,path,status,body,auth){
  const raw=await request(method,path,status,body,auth)
  if(status>=400||!raw.length)return
  try{return JSON.parse(raw.toString())}catch{throw new Error('Ungültiges JSON in '+method+' '+path)}
}
const get=path=>json('GET',path,200)
const post=(path,body)=>json('POST',path,201,body)
const remove=path=>request('DELETE',path,204)
const upload=(key,path,content)=>request('PUT',maven(key,path),201,Buffer.from(content))
const call=(body,status=200,auth=admin)=>json('POST',endpoint,status,body,auth)
async function identities(){
  const {repositories,repositoryIds}=await get(api+'overview')
  assert.deepEqual(Object.keys(repositoryIds).sort(),repositories.map(r=>r.key).sort())
  const values=Object.values(repositoryIds)
  assert.equal(new Set(values).size,values.length)
  for(const id of values)assert.match(id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/)
  return repositoryIds
}
const definitions=new Map()
function input(repo,patch={}){
  const {key,type,revision,enabled,offline,members,includes,excludes}=repo
  return {key,type,revision,enabled,offline,members,includes,excludes,...patch}
}
const draft=(key,patch)=>input(definitions.get(key),patch)
const fresh=(type,patch={})=>({key:run+'-new-'+type,type,enabled:true,offline:false,
  members:[],includes:[],excludes:[],...patch})
const register=async repo=>definitions.set(repo.key,await post(repos,repo))
const virtual=(key,members)=>register({key,type:'virtual',members})
const keys=(value,expected)=>assert.deepEqual(Object.keys(value).sort(),expected.split(' ').sort())
const steps=result=>result.steps.map(s=>[s.repo,s.result,...(s.metadata?['meta']:[])])
const reasons=['LOCAL','CACHE','OFFLINE','MISS','OFFLINE_MISS','DISABLED','FILTERED','PRIVATE','REMOTE_UNKNOWN','EXPIRED']
const changes=['NEW','UNCHANGED','ROUTE','CONTENT','LOST','FOUND','SOURCES']
const states=['HIT','MERGED','MISS','DISABLED','FILTERED','PRIVATE']
function valid(result){
  keys(result,'state sources sha256 uncertain steps')
  assert(states.includes(result.state))
  assert(Array.isArray(result.sources) && result.sources.every(s=>typeof s==='string' && s))
  if(result.state==='HIT'){
    assert.match(result.sha256,/^[a-f0-9]{64}$/)
    assert.equal(result.sources.length,1)
  }else{
    assert.equal(result.sha256,'')
    if(result.state==='MERGED')assert(result.sources.length>1)
    else assert.deepEqual(result.sources,[])
  }
  for(const s of result.steps){
    keys(s,'repo result metadata')
    assert(reasons.includes(s.result))
    assert.equal(typeof s.metadata,'boolean')
    assert(s.repo)
  }
  assert.equal(result.uncertain,result.steps.some(s=>['REMOTE_UNKNOWN','EXPIRED'].includes(s.result)))
}
async function preview(repository,path=file,checksum=''){
  const result=await call({repository,path:path+(checksum?'.'+checksum:'')})
  keys(result,'path checksum items')
  assert.equal(result.path,path)
  assert.equal(result.checksum,checksum)
  const affected=[...definitions.values()].filter(r=>r.type==='virtual'&&r.members.includes(repository.key))
  assert.equal(result.items[0].repo,repository.key)
  assert.deepEqual(result.items.map(r=>r.repo).sort(),[repository.key,...affected.map(r=>r.key)].sort())
  for(const row of result.items){
    keys(row,'repo virtual change before after')
    assert.equal(row.virtual,row.repo!==repository.key||repository.type==='virtual')
    assert(changes.includes(row.change))
    if(repository.revision===undefined){
      assert.equal(row.before,null)
      assert.equal(row.change,'NEW')
    }else{
      valid(row.before)
      assert.notEqual(row.change,'NEW')
      if(row.change==='UNCHANGED')assert.deepEqual(row.after,row.before)
    }
    valid(row.after)
  }
  return result.items
}
const first=async(...args)=>(await preview(...args))[0]
function transition(rows,key,change,before,after){
  const row=rows.find(r=>r.repo===key)
  assert(row)
  assert.equal(row.change,change,key+' ('+row.change+' statt '+change+')')
  assert.equal(row.before.state,before)
  assert.equal(row.after.state,after)
  return row
}
function hit(result,source,bytes,uncertain=false){
  assert.equal(result.state,'HIT')
  assert.deepEqual(result.sources,[source])
  assert.equal(result.sha256,digest(bytes))
  assert.equal(result.uncertain,uncertain)
}
async function snapshot(extra=''){
  // Compare only our isolated fixtures. A preview must not modify inventory, cache, audit or retrievals.
  const info=await get(api+'overview')
  const own=info.repositories.filter(r=>r.key.startsWith(run)||r.key===extra)
  const state={repos:own,ids:own.map(r=>info.repositoryIds[r.key]),activities:await get(api+'activities'+query({q:run,limit:100})),
    requests:await get(api+'retrievals'+query({q:run,limit:100})),
    files:await get(api+'artifacts'+query({q:run,limit:200}))}
  if(extra){
    state.remote=await get(api+'artifacts'+query({repo:extra,limit:200}))
    state.remoteActivities=await get(api+'activities'+query({repo:extra,limit:100}))
    state.remoteRequests=await get(api+'retrievals'+query({repo:extra,limit:100}))
  }
  return digest(JSON.stringify(state))
}
async function setup(){
  const state=await json('GET',api+'auth/status',200,undefined,{})
  assert(state.local&&!state.setup&&!state.authenticated)
  const basic=account=>({Authorization:'Basic '+Buffer.from(account.username+':'+account.password).toString('base64')})
  const response=await fetch(new URL(api+'auth/login',server),{method:'POST',redirect:'error',
    headers:{Origin:server.origin,'Content-Type':'application/json','X-Depot-UI':'1'},
    body:JSON.stringify({username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}),signal:AbortSignal.timeout(15000)})
  assert.equal(response.status,204)
  checks++
  const session=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
  assert(session)
  admin={Cookie:session.split(';')[0]}
  secrets.push(admin.Cookie.split('=')[1])
  const info=await get(api+'overview')
  assert.equal(info.role,'admin')
  assert(info.privateGroups.includes('com.firma'))
  await post(api+'users',guest)
  created=true
  reader=basic(guest)
  secrets.push(reader.Authorization)
  const token=await post(api+'tokens',{name:run,role:'deploy',days:1,repo:'',prefix:''})
  tokenId=token.id
  secrets.push(token.token)
  ci={Authorization:'Bearer '+token.token}
  for(const key of [a,b,c,empty])await register({key,type:'local',policy:'mixed'})
  await virtual(group,[a,b])
  await virtual(same,[a,c])
  await virtual(only,[a])
  await virtual(other,[b,empty])
  const coords='<groupId>'+privateGroup+'</groupId><artifactId>core</artifactId>'
  const xml=v=>'<metadata>'+coords+'<versioning><latest>'+v+'</latest><versions><version>'+v+
    '</version></versions></versioning></metadata>'
  const stamp='<metadata modelVersion="1.1.0">'+coords+'<version>2.0-SNAPSHOT</version>'+
    '<versioning><snapshot><timestamp>20260101.120000</timestamp><buildNumber>8</buildNumber></snapshot>'+
    '<lastUpdated>20260101120000</lastUpdated></versioning></metadata>'
  for(const key of [a,b,c]){
    await upload(key,file,key===c?a:key)
    await upload(key,meta,xml(key===a?'1.0':'1.1'))
  }
  await upload(b,snap,b)
  await upload(b,plain,b)
  for(const key of [a,b])await upload(key,dir+'maven-metadata.xml',stamp)
  await upload(a,pub,a)
}
async function security(){
  const body={repository:draft(group),path:file}
  for(const auth of [reader,ci]){
    const info=await json('GET',api+'overview',200,undefined,auth)
    assert.deepEqual(info.repositoryIds,{})
    assert(info.repositories.some(r=>r.key===a))
    assert(info.repositories.every(r=>!('instanceId' in r)))
  }
  for(const [auth,status] of [[{},401],[reader,403],[ci,403]]){
    await call(body,status,auth)
    await call({...body,repository:fresh('local')},status,auth)
  }
  await request('POST',endpoint,403,body,admin,{noUi:true})
  await request('POST',endpoint+'?mode=test',400,body)
  await request('POST',endpoint,415,body,admin,{headers:{'Content-Type':'text/plain'}})
  const raw=text=>request('POST',endpoint,400,Buffer.from(text),admin,{headers:{'Content-Type':'application/json'}})
  await raw('{"path":"other",'+JSON.stringify(body).slice(1))
  await raw(JSON.stringify(body).replace('"enabled":','"enabled":false,"enabled":'))
  await raw(JSON.stringify(body)+'{}')
  for(const extra of ['secret','username','url','auth','proxy','certificate','metadataSeconds','snapshotSeconds','timeoutSeconds']){
    await call({...body,repository:draft(group,{[extra]:marker})},400)
  }
  for(const field of ['key','type','enabled','offline','members','includes','excludes']){
    const repository=draft(group)
    delete repository[field]
    await call({path:file,repository},400)
  }
  for(const request of [{},{path:file},{repository:draft(group)},{...body,secret:marker},
    {path:file,repository:null},{path:file,repository:[]},...['','/absolute.jar','bad path.jar','dir//artifact','a'.repeat(1501),
      'file.jar?q=1',42].map(path=>({...body,path}))])await call(request,400)
  for(const patch of [{enabled:'false'},{offline:1},{offline:true},{revision:'1'},{revision:null},
    {includes:'com.firma'},{excludes:['bad/group']},{includes:['com..firma']},{includes:['a'.repeat(201)]},
    {excludes:Array.from({length:33},(_,i)=>'test'+i)},{members:[]},{members:[a,a]},{members:[a,same]},
    {members:[group]},{members:[a,'not-found-'+run]},{members:[null]},{members:'a,b'},{type:'local',members:[]}]){
    await call({...body,repository:draft(group,patch)},400)
  }
  for(const repository of [fresh('local',{members:[a]}),fresh('local',{key:'api'}),fresh('remote',{key:'test'}),
    fresh('local',{key:'BadKey'}),fresh('other'),fresh('local',{key:'a'.repeat(64)})])await call({path:file,repository},400)
  await call({...body,repository:draft(group,{revision:undefined})},409)
  await call({...body,repository:draft(group,{revision:body.repository.revision+1})},409)
  await call({...body,repository:fresh('local',{revision:1})},404)
  console.log('Admin-Grenze, Sitzungsprüfung, Entwurfsformat, Pfad, Gruppen und Revisionen geprüft.')
}
async function routing(){
  for(const checksum of ['','md5','sha1','sha256','sha512']){
    const row=await first(draft(group),file,checksum)
    assert.equal(row.change,'UNCHANGED')
    hit(row.before,a,a)
    assert.deepEqual(steps(row.after),[[a,'LOCAL']])
  }
  const long='a'.repeat(1500)
  assert.equal((await first(draft(a),long)).after.state,'MISS')
  assert.equal((await first(draft(a),long,'sha512')).after.state,'MISS')
  const rows=await preview(draft(a,{enabled:false}))
  transition(rows,a,'LOST','HIT','DISABLED')
  const content=transition(rows,group,'CONTENT','HIT','HIT')
  hit(content.before,a,a)
  hit(content.after,b,b)
  assert.deepEqual(steps(content.after),[[a,'DISABLED'],[b,'LOCAL']])
  hit(transition(rows,same,'ROUTE','HIT','HIT').after,c,a)
  transition(rows,only,'LOST','HIT','MISS')
  const deny=await preview(draft(a,{includes:['com.firma'],excludes:[privateGroup]}))
  transition(deny,a,'LOST','HIT','FILTERED')
  assert.deepEqual(steps(transition(deny,group,'CONTENT','HIT','HIT').after),[[a,'FILTERED'],[b,'LOCAL']])
  assert.equal((await first(draft(a,{includes:[privateGroup+'2']}))).after.state,'FILTERED')
  assert.equal((await first(draft(a,{includes:[privateGroup],excludes:[privateGroup+'2']}))).change,'UNCHANGED')
  transition(await preview(draft(group,{enabled:false})),group,'LOST','HIT','DISABLED')
  transition(await preview(draft(group,{excludes:['com.firma']})),group,'LOST','HIT','FILTERED')
  const route=transition(await preview(draft(group,{members:[empty,a,b]})),group,'ROUTE','HIT','HIT')
  assert.deepEqual(steps(route.after),[[empty,'MISS'],[a,'LOCAL']])
  const reorder=transition(await preview(draft(group,{members:[b,a]})),group,'CONTENT','HIT','HIT')
  hit(reorder.after,b,b)
  const dropped=await preview(draft(b,{enabled:false}))
  transition(dropped,group,'UNCHANGED','HIT','HIT')
  transition(dropped,other,'LOST','HIT','MISS')
  assert.equal((await first(fresh('local'))).after.state,'MISS')
  hit((await first(fresh('virtual',{members:[b,a]}))).after,b,b)
  const unknown=await first(fresh('remote'),pub)
  assert.equal(unknown.after.state,'MISS')
  assert.equal(unknown.after.uncertain,true)
  assert.deepEqual(steps(unknown.after),[[unknown.repo,'REMOTE_UNKNOWN']])
  const offline=await first(fresh('remote',{offline:true}),pub)
  assert.deepEqual(steps(offline.after),[[offline.repo,'OFFLINE_MISS']])
  const internal=await first(fresh('remote'))
  assert.equal(internal.after.state,'PRIVATE')
  assert.deepEqual(steps(internal.after),[[internal.repo,'PRIVATE']])
  console.log('Quellen, Reihenfolge, Filter, gleiche und unterschiedliche Inhalte, Neuanlage und Prüfsummen geprüft.')
}
async function versions(){
  const merge=transition(await preview(draft(group,{members:[a,c]}),meta,'sha256'),group,'SOURCES','MERGED','MERGED')
  assert.deepEqual(merge.before.sources,[a,b])
  assert.deepEqual(merge.after.sources,[a,c])
  const single=transition(await preview(draft(group,{members:[empty,b]}),meta),group,'SOURCES','MERGED','HIT')
  assert.deepEqual(single.after.sources,[b])
  const version=await first(draft(group,{members:[b,a]}),dir+'maven-metadata.xml')
  assert.deepEqual(steps(version.before),[[a,'LOCAL']])
  assert.deepEqual(steps(version.after),[[b,'LOCAL']])
  const locked=transition(await preview(draft(group,{members:[b,a]}),snap),group,'FOUND','MISS','HIT')
  assert.deepEqual(steps(locked.before),[[a,'LOCAL','meta'],[a,'MISS']])
  assert.deepEqual(steps(locked.after),[[b,'LOCAL','meta'],[b,'LOCAL']])
  hit(locked.after,b,b)
  const released=transition(await preview(draft(a,{enabled:false}),snap),group,'FOUND','MISS','HIT')
  assert.deepEqual(steps(released.after),[[a,'DISABLED','meta'],[b,'LOCAL','meta'],[b,'LOCAL']])
  const fallback=await first(draft(group),plain)
  assert.deepEqual(steps(fallback.before),[[a,'MISS','meta'],[b,'MISS','meta'],[a,'MISS'],[b,'LOCAL']])
  hit(fallback.before,b,b)
  console.log('Metadatenbeiträge, exakte Snapshot-Bindung und Fallback bei einfachen Snapshots geprüft.')
}
async function compareDownload(){
  // Only after checking for side effects, perform actual reads and commit one change on our own group.
  const originalId=(await identities())[group]
  const proposal=draft(group,{members:[b,a]})
  const files=[file,snap,meta]
  const results=await Promise.all(files.map(path=>first(proposal,path)))
  async function check(when){
    for(const [i,path] of files.entries()){
      const result=results[i][when]
      const raw=await request('GET',maven(group,path),result.state==='MISS'?404:200)
      if(result.state==='HIT')assert.equal(digest(raw),result.sha256)
      if(result.state==='MERGED')for(const v of ['1.0','1.1'])assert(raw.includes('<version>'+v+'</version>'))
    }
  }
  await check('before')
  const updated=await json('PUT',repos+'/'+group,200,{...definitions.get(group),members:proposal.members})
  assert(updated.revision>proposal.revision)
  assert.equal((await identities())[group],originalId)
  definitions.set(group,updated)
  await call({repository:proposal,path:file},409)
  await check('after')
  for(const [i,path] of files.entries()){
    const current=await first(draft(group),path)
    assert.equal(current.change,'UNCHANGED')
    assert.deepEqual(current.before,results[i].after)
  }
  console.log('Vorschau mit echten lokalen Maven-Abrufen vor und nach dem Speichern abgeglichen.')
}
async function reuse(){
  const key=run+'-reused'
  const local={key,type:'local',policy:'release'}
  const history=async()=>get(api+'retrievals'+query({repo:key,path:file}))
  await register(local)
  const old=draft(key)
  const previousId=(await identities())[key]
  await request('GET',maven(key,file+'.sha1'),404)
  const [entry]=(await history()).items
  assert.equal(entry.path,file)
  assert.equal(entry.checksum,'sha1')
  assert.equal(entry.steps[0].revision,old.revision)
  assert.equal(entry.steps[0].instanceId,previousId)
  await remove(repos+'/'+key+query({revision:old.revision}))
  assert(!Object.hasOwn(await identities(),key))
  await call({path:file,repository:old},404)
  await register(local)
  const current=draft(key)
  const currentId=(await identities())[key]
  assert.notEqual(currentId,previousId)
  assert(current.revision>old.revision)
  await upload(key,file,key)
  const before=await snapshot()
  await call({path:file,repository:old},409)
  await call({path:file,repository:old},403,reader)
  const preview=await first(current,entry.path,entry.checksum)
  hit(preview.after,key,key)
  assert.equal(preview.change,'UNCHANGED')
  assert.equal(await snapshot(),before)
  assert.deepEqual((await history()).items,[entry])
  await request('GET',maven(key,file+'.sha1'),200)
  // The client may have received the body just before the request log commits.
  let latest
  for(let n=0;n<20;n++){
    const rows=await history()
    if(rows.items.length===2){latest=rows.items[0];break}
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert(latest)
  assert.equal(latest.steps[0].revision,current.revision)
  assert.equal(latest.steps[0].instanceId,currentId)
  assert.notEqual(latest.steps[0].instanceId,entry.steps[0].instanceId)
  console.log('Gelöschte und gleichnamig neu angelegte Quellen samt historischem Prüfsummenabruf getrennt.')
}
async function remote(){
  // Prepare real entries through our own local HTTPS upstream. Its cleanup forces the source offline.
  const script=fileURLToPath(new URL('./remote.mjs',import.meta.url))
  const {stdout}=await promisify(execFile)(process.execPath,[script],{windowsHide:true})
    .catch(()=>{throw new Error('Lokale HTTPS-Prüfung fehlgeschlagen. Voraussetzungen aus qa/remote.mjs prüfen.')})
  const match=stdout.match(/Remote-QS: (\d+) HTTP-Prüfungen bestanden\. Test-ID ([a-f0-9]{8}-[a-f0-9]{3})/)
  assert(match)
  const key='qa-basic-'+match[2]
  const repo=(await get(api+'overview')).repositories.find(r=>r.key===key)
  assert(repo?.offline&&repo.hasSecret&&repo.url==='https://localhost:18444/basic/')
  definitions.set(key,repo)
  const alias=run+'-cache'
  await virtual(alias,[key,a])
  // A transport attempt is a failure even if TLS validation would subsequently reject it.
  let attempts=0
  const observer=createServer(socket=>{attempts++;socket.destroy()})
  observer.listen(18444,'127.0.0.1')
  await once(observer,'listening')
  try{
    const before=await snapshot(key)
    const online=draft(key,{offline:false})
    const cachedPath='org/example/probe/1/probe-1.pom'
    const freshRows=await preview(online,cachedPath)
    const cached=transition(freshRows,key,'ROUTE','HIT','HIT')
    assert.deepEqual(steps(cached.before),[[key,'OFFLINE']])
    assert.deepEqual(steps(cached.after),[[key,'CACHE']])
    assert.equal(cached.after.sha256,cached.before.sha256)
    const metadata='org/example/sample/maven-metadata.xml'
    const expired=await first(online,metadata)
    assert.equal(expired.after.state,'HIT')
    assert.equal(expired.after.uncertain,true)
    assert.deepEqual(steps(expired.after),[[key,'EXPIRED']])
    const unknown=await preview(online,pub)
    const direct=transition(unknown,key,'ROUTE','MISS','MISS')
    assert.deepEqual(steps(direct.before),[[key,'OFFLINE_MISS']])
    assert.deepEqual(steps(direct.after),[[key,'REMOTE_UNKNOWN']])
    const via=transition(unknown,alias,'ROUTE','HIT','HIT')
    hit(via.before,a,a)
    hit(via.after,a,a,true)
    assert.deepEqual(steps(via.after),[[key,'REMOTE_UNKNOWN'],[a,'LOCAL']])
    const hidden=await preview(online,file)
    const internal=transition(hidden,key,'UNCHANGED','PRIVATE','PRIVATE')
    assert.deepEqual(steps(internal.after),[[key,'PRIVATE']])
    hit(transition(hidden,alias,'UNCHANGED','HIT','HIT').after,a,a)
    assert.equal(await snapshot(key),before,'Vorschau verändert Remote-Bestand oder Protokoll.')
  }finally{await new Promise(resolve=>observer.close(resolve))}
  assert.equal(attempts,0,'Die Vorschau hat den lokalen HTTPS-Endpunkt kontaktiert.')
  console.log('Reale Cacheeinträge, Ablauf, private Gruppen und ausbleibende TCP-Verbindungen geprüft.')
  console.log('Unterlauf qa/remote.mjs · '+match[1]+' weitere HTTP-Antworten · '+match[2])
}
try{
  await setup()
  const before=await snapshot()
  await security()
  await routing()
  await versions()
  assert.equal(await snapshot(),before,'Vorschau verändert Konfiguration, Daten oder Protokoll.')
  await compareDownload()
  await reuse()
  if(tls)await remote()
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
console.log('Quellenvorschau · '+checks+' geprüfte HTTP-Antworten · '+run)
