// Node 24. Writes only to disposable, local QA repositories. No cleanup of other data.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,realpath} from 'node:fs/promises'
import {join,isAbsolute} from 'node:path'

const env=process.env,version='7.146.25',compare=process.argv[2]==='--reference'
assert(process.argv.length===(compare?3:2) && env.DEPOT_QA_FIXTURE==='1')
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' && env.NODE_USE_ENV_PROXY!=='1' &&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(s=>s.includes('--use-env-proxy')))
function origin(url){
  assert(/^https?:\/\/127\.0\.0\.1:\d+$/.test(url) && new URL(url).origin===url,'Lokale Testinstanz erforderlich.')
  return url
}
const base=origin(env.DEPOT_URL),admin={Origin:base,'X-Depot-UI':'1'}
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert((await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))).isFile())
const id=randomUUID(),key='qa-ci-'+id.slice(0,8),repo='qa-jarbor-local'
const ref=compare?origin(env.JFROG_QA_URL):null
const digest=data=>createHash('sha256').update(data).digest('hex')
const bytes=Buffer.concat([Buffer.from(id),Buffer.from([0,255,1,13,10])])
const hash=digest(bytes)
async function request(base,auth,method,path,expected,body,extra={}){
  const res=await fetch(base+path,{method,headers:{...auth,...extra},body,
    redirect:'error',signal:AbortSignal.timeout(20000)})
  assert.equal(res.status,expected,method+' '+path+' → HTTP '+res.status+' (erwartet '+expected+')')
  const data=Buffer.from(await res.arrayBuffer())
  return {status:res.status,headers:res.headers,data,json:()=>JSON.parse(data)}
}
async function control(method,path,status,body){
  return request(base,admin,method,'/api/v1/'+path,status,JSON.stringify(body),{'Content-Type':'application/json'})
}

// Compare only fields claimed by the CI profile. URI origins, times, MIME aliases,
// and extra metadata can vary between installations and are deliberately excluded.
async function profile(server,auth,repository){
  const results=[]
  const prefix='/artifactory/', file=key+'/1/'+key+'-1.jar'
  const source='org/jarbor/ci/'+file,copy='org/jarbor/copy/'+file
  const path=p=>repository+'/'+p
  function location(url,storage=false){
    const u=new URL(url)
    const root=prefix+(storage?'api/storage/':'')+repository+'/'
    assert(u.pathname.startsWith(root))
    return u.pathname.slice(root.length)
  }
  async function check(method,route,status,body,headers){
    const r=await request(server,auth,method,prefix+route,status,body,headers)
    const result={method,status:r.status}
    results.push(result)
    if(method==='HEAD')assert.equal(r.data.length,0)
    return {r,result}
  }
  function info({r,result},expected){
    const obj=r.json()
    assert.equal(obj.repo,repository)
    result.file={path:obj.path.replace(/^\//,''),size:Number(obj.size),hash:obj.checksums.sha256,download:location(obj.downloadUri)}
    assert.deepEqual(result.file,{path:expected,size:bytes.length,hash,download:expected})
  }
  const ping=await check('GET','api/system/ping',200)
  assert.equal(ping.result.text=ping.r.data.toString().trim(),'OK')
  const binary={'Content-Type':'application/octet-stream','X-Checksum-Sha256':hash}
  const byHash={...binary,'X-Checksum-Deploy':'true'}
  await check('HEAD',path(source),404)
  await check('PUT',path(source)+'/checksum',404,undefined,byHash)
  await check('PUT',path(source),409,bytes,{...binary,'X-Checksum-Sha256':digest(id)})
  await check('GET','api/storage/'+path(source),404)
  info(await check('PUT',path(source),201,bytes,binary),source)
  for(const method of ['HEAD','GET']){
    const {r,result}=await check(method,path(source),200)
    result.length=r.headers.get('content-length')
    result.sha256=r.headers.get('x-checksum-sha256')
    assert.equal(result.length,String(bytes.length))
    assert.equal(result.sha256,hash)
    if(method==='GET')assert.deepEqual(r.data,bytes)
  }
  info(await check('GET','api/storage/'+path(source),200),source)
  const checksum=await check('GET',path(source)+'.sha256',200)
  assert.equal(checksum.result.text=checksum.r.data.toString().trim(),hash)
  info(await check('PUT',path(copy)+'/checksum',201,undefined,byHash),copy)
  await check('HEAD',path(copy)+'/checksum',404)
  assert.deepEqual((await check('GET',path(copy),200)).r.data,bytes)
  const search=await check('GET','api/search/checksum?sha256='+hash+'&repos='+repository,200)
  search.result.paths=search.r.json().results.map(o=>{
    return location(o.uri,true)
  }).sort()
  assert.deepEqual(search.result.paths,[copy,source].sort())
  for(const [query,expected] of [
    ['g=org.jarbor.ci&a='+key+'&v=1',[source]],
    ['a='+key,[copy,source].sort()],
    ['g=org.jarbor.ci&a='+key+'&v=1&c=sources',[]]
  ]){
    const gavc=await check('GET','api/search/gavc?'+query+'&repos='+repository,200)
    gavc.result.paths=gavc.r.json().results.map(o=>location(o.uri,true)).sort()
    assert.deepEqual(gavc.result.paths,expected)
  }
  const query='api/search/gavc?g=org.jarbor.ci&a='+key+'&v=1&repos='+repository
  const compact=await check('GET',query+'&specific=true',200)
  compact.result.files=compact.r.json().results.map(o=>({path:location(o.downloadUrl),ext:o.ext,version:o.version,classifier:o.classifier??''}))
  assert.deepEqual(compact.result.files,[{path:source,ext:'jar',version:'1',classifier:''}])
  const full=await check('GET',query,200,undefined,{'X-Result-Detail':'info'})
  const rows=full.r.json().results
  assert.equal(rows.length,1)
  info({r:{json:()=>rows[0]},result:full.result},source)
  return results
}

let token
try{
  const login=await control('POST','auth/login',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD})
  admin.Cookie=login.headers.getSetCookie().find(s=>s.startsWith('DEPOT_SESSION_'))?.split(';')[0]
  assert(admin.Cookie)
  const ops=(await control('GET','operations',200)).json()
  assert(ops.ready&&!ops.externalDatabase&&await realpath(ops.dataPath)===await realpath(env.DEPOT_DATA))
  await control('POST','repositories',201,{key,type:'local',policy:'release'})
  token=(await control('POST','tokens',201,{name:key,role:'deploy',repo:key,days:1})).json()
  const actual=await profile(base,{Authorization:'Bearer '+token.token},key)
  console.log('Jarbor CI-Profil mit '+actual.length+' Pflichtaufrufen bestanden.')
  if(compare){
    assert(ref!==base && env.JFROG_QA_TOKEN && env.JFROG_QA_FIXTURE==='1')
    const auth={Authorization:'Bearer '+env.JFROG_QA_TOKEN}
    const meta=async path=>(await request(ref,auth,'GET','/artifactory/api/'+path,200)).json()
    assert.equal((await meta('system/version')).version,version)
    const target=await meta('repositories/'+repo)
    assert(target.key===repo && target.rclass==='local' && target.packageType.toLowerCase()==='maven')
    assert.deepEqual(await profile(ref,auth,repo),actual)
    console.log('Direkter Vergleich mit Artifactory Self-Managed '+version+' bestanden.')
  }else console.log('Kein Referenzserver angefordert. Nur der Jarbor-Vertrag wurde geprüft.')
}finally{
  try{if(token)await control('DELETE','tokens/'+token.id,204)}
  finally{if(admin.Cookie)await control('POST','auth/logout',204,{})}
}
