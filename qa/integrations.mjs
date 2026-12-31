// Node 24 + JDK 21, nur auf einer entbehrlichen lokalen Testinstanz ohne weitere Clients.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
// Jarbor mit localhost:18444 in DEPOT_WEBHOOK_HOSTS und DEPOT_PRIVATE_HOSTS starten.
import assert from 'node:assert/strict'
import {createHash,createHmac,randomUUID} from 'node:crypto'
import {lstat,realpath} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {withReceiver} from './fixtures/receiver.mjs'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const data=await realpath(env.DEPOT_DATA), marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile() && marker.nlink===1)
const id='qa-ci-'+randomUUID().slice(0,8), repo=id+'-local', other=id+'-other'
const api='/api/v1/', art='/artifactory/'
const digest=content=>createHash('sha256').update(content).digest('hex')
const secrets=[env.DEPOT_PASSWORD]
let admin, token, checks=0

function checkPrivate(bytes){
  assert(!secrets.some(secret=>bytes.includes(secret)), 'Zugangsdaten in Übertragung.')
}

async function request(method,path,status,body,auth=admin,headers={}){
  assert(path.startsWith(api)||path.startsWith(art))
  const json=body!==undefined&&!Buffer.isBuffer(body)
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(20000),redirect:'error',
    headers:{...(json?{'Content-Type':'application/json'}:{}),...auth,...headers},
    body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert([status].flat().includes(response.status),method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  checkPrivate(bytes)
  if([204,304].includes(response.status)||method==='HEAD')assert.equal(bytes.length,0)
  return {status:response.status,bytes,headers:response.headers,json:()=>JSON.parse(bytes.toString())}
}

const get=async path=>(await request('GET',path,200)).json()
const post=async(path,body)=>(await request('POST',path,201,body)).json()
const bearer=()=>({Authorization:'Bearer '+token.token})
async function setup(){
  const state=await get(api+'auth/status')
  assert(state.local&&!state.setup&&!state.authenticated)
  const ui={Origin:base,'X-Depot-UI':'1'}
  const login=await request('POST',api+'auth/login',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},ui)
  const cookie=login.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
  assert(cookie)
  admin={...ui,Cookie:cookie}
  secrets.push(cookie.split('=')[1])
  const ops=await get(api+'operations')
  assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
  const overview=await get(api+'overview')
  assert.equal(overview.role,'admin')
  for(const key of [repo,other])await post(api+'repositories',{key,type:'local',policy:'mixed'})
  token=await post(api+'tokens',{name:id,role:'deploy',days:1,repo})
  secrets.push(token.token)
}

const hooks=api+'webhooks'
const certificate=id+'.pem'
const receiver='https://localhost:18444/'+id
const secret=randomUUID()+randomUUID(), canary='private-response-'+randomUUID()
const config={name:id,repo,url:receiver,certificate,secret}
const siblingKey=randomUUID(), arrived=Promise.withResolvers(), release=Promise.withResolvers()
secrets.push(secret,siblingKey,canary)
const received=[], responses=[503,204,307,204]
let failure
const calls=eventId=>received.filter(message=>message.body.id===eventId)
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

// Unabhängiger Empfänger. Immer die empfangenen Bytes verwenden, nie neu serialisiertes JSON.
async function receive(req,res){
  try{
    assert.equal(req.method,'POST')
    const sibling=req.url==='/'+id+'/two'
    assert(sibling||req.url==='/'+id,'Unerwartetes Ziel, möglicherweise eine Weiterleitung.')
    const headers=req.headers
    assert.match(headers['content-type'],/^application\/json\b/)
    assert(!headers.authorization&&!headers.cookie)
    const chunks=[]
    for await(const part of req)chunks.push(part)
    const raw=Buffer.concat(chunks)
    checkPrivate(raw)
    checkPrivate(JSON.stringify(headers))
    const eventId=headers['x-jarbor-event-id'], stamp=headers['x-jarbor-timestamp']
    assert.match(eventId,uuid)
    assert.match(stamp,/^\d{10}$/)
    assert(Math.abs(Number(stamp)-Date.now()/1000)<60)
    const mac=createHmac('sha256',sibling?siblingKey:secret).update(stamp+'.'+eventId+'.').update(raw).digest('hex')
    assert(headers['x-jarbor-signature']==='sha256='+mac,'Signatur der empfangenen Bytes ungültig.')
    const body=JSON.parse(raw.toString())
    assert.equal(body.id,eventId)
    assert.equal(body.repo,sibling?other:repo)
    assert(Number.isFinite(Date.parse(body.created)))
    const first=calls(eventId)[0]
    if(first)assert.deepEqual(raw,first.raw,'Geänderte Nutzdaten bei Wiederholung.')
    const status=sibling?204:responses.shift()??204
    received.push({body,raw,status,stamp})
    if(sibling){
      arrived.resolve(eventId)
      await release.promise
    }
    res.writeHead(status,status===307?{Location:'/redirect'}:{}).end(status===204?'':canary)
  }catch(error){
    failure??=error
    res.writeHead(400).end()
  }
}


let hook
const route=()=>hooks+'/'+hook.id
const enabled=value=>request('PUT',route(),204,{enabled:value})
const enqueue=async suffix=>(await request('POST',route()+suffix,202,{})).json().id
const live=async()=> (await get(hooks)).hooks.find(h=>h.id===hook.id)
const log=async()=> (await live()).deliveries
const file='org/example/lib/1/lib-1.jar'
const target=path=>art+repo+'/'+path
const upload=(path,bytes,status=201,headers={})=>request('PUT',target(path),status,bytes,bearer(),headers)

async function configure(){
  await request('GET',hooks,401,undefined,{})
  await request('GET',hooks,403,undefined,bearer())
  await request('POST',hooks,403,config,bearer())
  await request('POST',hooks,403,config,{Cookie:admin.Cookie})
  const options=await get(hooks)
  assert(options.hosts.includes('localhost:18444'),'localhost:18444 in DEPOT_WEBHOOK_HOSTS freigeben.')
  assert(options.certificates.includes(certificate))
  const invalid=[
    {name:''},{name:'a'.repeat(65)},{secret:'a'.repeat(31)},{secret:'a'.repeat(129)},{secret:'a b'.repeat(12)},
    {certificate:'missing-'+id+'.pem'},{repo:'maven-public'},
    ...['http://localhost:18444/path','https://localhost:18443/path','https://user@localhost:18444/path',
      receiver+'?verbose=1',receiver+'#fragment'].map(url=>({url}))
  ]
  for(const patch of invalid)await request('POST',hooks,400,{...config,...patch})
  hook=await post(hooks,config)
  assert.match(hook.id,uuid)
  assert.deepEqual(hook,{id:hook.id,name:id,repo,url:receiver,certificate,enabled:true,deliveries:[]})
  assert.deepEqual(await live(),hook)
  await request('POST',hooks,409,config)
  await request('PUT',route(),403,{enabled:false},bearer())
  await request('POST',route()+'/test',403,{},bearer())
  await request('DELETE',route(),403,undefined,bearer())
  await request('PUT',route(),400,{})
  assert.equal((await live()).enabled,true)
  console.log('Administrationsrechte, Sitzungsschutz, Ziel-, Schlüssel- und Profilprüfung OK.')
}

async function until(predicate,timeout=20000){
  const deadline=Date.now()+timeout
  do{
    if(failure)throw failure
    const entries=await log()
    if(predicate(entries))return entries
    await sleep(250)
  }while(Date.now()<deadline)
  assert.fail('Erwarteter Zustand im Zustellprotokoll fehlt: '+JSON.stringify(await log()))
}
const find=(eventId,state,attempts,timeout)=>until(list=>list.some(d=>
  d.id===eventId&&d.state===state&&d.attempts===attempts),timeout).then(list=>list.find(d=>d.id===eventId))

function verifyDelivery(entry,expected={},status=204){
  const {id,path,type,created}=entry
  assert.deepEqual(Object.keys(entry).sort(),['attempts','created','error','id','nextAttempt','path','state','status','type'])
  assert.equal(typeof created,'string')
  assert.match(id,uuid)
  assert.equal(entry.status,status)
  assert.equal(entry.nextAttempt,null)
  assert.equal(typeof entry.error,'string')
  const call=calls(id).at(-1)
  assert(call)
  assert.equal(call.status,status)
  const payload={id,created,repo,type:'webhook.test',path:'',size:0,sha256:'',...expected}
  assert.equal(path,payload.path)
  assert.equal(type,payload.type)
  assert.deepEqual({...call.body,created:Date.parse(call.body.created)},{...payload,created:Date.parse(created)})
}

async function redelivery(){
  const first=await enqueue('/test')
  assert.match(first,uuid)
  const pending=await find(first,'pending',1)
  assert.equal(pending.status,503)
  assert(Date.parse(pending.nextAttempt)>Date.now())
  await enabled(false)
  await enabled(false)
  await request('POST',route()+'/test',409,{})
  await request('POST',route()+'/retry/'+first,409,{})
  await upload('org/example/pause/1/pause-1.jar',Buffer.from(id))
  const wait=Date.parse(pending.nextAttempt)-Date.now()
  assert(wait<8000)
  await sleep(Math.max(0,wait)+1200)
  assert.equal(calls(first).length,1)
  assert.deepEqual(await log(),[pending])
  await enabled(true)
  await enabled(true)
  verifyDelivery(await find(first,'delivered',2))
  assert.deepEqual(calls(first).map(c=>c.status),[503,204])
  assert(Number(calls(first)[1].stamp)>Number(calls(first)[0].stamp))

  const second=await enqueue('/test')
  assert.notEqual(first,second)
  verifyDelivery(await find(second,'failed',1),{},307)
  await request('POST',route()+'/retry/'+second,403,{},bearer())
  const sibling=await post(hooks,{...config,name:id.replace(/^q/,'Q')+'-two',repo:other,url:receiver+'/two',secret:siblingKey})
  try{
    const listed=(await get(hooks)).hooks.filter(h=>h.id===hook.id||h.id===sibling.id)
    assert.deepEqual(listed.map(h=>h.id),[hook.id,sibling.id])
    assert.deepEqual(listed[0].deliveries.map(d=>d.id),[second,first])
    assert.deepEqual(listed[1].deliveries,[])
    await request('POST',hooks+'/'+sibling.id+'/retry/'+second,404,{})
    assert.equal(await enqueue('/retry/'+second),second)
    verifyDelivery(await find(second,'delivered',1))
    assert.deepEqual(calls(second).map(c=>c.status),[307,204])
    // Den zweiten HTTPS-Empfänger bis zum erfolgreichen Versand am ersten Ziel blockieren.
    const waiting=(await request('POST',hooks+'/'+sibling.id+'/test',202,{})).json().id
    assert.equal(await Promise.race([arrived.promise,sleep(10000,null,{ref:false})]),waiting)
    assert.equal(await enqueue('/retry/'+first),first)
    verifyDelivery(await find(first,'delivered',1,6000))
    const blocked=(await get(hooks)).hooks.find(h=>h.id===sibling.id).deliveries[0]
    assert.equal(blocked.id,waiting)
    assert.equal(blocked.state,'sending')
    release.resolve()
    assert.deepEqual(calls(first).map(c=>c.status),[503,204,204])
    assert.equal((await log()).length,2)
  }finally{
    release.resolve()
    await request('DELETE',hooks+'/'+sibling.id,204)
  }
  console.log('Signatur, 503, Pause, keine Weiterleitung, gleiche ID und Rohdaten bei Wiederholung OK.')
}

async function exhaust(){
  responses.push(429,408,503)
  const event=await enqueue('/test')
  await find(event,'pending',1)
  await request('POST',route()+'/retry/'+event,409,{})
  await find(event,'pending',2)
  verifyDelivery(await find(event,'failed',3,45000),{},503)
  const attempts=calls(event)
  assert.deepEqual(attempts.map(c=>c.status),[429,408,503])
  assert(attempts[1].stamp-attempts[0].stamp>=5)
  assert(attempts[2].stamp-attempts[1].stamp>=30)
  console.log('429, 408 und 503 mit begrenzten Wiederholungen nach 5 und 30 Sekunden OK.')
}

async function deployments(){
  const initial=Buffer.from('JAR '+id), updated=Buffer.from('JAR v2 '+id)
  const snapshot='org/example/lib/2-SNAPSHOT/lib-2-SNAPSHOT.jar'
  const copy='org/example/copy/1/copy-1.jar'
  const suffix='org/example/lookup/1/lookup-1.jar'
  const sha1=createHash('sha1').update(initial).digest('hex')
  const metadata=Buffer.from('<metadata><groupId>org.example</groupId><artifactId>lib</artifactId>'+
    '<versioning><versions><version>1</version></versions></versioning></metadata>')
  const before=(await log()).length
  await request('PUT',art+other+'/'+file,403,initial,bearer())
  await request('PUT',art+other+'/'+file,201,initial)
  await upload(file,initial,409,{'X-Checksum-Sha256':digest(updated)})
  await request('GET',target(file),404)
  await Promise.all([upload(file,initial),upload(file,initial)])
  await upload(file+'.sha256',Buffer.from(digest(initial)))
  await upload('org/example/lib/maven-metadata.xml',metadata)
  await upload(file,updated,409)
  assert.deepEqual((await request('GET',target(file),200)).bytes,initial)
  await upload(copy,undefined,201,{'X-Checksum-Deploy':'true','X-Checksum-Sha256':digest(initial)})
  assert.deepEqual((await request('GET',target(copy),200)).bytes,initial)
  const lookup={'X-Checksum-Deploy':'true','X-Checksum':digest(initial).toUpperCase()}
  await upload('checksum',undefined,400,lookup)
  await upload(suffix+'.sha256/checksum',undefined,400,lookup)
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum':'invalid'})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum-Deploy':'true, false'})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum-Deploy':'invalid'})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum':sha1+', '+sha1})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum-Sha1':sha1+', '+sha1})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum-Sha256':digest(updated)})
  await upload(suffix+'/checksum',undefined,400,{...lookup,'X-Checksum':sha1,'X-Checksum-Sha1':'f'.repeat(40)})
  await request('GET',target(suffix),404)
  await upload(suffix+'/checksum',undefined,201,{...lookup,'X-Checksum-Sha256':digest(initial)})
  await upload(suffix+'/checksum',undefined,201,{...lookup,'X-Checksum':sha1.toUpperCase()})
  assert.deepEqual((await request('GET',target(suffix),200)).bytes,initial)
  await request('HEAD',target(suffix+'/checksum'),404)
  await upload(snapshot,initial)
  await upload(snapshot,updated,412,{'X-Depot-Expected-Sha256':'missing'})
  await upload(snapshot,updated,201,{'X-Depot-Expected-Sha256':digest(initial)})
  await upload(snapshot,updated)
  const expected=[[file,initial],[copy,initial],[suffix,initial],[snapshot,initial],[snapshot,updated]]
  const entries=await until(list=>list.length>=before+expected.length&&list.every(d=>['delivered','failed'].includes(d.state)))
  assert.equal(entries.length,before+expected.length,'Unerwartete Ereignisse für unveränderte oder abgewiesene PUTs.')
  const actual=entries.filter(d=>d.type==='artifact.deployed')
  assert.equal(actual.length,expected.length)
  for(const [path,bytes] of expected){
    const sha256=digest(bytes)
    const delivery=actual.find(d=>d.path===path&&calls(d.id)[0]?.body.sha256===sha256)
    assert(delivery,'Fehlendes Deployment für '+path)
    assert.equal(delivery.state,'delivered')
    assert.equal(delivery.attempts,1)
    assert.equal(calls(delivery.id).length,1)
    verifyDelivery(delivery,{type:'artifact.deployed',path,size:bytes.length,sha256})
  }
  console.log('Lokale Ablage, Prüfsummen-Deploy, Snapshot-Ersetzung und konkurrierende identische PUTs OK.')
}

async function concurrentLimit(){
  assert.equal((await get(hooks)).hooks.length,0,'Der Grenztest erfordert eine leere Webhook-Liste.')
  const targets=Array.from({length:21},(_,n)=>({...config,name:id+'-limit-'+n,url:receiver+'/limit/'+n}))
  const own=h=>h.repo===repo&&targets.some(t=>t.url===h.url&&t.name===h.name)
  try{
    const created=[]
    for(const target of targets.slice(0,19))created.push((await post(hooks,target)).id)
    assert.equal((await get(hooks)).hooks.length,19)
    // Beide Antworten abwarten, damit die Bereinigung auch im Fehlerfall erst danach beginnt.
    const results=await Promise.allSettled(targets.slice(19).map(t=>request('POST',hooks,[201,409],t)))
    const responses=results.map(result=>{
      if(result.status==='rejected')throw result.reason
      return result.value
    })
    assert.deepEqual(responses.map(r=>r.status).sort(),[201,409])
    created.push(responses.find(r=>r.status===201).json().id)
    const listed=(await get(hooks)).hooks
    assert.deepEqual(listed.map(h=>h.id).sort(),created.sort())
    assert(listed.every(h=>own(h)&&h.deliveries.length===0))
  }finally{
    const errors=[]
    for(const h of (await get(hooks)).hooks.filter(own)){
      try{await request('DELETE',hooks+'/'+h.id,204)}catch(error){errors.push(error)}
    }
    if(errors.length)throw new AggregateError(errors,'Test-Webhooks konnten nicht entfernt werden.')
    assert.equal((await get(hooks)).hooks.length,0)
  }
  assert.equal(received.length,14)
  if(failure)throw failure
  console.log('Zwei gleichzeitige Anlagen bei 19 Webhooks belegen genau den letzten freien Platz.')
}

async function exercise(){
  try{
    await configure()
    await redelivery()
    await deployments()
    await exhaust()
    assert.equal(received.length,14)
    if(failure)throw failure
  }finally{
    if(hook)await request('DELETE',route(),204)
  }
  assert(!await live())
  await request('POST',route()+'/test',404,{})
  await request('PUT',route(),404,{enabled:true})
  await request('DELETE',route(),404)
  const audit=api+'activities?repo='+repo+'&limit=100'
  const actions=(await get(audit)).items.filter(e=>e.action.endsWith('_WEBHOOK'))
  for(const [action,count] of Object.entries({CREATE:1,PAUSE:1,RESUME:1,TEST:3,RETRY:2,DELETE:1}))
    assert.equal(actions.filter(e=>e.action===action+'_WEBHOOK'&&e.path.startsWith(hook.id)).length,count,action)
  const limited=await request('GET',audit,200,undefined,bearer())
  assert(!limited.bytes.includes(hook.id)&&!limited.bytes.includes('_WEBHOOK'))
  console.log('Webhook-Aktivitäten nur für die Administration sichtbar.')
  await concurrentLimit()
}

try{
  await setup()
  await withReceiver({data,certificate,port:18444,receive},exercise)
}finally{
  try{if(token)await request('DELETE',api+'tokens/'+token.id,204)}
  finally{if(admin)await request('POST',api+'auth/logout',204,{})}
}
console.log(checks+' HTTP-Prüfungen und '+received.length+' signierte HTTPS-Übertragungen bestanden.')
