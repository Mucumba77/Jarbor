// Node 24, JDK 21. Mit DEPOT_QA_FIXTURE=1 nur auf einer lokalen Wegwerfmaschine starten.
// node qa/webhook-recovery.mjs <PostgreSQL-Verzeichnis> [Anwendungs-JAR]
// Benötigt freie Ports 18299, 18444, 55438, 55439 und ein mit JAVA_HOME ausgewähltes JDK.
// Der Test verwendet nur frisch erzeugte Daten. Fehlläufe lassen das Testverzeichnis zur Diagnose zurück.
import assert from 'node:assert/strict'
import {constants} from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {randomUUID,createHmac,createHash} from 'node:crypto'
import {mkdir,mkdtemp,realpath,lstat,copyFile,readFile,rm} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {withReceiver} from './fixtures/receiver.mjs'

assert(process.env.DEPOT_QA_FIXTURE==='1'&&process.env.JAVA_HOME&&[3,4].includes(process.argv.length))
assert(process.env.NODE_USE_ENV_PROXY!=='1'&&![...process.execArgv,process.env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const windows=process.platform==='win32'
assert(windows||process.platform==='linux'&&process.getuid()!==0)
const pg=await realpath(process.argv[2])
const jarSource=await realpath(process.argv[3]||'target/depot.jar')
const java=join(process.env.JAVA_HOME,'bin',windows?'java.exe':'java')
assert((await lstat(join(pg,'bin',windows?'initdb.exe':'initdb'))).isFile())
for(const port of [18299,18444,55438,55439]){
  const probe=createServer()
  probe.listen(port,'127.0.0.1')
  await once(probe,'listening')
  await new Promise(resolve=>probe.close(resolve))
}
const dir=await realpath(tmpdir())
const work=await mkdtemp(join(dir,'jarbor-webhook-'))
const data=join(work,'data'),jar=join(work,'candidate.jar')
console.log('QS-Verzeichnis',work)
await mkdir(data,{mode:0o700})
await copyFile(jarSource,jar,constants.COPYFILE_EXCL)
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(DEPOT_|SPRING_|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)/i.test(key)))
env.DEPOT_QA_FIXTURE='1'
env.DEPOT_URL='http://127.0.0.1:18299'
env.DEPOT_USERNAME='qa-admin'
env.DEPOT_PASSWORD=randomUUID()
env.DEPOT_RELEASE_REPOS='qa-recovery-release'
env.DEPOT_DENIED_LICENSES='GPL-3.0-only'
const root=new URL('/api/v1/',env.DEPOT_URL)
const headers={Origin:env.DEPOT_URL,'X-Depot-UI':'1','Content-Type':'application/json'}
const cert='hook29.pem',secret=randomUUID(),received=[]
let hook,event,restored,problem
function receive(req,res){
  const chunks=[]
  req.on('data',c=>chunks.push(c)).on('end',()=>{
    try{
      const payload=Buffer.concat(chunks).toString()
      const id=req.headers['x-jarbor-event-id']
      const stamp=req.headers['x-jarbor-timestamp']
      const signature=createHmac('sha256',secret).update(stamp+'.'+id+'.'+payload).digest('hex')
      assert(req.headers['x-jarbor-signature']==='sha256='+signature,'Falsche Signatur nach Wiederanlauf.')
      assert.equal(id,JSON.parse(payload).id)
      if(received.length)assert.equal(payload,received[0])
      received.push(payload)
      res.writeHead(received.length===1?503:204).end()
    }catch(error){problem=error;res.writeHead(400).end()}
  })
}
async function request(path,method='GET',status=200,body){
  const response=await fetch(new URL(path,root),{headers,method,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)})
  if(path.startsWith('auth/')) headers.Cookie=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
  assert.equal(response.status,status,path+' '+method+' '+response.status)
  if(status!==204)return response.json()
}
async function wait(check,timeout=45000){
  const until=Date.now()+timeout
  do{
    if(problem)throw problem
    const result=await check()
    if(result)return result
    await sleep(140)
  }while(Date.now()<until)
  assert.fail('timed out')
}
async function cycle(db,first,run){
  const server=spawn(java,['-Djava.net.preferIPv4Stack=true','-jar',jar],{
    stdio:['pipe','pipe','inherit'],windowsHide:true,env:{...env,DEPOT_DATA:db,...(windows?{DEPOT_SERVICE:'windows-service'}:{}),
    DEPOT_BIND:'127.0.0.1',DEPOT_PORT:'18299',DEPOT_PRIVATE_HOSTS:'localhost:18444',DEPOT_WEBHOOK_HOSTS:'localhost:18444',
    DEPOT_PG_HOME:pg}})
  const exit=once(server,'exit'),ready=Promise.withResolvers()
  let out=''
  server.stdout.on('data',chunk=>{
    out=(out+chunk).slice(-4096)
    if(out.includes('Jarbor '+env.DEPOT_URL+'/'))ready.resolve(true)
  })
  try{
    assert(await Promise.race([ready.promise,exit.then(()=>false),sleep(90000,false,{ref:false})]),'Start failed')
    delete headers.Cookie
    await request('auth/'+(first?'setup':'login'),'POST',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD})
    assert(headers.Cookie)
    assert.equal((await request('monitoring')).version,'3.8.0')
    assert.equal(await realpath((await request('operations')).dataPath),db)
    await run()
  }finally{
    if(server.exitCode===null){
      if(windows)server.stdin.end('stop\n')
      else server.kill('SIGTERM')
    }
    const [code,signal]=await exit
    assert(windows?code===0:[0,143].includes(code)||signal==='SIGTERM')
    await assert.rejects(lstat(join(db,'postgres','postmaster.pid')),{code:'ENOENT'})
  }
}
async function backup(path='',body={}){
  const task=await request('backups'+path,'POST',202,body)
  return wait(async()=>{
    const state=await request('backups')
    const job=state.jobs.find(j=>j.id===task.id)
    if(!job||state.busy||job.status==='running')return false
    assert.equal(job.status,'success',job.message)
    return job
  })
}
async function current(){
  const hooks=(await request('webhooks')).hooks
  assert.equal(hooks.length,1)
  assert.equal(hooks[0].id,hook)
  return hooks[0]
}
async function ensure(state,count){
  await wait(async()=>{
    const e=(await current()).deliveries[0]
    return e.id===event&&e.state===state&&e.attempts===count
  })
}

// Make a real promotion, then block the hash. Both the latest decision and the
// older revision that justified publication must survive restart and restore.
const bytes=Buffer.from(randomUUID()),sha256=createHash('sha256').update(bytes).digest('hex')
const path='org/qa/check/1.0/check-1.0.jar',source='libs-release-local',targetRepo=env.DEPOT_RELEASE_REPOS
const url=repo=>env.DEPOT_URL+'/artifactory/'+repo+'/'+path
const hold='Nach Veröffentlichung gesperrt'
async function seedRelease(){
  await request('repositories','POST',201,{key:targetRepo,type:'local',policy:'release'})
  const instance=(await request('overview')).repositoryIds[targetRepo]
  assert(instance)
  const put=await fetch(url(source),{method:'PUT',body:bytes,headers:{...headers,'Content-Type':'application/octet-stream'},
    signal:AbortSignal.timeout(20000),redirect:'error'})
  assert.equal(put.status,201)
  await put.arrayBuffer()
  const artifacts=[{module:'org.qa:check:1.0',repo:source,path,sha256}]
  const build=(await request('builds','POST',201,{name:'qa-recovery',number:'1',artifacts,dependencies:[]})).build.id
  const route='builds/'+build
  const report={scanner:'qa-recovery',scannedAt:new Date().toISOString(),licenses:['Apache-2.0'],
    vulnerabilities:[{id:'QA-TEST',severity:'low'}]}
  const checks=await request(route+'/checks','POST',200,{sha256,revision:'missing',report})
  assert.equal(checks.status,'passed')
  assert.deepEqual(checks.targets,[targetRepo])
  const approved=checks.files[0].revision
  const plan=await request(route+'/preview','POST',200,{targetRepo})
  await request(route+'/promote','POST',200,{targetRepo,revision:plan.revision})
  const blocked=await request(route+'/decision','POST',200,{sha256,revision:approved,blockReason:hold})
  assert.equal(blocked.status,'blocked')
  assert.notEqual(blocked.files[0].revision,approved)
  assert.equal(blocked.files[0].blockReason,hold)
  assert.deepEqual(blocked.files[0].report,checks.files[0].report)
  return {route,build,instance,approved,blocked}
}
async function verifyRelease({route,blocked}){
  assert.deepEqual(await request(route+'/checks'),blocked)
  assert.equal((await request(route)).build.promotions,1)
  const file=await fetch(url(targetRepo),{headers,signal:AbortSignal.timeout(20000),redirect:'error'})
  assert.equal(file.status,200)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes)
}
async function evidence(db,id,{build,instance,approved,blocked}){
  assert.match(id,/^[a-f0-9-]{36}$/)
  const cwd=await mkdtemp(join(work,'evidence-'))
  const checks='db/release_checks.copy',proofs='db/release_proofs.copy'
  execFileSync(join(env.JAVA_HOME,'bin',windows?'jar.exe':'jar'),
    ['xf',join(db,'backups',id+'.zip'),'manifest.json',checks,proofs],{cwd,env,windowsHide:true})
  const manifest=JSON.parse(await readFile(join(cwd,'manifest.json'),'utf8'))
  assert.equal(manifest.id,id)
  assert.equal(manifest.format,6)
  async function rows(name){
    const raw=await readFile(join(cwd,name))
    assert.equal(createHash('sha256').update(raw).digest('hex'),manifest.hashes[name])
    return raw.toString().trimEnd().split('\n').sort().map(line=>line.split('\t'))
  }
  const revisions=await rows(checks),published=await rows(proofs)
  assert.deepEqual(revisions.map(([hash,n,revision,,reason,actor])=>[hash,n,revision,reason,actor]),[
    [sha256,'1',approved,'',env.DEPOT_USERNAME],
    [sha256,'2',blocked.files[0].revision,hold,env.DEPOT_USERNAME]
  ])
  for(const row of revisions)assert.deepEqual(JSON.parse(row[3]),blocked.files[0].report)
  assert.equal(published.length,1)
  assert.deepEqual(published[0].slice(0,5),[build,instance,sha256,approved,env.DEPOT_USERNAME])
  assert.equal(published[0][6],'1|30|GPL-3.0-only')
  return {revisions,published}
}

await mkdir(join(data,'certificates'))
await withReceiver({data,certificate:cert,port:18444,receive},async()=>{
  let id,release,original
  await cycle(data,true,async()=>{
    release=await seedRelease()
    hook=(await request('webhooks','POST',201,{
      name:'backup-test',repo:'libs-release-local',certificate:cert,url:'https://localhost:18444/test',secret
    })).id
    event=(await request('webhooks/'+hook+'/test','POST',202,{})).id
    await ensure('pending',1)
    assert.equal(JSON.parse(received[0]).id,event)
    id=(await backup()).backupId
    assert.equal(received.length,1,'Die Sicherung muss vor dem nächsten Versand abgeschlossen sein.')
  })
  await cycle(data,false,async()=>{
    assert((await current()).enabled)
    await ensure('delivered',2)
    assert.equal(received.length,2)
    console.log('Ausstehende Zustellung nach Neustart mit identischen Daten erfolgreich.')
    await verifyRelease(release)
    original=await evidence(data,id,release)
    console.log('Prüfbericht, Freigabenachweis und anschließende Sperre nach Neustart und in Sicherung geprüft.')
    await backup('/'+id+'/verify')
    const meta=(await request('backups')).items.find(b=>b.id===id)
    assert(meta.valid&&meta.available)
    const job=await backup('/'+id+'/restore',{sha256:meta.sha256,confirm:'WIEDERHERSTELLEN'})
    restored=await realpath(job.target)
    assert.equal(restored,join(data,'restores',job.id))
  })
  await cycle(restored,false,async()=>{
    assert(!(await current()).enabled)
    await ensure('pending',1)
    await sleep(3000)
    assert.equal(received.length,2)
    await request('webhooks/'+hook,'PUT',204,{enabled:true})
    await ensure('delivered',2)
    assert.equal(received.length,3)
    console.log('Rücksicherung pausiert, erst nach Aktivierung erneut mit gleicher ID und gültiger Signatur zugestellt.')
    await verifyRelease(release)
    const fresh=(await backup()).backupId
    assert.deepEqual(await evidence(restored,fresh,release),original)
    console.log('Rücksicherung bewahrt beide Prüfstände, freigegebene Datei und ursprünglichen Nachweis unverändert.')
  })
})

assert.equal(await realpath(work),work)
assert.equal(dirname(work),dir)
assert((await lstat(work)).isDirectory())
for(const db of [data,restored]){
  assert.equal(await realpath(db),db)
  assert((await lstat(join(db,'objects','.depot-store'))).isFile())
  await assert.rejects(lstat(join(db,'postgres','postmaster.pid')),{code:'ENOENT'})
}
await rm(work,{recursive:true})
