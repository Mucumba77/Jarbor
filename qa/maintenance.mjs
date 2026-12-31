// Node 24, dedicated fresh local DB only. Run prepare, restart Jarbor, run restart.
// The optional DEPOT_QA_MAINTENANCE_TIMER=1 checks a real scheduled cleanup during restart.
// DEPOT_QA_MAINTENANCE_LIMIT=1 also fills the history with 101 confirmed empty passes.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const env=process.env, phase=process.argv[2]
assert(['prepare','restart'].includes(phase) && process.argv.length===3)
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(arg=>arg.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]'].includes(server.hostname) &&
  !server.username && !server.password && !server.search && !server.hash && server.pathname==='/')
const data=await realpath(env.DEPOT_DATA)
assert((await lstat(join(data,'objects','.depot-store'))).isFile())
const tmp=fileURLToPath(new URL('../tmp',import.meta.url))
await mkdir(tmp,{recursive:true})
assert.equal(await realpath(tmp),tmp)
const key=createHash('sha256').update(data+server.origin).digest('hex').slice(0,20)
const proof=join(tmp,'qa-maintenance-'+key+'.json')
const api='/api/v1/', maintenance=api+'maintenance', backups=api+'backups'
const storage=api+'storage', integrity=storage+'/integrity', retention=storage+'/retention'
const credentials={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const ui={Origin:server.origin,'X-Depot-UI':'1'}
const basic=Buffer.from(credentials.username+':'+credentials.password).toString('base64')
const secrets=[credentials.password,basic]
const repo='qa-maint-'+key, pathMarker='private-'+key
let checks=0, admin

async function request(method,path,status,body,auth=admin){
  const url=new URL(path,server)
  assert.equal(url.origin,server.origin)
  const json=body!==undefined && !Buffer.isBuffer(body)
  const response=await fetch(url,{method,headers:{...auth,...(json?{'Content-Type':'application/json'}:{})},
    body:json?JSON.stringify(body):body,redirect:'error',signal:AbortSignal.timeout(60000)})
  const bytes=Buffer.from(await response.arrayBuffer())
  checks++
  assert([status].flat().includes(response.status),method+' '+url.pathname+' → '+response.status+', erwartet '+status)
  assert(!secrets.some(s=>bytes.includes(s)),'Geheimer Wert in einer Antwort.')
  if(response.status===204)assert.equal(bytes.length,0)
  if(url.pathname===maintenance && response.status===200){
    assert.match(response.headers.get('cache-control')||'',/no-store/)
    for(const text of [data,JSON.stringify(data).slice(1,-1),pathMarker])assert(!bytes.includes(text),'Pfad im Wartungsverlauf.')
  }
  return {status:response.status,headers:response.headers,bytes,json:()=>JSON.parse(bytes)}
}
const get=async(path,auth)=>(await request('GET',path,200,undefined,auth)).json()
const post=async(path,body,status=200)=>(await request('POST',path,status,body)).json()
const put=(body,status=204,auth)=>request('PUT',retention,status,body,auth)
const iso=t=>typeof t==='string' && t.endsWith('Z') && Number.isFinite(Date.parse(t))
const actions={backup:['create','verify','restore'],integrity:['check'],cleanup:['trash','orphans','auto']}
const plan=(state,task)=>state.plans.find(p=>p.task===task)
const cleanup=state=>plan(state,'cleanup')
const clock=(ms,zone)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(ms)
const values=({revision,frequency,time,weekday,days,orphanDays})=>({revision,frequency,time,weekday,days,orphanDays})
async function read(auth){
  const state=await get(maintenance,auth)
  assert(iso(state.time) && state.zone)
  assert.deepEqual(state.plans.map(p=>p.task).sort(),Object.keys(actions).sort())
  for(const p of state.plans){
    assert(p.revision && ['hourly','daily','weekly'].includes(p.frequency))
    assert.match(p.time,/^([01]\d|2[0-3]):[0-5]\d$/)
    assert(p.frequency==='weekly'?Number.isInteger(p.weekday) && p.weekday>=1 && p.weekday<=7:p.weekday===0)
    assert.equal(typeof p.enabled,'boolean')
    assert(p.enabled?iso(p.next):p.next===null)
    if(p.task==='cleanup')assert(p.enabled===(p.days>0) && p.orphanDays>0)
    else assert.deepEqual([p.days,p.orphanDays],[0,0])
  }
  assert(state.runs.length<=100)
  assert.equal(state.runs.length,new Set(state.runs.map(r=>r.id)).size)
  let latest=Infinity
  for(const r of state.runs){
    assert(r.id && actions[r.task].includes(r.action) && typeof r.scheduled==='boolean')
    assert(['running','success','failed','cancelled','warning','missed'].includes(r.status))
    assert(iso(r.started) && Date.parse(r.started)<=latest)
    latest=Date.parse(r.started)
    assert(r.status==='running'?r.finished===null:iso(r.finished) && Date.parse(r.finished)>=latest)
    assert.equal(typeof r.summary,'string')
  }
  return state
}

async function checkSources(state){
  const b=await get(backups), i=await get(integrity+'/schedule'), s=await get(storage)
  const backup=plan(state,'backup'), check=plan(state,'integrity'), clean=cleanup(state)
  assert.deepEqual([backup.enabled,backup.revision,backup.frequency,backup.time,backup.next,state.zone],
    [b.enabled,b.revision,'daily',b.time,b.nextRun,b.zone])
  assert.deepEqual([check.enabled,check.revision,check.frequency,check.time,check.weekday,check.next,state.zone],
    [i.enabled,i.revision,i.weekday?'weekly':'daily',i.time,i.weekday,i.next,i.zone])
  assert.deepEqual([clean.revision,clean.days,clean.orphanDays,clean.next],[s.revision,s.days,s.orphanDays,s.cleanupNext])
  assert(s.cleanupSchedule)
}

async function access(initial){
  await request('GET',maintenance,401,undefined,{})
  const token=await post(api+'tokens',{name:repo,role:'read',days:1},201)
  secrets.push(token.token)
  const reader={Authorization:'Bearer '+token.token}
  try{
    await request('GET',maintenance,403,undefined,reader)
    await put(initial,403,reader)
    await put(initial,403,{Cookie:admin.Cookie})
    await put(initial,403,{...admin,Origin:'https://other.invalid'})
    await request('GET',maintenance+'?task=backup',400)
    assert.deepEqual(values(cleanup(await read({Authorization:'Basic '+basic}))),initial)
  }finally{await request('DELETE',api+'tokens/'+token.id,204)}
}

async function configure(first){
  const initial=values(cleanup(first)), now=Date.parse(first.time)
  await access(initial)
  const time=hours=>clock(now+hours*3600000,first.zone)
  const legacy={revision:initial.revision,days:0,orphanDays:initial.orphanDays}
  for(const bad of [{days:1},{orphanDays:initial.orphanDays+1},{orphanDays:0,confirm:'AKTIVIEREN'},
    {frequency:'daily'},{time:'23:01'},{weekday:2},{...initial,frequency:'other'},
    {...initial,time:'24:00'},{...initial,time:'2:00'},{...initial,time:null},
    {...initial,frequency:'weekly',weekday:0},{...initial,frequency:'weekly',weekday:8},
    {...initial,frequency:'daily',weekday:1},{...initial,frequency:'weekly',weekday:1.2}]){
    await put({...legacy,...bad},400)
  }
  assert.deepEqual((await read()).plans,first.plans)
  const hourly={...initial,frequency:'hourly',weekday:0,time:time(4),days:60,orphanDays:initial.orphanDays+1,confirm:'AKTIVIEREN'}
  const contenders=await Promise.all([put(hourly,[204,409]),put(hourly,[204,409])])
  assert.deepEqual(contenders.map(r=>r.status).sort(),[204,409])
  const state=await read(), h=cleanup(state)
  assert(h.enabled && h.frequency==='hourly' && Date.parse(h.next)>now+3500000 && Date.parse(h.next)<=Date.parse(state.time)+3601000)
  assert.equal(h.orphanDays,hourly.orphanDays)
  // The old request used to disable cleanup without changing retention. A concurrent edit
  // changed orphanDays. This is a revision conflict, not a missing confirmation.
  await put(legacy,409)
  await put({...legacy,revision:h.revision},400)
  await put({...legacy,revision:h.revision,days:61,confirm:'AKTIVIEREN'})
  const amended=cleanup(await read())
  assert.equal(amended.next,h.next)
  assert.equal(amended.days,61)
  assert.equal(amended.orphanDays,initial.orphanDays)
  await put({...values(amended),days:0})
  const off=cleanup(await read())
  assert(!off.enabled && off.next===null)
  const weekly={...values(off),time:time(5),frequency:'weekly',weekday:3,days:60,confirm:'AKTIVIEREN'}
  await put(weekly)
  await put(weekly,409)
  const w=cleanup(await read())
  assert(w.enabled && w.frequency==='weekly' && w.weekday===3 && w.time===weekly.time)
  assert.equal(new Intl.DateTimeFormat('en-GB',{timeZone:first.zone,weekday:'short'}).format(Date.parse(w.next)),'Wed')
  await put({revision:w.revision,days:62,confirm:'AKTIVIEREN'})
  const older=cleanup(await read())
  assert.deepEqual({...values(older),revision:w.revision},{...values(w),days:62})
  assert.equal(older.next,w.next)
  const b={enabled:true,revision:plan(first,'backup').revision,time:time(6)}
  const i={enabled:true,revision:plan(first,'integrity').revision,time:time(7),weekday:4}
  await request('PUT',backups+'/schedule',204,b)
  await request('PUT',backups+'/schedule',409,b)
  await request('PUT',integrity+'/schedule',200,i)
  await request('PUT',integrity+'/schedule',409,i)
  const all=await read()
  assert(all.plans.every(p=>p.enabled && Date.parse(p.next)>now))
  await checkSources(all)
}

const selection={mode:'trash',repo,days:0}
async function manualCleanup(){
  const file=artifact=>'com/firma/'+pathMarker+'/'+artifact+'/1.0/'+artifact+'-1.0.jar'
  const url=artifact=>'/artifactory/'+repo+'/'+file(artifact)
  const shared=Buffer.from(randomUUID())
  await post(api+'repositories',{key:repo,type:'local',policy:'mixed'},201)
  for(const name of ['keep','duplicate','unique']){
    await request('PUT',url(name),201,name==='unique'?Buffer.from(randomUUID()):shared)
  }
  const remove=async name=>{
    const body={repo,path:file(name),action:'delete',scope:'file'}
    const {revision}=await post(api+'artifacts/preview',body)
    assert((await post(api+'artifacts/apply',{...body,revision})).trashId)
  }
  const preview=()=>post(storage+'/preview',selection)
  await remove('duplicate')
  const first=await preview()
  assert.equal(first.count,1)
  await remove('unique')
  const current=await preview()
  assert.equal(current.count,2)
  const body={...selection,revision:current.revision,confirm:'LÖSCHEN'}
  await request('POST',storage+'/apply',400,{...body,confirm:''})
  await request('POST',storage+'/apply',409,{...body,revision:first.revision})
  assert.equal((await preview()).count,2)
  assert.deepEqual((await read()).runs,[],'Ungültige Vorschau hat einen Lauf erzeugt.')
  const result=await post(storage+'/apply',body)
  assert.deepEqual([result.count,result.failed,result.freeBytes],[2,0,0])
  assert.equal((await preview()).count,0)
  const orphans={mode:'orphans',repo:'',days:0}
  const plan=await post(storage+'/preview',orphans)
  assert.equal(plan.objects,0,'Nur geschützte Objekte erwartet.')
  assert.equal(plan.heldCount,1,'Das weiterhin referenzierte Objekt ist kein verwaistes Objekt.')
  const held=await post(storage+'/apply',{...orphans,revision:plan.revision,confirm:'LÖSCHEN'})
  assert.deepEqual([held.heldCount,held.objects,held.failed,held.freeBytes],[1,0,0,0])
  // The download retains a shared storage lock until its retrieval has been recorded.
  // Check that the shared bytes survived both exclusive cleanup passes.
  assert((await request('GET',url('keep'),200)).bytes.equals(shared))
  const state=await read()
  assert.deepEqual(state.runs.map(r=>r.action).sort(),['orphans','trash'])
  assert(state.runs.every(r=>r.task==='cleanup' && !r.scheduled && r.status==='success' && r.summary))
}

async function finished(matches,timeout=60000){
  const end=Date.now()+timeout
  do{
    const item=(await read()).runs.find(matches)
    if(item?.finished){
      assert.equal(item.status,'success',item.action+' nicht erfolgreich.')
      return item
    }
    await sleep(350)
  }while(Date.now()<end)
  throw new Error('Abgeschlossener Lauf im Wartungsverlauf fehlt.')
}

async function manualJobs(){
  const job=async(task,action,path)=>{
    const accepted=await post(path,{},202)
    const done=await finished(row=>row.id===accepted.id)
    assert.deepEqual([done.task,done.action,done.scheduled],[task,action,false])
    return accepted
  }
  const check=await job('integrity','check',integrity)
  assert.equal((await get(integrity+'/history')).items[0].id,check.id)
  const created=await job('backup','create',backups)
  const verified=await job('backup','verify',backups+'/'+created.backupId+'/verify')
  const sources=await get(backups)
  assert.equal(sources.items.find(item=>item.id===created.backupId).valid,true)
  assert(sources.jobs.some(j=>j.id===verified.id && j.status==='success'))
}

async function prepare(first,started){
  assert.deepEqual(first.runs,[],'Nur auf neuer Instanz ohne Wartungsverlauf ausführen.')
  assert(first.plans.every(p=>!p.enabled))
  assert.equal((await get(api+'artifacts?limit=1')).total,0)
  await checkSources(first)
  await configure(first)
  await manualCleanup()
  await manualJobs()
  const state=await read()
  assert.equal(state.runs.length,5)
  await writeFile(proof,JSON.stringify({started,initial:first.plans,runs:state.runs,plans:state.plans}),{flag:'wx',mode:0o600})
}

async function timer(state){
  const now=Date.parse(state.time), due=Math.ceil((now+20000)/60000)*60000
  const time=clock(due,state.zone)
  await put({...values(cleanup(state)),days:60,frequency:'daily',weekday:0,time,confirm:'AKTIVIEREN'})
  const scheduled=cleanup(await read())
  assert.equal(Date.parse(scheduled.next),due)
  console.log('Echte Bereinigung um '+time+' ('+state.zone+').')
  await sleep(due-now)
  const run=await finished(r=>r.task==='cleanup' && r.scheduled,85000)
  assert(run.action==='auto' && Date.parse(run.started)>=due)
  const after=await read()
  assert.equal(after.runs.length,state.runs.length+1)
  assert.equal(after.runs[0].id,run.id)
  assert.equal(cleanup(after).revision,scheduled.revision)
  const delta=Date.parse(cleanup(after).next)-due
  assert(delta>=20*3600000 && delta<=28*3600000)
  return after
}

async function restart(state,started){
  assert((await lstat(proof)).isFile())
  const saved=JSON.parse(await readFile(proof,'utf8'))
  assert(Date.parse(started)>Date.parse(saved.started),'Serverneustart erforderlich.')
  for(const previous of saved.plans)assert.deepEqual(plan(state,previous.task),previous)
  assert.deepEqual(state.runs,saved.runs)
  await checkSources(state)
  if(env.DEPOT_QA_MAINTENANCE_TIMER==='1')state=await timer(state)
  for(const old of saved.initial){
    const {revision}=plan(state,old.task)
    if(old.task==='cleanup')await put({...values(old),revision})
    if(old.task==='backup')await request('PUT',backups+'/schedule',204,{enabled:false,time:old.time,revision})
    if(old.task==='integrity')await request('PUT',integrity+'/schedule',200,{enabled:false,time:old.time,weekday:old.weekday,revision})
  }
  const restored=await read()
  for(const old of saved.initial)assert.deepEqual({...plan(restored,old.task),revision:old.revision},old)
  assert.deepEqual(restored.runs,state.runs)
  await checkSources(restored)
  if(env.DEPOT_QA_MAINTENANCE_LIMIT==='1'){
    // Repeated manual empty passes are scoped to this test's own, now empty, trash.
    const empty=await post(storage+'/preview',selection)
    assert.equal(empty.count,0)
    for(let i=0;i<101;i++){
      const {count}=await post(storage+'/apply',{...selection,revision:empty.revision,confirm:'LÖSCHEN'})
      assert.equal(count,0)
    }
    const {runs}=await read()
    assert.equal(runs.length,100)
    assert(runs.every(r=>r.action==='trash' && r.status==='success' && !r.scheduled))
  }
  await unlink(proof)
}

const status=await get(api+'auth/status',{})
assert(status.local && !status.setup && !status.authenticated)
const login=await request('POST',api+'auth/login',204,credentials,ui)
const cookie=login.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(cookie)
secrets.push(cookie.split('=')[1])
admin={...ui,Cookie:cookie}
try{
  const ops=await get(api+'operations')
  assert(ops.ready && !ops.externalDatabase && isAbsolute(ops.dataPath) && await realpath(ops.dataPath)===data)
  assert.equal((await get(api+'overview')).role,'admin')
  const first=await read(), started=(await get(api+'monitoring')).started
  if(phase==='prepare')await prepare(first,started)
  else await restart(first,started)
}finally{await request('POST',api+'auth/logout',204)}
console.log('Wartung',phase,'bestanden,',checks,'HTTP-Antworten.')
