// Optional real scrape with a trusted local Prometheus installation. No external targets.
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

const {DEPOT_QA_FIXTURE,DEPOT_URL,DEPOT_USERNAME,DEPOT_PASSWORD,PROMETHEUS_HOME}=process.env
assert(DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(DEPOT_URL))
assert(isAbsolute(PROMETHEUS_HOME) && DEPOT_USERNAME && DEPOT_PASSWORD)
const binary=name=>join(PROMETHEUS_HOME,name+(process.platform==='win32'?'.exe':''))
const socket=createServer()
socket.listen(0,'127.0.0.1')
await once(socket,'listening')
const address='127.0.0.1:'+socket.address().port
await new Promise(resolve=>socket.close(resolve))
const cwd=await mkdtemp(join(tmpdir(),'jarbor-scrape-'))
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('DEPOT_')))
try{
  await writeFile(join(cwd,'password'),DEPOT_PASSWORD,{flag:'wx',mode:0o600})
  const config={scrape_configs:[{job_name:'jarbor',scheme:'http',scrape_interval:'2s',scrape_timeout:'2s',
    metrics_path:'/api/v1/monitoring/metrics',basic_auth:{username:DEPOT_USERNAME,password_file:'password'},
    static_configs:[{targets:[new URL(DEPOT_URL).host]}]}]}
  await writeFile(join(cwd,'prometheus.yml'),JSON.stringify(config),{flag:'wx'})
  await promisify(execFile)(binary('promtool'),['check','config','prometheus.yml'],{cwd,env,windowsHide:true})
  const child=spawn(binary('prometheus'),['--web.listen-address='+address,'--config.file=prometheus.yml',
    '--storage.tsdb.path=data','--log.level=error'],{cwd,env,windowsHide:true,stdio:'inherit'})
  const exit=once(child,'exit')
  try{
    const until=Date.now()+45000
    let rows=[]
    while(child.exitCode===null && Date.now()<until){
      await sleep(500)
      const url=new URL('http://'+address+'/api/v1/query')
      url.searchParams.set('query','{job="jarbor"}')
      const result=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(3000)}).catch(()=>null)
      if(!result?.ok)continue
      rows=(await result.json()).data.result
      if(rows.some(r=>r.metric.__name__==='depot_up'))break
    }
    const values=Object.fromEntries(rows.map(r=>[r.metric.__name__,Number(r.value[1])]))
    assert.equal(values.up,1,'Scrape failed')
    assert.equal(values.depot_up,1)
    for(const key of ['depot_alerts_active','depot_http_requests_5m','depot_database_seconds','depot_http_requests_total'])
      assert(Number.isFinite(values[key]),key)
    console.log('Prometheus scrape OK,',rows.filter(r=>r.metric.__name__.startsWith('depot_')).length,'Jarbor metrics')
  }finally{
    if(child.exitCode===null)child.kill('SIGTERM')
    await exit
  }
}finally{
  await rm(cwd,{recursive:true,force:true,maxRetries:4})
}
