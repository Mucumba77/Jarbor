// Node 24, JDK 21. Run only on a disposable loopback instance with its own local database.
// Leaves a unique repository. Revokes temporary tokens, removes the test account and local files.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {isAbsolute,join,resolve} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^https?:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert((await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))).isFile())
const basic=Buffer.from(env.DEPOT_USERNAME+':'+env.DEPOT_PASSWORD).toString('base64')
const secrets=[basic,env.DEPOT_PASSWORD], pending=new Set()
const id=randomUUID().slice(0,8), repo='qa-cli-'+id, name='client-'+id, prefix='org/jarbor/cli'
const path=prefix+'/'+name+'/1.0/'+name+'-1.0.jar'
const bytes=Buffer.concat([Buffer.from(randomUUID()),Buffer.from([0,255,1,13,10])])
const sha256=createHash('sha256').update(bytes).digest('hex')
let checks=0

async function request(method,route,status,body,headers={}){
  const response=await fetch(base+route,{method,headers:{Authorization:'Basic '+basic,'Content-Type':'application/json',...headers},
    body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)})
  const result=Buffer.from(await response.arrayBuffer())
  assert.equal(response.status,status,method+' '+route+' → HTTP '+response.status)
  checks++
  return result
}
async function token(role){
  const reply=await request('POST','/api/v1/tokens',201,{name:repo+'-'+role,role,repo,prefix,days:1})
  const {id,token}=JSON.parse(reply)
  assert(id && token)
  pending.add(id)
  secrets.push(token)
  return {id,token}
}
async function revoke(id){
  await request('DELETE','/api/v1/tokens/'+encodeURIComponent(id),204)
  pending.delete(id)
}

// DEPOT_CLI_HOME exercises an extracted package. Keep the working directory outside the
// installation and use relative names with spaces to detect launchers that change directories.
const windows=process.platform==='win32'
const home=env.DEPOT_CLI_HOME?await realpath(env.DEPOT_CLI_HOME):null
const entry=home?join(home,windows?'Jarbor-CLI.cmd':'jarbor-cli'):resolve(env.DEPOT_CLI_JAR||'target/depot.jar')
assert((await lstat(entry)).isFile())
const inherited=Object.fromEntries(Object.entries(env).filter(([key])=>
  !/^(?:DEPOT_|JARBOR_|SPRING_|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|JAVA_OPTS)/i.test(key)))
const creds={DEPOT_URL:base,DEPOT_USERNAME:env.DEPOT_USERNAME,DEPOT_PASSWORD:env.DEPOT_PASSWORD}
const ops=JSON.parse(await request('GET','/api/v1/operations',200))
assert(ops.ready && !ops.externalDatabase && await realpath(ops.dataPath)===await realpath(env.DEPOT_DATA))
const work=await mkdtemp(join(tmpdir(),'jarbor cli 39-'))
let runs=0

function run(args,code=0,vars=creds){
  const options={env:{...inherited,...vars},cwd:work,encoding:'utf8',timeout:45000,windowsHide:true}
  let command=home?entry:'java', params=home?args:['-jar',entry,'cli',...args]
  if(home && windows){
    // cmd.exe needs a quoted command string for a .cmd file in a path containing spaces.
    // Only fixed test input and generated names are allowed in this command.
    for(const arg of args)assert(/^[a-zA-Z0-9 .,:/@_?=-]+$/.test(arg))
    command=join(env.SystemRoot,'System32','cmd.exe')
    options.env.QA_LAUNCHER=entry
    options.windowsVerbatimArguments=true
    params=['/d','/v:off','/s','/c','""%QA_LAUNCHER%" '+args.map(a=>'"'+a+'"').join(' ')+'"']
  }
  const {status,stdout,stderr,error}=spawnSync(command,params,options)
  if(error)throw error
  for(const secret of secrets)assert(!stdout.includes(secret) && !stderr.includes(secret),'Zugangsdaten in der CLI-Ausgabe')
  assert.equal(status,code,args[0]+' → Exit '+status+' statt '+code+' '+stderr.slice(0,200))
  if(code)assert(stderr.trim(),'Fehlerhinweis auf stderr fehlt')
  runs++
  return stdout
}
const json=(args,vars)=>JSON.parse(run([...args,'--json'],0,vars))
const file=repo+'/'+path, source='Test Quelle.jar', target='Test Kopie.jar'
const sources=file.replace('.jar','-sources.jar')
function info(item,expected=file){
  assert.equal(item.repo,repo)
  assert.equal(item.path,expected.slice(repo.length))
  assert.equal(Number(item.size),bytes.length)
  assert.equal(item.checksums.sha256,sha256)
  assert.equal(item.downloadUri,base+'/artifactory/'+expected)
  assert.equal(item.uri,base+'/artifactory/api/storage/'+expected)
}

async function details(){
  const route='/artifactory/api/search/gavc?g=org.jarbor.cli&a='+name+'&v=1.0&repos='+repo
  const full={'X-Result-Detail':'info'}
  const account={username:'reader-'+id,password:randomUUID(),role:'scoped'}
  const auth='Basic '+Buffer.from(account.username+':'+account.password).toString('base64')
  const get=async(query,extra={})=>JSON.parse(await request('GET',route+query,200,undefined,{Authorization:auth,...extra}))
  const reject=(query,extra)=>request('GET',route+query,400,undefined,extra)
  await reject('&specific=true',full)
  await reject('',{'X-Result-Detail':'unknown'})
  await reject('&specific=other')
  await reject('&specific=true&specific=false')
  await reject('&a='+name)
  await request('POST','/api/v1/users',201,account)
  let grant
  try{
    const hidden=async()=>{
      assert.deepEqual(await get('&specific=true'),{results:[]})
      assert.deepEqual(await get('',full),{results:[]})
    }
    await hidden()
    const rule={subjectType:'user',subject:account.username,repo,level:'read',prefix}
    grant=JSON.parse(await request('POST','/api/v1/permissions',201,{...rule,prefix:prefix+'x'})).id
    assert(grant)
    await hidden()
    await request('DELETE','/api/v1/permissions/'+encodeURIComponent(grant),204)
    grant=null
    grant=JSON.parse(await request('POST','/api/v1/permissions',201,rule)).id
    assert(grant)
    const plain=await get('&specific=false')
    assert.deepEqual(plain,await get(''))
    assert.equal(plain.results.length,2)
    const specific=await get('&specific=true')
    for(const [expected,classifier] of [[file,''],[sources,'sources']]){
      const downloadUrl=base+'/artifactory/'+expected
      assert.deepEqual(specific.results.find(row=>row.downloadUrl===downloadUrl),
        {downloadUrl,version:'1.0',classifier,ext:'jar'})
    }
    assert.equal(specific.results.length,2)
    const expanded=await get('&c=sources',full)
    assert.equal(expanded.results.length,1)
    info(expanded.results[0],sources)
    assert.deepEqual(expanded.results[0],JSON.parse(await request('GET','/artifactory/api/storage/'+sources,200)))
    await request('DELETE','/api/v1/permissions/'+encodeURIComponent(grant),204)
    grant=null
    await hidden()
  }finally{
    try{if(grant)await request('DELETE','/api/v1/permissions/'+encodeURIComponent(grant),204)}
    finally{await request('DELETE','/api/v1/users/'+account.username,204)}
  }
}

try{
  assert.match(run(['--help'],0,{}),/download/)
  assert.equal(run(['--version'],0,{}).trim(),'Jarbor CLI 4.0.0')
  run(['ping'],2,{DEPOT_URL:base})
  run(['ping','--url',base+'?query=1'],2)
  run(['search','--repos',repo],2)
  run(['info',repo+'/../test.jar'],2)
  run(['download',file,target,'--sha256','abc'],2)
  await request('POST','/api/v1/repositories',201,{key:repo,type:'local',policy:'release'})
  const writer=await token('deploy'),reader=await token('read')
  const write={DEPOT_URL:base,DEPOT_TOKEN:writer.token},read={DEPOT_URL:base,DEPOT_TOKEN:reader.token}
  run(['ping'],2,{...creds,...read})
  run(['ping','--token','--user',env.DEPOT_USERNAME],2,{...creds,...read})
  assert.equal(json(['ping','--url',base,'--user',env.DEPOT_USERNAME],{DEPOT_PASSWORD:env.DEPOT_PASSWORD}).status,'OK')
  assert.match(run(['ping','--token'],0,{...creds,...read}),/OK/)
  const repositories=json(['repos'],read)
  assert(repositories.some(r=>r.key===repo && r.type==='LOCAL' && r.packageType==='Maven'))
  await writeFile(join(work,source),bytes)
  run(['upload',source,file],3,read)
  run(['upload',source,file.replace(prefix+'/',prefix+'x/')],3,write)
  run(['info',file],4)
  info(json(['upload',source,file],write))
  assert.deepEqual(await request('GET','/artifactory/'+file,200),bytes)
  info(json(['info',file],read))
  run(['upload',source,sources],0,write)
  const folder=file.slice(0,file.lastIndexOf('/'))
  const listed=json(['info',folder],read)
  assert.equal(listed.repo,repo)
  assert.deepEqual(listed.children.map(c=>[c.uri,c.folder]).sort(),
    [file,sources].map(f=>[f.slice(folder.length),false]).sort())
  await details()
  const search=['search','--group','org.jarbor.cli','--artifact',name,'--version','1.0','--repos',repo]
  const found=json(search,read)
  assert.deepEqual(found.results.map(i=>i.uri).sort(),[file,sources].map(f=>base+'/artifactory/api/storage/'+f).sort())
  assert.deepEqual(json([...search,'--classifier','sources'],read).results,[{uri:base+'/artifactory/api/storage/'+sources}])
  assert.deepEqual(json(['search','--artifact',name.slice(0,-1),'--repos',repo]).results,[])
  run(['download',file,target,'--sha256','0'.repeat(64)],5,read)
  run(['download',file+'.missing',target],4,read)
  assert.deepEqual(await readdir(work),[source])
  assert.equal(json(['download',file,target,'--sha256',sha256],read).sha256,sha256)
  assert.deepEqual(await readFile(join(work,target)),bytes)
  await writeFile(join(work,target),'Unverändert')
  run(['download',file,target],1,read)
  assert.equal(await readFile(join(work,target),'utf8'),'Unverändert')
  assert.deepEqual((await readdir(work)).sort(),[source,target].sort())
  await revoke(reader.id)
  run(['ping'],3,read)
}finally{
  const results=await Promise.allSettled([...pending].map(revoke))
  await rm(work,{recursive:true,force:true})
  assert(results.every(item=>item.status==='fulfilled'),'Testzugänge konnten nicht vollständig widerrufen werden')
}
console.log('Jarbor CLI 4.0.0 · '+runs+' Prozesse, '+checks+' HTTP-Prüfungen, '+(home?'Startskript':'JAR')+' bestanden.')
