// Node 24, disposable Depot instance on loopback. Only the script's own fixtures are modified.
// Optional DEPOT_QA_ACTIVITY_LIMIT=1 adds 10,000 sequential status changes in one new empty repository.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {lookup} from 'node:dns/promises'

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
const run='qa-act-'+randomUUID().slice(0,10)
const api='/api/v1/', url=api+'activities', repositories=api+'repositories'
const repo=run+'-test', deleted=repo+'-deleted'
const prefix='com/firma/qa/'+run+'/core', sibling=prefix+'2'
const account={username:run,password:randomUUID(),role:'scoped'}
const actor='=QA; "Änderung" '+run
const secrets=[account.password,env.DEPOT_PASSWORD]
const tokens=new Set()
let admin,reader,ci,created=false,checks=0

async function request(method,path,status,body,auth=admin){
  const target=new URL(path,server)
  assert.equal(target.origin,server.origin)
  const json=body!=null && !Buffer.isBuffer(body)
  const headers={...auth,...(json?{'Content-Type':'application/json'}:{}),
    ...(method==='GET'||auth?.Authorization?{}:{'X-Depot-UI':'1',Origin:server.origin})}
  const response=await fetch(target,{method,headers,body:json?JSON.stringify(body):body,
    redirect:'error',signal:AbortSignal.timeout(30000)})
  const raw=Buffer.from(await response.arrayBuffer())
  assert(!secrets.some(secret=>raw.includes(secret)),'Vertraulicher Wert in einer HTTP-Antwort.')
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  return {headers:response.headers,raw}
}
async function json(method,path,status,body,auth){
  const {raw}=await request(method,path,status,body,auth)
  if(status>=400||!raw.length)return
  try{return JSON.parse(raw.toString())}catch{throw new Error('Ungültiges JSON in '+method+' '+path)}
}
const query=params=>'?'+new URLSearchParams(params)
const get=(path,auth=admin,status=200)=>json('GET',path,status,undefined,auth)
const post=(path,body)=>json('POST',path,201,body)
const remove=path=>request('DELETE',path,204)
const local=key=>post(repositories,{key,type:'local',policy:'release'})
const upload=(name,auth=ci)=>request('PUT','/artifactory/'+repo+'/'+name,201,Buffer.from(run+' '+name),auth)
const page=(filters={},auth=admin,status=200)=>get(url+query(filters),auth,status)
const csv=(filters={},status=200,auth=admin)=>request('GET',url+'/export.csv'+query(filters),status,undefined,auth)
const name=(n,folder=prefix)=>folder+'/1.0/core-1.0-test+'+String(n).padStart(3,'0')+'.jar'
async function login(username,password){
  const {headers}=await request('POST',api+'auth/login',204,{username,password},{})
  const session=headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
  assert(session)
  const Cookie=session.split(';')[0]
  secrets.push(Cookie.split('=')[1])
  return {Cookie}
}
async function grantToken(tokenName,role,owner=''){
  const token=await post(api+'tokens',{name:tokenName,role,owner,days:1,repo,prefix:''})
  tokens.add(token.id)
  secrets.push(token.token)
  return {Authorization:'Bearer '+token.token}
}
const ids=items=>items.map(row=>row.id)
const visibleActions=['UPLOAD','CACHE','COPY','MOVE','DELETE_ARTIFACT','RESTORE','PROPERTIES']
const fields=['id','time','actor','action','repo','path']
function validPage(data){
  assert(Array.isArray(data.items))
  assert(data.actions && typeof data.actions==='object')
  assert(data.next===null || (typeof data.next==='string' && data.next.length>0))
  data.items.forEach((row,i)=>{
    assert.deepEqual(Object.keys(row).sort(),[...fields].sort())
    assert(fields.every(k=>typeof row[k]==='string'))
    assert(Number.isFinite(Date.parse(row.time)))
    assert.match(row.id,/^[1-9]\d*$/)
    if(i>0)assert(BigInt(data.items[i-1].id)>BigInt(row.id))
    assert(data.actions[row.action])
  })
}
async function prepare(){
  const state=await get(api+'auth/status',{})
  assert(state.local&&!state.setup&&!state.authenticated)
  await page({}, {},401)
  await csv({},401,{})
  admin=await login(env.DEPOT_USERNAME,env.DEPOT_PASSWORD)
  assert.equal((await get(api+'overview')).role,'admin')
  await local(repo)
  const tombstone=await local(deleted)
  await remove(repositories+'/'+deleted+query({revision:tombstone.revision}))
  await post(api+'users',account)
  created=true
  reader=await login(account.username,account.password)
  ci=await grantToken(actor,'deploy')
  for(let n=0;n<63;n++)await upload(name(n))
  await upload(name(1,sibling))
  await upload(name(2,sibling),admin)
}

async function filters(){
  const filter={repo,action:'UPLOAD'}
  const start=await page(filter)
  validPage(start)
  assert.equal(start.items.length,30)
  assert(start.next)
  assert.match(start.actions.UPLOAD,/hochgeladen|hochladen|upload/i)
  const initial=await page({...filter,limit:100})
  validPage(initial)
  assert.equal(initial.items.length,65)
  assert.equal(initial.next,null)
  assert.deepEqual(ids(start.items),ids(initial.items).slice(0,30))
  // One new event between reads must not shift older entries onto the next page.
  await upload(name(63))
  const middle=await page({...filter,before:start.next})
  validPage(middle)
  assert(middle.next)
  const last=await page({...filter,before:middle.next})
  validPage(last)
  assert.equal(last.next,null)
  assert.deepEqual(ids([...start.items,...middle.items,...last.items]),ids(initial.items))
  const current=await page({...filter,limit:100})
  assert.equal(current.items.length,66)
  assert(current.items.every(e=>e.repo===repo&&e.action==='UPLOAD'))
  assert.equal(current.items[0].path,name(63))
  const first=(await page({...filter,limit:1})).items[0]
  assert.equal(first.actor,actor)
  assert.equal(first.path,name(63))
  const exact=await page({repo,path:first.path,actor:'nderung',action:'UPLOAD',q:start.actions.UPLOAD})
  assert.deepEqual(exact.items,[first])
  assert.equal(exact.next,null)
  assert.equal((await page({repo,path:first.path.slice(0,-1)})).items.length,0)
  assert.equal((await page({repo,path:first.path.toUpperCase()})).items.length,0)
  assert.equal((await page({repo:repo.slice(0,-1)})).items.length,0)
  assert.deepEqual((await page({repo,q:'test+063.jar'})).items,[first])
  assert.deepEqual((await page({repo,q:start.actions.UPLOAD,limit:100})).items,current.items)
  assert.equal((await page({repo,q:'%_'})).items.length,0)
  assert.deepEqual((await page({...filter,actor:'=QA%'})).items,[])
  assert.deepEqual((await page({...filter,actor:'=QA_'})).items,[])
  assert.deepEqual((await page({...filter,actor:' NDERUNG ',limit:100})).items,current.items.filter(e=>e.actor===actor))
  assert.equal((await page({...filter,actor:run,limit:100})).items.length,65)
  for(const key of ['CREATE_REPO','CREATE_TOKEN','DELETE_REPO','MONITOR_SETTINGS','UPLOAD','PROPERTIES'])
    assert(start.actions[key]&&start.actions[key]!==key)
  const selected={repo,path:first.path}
  assert.deepEqual((await page({...selected,from:first.time})).items,[first])
  assert.deepEqual((await page({...selected,to:first.time})).items,[])
  const earlier=initial.items.at(-1)
  const range=await page({...filter,limit:100,from:earlier.time,to:first.time})
  assert.deepEqual(ids(range.items),ids(initial.items.filter(e=>e.time!==first.time)))
  const historical=await page({repo:deleted})
  assert.deepEqual(historical.items.map(e=>e.action),['DELETE_REPO','CREATE_REPO'])
  assert((await get(api+'overview')).events.length<=60)
  console.log('Cursor mit laufenden Änderungen, exakte Zielpfade, Aktionsnamen, Zeitraum und gelöschtes Repository geprüft.')
}

async function access(){
  const auth=await grantToken(run+'-reader','read',account.username)
  assert.deepEqual((await page({repo},reader)).items,[])
  assert.deepEqual((await get(api+'overview',reader)).events,[])
  await csv({repo},403,reader)
  await csv({repo},403,ci)
  const rule=await post(api+'permissions',{subjectType:'user',subject:account.username,repo,prefix,level:'read'})
  const allowed=await page({limit:100},reader)
  validPage(allowed)
  assert.equal(allowed.items.length,64)
  assert.equal(allowed.next,null)
  assert(allowed.items.every(e=>e.repo===repo&&e.path.startsWith(prefix+'/')&&e.action==='UPLOAD'))
  assert(Object.keys(allowed.actions).every(key=>visibleActions.includes(key)))
  assert.deepEqual((await page({repo,limit:100},auth)).items,allowed.items)
  const overview=await get(api+'overview',reader)
  assert.deepEqual(overview.events.map(e=>e.path),allowed.items.slice(0,60).map(e=>e.path))
  overview.events.forEach(({time,...rest},i)=>{
    const expected=allowed.items[i]
    assert.equal(typeof time,'string')
    assert.equal(Date.parse(time),Date.parse(expected.time))
    assert.deepEqual(rest,{actor:expected.actor,action:expected.action,repo:expected.repo,path:expected.path})
  })
  for(const selection of [{repo:deleted},{action:'CREATE_TOKEN'},{q:sibling},{path:name(1,sibling)},{action:'GRANT'}]){
    const data=await page(selection,reader)
    assert.deepEqual(data.items,[])
    assert.equal(data.next,null)
  }
  const first=await page({repo,limit:1},reader)
  assert(first.next)
  const definition=(await get(api+'overview')).repositories.find(r=>r.key===repo)
  const edit=body=>json('PUT',repositories+'/'+repo,200,{...definition,...body})
  let updated=await edit({excludes:[prefix.replaceAll('/','.')]})
  assert.deepEqual((await page({repo},auth)).items,[])
  updated=await edit({revision:updated.revision,enabled:false})
  assert.deepEqual((await page({repo},reader)).items,[])
  await edit({revision:updated.revision})
  assert.equal((await page({repo,limit:100},auth)).items.length,64)
  await remove(api+'permissions/'+rule.id)
  assert.deepEqual((await page({repo,before:first.next},reader)).items,[])
  assert.deepEqual((await page({repo},auth)).items,[])
  assert.deepEqual((await get(api+'overview',auth)).events,[])
  await csv({repo},403,auth)
  console.log('Rechte, Präfixgrenzen, Abgleich mit Übersicht, Widerruf zwischen Seiten und CSV-Zugriff geprüft.')
}

async function publication(){
  const file={repo,path:name(0)}
  const detail=()=>get(api+'artifacts/detail'+query(file))
  const before=await detail()
  assert.equal(before.actor,actor)
  assert.equal(before.action,'UPLOAD')
  await json('PUT',api+'artifacts/properties',200,{...file,revision:before.propertyRevision,properties:{qa:[run]}})
  assert.deepEqual((await page(file)).items.map(e=>e.action),['PROPERTIES','UPLOAD'])
  const after=await detail()
  assert.equal(after.actor,actor)
  assert.equal(after.action,'UPLOAD')
  console.log('Dateidetails zeigen nach einer Eigenschaftsänderung weiterhin die letzte Veröffentlichung.')
}

function decode({headers,raw}){
  assert.match(headers.get('content-type')||'',/^text\/csv\b/i)
  assert.match(headers.get('content-disposition')||'',/attachment/i)
  assert(raw.subarray(0,3).equals(Buffer.from([239,187,191])),'UTF-8 BOM fehlt')
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw)
  const rows=text.replace(/\r?\n$/,'').split(/\r?\n/)
  assert.equal(rows.shift(),'"ID";"Zeitpunkt (UTC)";"Aktion";"Repository";"Ziel";"Ausgeführt von"')
  return rows.map(line=>{
    const matches=[...line.matchAll(/"((?:[^"]|"")*)"/g)]
    assert.equal(matches.length,6)
    assert.equal(matches.map(m=>m[0]).join(';'),line)
    return matches.map(m=>m[1].replaceAll('""','"'))
  })
}
async function exports(){
  const params={repo,action:'UPLOAD',actor:run}
  const rows=decode(await csv(params))
  const entries=(await page({...params,limit:100})).items
  assert.equal(rows.length,65)
  assert.equal(rows.length,entries.length)
  rows.forEach(([id,time,action,key,path,who],i)=>{
    const expected=entries[i]
    assert.deepEqual([id,action,key,path],[expected.id,expected.action,expected.repo,expected.path])
    assert.equal(Date.parse(time),Date.parse(expected.time))
    assert.equal(who,"'"+actor)
  })
  assert.equal(decode(await csv({...params,to:entries[0].time,path:entries[0].path})).length,0)
  assert.equal(decode(await csv({...params,from:entries[0].time,path:entries[0].path})).length,1)
  assert.equal(decode(await csv({repo:deleted})).length,2)
  for(const value of [actor,'+Hinweis '+run,'-Notiz '+run,'@Auftrag '+run,'  =Notiz '+run,'＋Hinweis '+run]){
    if(value!==actor)await grantToken(value,'read')
    const [row]=decode(await csv({repo,path:value,action:'CREATE_TOKEN'}))
    assert.equal(row[4],"'"+value)
    assert.equal((await page({repo,path:value})).items[0].path,value)
  }
  console.log('CSV-Kopf, UTF-8, Feldtrennung, Anführungszeichen, Sonderzeichen und Formelpräfixe geprüft.')
}

async function invalid(){
  for(const selection of [{q:'a'.repeat(512)},{actor:'a'.repeat(129)},{path:'a'.repeat(1501)},
    {action:'NOT_AN_EVENT'},{from:'gestern'},{to:'2026-02-31'},{extra:'nicht-erlaubt'},
    {repo:'a'.repeat(64)},{repo:'nicht gültig'},{from:'2026-01-02T00:00:00Z',to:'2026-01-02T00:00:00Z'},
    {from:'2026-01-02T00:00:00Z',to:'2026-01-01T00:00:00Z'}]){
    await page(selection,admin,400)
    await csv(selection,400)
  }
  for(const selection of [{limit:0},{limit:101},{limit:'1.5'},{before:'-1'},{before:'unbekannt'},{before:'999999999999999999999'}])
    await page(selection,admin,400)
  for(const selection of [{before:'1'},{limit:1}])await csv(selection,400)
  for(const base of [url,url+'/export.csv'])await get(base+'?q=a&q=b',admin,400)
  for(const selection of [{q:'x'.repeat(511)},{actor:'x'.repeat(128)},{path:'x'.repeat(1500)}])
    assert.deepEqual((await page({repo,...selection})).items,[])
  console.log('Ungültige, doppelte und unbekannte Filter sowie maximale Eingabelängen geprüft.')
}

async function reusedRepository(){
  const key=run+'-reused'
  const old=await local(key)
  const path=name(88)
  await request('PUT','/artifactory/'+key+'/'+path,201,Buffer.from(run+' first installation'))
  const deletion={action:'delete',repo:key,path,scope:'file'}
  const plan=await json('POST',api+'artifacts/preview',200,deletion)
  assert.equal(plan.count,1)
  const result=await json('POST',api+'artifacts/apply',200,{...deletion,revision:plan.revision})
  assert(result.trashId)
  // Only purge the single, uniquely identified QA file in this new test repository.
  const trash={mode:'trash',repo:key,days:0}
  const preview=await json('POST',api+'storage/preview',200,trash)
  assert.equal(preview.count,1)
  assert.equal(preview.files,1)
  assert.equal(preview.items[0].repo,key)
  assert.equal(preview.items[0].path,path)
  const emptied=await json('POST',api+'storage/apply',200,{...trash,revision:preview.revision,confirm:'LÖSCHEN'})
  assert.equal(emptied.failed,0)
  await remove(repositories+'/'+key+query({revision:old.revision}))
  await local(key)
  const rule=await post(api+'permissions',{subjectType:'user',subject:account.username,repo:key,prefix,level:'read'})
  const filter={repo:key,path}
  const previous=await page(filter)
  assert(previous.items.some(e=>e.action==='UPLOAD'))
  assert.equal(previous.items.filter(e=>e.action==='PURGE').length,1)
  assert.deepEqual((await page(filter,reader)).items,[])
  assert(!(await get(api+'overview',reader)).events.some(e=>e.repo===key))
  await request('PUT','/artifactory/'+key+'/'+path,201,Buffer.from(run+' new installation'))
  const active=await page(filter,reader)
  assert.equal(active.items.length,1)
  assert.equal(active.items[0].action,'UPLOAD')
  assert(!ids(previous.items).includes(active.items[0].id))
  assert.equal((await get(api+'overview',reader)).events.filter(e=>e.repo===key).length,1)
  await remove(api+'permissions/'+rule.id)
  console.log('Alter und neuer Bestand bei gleichem Schlüssel in Übersicht und Aktivitäten getrennt.')
}

async function limit(){
  const key=run+'-limit'
  let current=await local(key)
  async function toggle(){
    current=await json('PATCH',repositories+'/'+key,200,{revision:current.revision,enabled:!current.enabled})
  }
  // One CREATE event and 9,999 toggles. No other operations on this unique key.
  for(let i=1;i<=9999;i++){
    await toggle()
    if(i%2000===0)console.log('CSV-Grenztest · '+i+' Statusänderungen')
  }
  const rows=decode(await csv({repo:key}))
  assert.equal(rows.length,10000)
  assert.equal(new Set(rows.map(r=>r[0])).size,10000)
  assert(rows.every(row=>row[3]===key))
  await toggle()
  await csv({repo:key},413)
  assert.equal(decode(await csv({repo:key,action:'ENABLE'})).length,5000)
  await remove(repositories+'/'+key+query({revision:current.revision}))
  console.log('Grenztest 10.000 Zeilen vollständig, 10.001 Zeilen abgelehnt und Teilmenge exportiert.')
}

try{
  await prepare()
  await filters()
  await access()
  await publication()
  await exports()
  await invalid()
  await reusedRepository()
  if(env.DEPOT_QA_ACTIVITY_LIMIT==='1')await limit()
}finally{
  try{
    for(const id of tokens)await remove(api+'tokens/'+id)
  }finally{
    try{
      if(created)await remove(api+'users/'+account.username)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{})
    }
  }
}
console.log('Aktivitäten · '+checks+' geprüfte HTTP-Antworten · '+run)
