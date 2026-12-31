// Node 24, JDK 21. Ausschließlich für lokale, entbehrliche Testinstanzen ohne andere Clients.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {randomUUID,createHash,X509Certificate} from 'node:crypto'
import {constants} from 'node:fs'
import {lstat,mkdtemp,open,realpath,readFile,rmdir,unlink} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
const data=await realpath(env.DEPOT_DATA), marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile() && marker.nlink===1)
const mode=process.argv[2]
assert(['prepare','restart','verify'].includes(mode),'Mit prepare, restart und verify nacheinander testen. Dazwischen den Dienst neu starten.')
const id='qa-settings-'+createHash('sha256').update(data).digest('hex').slice(0,8)
const api='/api/v1/', settings=api+'settings', preview=settings+'/preview', apply=settings+'/apply'
const repo=id+'-local', group=id+'-group', profile=id+'.pem', issuer='https://localhost:18444/oidc'
const file=join(data,'settings.json')
const ui={Origin:base,'X-Depot-UI':'1'}
const secrets=[env.DEPOT_PASSWORD,env.DEPOT_OIDC_SECRET].filter(Boolean)
let checks=0,admin,reader,token

async function request(method,path,status,body,auth=admin){
  assert(path.startsWith(api)||path.startsWith('/artifactory/'+repo+'/'))
  const json=body!==undefined&&(!Buffer.isBuffer(body)||path===preview)
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(30000),redirect:'error',
    headers:{...(json?{'Content-Type':'application/json'}:{}),...auth},
    body:json&&!Buffer.isBuffer(body)?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert([status].flat().includes(response.status),method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  assert(!secrets.some(secret=>bytes.includes(secret)),'Vertrauliche Daten in einer HTTP-Antwort.')
  if(response.status===204)assert.equal(bytes.length,0)
  return {status:response.status,headers:response.headers,json:()=>JSON.parse(bytes.toString())}
}
const get=async(path,auth)=>(await request('GET',path,200,undefined,auth)).json()
const post=async(path,body,status=200,auth)=>(await request('POST',path,status,body,auth)).json()
const audit=async()=> (await get(api+'activities?action=SETTINGS&limit=100')).items

async function login(){
  const login=await request('POST',api+'auth/login',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},ui)
  const cookie=login.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
  assert(cookie)
  secrets.push(cookie.split('=')[1])
  return {...ui,Cookie:cookie}
}
async function connect(){
  const state=await get(api+'auth/status')
  assert(state.local&&!state.setup&&!state.authenticated)
  admin=await login()
  const ops=await get(api+'operations')
  assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
  assert.equal((await get(api+'overview')).role,'admin')
  if(mode!=='prepare')return
  token=await post(api+'tokens',{name:id,role:'read',days:1},201)
  secrets.push(token.token)
  reader={Authorization:'Bearer '+token.token}
  assert.equal((await get(api+'overview',reader)).role,'read')
}

async function testCertificate(){
  const dir=await mkdtemp(join(tmpdir(),'jarbor-settings-')), key=join(dir,'local.p12'), password=randomUUID()
  const keytool=env.JAVA_HOME?join(env.JAVA_HOME,'bin',process.platform==='win32'?'keytool.exe':'keytool'):'keytool'
  const run=args=>promisify(execFile)(keytool,[...args,'-alias','local','-keystore',key,'-storetype','PKCS12',
    '-storepass:env','QA_PFX_PASS'],{env:{...env,QA_PFX_PASS:password},windowsHide:true})
  try{
    await run(['-genkeypair','-keyalg','RSA','-keysize','2048','-validity','3','-dname','CN=localhost',
      '-ext','SAN=dns:localhost','-ext','BC=ca:true','-noprompt'])
    const {stdout}=await run(['-exportcert','-rfc'])
    return new X509Certificate(stdout)
  }finally{
    await unlink(key).catch(e=>{if(e.code!=='ENOENT')throw e})
    await rmdir(dir)
  }
}

async function access(revision){
  const basic={Authorization:'Basic '+Buffer.from(env.DEPOT_USERNAME+':'+env.DEPOT_PASSWORD).toString('base64')}
  const valid={revision,changes:{DEPOT_SCAN_DAYS:'12'}}
  const status=await request('GET',settings,200,undefined,basic)
  assert.equal(status.json().revision,revision)
  assert.match(status.headers.get('cache-control')??'',/no-store/)
  await request('GET',settings,401,undefined,{})
  await request('GET',settings,403,undefined,reader)
  for(const [path,body] of [[preview,valid],[apply,{ticket:randomUUID()}]]){
    await request('POST',path,401,body,{})
    for(const auth of [reader,basic,{...admin,...basic},{Cookie:admin.Cookie},{...admin,Origin:'https://another.invalid'}])
      await request('POST',path,403,body,auth)
  }
  await request('POST',apply,400,{ticket:''})
  await request('POST',preview,400,Buffer.from('{"revision":"initial","changes":{},"changes":{}}'))
  await request('POST',preview,400,{...valid,unexpected:1})
  await request('POST',preview,409,{...valid,revision:randomUUID()})
  await request('POST',preview,409,{revision,restore:randomUUID()})
  const noChange=await post(preview,{revision,changes:{}})
  assert.equal(noChange.ticket,'')
  assert.equal(noChange.pending,false)
  assert.equal(noChange.changes.length,0)
  console.log('Administrationsrechte, Sitzung, Herkunft, gesperrte API-Zugänge und unveränderte Vorschau geprüft.')
}

async function invalid(revision,pem){
  const changes=[
    {DEPOT_BIND:'0.0.0.0'},{DEPOT_PORT:'9999'},{DEPOT_DATA:data},{DEPOT_TLS:'false'},
    {DEPOT_SCAN_DAYS:'0'},{DEPOT_SCAN_DAYS:'366'},{DEPOT_SCAN_DAYS:23},
    {DEPOT_PROXIES:'https://localhost:18445'},{DEPOT_PROXIES:'http://qa:password@localhost:18445'},
    {DEPOT_PRIVATE_GROUPS:'com..example'},{DEPOT_HOSTS:'https://localhost/path'},{DEPOT_WEBHOOK_HOSTS:'*.invalid'},
    {DEPOT_DENIED_LICENSES:'MIT OR Apache-2.0'},{DEPOT_OIDC_SECRET:randomUUID()},
    {DEPOT_OIDC_ISSUER:'http://localhost:18444/oidc'}
  ]
  for(const patch of changes)await request('POST',preview,400,{revision,changes:patch})
  for(const addCertificates of [{'../qa.pem':pem},{[profile]:'not a certificate'},{[profile]:pem+'\n'+pem},
    {[profile]:pem+'\n-----BEGIN PRIVATE KEY-----\nZHVtbXk=\n-----END PRIVATE KEY-----'}])
    await request('POST',preview,400,{revision,changes:{},addCertificates})
  assert.equal((await get(settings)).revision,revision)
  console.log('Umgebungsvorgaben, Richtlinien, Proxy, OIDC, ungültige Dateinamen und PEM-Inhalte geprüft.')
}

const applyTicket=ticket=>post(apply,{ticket})
async function conflict(revision){
  const owned=await post(preview,{revision,changes:{DEPOT_SCAN_DAYS:'20'}})
  const other=await login()
  try{
    await request('POST',apply,409,{ticket:owned.ticket},other)
    const accepted=await applyTicket(owned.ticket)
    assert.equal(accepted.saved.values.DEPOT_SCAN_DAYS,'20')
    revision=accepted.revision
    const first=await post(preview,{revision,changes:{DEPOT_SCAN_DAYS:'21'}})
    const second=await post(preview,{revision,changes:{DEPOT_SCAN_DAYS:'22'}},200,other)
    const responses=await Promise.all([request('POST',apply,[200,409],{ticket:first.ticket}),
      request('POST',apply,[200,409],{ticket:second.ticket},other)])
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
    const winner=responses.findIndex(r=>r.status===200)
    const saved=responses[winner].json()
    assert.equal(saved.saved.values.DEPOT_SCAN_DAYS,winner?'22':'21')
    assert.equal(saved.active.values.DEPOT_SCAN_DAYS,'30')
    assert(saved.pending&&saved.revision!==revision)
    await request('POST',apply,409,{ticket:winner?second.ticket:first.ticket},winner?other:admin)
    await request('POST',preview,409,{revision,changes:{DEPOT_SCAN_DAYS:'23'}})
    assert.equal((await get(settings)).revision,saved.revision)
    console.log('Sitzungsbindung, konkurrierende Übernahme, veraltete Revision und Wiederholung geprüft.')
    return saved
  }finally{await request('POST',api+'auth/logout',204,{},other)}
}

async function fileConflict(current){
  const {revision}=current
  const {ticket}=await post(preview,{revision,changes:{DEPOT_SCAN_DAYS:'23'}})
  assert(ticket)
  const before=await audit()
  assert(before.some(e=>e.path===revision))
  const stat=await lstat(file,{bigint:true})
  assert(stat.isFile()&&stat.nlink===1n)
  const same=s=>s.isFile()&&s.nlink===1n&&s.dev===stat.dev&&s.ino===stat.ino
  const flags=constants.O_RDWR|(constants.O_NOFOLLOW??0)
  // Unter Windows erlaubt ein O_APPEND-Handle kein Kürzen. Beide Handles müssen dieselbe Datei betreffen.
  const restore=await open(file,flags)
  try{
    assert(same(await restore.stat({bigint:true})))
    const append=await open(file,flags|constants.O_APPEND)
    let original
    try{
      assert(same(await append.stat({bigint:true})))
      original=await append.readFile()
      assert.equal(JSON.parse(original.toString()).entries[0].revision,revision)
      await append.appendFile(' ')
    }finally{await append.close()}
    try{
      const error=await post(apply,{ticket},409)
      assert.match(error.message,/Konfiguration geändert/)
    }finally{
      assert(same(await lstat(file,{bigint:true})),'Ausgetauschte settings.json nicht verändern.')
      const expected=Buffer.concat([original,Buffer.from(' ')])
      assert((await restore.readFile()).equals(expected),'Fremde Dateiänderung nicht überschreiben.')
      await restore.truncate(original.length)
      assert((await readFile(file)).equals(original))
    }
  }finally{await restore.close()}
  assert.deepEqual(await audit(),before)
  const after=await get(settings)
  assert.equal(after.revision,revision)
  assert.deepEqual(after.history,current.history)
  console.log('Dateikonflikt nach Audit-Eintrag lässt Revision, Historie und Audit unverändert.')
}

function configured(target,enabled){
  assert.equal(target.hasSecret,enabled)
  assert(!('DEPOT_OIDC_SECRET' in target.values))
  assert.equal(target.values.DEPOT_SCAN_DAYS,enabled?'19':'30')
  assert.equal(target.values.DEPOT_RELEASE_REPOS,enabled?repo:'')
  assert.equal(target.values.DEPOT_WEBHOOK_HOSTS,enabled?'localhost:18444':'')
  assert.equal(target.values.DEPOT_OIDC_ISSUER,enabled?issuer:'')
  const cert=target.certificates.find(c=>c.name===profile)
  if(enabled){
    assert(cert?.managed&&cert.fingerprint&&cert.subject.includes('localhost'))
    assert(Date.parse(cert.expires)>Date.now())
    assert.equal(target.values.DEPOT_OIDC_CERTIFICATE,profile)
    assert.equal(target.values.DEPOT_PROXIES,'http://127.0.0.1:18445')
    assert.equal(target.values.DEPOT_DENIED_LICENSES,'GPL-3.0-only')
    assert.equal(JSON.parse(target.values.DEPOT_OIDC_GROUPS).engineering,group)
  }else assert(!cert)
}

async function live(active){
  const overview=await get(api+'overview')
  assert.equal(overview.releaseProtected.includes(repo),active)
  assert.equal(overview.writable.includes(repo),!active)
  assert.equal(overview.certificates.includes(profile),active)
  assert.equal(overview.proxies.includes('http://127.0.0.1:18445'),active)
  assert.equal((await get(api+'auth/status')).oidc,active)
  const path='/artifactory/'+repo+'/org/qa/'+id+'/'+mode+'/'+id+'-'+mode+'.jar'
  const blob=Buffer.from('QA '+id)
  await request('PUT',path,active?403:201,blob)
  if(active)await request('GET',path,404)
  else await request('GET',path,200)
}

async function prepare(start){
  assert.equal(start.revision,'initial','Frische isolierte Instanz ohne gespeicherte Einstellungen erforderlich.')
  assert(!start.pending&&!start.https)
  for(const name of ['DEPOT_BIND','DEPOT_PORT'])assert(start.locked.includes(name))
  configured(start.active,false)
  configured(start.saved,false)
  await access(start.revision)
  const cert=await testCertificate(),pem=cert.toString()
  await invalid(start.revision,pem)
  await post(api+'repositories',{key:repo,type:'local',policy:'release'},201)
  await post(api+'groups',{name:group,description:id,members:[]},201)
  const current=await conflict(start.revision)
  await fileConflict(current)
  assert(current.repositories.includes(repo)&&current.groups.includes(group))
  for(const key of ['libs-snapshot-local','central-proxy','maven-public',id+'-missing']){
    assert(!current.repositories.includes(key))
    await request('POST',preview,400,{revision:current.revision,changes:{DEPOT_RELEASE_REPOS:key}})
  }
  const changes={
    DEPOT_SCAN_DAYS:'19',DEPOT_RELEASE_REPOS:repo,DEPOT_DENIED_LICENSES:'GPL-3.0-only',
    DEPOT_WEBHOOK_HOSTS:'localhost:18444',
    DEPOT_PRIVATE_HOSTS:'localhost:18444',DEPOT_PROXIES:'http://127.0.0.1:18445',
    DEPOT_OIDC_ISSUER:issuer,DEPOT_OIDC_ORIGIN:base,DEPOT_OIDC_CLIENT_ID:id,
    DEPOT_OIDC_GROUPS:JSON.stringify({engineering:group}),DEPOT_OIDC_CERTIFICATE:profile
  }
  const secret=randomUUID()+randomUUID()
  secrets.push(secret,pem.split('\n')[1])
  const patch={revision:current.revision,changes,secret,addCertificates:{[profile]:pem}}
  await request('POST',preview,400,{...patch,secret:''})
  const unknown=group+'-missing'
  assert(!current.groups.includes(unknown))
  await request('POST',preview,400,{...patch,changes:{...changes,DEPOT_OIDC_GROUPS:JSON.stringify({engineering:unknown})}})
  const plan=await post(preview,patch)
  assert(plan.ticket&&plan.pending&&Array.isArray(plan.warnings))
  assert(plan.changes.some(c=>c.field==='DEPOT_SCAN_DAYS'&&c.after==='19'))
  assert(plan.changes.some(c=>c.field==='DEPOT_OIDC_SECRET'))
  assert.equal((await get(settings)).revision,current.revision)
  const next=await applyTicket(plan.ticket)
  assert(next.pending&&next.revision!==current.revision)
  configured(next.active,false)
  configured(next.saved,true)
  const saved=next.saved.certificates.find(c=>c.name===profile)
  const fingerprint=s=>s.toLowerCase().replaceAll(':','')
  assert.equal(fingerprint(saved.fingerprint),fingerprint(cert.fingerprint256))
  assert.equal(next.history[0].revision,next.revision)
  assert.equal(next.history[0].actor,env.DEPOT_USERNAME)
  assert(next.history[0].fields.includes('DEPOT_SCAN_DAYS'))
  assert(next.history.some(h=>h.revision===current.revision))
  await request('POST',preview,400,{revision:next.revision,changes:{},removeCertificates:[profile]})
  await request('POST',preview,400,{revision:next.revision,changes:{DEPOT_OIDC_ISSUER:issuer+'-new'}})
  await request('POST',preview,400,{revision:next.revision,changes:{DEPOT_OIDC_CLIENT_ID:id+'-new'}})
  const disk=await lstat(file)
  assert(disk.isFile()&&disk.nlink===1)
  assert(!(await readFile(file)).includes(secret),'OIDC-Geheimnis im Klartext gespeichert.')
  const events=api+'activities?limit=100'
  assert((await get(events)).items.some(e=>e.action==='SETTINGS'&&e.actor===env.DEPOT_USERNAME))
  assert(!(await get(events,reader)).items.some(e=>e.action==='SETTINGS'))
  await live(false)
  console.log('Zertifikat, Historie, geschütztes Geheimnis und getrennte aktive/vorgemerkte Werte geprüft.')
}

async function backupWithCertificate(){
  const url=api+'backups'
  const backups=await get(url)
  assert.equal(backups.directory,join(data,'backups'))
  const task=await post(url,{},202)
  for(let i=0;i<120;i++){
    const state=await get(url)
    const job=state.jobs.find(j=>j.id===task.id)
    if(!state.busy&&job&&job.status!=='running'){
      assert.equal(job.status,'success')
      assert.match(job.backupId,/^[a-f0-9-]{36}$/)
      assert.equal(await realpath(backups.directory),join(data,'backups'))
      const jar=env.JAVA_HOME?join(env.JAVA_HOME,'bin',process.platform==='win32'?'jar.exe':'jar'):'jar'
      const {stdout}=await promisify(execFile)(jar,['tf',join(data,'backups',job.backupId+'.zip')],{windowsHide:true})
      const names=stdout.trim().split(/\r?\n/)
      assert(names.includes('certificates/'+profile))
      assert(!names.some(n=>n.endsWith('settings.json')))
      console.log('Sicherung enthält das aktive PEM-Profil. Der lokale Konfigurationsverlauf bleibt separat.')
      return
    }
    await sleep(250)
  }
  assert.fail('Zeitüberschreitung beim Sichern der Testinstanz.')
}

async function pausedWebhook(start){
  const hooks=api+'webhooks', revision=start.revision
  const before=await audit()
  assert(before.some(e=>e.path===revision))
  const rollback={revision,restore:'initial'}
  const removeProfile={revision,changes:{DEPOT_OIDC_ISSUER:'',DEPOT_OIDC_CERTIFICATE:''},removeCertificates:[profile]}
  assert((await post(preview,removeProfile)).ticket)
  const plan=await post(preview,rollback)
  assert(plan.ticket&&plan.pending)
  const secret=randomUUID()
  secrets.push(secret)
  const hook=await post(hooks,{name:id,repo,url:'https://localhost:18444/'+id,certificate:profile,secret},201)
  const path=hooks+'/'+hook.id
  try{
    await request('PUT',path,204,{enabled:false})
    const paused=(await get(hooks)).hooks.find(h=>h.id===hook.id)
    assert.equal(paused.enabled,false)
    assert.deepEqual(paused.deliveries,[])
    await request('POST',preview,400,{revision,changes:{DEPOT_WEBHOOK_HOSTS:''}})
    await request('POST',preview,400,removeProfile)
    await request('POST',preview,400,rollback)
    // Eine zwischenzeitlich entstandene Abhängigkeit muss auch die ältere Vorschau blockieren.
    await request('POST',apply,400,{ticket:plan.ticket})
    await request('POST',apply,409,{ticket:plan.ticket})
    const after=await get(settings)
    assert.equal(after.revision,revision)
    assert.equal(after.pending,false)
    assert.deepEqual(after.history,start.history)
    assert.deepEqual(await audit(),before)
  }finally{await request('DELETE',path,204)}
  console.log('Pausierter Webhook schützt Ziel und Zertifikat auch bei Übernahme einer älteren Vorschau.')
}

async function restart(start){
  assert(!start.pending)
  configured(start.active,true)
  configured(start.saved,true)
  await live(true)
  await backupWithCertificate()
  await pausedWebhook(start)
  const plan=await post(preview,{revision:start.revision,restore:'initial'})
  assert(plan.ticket&&plan.pending)
  assert.equal((await get(settings)).revision,start.revision)
  const rollback=await applyTicket(plan.ticket)
  assert(rollback.pending&&rollback.revision!==start.revision&&rollback.revision!=='initial')
  configured(rollback.active,true)
  configured(rollback.saved,false)
  assert.equal(rollback.history[0].revision,rollback.revision)
  assert(rollback.history.some(h=>h.revision===start.revision))
  await live(true)
  console.log('Erster Neustart aktiviert Freigabeschutz und OIDC. Rücknahme als neue Revision vorgemerkt.')
}

async function verify(start){
  assert(!start.pending)
  configured(start.saved,false)
  configured(start.active,false)
  assert(start.history.length>=3&&start.history[0].revision===start.revision)
  await live(false)
  console.log('Rücknahme nach dem zweiten Neustart wirksam. Historie, Administration und Ablage geprüft.')
}

try{
  await connect()
  await ({prepare,restart,verify})[mode](await get(settings))
}finally{
  try{if(token)await request('DELETE',api+'tokens/'+token.id,204)}
  finally{if(admin)await request('POST',api+'auth/logout',204,{})}
}
console.log(checks+' HTTP-Prüfungen zur Systemkonfiguration bestanden ('+mode+').')
