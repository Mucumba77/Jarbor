// Node 24. Dedicated, disposable loopback installation only. Leaves the corpus for backup tests.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const {DEPOT_QA_FIXTURE,DEPOT_URL,DEPOT_USERNAME:username,DEPOT_PASSWORD:password}=process.env
assert(DEPOT_QA_FIXTURE==='1' && username && password && process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
assert(process.env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,process.env.NODE_OPTIONS||''].some(x=>x.includes('--use-env-proxy')))
const server=new URL(DEPOT_URL)
assert(['http:','https:'].includes(server.protocol) && server.hostname==='127.0.0.1' && server.origin===DEPOT_URL)
const repo='qa-catalog-'+randomUUID().slice(0,8), count=2500
const api='/api/v1/',headers={Origin:server.origin,'X-Depot-UI':'1'}
async function request(path,method='GET',expected=200,body){
  const json=body && !Buffer.isBuffer(body)
  const response=await fetch(server.origin+path,{redirect:'error',signal:AbortSignal.timeout(30000),method,
    headers:json?{...headers,'Content-Type':'application/json'}:headers,body:json?JSON.stringify(body):body})
  assert.equal(response.status,expected,method+' '+path+' HTTP '+response.status)
  if(method==='GET'||path===api+'repositories/preview')return response.json()
  await response.arrayBuffer()
  return response.headers
}
const status=await request(api+'auth/status')
assert(status.local && !status.setup && !status.authenticated)
const login=await request(api+'auth/login','POST',204,{username,password})
headers.Cookie=login.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s)).split(';')[0]
try{
  const health=await request(api+'monitoring')
  assert(health.ready && health.storeReady && health.freeBytes>512*1024*1024)
  await request(api+'repositories','POST',201,{key:repo,type:'local',policy:'release'})
  const prefix='com/firma/qa/'+repo+'/'
  const name=n=>'mod-'+String(n).padStart(4,'0')
  const path=n=>prefix+name(n)+'/1.2/'+name(n)+'-1.2.jar'
  const start=performance.now()
  await Promise.all(Array.from({length:5},async(_,i)=>{
    for(let n=i;n<count;n+=5)await request('/artifactory/'+repo+'/'+path(n),'PUT',201,Buffer.from('test '+n))
  }))
  console.log(repo,count,'PUT in',Math.round(performance.now()-start),'ms')
  for(const [query,total,offset] of [
      ['artifactId=mod-1234&match=exact',1,0],
      ['artifactId=1234',1,0],
      ['artifactId=9999',0,0],
      ['artifactId=mod-&version=1.2&extension=jar',count,count-10]]){
    const times=[]
    for(let i=0;i<31;i++){
      const before=performance.now()
      const page=await request(api+'artifacts?repo='+repo+'&limit=10&offset='+offset+'&'+query)
      times.push(performance.now()-before)
      assert.equal(page.total,total)
      assert.equal(page.items.length,total-offset)
      assert(page.items.every(item=>item.repo===repo && item.path.startsWith(prefix)))
      assert.equal(new Set(page.items.map(row=>row.path)).size,page.items.length)
      if(total===1)assert.equal(page.items[0].path,path(1234))
    }
    const first=times.shift()
    times.sort((a,b)=>a-b)
    console.log(query,'first/median/p95 ms',first.toFixed(2),((times[14]+times[15])/2).toFixed(2),times[28].toFixed(2))
  }
  for(const [query,total,rows] of [
    ['artifactId=mod_1234',0,0],['q=mod_1234',0,0],['q=%25',0,0],
    ['q=MOD-1234',1,1],['q=MOD-1234&offset=1',1,0],
    ['artifactId=mod-&offset='+(count-4),count,4],
    ['artifactId=mod-&offset='+(count+1),count,0]
  ]){
    const page=await request(api+'artifacts?repo='+repo+'&limit=10&'+query)
    assert.equal(page.total,total,query)
    assert.equal(page.items.length,rows,query)
  }
  console.log('Wörtliche Suche sowie unvollständige und leere Folgeseiten OK')
  const modules=api+'artifacts/modules?repo='+repo
  const seen=new Set()
  for(let offset=0;offset<count;offset+=200){
    const page=await request(modules+'&offset='+offset+'&limit=200')
    assert.equal(page.total,count)
    assert.equal(page.items.length,Math.min(200,count-offset))
    for(const m of page.items){
      assert.deepEqual([m.groupId,m.versions,m.sources,m.files],['com.firma.qa.'+repo,1,1,1])
      seen.add(m.artifactId)
    }
  }
  assert.deepEqual(seen,new Set(Array.from({length:count},(_,i)=>name(i))))
  const detail=await request(modules+'&moduleGroup=com.firma.qa.'+repo+'&moduleArtifact='+name(1234))
  assert.equal(detail.total,1)
  assert.equal(detail.items[0].path,path(1234))
  console.log(count,'Module über alle Ergebnisseiten vollständig und ohne Duplikate')
  const narrow=new URLSearchParams({repo,kind:'release',source:'local',folder:prefix,fileName:'MOD-1',
    sort:'name',minBytes:'1',maxBytes:'100',offset:'990',limit:'20'})
  for(const endpoint of ['artifacts','artifacts/modules']){
    const page=await request(api+endpoint+'?'+narrow)
    assert.equal(page.total,1000)
    assert.deepEqual(page.items.map(row=>row.artifactId??row.path.split('/').at(-3)),
      Array.from({length:10},(_,i)=>name(1990+i)))
  }
  console.log('Kombinierte Filter und letzte Namensseite aus 1000 Treffern in beiden Ansichten OK')
  if(process.env.DEPOT_QA_PREVIEW_CATALOG==='1'){
    const groups=Array.from({length:12},(_,i)=>repo+'-group-'+i)
    for(const key of groups)await request(api+'repositories','POST',201,{key,type:'virtual',members:[repo]})
    const current=async()=>(await request(api+'overview')).repositories.find(r=>r.key===repo)
    const saved=await current()
    const draft={key:repo,type:'local',revision:saved.revision,enabled:true,offline:false,
      members:[],includes:[],excludes:['com.firma.qa']}
    const times=[]
    for(let i=0;i<31;i++){
      const body={path:path(i*79),repository:draft}
      const before=performance.now()
      const {items}=await request(api+'repositories/preview','POST',200,body)
      times.push(performance.now()-before)
      assert.equal(items[0].repo,repo)
      assert.deepEqual(items.slice(1).map(item=>item.repo).sort(),groups.toSorted())
      assert(items.every(item=>item.change==='LOST'&&item.before.sources[0]===repo&&item.after.sources.length===0))
    }
    assert.deepEqual(await current(),saved)
    const first=times.shift()
    times.sort((a,b)=>a-b)
    console.log('Preview 12 groups first/median/p95 ms',first.toFixed(2),((times[14]+times[15])/2).toFixed(2),times[28].toFixed(2))
  }
}finally{
  await request(api+'auth/logout','POST',204)
}
