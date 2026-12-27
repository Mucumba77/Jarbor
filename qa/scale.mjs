// Node 24, dedicated disposable installation only. Persists one synthetic catalog for before/after runs.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpath} from 'node:fs/promises'
import {isAbsolute} from 'node:path'
const e=process.env, base=e.DEPOT_URL
assert(e.DEPOT_QA_FIXTURE==='1' && e.DEPOT_USERNAME && e.DEPOT_PASSWORD && isAbsolute(e.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&e.NODE_USE_ENV_PROXY!=='1'&&!process.execArgv.join().includes('--use-env-proxy'))
const repo=e.DEPOT_SCALE_REPO||'scale-'+randomUUID().slice(0,8),n=Number(e.DEPOT_SCALE_COUNT||20000)
assert(/^scale-[0-9a-f]{8}$/.test(repo)&&Number.isInteger(n)&&n>=2000&&n<=250000&&n%2===0)
const api='/api/v1/', reader={username:'reader-'+randomUUID().slice(0,8),password:randomUUID(),role:'scoped'}
async function call(method,url,status,body,cookie=admin){
  const json=body&&!Buffer.isBuffer(body)
  const r=await fetch(base+url,{method,signal:AbortSignal.timeout(60000),redirect:'error',
    headers:{Origin:base,'X-Depot-UI':'1',...(cookie?{Cookie:cookie}:{}),...(json?{'Content-Type':'application/json'}:{})},
    body:json?JSON.stringify(body):body})
  assert.equal(r.status,status,method+' '+url+' returned '+r.status)
  if(status===204){await r.arrayBuffer();return r.headers.getSetCookie().find(s=>s.startsWith('DEPOT_SESSION_'))?.split(';')[0]}
  if(status===201){await r.arrayBuffer();return}
  return r.json()
}
assert(!e.NODE_OPTIONS?.includes('--use-env-proxy'))
const state=await call('GET',api+'auth/status',200,undefined,'')
assert(state.local&&!state.setup&&!state.authenticated)
const login=async ({username,password})=>{
  const cookie=await call('POST',api+'auth/login',204,{username,password},'')
  assert(cookie)
  return cookie
}
const admin=await login({username:e.DEPOT_USERNAME,password:e.DEPOT_PASSWORD})
let created=false,scoped
const moduleName=i=>'sensor_'+String(i).padStart(6,'0')
const path=i=>'com/firma/'+(i%2?'west':'ost')+'/'+moduleName(i)+'/1.7/'+moduleName(i)+'-1.7.jar'
try{
  const info=await call('GET',api+'operations',200)
  assert(info.ready && !info.externalDatabase && await realpath(info.dataPath)===await realpath(e.DEPOT_DATA))
  console.log('DEPOT_SCALE_REPO='+repo,info.version,n)
  if(!e.DEPOT_SCALE_REPO){
    await call('POST',api+'repositories',201,{key:repo,type:'local',policy:'release'})
    const payload=Buffer.from('Jarbor catalog fixture '+repo),start=performance.now()
    // Prime the shared blob for the same search benchmark on 2.6. Test first publication separately.
    await call('PUT','/artifactory/'+repo+'/'+path(0),201,payload)
    const tasks=await Promise.allSettled(Array.from({length:8},async(_,worker)=>{
      for(let i=worker+1;i<n;i+=8){
        await call('PUT','/artifactory/'+repo+'/'+path(i),201,payload)
        if(i%2000===0)console.log(i,'in',Math.round(performance.now()-start),'ms')
      }
    }))
    for(const result of tasks)if(result.status==='rejected')throw result.reason
    console.log(n,'uploads in',Math.round(performance.now()-start),'ms')
  }
  await call('POST',api+'users',201,reader)
  created=true
  await call('POST',api+'permissions',201,{subjectType:'user',subject:reader.username,repo,prefix:'com/firma/west',level:'read'})
  scoped=await login(reader)
  for(const [query,total,cookie] of [
    ['groupId=com.firma.west&artifactId=sensor_001235&version=1.7&match=exact',1,admin],
    ['artifactId=or_001235',1,admin],
    ['artifactId=001235',1,scoped],
    ['artifactId=001234',0,scoped],
    ['groupId=west&artifactId=sensor_&extension=jar',n/2,scoped],
    ['artifactId=sensor_&extension=jar',n,admin]
  ]){
    const times=[]
    for(let i=0;i<24;i++){
      const before=performance.now()
      const page=await call('GET',api+'artifacts?repo='+repo+'&limit=10&'+query,200,undefined,cookie)
      if(i>=4)times.push(performance.now()-before)
      assert.equal(page.total,total)
      assert.equal(page.items.length,Math.min(total,10))
      assert(page.items.every(item=>item.repo===repo && (cookie===admin||item.path.startsWith('com/firma/west/'))))
      if(total===1)assert.equal(page.items[0].path,path(1235))
    }
    times.sort((a,b)=>a-b)
    console.log(query,cookie===admin?'admin':'scoped',total,'median/p95 ms',((times[9]+times[10])/2).toFixed(2),times[18].toFixed(2))
  }
}finally{
  if(scoped)await call('POST',api+'auth/logout',204,undefined,scoped)
  if(created)await call('DELETE',api+'users/'+reader.username,204)
  await call('POST',api+'auth/logout',204)
}
