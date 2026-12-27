// Node 24. Isolated local fixture only. Leaves repositories and reports for qa/impact-browser.mjs.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME and DEPOT_PASSWORD.
// Run serially. Only a temporary scoped reader is created. The POM index is briefly paused.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,realpath,readdir} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const data=await realpath(env.DEPOT_DATA), marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile() && marker.nlink===1)
const id='qa-impact-'+randomUUID().slice(0,8), repo=id+'-local', hidden=id+'-private', virtual=id+'-group'
const group='com.firma.'+id, root=group.replaceAll('.','/')
const api='/api/v1/', endpoint=api+'artifacts/impact'
const adminUser={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const scopedUser={username:id,password:randomUUID(),role:'scoped'}
let admin,reader,created=false,checks=0

async function request(method,path,status,body,cookie=admin,csrf=true){
  const json=body!==undefined&&!Buffer.isBuffer(body)
  assert(path.startsWith(api)||path.startsWith('/artifactory/'))
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(path===endpoint?90000:20000),redirect:'error',
    headers:{Origin:base,...(csrf?{'X-Depot-UI':'1'}:{}),...(cookie?{Cookie:cookie}:{}),
      ...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  checks++
  assert([status].flat().includes(response.status),method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  assert(![adminUser.password,scopedUser.password,admin,reader].some(s=>s&&bytes.includes(s)),'Geheimnis in einer Antwort.')
  if(path.startsWith(endpoint)){
    assert(!bytes.includes(data)&&!bytes.includes(JSON.stringify(data).slice(1,-1)),'Interner Pfad in der Prüfung.')
    if(response.ok&&method==='POST')assert.match(response.headers.get('content-type')||'',/^application\/json\b/)
  }
  if(response.status===204)assert.equal(bytes.length,0)
  if(path===api+'auth/login'){
    const value=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
    assert(value)
    return value
  }
  if(!response.ok)return response.status
  if(!bytes.length)return
  return path.startsWith(api)?JSON.parse(bytes.toString()):bytes
}
const get=(path,cookie)=>request('GET',api+path,200,undefined,cookie)
const post=(path,body,status=201)=>request('POST',api+path,status,body)
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const impact=(target,projects,options={},cookie=admin,status=200)=>
  request('POST',endpoint,status,{target,projects,...options},cookie)
const cancel=(requestId,cookie=admin,status=204)=>request('DELETE',endpoint+'/'+requestId,status,undefined,cookie)
const grant=(repo,prefix=root)=>post('permissions',{subjectType:'user',subject:id,repo,prefix,level:'read'})
const usage=(file,cookie)=>get('artifacts/usage?'+new URLSearchParams(file),cookie)

async function setup(){
  const state=await get('auth/status','')
  assert(state.local&&!state.setup&&!state.authenticated)
  admin=await login(adminUser)
  const ops=await get('operations')
  assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
  assert.equal((await get('overview')).role,'admin')
  assert.equal((await get('monitoring')).performance.index.paused,false,'Mit aktivem POM-Index beginnen.')
  for(const key of [repo,hidden])await post('repositories',{key,type:'local',policy:'mixed'})
  await post('repositories',{key:virtual,type:'virtual',members:[repo,hidden]})
  await post('users',scopedUser)
  created=true
  reader=await login(scopedUser)
}

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const pathOf=(name,v='1.0',end='.pom')=>root+'/'+name+'/'+v+'/'+name+'-'+v+end
async function upload(name,v,end,content,key=repo){
  const path=pathOf(name,v,end),bytes=Buffer.from(content)
  assert([repo,hidden].includes(key)&&path.startsWith(root+'/'))
  await request('PUT','/artifactory/'+key+'/'+path,201,bytes)
  return {repo:key,path,sha256:hash(bytes)}
}
const tag=(name,value)=>'<'+name+'>'+value+'</'+name+'>'
const ga=name=>tag('groupId',group)+tag('artifactId',name)
const gav=(name,v='1.0')=>ga(name)+(v?tag('version',v):'')
const dep=(name,v,extra='')=>tag('dependency',gav(name,v)+extra)
const deps=(...entries)=>tag('dependencies',entries.join(''))
const fleet=(body='')=>tag('profiles',tag('profile',tag('id','flotte')+body))
const pomType=tag('packaging','pom')
const manage=body=>tag('dependencyManagement',deps(body))
function descriptor(name,body='',v='1.0',key=repo,parent=''){
  const xml='<project xmlns="http://maven.apache.org/POM/4.0.0">'+tag('modelVersion','4.0.0')+
    (parent?tag('parent',gav(parent)+'<relativePath/>'):'')+gav(name,v)+body+'</project>'
  return upload(name,v,'.pom',xml,key)
}
async function publish(name,number,output,inputs){
  const result=await post('builds',{name:id+'-'+name,number:String(number),artifacts:[output],dependencies:inputs})
  return result.build.id
}

async function fixture(){
  const target=await upload('seekarten','1.0','.jar','Karten '+id)
  const copy=await upload('seekarten','1.0','.jar','Karten '+id,hidden)
  const duplicate=await upload('andere','1.0','.jar','Karten '+id)
  assert.equal(target.sha256,copy.sha256)
  assert.equal(target.sha256,duplicate.sha256)
  await descriptor('seekarten')
  await descriptor('seekarten','','2.0')
  await upload('seekarten','2.0','.jar','Karten 2 '+id)
  await upload('seekarten','1.1-SNAPSHOT','.jar','Entwurf '+id)
  await descriptor('seekarten','','1.1-SNAPSHOT')
  await descriptor('routenplaner',deps(dep('seekarten')))
  const portal=await descriptor('hafenportal',deps(dep('routenplaner'))+fleet())
  const control=await descriptor('leitstelle',
    tag('properties',tag('karten.version','1.0'))+deps(dep('seekarten','${karten.version}'))+
    fleet(tag('properties',tag('karten.version','2.0'))))
  const missing=await descriptor('werft',deps(dep('fehlend'))+fleet())
  const atlas=await descriptor('atlas',deps(dep('routenplaner','1.0',
    tag('exclusions',tag('exclusion',ga('seekarten')))))+fleet())
  const tests=await descriptor('teststand',deps(dep('seekarten','1.0',tag('scope','test'))))
  const other=await descriptor('leitwarte',deps(dep('seekarten','2.0')))
  const parent=await descriptor('basis',pomType)
  const child=await descriptor('kind','','1.0',repo,'basis')
  const bom=await descriptor('stueckliste',pomType+manage(dep('seekarten')))
  const importer=await descriptor('importeur',manage(dep('stueckliste','1.0',tag('type','pom')+tag('scope','import')))+
    deps(dep('seekarten','')))
  const privatePom=await descriptor('privat',deps(dep('seekarten')),'1.0',hidden)
  const privateConsumer=await descriptor('lotsen',deps(dep('privat')))
  const broken=await upload('defekt','1.0','.pom','<project><broken>')
  const build=await publish('portal',7,portal,[{...target,module:'eins'},{...target,module:'zwei'}])
  const secretBuild=await publish('intern',8,privatePom,[target])
  // A file in another repository, another path with identical bytes or a build output is not usage evidence.
  await publish('kopie',9,control,[copy])
  await publish('anderer-pfad',10,atlas,[duplicate])
  await publish('ausgabe',11,target,[])
  return {target,portal,control,missing,atlas,tests,other,parent,child,bom,importer,privatePom,privateConsumer,
    broken,build,secretBuild}
}

function check(report,projects,statuses){
  assert.deepEqual(report.results.map(r=>r.project),projects)
  assert.deepEqual(report.results.map(r=>r.status),statuses)
  assert.equal(report.matchCount,statuses.filter(s=>s==='selected'||s==='model').length)
  assert.equal(report.openCount,statuses.filter(s=>s==='incomplete').length)
  for(const row of report.results){
    assert(Array.isArray(row.steps)&&Array.isArray(row.activeProfiles)&&Array.isArray(row.issues))
    if(row.status==='incomplete'){
      assert(row.issues.length)
      assert.equal(row.selectedVersion,null)
    }
  }
  return report.results
}
async function indexed(target,cookie){
  for(let i=0;i<80;i++){
    const result=await usage(target,cookie)
    if(!result.coverage.pending)return result
    await sleep(250)
  }
  throw Error('POM-Index blieb unvollständig.')
}
async function cases(f){
  const {target,portal,control,missing,atlas,tests,other,parent,child,bom,importer,broken,build,secretBuild}=f
  const expected=await indexed(target)
  const projects=[missing,control,other,atlas,portal,tests]
  const report=await impact(target,projects)
  const rows=check(report,projects,['incomplete','selected','different','absent','selected','selected'])
  assert.deepEqual(rows[4].steps.map(s=>s.artifactId),['hafenportal','routenplaner'])
  assert.equal(rows[2].selectedVersion,'2.0')
  assert.equal(rows[5].scope,'test')
  assert.equal(report.restricted,false)
  assert.equal(report.buildCount,2)
  assert.deepEqual(report.builds,expected.builds)
  assert.deepEqual(report.builds.map(b=>b.id).sort(),[build,secretBuild].sort())
  assert.deepEqual(report.coverage,expected.coverage)
  assert(report.coverage.failed>=1)
  const switched=[control,atlas,portal,missing]
  const fleetReport=await impact(target,switched,{profiles:['flotte']})
  const [first]=check(fleetReport,switched,['different','absent','selected','incomplete'])
  assert(first.activeProfiles.includes('flotte'))
  assert.equal(first.selectedVersion,'2.0')
  assert.deepEqual(fleetReport.builds,expected.builds)
  const options={scope:'compile',properties:{'karten.version':'2.0'}}
  check(await impact(target,[control,tests],options),[control,tests],['different','absent'])
  check(await impact(target,[control],{profiles:['unbekannt']}),[control],['incomplete'])
  const gone={...broken,path:pathOf('verschwunden')}
  check(await impact(target,[broken,gone,portal]),[broken,gone,portal],['incomplete','incomplete','selected'])
  check(await impact(parent,[child,parent]),[child,parent],['model','model'])
  check(await impact(bom,[importer]),[importer],['model'])
  console.log('Sechs Projekte, Profile, Properties, Scope, Ausschluss, Parent, BOM, defekte und fehlende POMs OK.')
}

async function invalid({target,portal,control,missing,atlas,tests,other,child}){
  const valid={target,projects:[portal]}
  await request('POST',endpoint,401,valid,'')
  await request('POST',endpoint,403,valid,admin,false)
  await cancel(randomUUID(),'',401)
  const stale=file=>({...file,sha256:'0'.repeat(64)})
  await impact(stale(target),[portal],{},admin,409)
  await impact(target,[control,stale(portal)],{},admin,409)
  for(const changes of [
    {unknown:true},{projects:null},{projects:[]},{projects:[portal,control,missing,atlas,tests,other,child]},
    {projects:[portal,portal]},{projects:[target]},{projects:[{...portal,repo:virtual}]},
    {target:{...target,repo:virtual}},{target:{...target,sha256:'f'}},{projects:[{...portal,n:1}]},
    {profiles:['flotte','!flotte']},{profiles:'flotte'},{scope:'ALL'},{properties:{x:1}},{requestId:'xx'}
  ])await request('POST',endpoint,400,{...valid,...changes})
  console.log('Authentifizierung, Sitzungsschutz, Hash-Bindung und Eingabegrenzen OK.')
}

async function rights({target,portal,privatePom,privateConsumer,build,secretBuild,atlas,tests,control,other}){
  await impact(target,[portal],{},reader,[403,404])
  await grant(repo)
  const denied={...privatePom,sha256:'0'.repeat(64)}
  const projects=[privateConsumer,portal,denied]
  async function limited(){
    const report=await impact(target,projects,{},reader)
    check(report,projects,['incomplete','selected','incomplete'])
    assert(report.restricted)
    assert.equal(report.buildCount,1)
    assert.deepEqual(report.builds.map(b=>b.id),[build])
    assert.deepEqual(report.coverage,(await usage(target,reader)).coverage)
    const json=JSON.stringify(report)
    assert(![secretBuild,privatePom.sha256,id+'-intern'].some(s=>json.includes(s)),'Private Belege sichtbar.')
    assert(!JSON.stringify(report.results[0]).includes(hidden),'Privater Fundort in einer indirekten Auflösung.')
  }
  await limited()
  const access=await grant(hidden)
  const success=await impact(target,[privateConsumer],{},reader)
  check(success,[privateConsumer],['selected'])
  assert.equal(success.buildCount,2)
  assert.deepEqual(success.results[0].steps.map(s=>s.artifactId),['lotsen','privat'])
  // Only one run owns a given ID per account. The rejected duplicate is a barrier that lets us
  // revoke the grant while the original six-project analysis is still evaluating Maven models.
  const requestId=randomUUID(),batch=[privateConsumer,portal,atlas,tests,control,other]
  const tasks=[0,1].map(()=>impact(target,batch,{requestId},reader,[403,409]))
  try{
    assert.equal(await Promise.race(tasks),409,'Doppelte Prüf-ID muss blockiert werden.')
    await request('DELETE',api+'permissions/'+access.id,204)
  }finally{await Promise.allSettled(tasks)}
  const codes=await Promise.all(tasks)
  assert(codes.some(s=>s===409)&&codes.every(s=>[403,409].includes(s)))
  await limited()
  console.log('Verborgene POMs, Build-Abgrenzung und Rechteentzug während laufender Prüfung OK.',codes)
}

async function pending({target,portal}){
  await post('monitoring/index',{paused:true},204)
  try{
    await descriptor('nachlauf',deps(dep('seekarten')))
    const report=await impact(target,[portal])
    check(report,[portal],['selected'])
    assert(report.coverage.pending>0)
  }finally{
    await post('monitoring/index',{paused:false},204)
  }
  await indexed(target)
}

async function cancellation({target,portal,control,atlas,tests,other,child}){
  const projects=[portal,control,atlas,tests,other,child]
  await cancel(randomUUID())
  // No fixed startup delay. Keep cancelling until the six-project request has actually reached the server.
  async function interleave(cookie,expected,during){
    const requestId=randomUUID()
    let finished=false,n=0
    const task=impact(target,projects,{requestId},admin,expected).finally(()=>{finished=true})
    const replies=await Promise.allSettled([task,(async()=>{
      while(!finished&&n<80){
        await sleep(50)
        if(finished)break
        await cancel(requestId,cookie)
        n++
        if(during&&n===3){
          assert(!finished,'Prüfung vor paralleler Änderung beendet.')
          await during()
          assert(!finished,'Keine Überschneidung zwischen Prüfung und Repository-Anlage.')
        }
      }
    })()])
    for(const result of replies)if(result.status==='rejected')throw result.reason
    assert(n>=(during?3:1),'Keine gleichzeitige Prüfung.')
    return replies[0].value
  }
  await interleave(admin,409)
  // An unrelated newly visible repository cannot affect the original repeatable-read snapshot.
  const protectedRun=await interleave(reader,200,()=>
    post('repositories',{key:id+'-new',type:'local',policy:'release'}))
  check(protectedRun,projects,['selected','selected','absent','selected','different','absent'])
  assert.equal(protectedRun.buildCount,2)
  console.log('Eigener Abbruch 409, fremder Abbruch und parallele Repository-Anlage lassen die Prüfung fortlaufen.')
}

async function preconditions({target}){
  const route='/artifactory/'+repo+'/', path=route+pathOf('wechsel','1.1-SNAPSHOT','.jar')
  async function put(body,expected,cookie=admin,url=path,contentType){
    const headers={Cookie:cookie,Origin:base,'X-Depot-UI':'1','X-Depot-Expected-Sha256':expected}
    if(contentType)headers['Content-Type']=contentType
    const res=await fetch(base+url,{method:'PUT',body,headers,duplex:'half',signal:AbortSignal.timeout(20000),redirect:'error'})
    await res.arrayBuffer()
    checks++
    return res.status
  }
  // Some HTTP clients default to a form content type even when uploading an opaque file.
  const formPath=route+pathOf('formdaten','1.1-SNAPSHOT','.jar')
  const raw=Buffer.concat([Buffer.from('probe='+id+'&bytes=+%20%2F'),Buffer.from([0,255,13,10])])
  assert.equal(await put(raw,'missing',admin,formPath,'application/x-www-form-urlencoded'),201)
  assert.deepEqual(await request('GET',formPath,200),raw)
  console.log('Snapshot-PUT mit Formular-Content-Type und unveränderten Binärdaten beim GET OK.')
  const bytes=Buffer.from('original '+id), previous=hash(bytes), next=Buffer.from('Planned '+id)
  assert.equal(await put(bytes,previous),412)
  assert.equal(await put(bytes,'missing'),201)
  assert.equal(await put(next,'missing'),412)
  assert.equal(await put(next,hash(next)),412)
  assert.equal(await put(next,'not-a-hash'),400)
  assert.equal(await put(next,previous,admin,path+'.sha256'),400)
  assert.equal(await put(next,target.sha256,admin,route+target.path),400)
  assert.equal(await put(next,previous,reader),403)
  assert.deepEqual(await request('GET',path,200),bytes)
  assert.equal(await put(next,previous),201)

  // Both writers must have passed the initial hash check. Release their last bytes together.
  const parts=async()=>(await readdir(join(data,'objects'))).filter(f=>/^upload-.*\.part$/.test(f))
  assert.deepEqual(await parts(),[])
  const barrier=Promise.withResolvers()
  async function* stream(buf){
    yield buf.subarray(0,-1)
    await barrier.promise
    yield buf.subarray(-1)
  }
  const attempts=[Buffer.alloc(131072,42),Buffer.alloc(131072,43)]
  const replies=Promise.allSettled(attempts.map(buf=>put(stream(buf),hash(next))))
  let active=0
  try{
    const end=performance.now()+8000
    while((active=(await parts()).length)<2&&performance.now()<end)await sleep(20)
  }finally{barrier.resolve()}
  const codes=(await replies).map(reply=>{
    if(reply.status==='rejected')throw reply.reason
    return reply.value
  })
  assert.equal(active,2,'Beide Uploads müssen gleichzeitig im Speicher eintreffen.')
  assert.deepEqual([...codes].sort(),[201,412])
  const winner=attempts[codes.indexOf(201)]
  assert.deepEqual(await request('GET',path,200),winner)
  assert.deepEqual(await parts(),[])
  for(const scope of ['file','version']){
    const current={action:'delete',repo,path:path.slice(route.length),scope,expectedSha256:hash(winner)}
    const preview=await post('artifacts/preview',current,200)
    assert.equal(preview.count,1)
    assert.deepEqual(preview.paths,[current.path])
    // Keep the new revision valid. Only the expected hash of the previously inspected file is stale.
    for(const [expectedSha256,status] of [[hash(next),409],['invalid',400]]){
      await post('artifacts/preview',{...current,expectedSha256},status)
      await post('artifacts/apply',{...current,revision:preview.revision,expectedSha256},status)
    }
    assert.deepEqual(await request('GET',path,200),winner)
  }
  console.log('Snapshot-Ersetzungsrennen, Vorbedingungen für Upload, Einzeldatei und ganze Version OK.')
}

try{
  await setup()
  const files=await fixture()
  await invalid(files)
  await cases(files)
  await rights(files)
  await pending(files)
  await cancellation(files)
  await preconditions(files)
  console.log('DEPOT_IMPACT_ID='+id)
  console.log('Ziel '+repo+'/'+files.target.path)
}finally{
  try{
    if(reader)await request('POST',api+'auth/logout',204,{},reader)
  }finally{
    try{if(created)await request('DELETE',api+'users/'+id,204)}
    finally{if(admin)await request('POST',api+'auth/logout',204,{})}
  }
}
console.log(checks+' HTTP-Prüfungen zur Auswirkungsanalyse bestanden.')
