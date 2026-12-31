// Node 24, disposable loopback installation. One new local release repo remains for inspection.
// DEPOT_QA_FIXTURE=1 DEPOT_URL=http://127.0.0.1:8080 DEPOT_DATA=<absolute dir>
// DEPOT_USERNAME, DEPOT_PASSWORD. Optional existing qa/scale.mjs catalog via
// DEPOT_SCALE_REPO and DEPOT_SCALE_COUNT. stdout is one JSON document, UTC wall times in ms.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && new URL(base).origin===base)
assert(env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,env.NODE_OPTIONS||''].some(arg=>arg.includes('--use-env-proxy')))
const workers=Number(env.DEPOT_BENCH_WORKERS??8), rounds=Number(env.DEPOT_BENCH_ROUNDS??1)
assert(Number.isInteger(workers) && workers>=2 && workers<=16 && Number.isInteger(rounds) && rounds>=1 && rounds<=5)
const widths=[...new Set([1,workers,16])]
const repo='qa-bench-'+randomUUID().slice(0,8), scaleRepo=env.DEPOT_SCALE_REPO??null
const scaleCount=scaleRepo?Number(env.DEPOT_SCALE_COUNT??20000):null
assert(scaleRepo===null ? env.DEPOT_SCALE_COUNT===undefined :
    /^scale-[a-f0-9]{8}$/.test(scaleRepo) && Number.isInteger(scaleCount) && scaleCount>=2000 && scaleCount<=250000 && scaleCount%2===0)
const api='/api/v1/', headers={Origin:base,'X-Depot-UI':'1'}
const phases=[], writes=[]
const sha256=data=>createHash('sha256').update(data).digest('hex')
const pathFor=id=>'com/firma/west/'+id+'/1.7/'+id+'-1.7.jar'
function file(id,bytes=randomBytes(65536),key=repo){
    const path=pathFor(id)
    return {repo:key,path,url:'/artifactory/'+key+'/'+path,bytes,hash:sha256(bytes)}
}
const hot=file('sensor_001235'), large=file('large',randomBytes(524288))
const expected=scaleRepo?file('sensor_001235',Buffer.from('Jarbor catalog fixture '+scaleRepo),scaleRepo):hot
const search=api+'artifacts?repo='+expected.repo+'&limit=10&'
const queries={
    exact:search+'groupId=com.firma.west&artifactId=sensor_001235&version=1.7&match=exact',
    fragment:search+'artifactId=or_001235',
    detail:api+'artifacts/detail?'+new URLSearchParams({repo:expected.repo,path:expected.path})
}

async function request(path,method='GET',status=200,body,extra){
    const url=new URL(path,base)
    assert.equal(url.origin,base)
    const response=await fetch(url,{method,body,headers:{...headers,...extra},redirect:'error',signal:AbortSignal.timeout(60000)})
    const bytes=Buffer.from(await response.arrayBuffer())
    assert.equal(response.status,status,method+' '+path+' returned '+response.status)
    return {headers:response.headers,bytes}
}
async function json(path,method='GET',status=200,data){
    const reply=await request(path,method,status,JSON.stringify(data),data?{'Content-Type':'application/json'}:{})
    if(status===204)return reply.headers
    try {return JSON.parse(reply.bytes)} catch {throw new Error('Invalid JSON from '+path)}
}
async function read(item,method='GET'){
    const {headers:h,bytes}=await request(item.url,method)
    assert.equal(h.get('x-depot-source'),item.repo)
    assert.equal(h.get('x-checksum-sha256'),item.hash)
    assert.equal(h.get('etag'),'"'+item.hash+'"')
    assert.equal(Number(h.get('content-length')),item.bytes.length)
    assert(method==='HEAD'?bytes.length===0:bytes.equals(item.bytes),'Wrong body for '+item.path)
}
async function put(item){
    const {bytes}=await request(item.url,'PUT',201,item.bytes,{'X-Checksum-Sha256':item.hash})
    const result=JSON.parse(bytes)
    assert.equal(result.repo,item.repo)
    assert.equal(result.path,'/'+item.path)
    assert.equal(result.checksums.sha256,item.hash)
    assert.equal(Number(result.size),item.bytes.length)
}
async function lookup(kind){
    const result=await json(queries[kind])
    if(kind!=='detail'){
        assert.equal(result.total,1)
        assert.equal(result.items.length,1)
    }
    const item=kind==='detail'?result.item:result.items[0]
    assert.equal(item.repo,expected.repo)
    assert.equal(item.path,expected.path)
    assert.equal(item.sha256,expected.hash)
    assert.equal(item.size,expected.bytes.length)
}
const actions={get64:()=>read(hot),get512:()=>read(large),head:()=>read(hot,'HEAD'),put,
    exact:()=>lookup('exact'),fragment:()=>lookup('fragment'),detail:()=>lookup('detail')}
// Each block has exactly the same composition regardless of which worker finishes first.
const mixed=['get64','put','head','get64','detail','get512','get64','exact','get64','fragment']
const round2=value=>Number(value.toFixed(2))
function distribution(times){
    times.sort((a,b)=>a-b)
    const percentile=q=>round2(times[Math.ceil(times.length*q)-1])
    return {n:times.length,p50Ms:percentile(.5),p95Ms:percentile(.95)}
}
async function parallel(n,width,task){
    let next=0,failure
    await Promise.all(Array.from({length:width},async()=>{
        while(!failure && next<n){
            try {await task(next++)} catch(error){failure??=error}
        }
    }))
    if(failure)throw failure
    assert.equal(next,n)
}
async function phase(round,name,width,n,pattern=[name],targets){
    // Generate all upload bytes and digests before taking timestamps. Never retry a failed operation.
    const tasks=Array.from({length:n},(_,i)=>{
        const kind=pattern[i%pattern.length]
        if(kind!=='put')return {kind}
        const item=file('write-'+String(writes.length).padStart(6,'0'),undefined,
            targets?.[i%targets.length])
        writes.push(item)
        return {kind,item}
    })
    const times=[], byOperation={}
    const startedAtMs=Date.now(), start=performance.now()
    async function perform(i){
        const {kind,item}=tasks[i], before=performance.now()
        await actions[kind](item)
        const duration=performance.now()-before
        times.push(duration)
        ;(byOperation[kind]??=[]).push(duration)
    }
    if(targets){
        // Same scheduling in both arms. One fixed lane per client.
        await parallel(width,width,async lane=>{
            for(let i=lane;i<n;i+=width)await perform(i)
        })
    }else await parallel(n,width,perform)
    const elapsed=performance.now()-start, endedAtMs=Date.now()
    assert.equal(times.length,n)
    if(round)phases.push({round,name,workers:width,startedAtMs,endedAtMs,elapsedMs:round2(elapsed),
        requestsPerSecond:round2(1000*n/elapsed),...distribution(times),
        byOperation:Object.fromEntries(Object.entries(byOperation).map(([key,values])=>[key,distribution(values)]))})
}

const status=await json(api+'auth/status')
assert(status.local && !status.setup && !status.authenticated)
const login=await json(api+'auth/login','POST',204,{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD})
headers.Cookie=login.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))?.split(';')[0]
assert(headers.Cookie,'Missing session cookie')
let result
try {
    const info=await json(api+'operations')
    assert(info.ready && !info.externalDatabase && await realpath(info.dataPath)===await realpath(env.DEPOT_DATA))
    const overview=await json(api+'overview')
    assert.equal(overview.role,'admin')
    if(scaleRepo){
        assert(overview.repositories.some(r=>r.key===scaleRepo && r.type==='local' && r.enabled))
        assert.equal((await json(search+'artifactId=sensor_&extension=jar')).total,scaleCount)
    }
    const created=await json(api+'repositories','POST',201,{key:repo,type:'local',policy:'release'})
    assert(created.key===repo && created.type==='local' && created.enabled)
    await put(hot)
    await put(large)
    // Unmeasured warmup, identical work on both servers.
    await phase(0,'hot',16,128,['get64'])
    await phase(0,'put',workers,16)
    await phase(0,'mixed',workers,80,mixed)
    if(['locks','1'].includes(env.DEPOT_PROFILE)){
        // The profiler snapshots counters outside the timed windows. This mode
        // uses stdin/stdout as a handshake with the isolated Python runner.
        assert.equal(workers,8)
        const lines=createInterface({input:process.stdin})
        const replies=lines[Symbol.asyncIterator]()
        async function boundary(name){
            console.log(name)
            assert.deepEqual(await replies.next(),{value:name,done:false})
        }
        try {
            if(env.DEPOT_PROFILE==='locks'){
                // Fresh targets for each arm; never bypass authorization or quota checks.
                for(const [index,count] of [1,8,8,1].entries()){
                    const targets=[]
                    for(let lane=0;lane<count;lane++){
                        const key=repo+'-'+index+'-'+lane
                        const created=await json(api+'repositories','POST',201,{key,type:'local',policy:'release'})
                        assert.equal(created.key,key)
                        targets.push(key)
                    }
                    await phase(0,'warm',8,128,['put'],targets)
                    await boundary('arm'+index+'-start')
                    await phase(index+1,'repos-'+count,8,1024,['put'],targets)
                    await boundary('arm'+index+'-end')
                }
            }else{
                await phase(0,'hot',16,2048,['get64'])
                await phase(0,'put',8,256)
                await boundary('get-start')
                await phase(1,'hot',16,16384,['get64'])
                await boundary('get-end')
                await boundary('put-start')
                await phase(1,'put',8,2048)
                await boundary('put-end')
            }
        } finally {
            lines.close()
        }
    }else for(let round=1;round<=rounds;round++){
        for(const width of widths)await phase(round,'hot',width,512,['get64'])
        await phase(round,'put',workers,64)
        for(const width of widths)await phase(round,'mixed',width,400,mixed)
        for(const key of Object.keys(queries))await phase(round,key,1,24)
    }
    const all=[hot,large,...writes]
    for(const key of new Set(all.map(item=>item.repo))){
        assert.equal((await json(api+'artifacts?repo='+key+'&limit=1')).total,all.filter(item=>item.repo===key).length)
    }
    await parallel(all.length,workers,i=>read(all[i]))
    assert((await json(api+'operations')).ready)
    result={version:info.version,repo,scaleRepo,scaleCount,verifiedFiles:all.length,phases}
} finally {
    await json(api+'auth/logout','POST',204)
}
console.log(JSON.stringify(result))
