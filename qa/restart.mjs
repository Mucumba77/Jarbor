// Node 24, unpacked trusted Jarbor package. Only on a dedicated local test machine.
// No service registration. Aborts only the Java child created here, never a PID from a file.
import assert from 'node:assert/strict'
import {execFile,spawn} from 'node:child_process'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {once} from 'node:events'
import {lstat,mkdtemp,readFile,realpath,rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {promisify} from 'node:util'

const windows=process.platform==='win32'
assert(process.env.DEPOT_QA_FIXTURE==='1' && process.argv.length===3)
assert(windows||process.platform==='linux' && process.getuid()!==0)
assert(process.env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,process.env.NODE_OPTIONS||''].join(' ').includes('--use-env-proxy'))
const root=await realpath(process.argv[2])
const exe=name=>windows?name+'.exe':name
const java=join(root,'runtime','bin',exe('java')), pg=join(root,'postgres')
const pgCtl=join(pg,'bin',exe('pg_ctl'))
for(const file of [java,pgCtl,join(root,'depot.jar')])assert((await lstat(file)).isFile())
async function available(port){
  const socket=createServer()
  socket.listen(port,'127.0.0.1')
  await once(socket,'listening')
  const actual=socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  return actual
}
await available(55438)
let port
do{port=await available(0)}while(port===55438)
const url='http://127.0.0.1:'+port, api='/api/v1/'
const parent=await realpath(tmpdir()), work=await mkdtemp(join(parent,'jarbor-restart-'))
const data=join(work,'data'),cluster=join(data,'postgres'),pid=join(cluster,'postmaster.pid')
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  !/^(DEPOT_|SPRING_|PG|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)/i.test(k)))
Object.assign(env,{DEPOT_BIND:'127.0.0.1',DEPOT_PORT:String(port),DEPOT_DATA:data,DEPOT_PG_HOME:pg})
if(windows)env.DEPOT_SERVICE='windows-service'
const admin={username:'qa-admin',password:randomUUID()}
const repo='libs-release-local',prefix='com/firma/qa/restart'
const path='/artifactory/'+repo+'/'+prefix+'/1.0/restart-1.0.jar'
const hidden=path.replace('/restart/','/restart-other/')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const content=randomBytes(128*1024),sha256=hash(content)
let token,created,active,owner

async function request(path,status,auth={},body,method=body?'POST':'GET'){
  const json=body && !Buffer.isBuffer(body)
  const response=await fetch(url+path,{method,headers:{...auth,...(json?
    {Origin:url,'X-Depot-UI':'1','Content-Type':'application/json'}:{})},
    body:json?JSON.stringify(body):body,redirect:'error',signal:AbortSignal.timeout(20000)})
  assert.equal(response.status,status,method+' '+path+' returned '+response.status)
  return response
}

async function seed(){
  const setup=await request(api+'auth/setup',204,{},admin)
  const cookie=setup.headers.getSetCookie().find(s=>s.startsWith('DEPOT_SESSION_'))
  assert(cookie)
  const session={Cookie:cookie.split(';')[0]}
  const info=await (await request(api+'operations',200,session)).json()
  assert.equal(await realpath(info.dataPath),data)
  assert.equal(info.version,'4.0.1')
  const username='qa-restart'
  await request(api+'users',201,session,{username,password:randomUUID(),role:'scoped'})
  await request(api+'permissions',201,session,{subjectType:'user',subject:username,repo,prefix,level:'deploy'})
  const issued=await (await request(api+'tokens',201,session,{name:username,owner:username,role:'deploy',repo,prefix,days:1})).json()
  assert(issued.token)
  token={Authorization:'Bearer '+issued.token}
  const control=randomBytes(1024)
  await request(hidden,201,{...session,Origin:url,'X-Depot-UI':'1'},control,'PUT')
  assert.equal(hash(Buffer.from(await (await request(hidden,200,session)).arrayBuffer())),hash(control))
  await request(path,201,{...token,'X-Checksum-Sha256':sha256},content,'PUT')
  created=Date.now()
}

async function probe(){
  const artifact=await request(path,200,token)
  assert.equal(hash(Buffer.from(await artifact.arrayBuffer())),sha256)
  const sidecar=await request(path+'.sha256',200,token)
  assert.equal((await sidecar.text()).trim(),sha256)
  await request(hidden,404,token)
}

async function postmaster(){
  if(!await lstat(pid).catch(e=>{if(e.code!=='ENOENT')throw e}))return
  assert((await lstat(pid)).isFile() && await realpath(cluster)===cluster && await realpath(work)===work)
  const lines=(await readFile(pid,'utf8')).split(/\r?\n/)
  assert(/^\d+$/.test(lines[0]) && Number(lines[0])>1 && lines[3]==='55438')
  assert.equal(await realpath(lines[1]),cluster)
  return lines.slice(0,4)
}

async function start(expectRefusal=false){
  assert(!active)
  const child=spawn(java,['-Djava.net.preferIPv4Stack=true','-jar',join(root,'depot.jar')],{
    env,cwd:work,stdio:['pipe','pipe','pipe'],windowsHide:true})
  const exit=once(child,'exit')
  active={child,exit}
  let log=''
  const collect=b=>{log=(log+b).slice(-16000)}
  child.stdout.on('data',collect)
  child.stderr.on('data',collect)
  const until=Date.now()+120000
  while(child.exitCode===null && child.signalCode===null && Date.now()<until){
    if(log.includes('Jarbor '+url+'/')){
      assert(!expectRefusal,'Unerwarteter Start bei noch aktiver Datenbank.')
      assert.equal((await (await request(api+'health/ready',200)).json()).status,'up')
      owner=await postmaster()
      assert(owner)
      return
    }
    await sleep(100)
  }
  assert(expectRefusal && child.exitCode!==null && child.exitCode!==0 && log.includes('PostgreSQL l') && log.includes('noch. Vor dem Neustart'),
    'Unerwartetes Startverhalten. Testdaten unter '+work)
  active=null
}

async function stop(crash=false){
  const {child,exit}=active
  if(child.exitCode===null && child.signalCode===null){
    if(crash)assert(child.kill('SIGKILL'))
    else if(windows)child.stdin.end('stop\n')
    else child.kill('SIGTERM')
  }
  const result=await Promise.race([exit,sleep(100000,null,{ref:false})])
  assert(result,'Server hat sich nicht beendet.')
  active=null
  if(!crash)assert(windows?result[0]===0:result[0]===143||result[0]===0||result[1]==='SIGTERM')
  else assert(result[1]==='SIGKILL'||result[0]!==0)
}

async function recoverDatabase(){
  assert(owner && !active)
  assert.deepEqual(await postmaster(),owner)
  await promisify(execFile)(pgCtl,['-D',cluster,'-m','fast','-w','stop'],{env,windowsHide:true,timeout:90000})
  assert.equal(await postmaster(),undefined)
}

async function measure(mode){
  const before=performance.now()
  const crash=mode==='abrupt'
  await stop(crash)
  const orphaned=!!await postmaster()
  if(orphaned){
    assert(crash)
    assert.deepEqual(await postmaster(),owner)
    await start(true)
    await recoverDatabase()
  }
  const startAt=performance.now()
  await start()
  const ready=performance.now()
  await probe()
  const done=performance.now()
  console.log(JSON.stringify({mode,controlledDatabaseStop:orphaned,launchToReadyMs:Math.round(ready-startAt),
    stopToReadyMs:Math.round(ready-before),stopToVerifiedReadMs:Math.round(done-before),
    confirmedArtifacts:1,missingArtifacts:0,sha256,acknowledgedAt:new Date(created).toISOString()}))
}

let passed=false
try{
  await start()
  await seed()
  await probe()
  await measure('planned')
  await measure('abrupt')
  passed=true
}finally{
  if(active)await stop()
  if(passed && await realpath(work)===work && dirname(work)===parent && !await postmaster()){
    await rm(work,{recursive:true,maxRetries:3})
  }else console.error('Testverzeichnis zur Diagnose erhalten:',work)
}
