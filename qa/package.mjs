// Node 24. Free local PostgreSQL port 55438, plus 55439 for the upgrade and isolated restore.
// DEPOT_QA_FIXTURE=1 node qa/package.mjs <new Jarbor> [<legacy 3.9.0> [<legacy 3.8.0>]]
// For the 4.0.0 patch upgrade set DEPOT_QA_FROM_VERSION=4.0.0 and pass the original 4.0.0 package.
// All inputs are separate trusted unpacked packages. DEPOT_QA_SIGNED=1 additionally
// requires the new native archive and SHA256SUMS.txt under DEPOT_QA_RELEASE or release/.
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { signedFixture, verifiedJar, version as toVersion } from './signed-update.mjs'

assert(process.env.DEPOT_QA_FIXTURE==='1' && [3,4,5].includes(process.argv.length))
assert(process.env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,process.env.NODE_OPTIONS || '']
  .some(v=>v.includes('--use-env-proxy')),'Keinen Proxy für den lokalen Test verwenden.')
const windows=process.platform==='win32'
const fromVersion=process.env.DEPOT_QA_FROM_VERSION??'3.9.0'
assert(['3.9.0','4.0.0'].includes(fromVersion))
assert([undefined,'0','1'].includes(process.env.DEPOT_QA_SIGNED))
const signed=process.env.DEPOT_QA_SIGNED==='1'
assert(windows || (process.platform==='linux' && process.getuid()!==0))
const source=await realpath(process.argv[2])
const previous=process.argv[3]?await realpath(process.argv[3]):null
const unsupported=process.argv[4]?await realpath(process.argv[4]):null
assert(!unsupported||previous)
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    !/^(DEPOT_|SPRING_|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)/i.test(key)))
env.DEPOT_QA_FIXTURE='1'
let policyBeforeUpdate
let maintenanceBeforeUpdate
async function available(port) {
  const socket=createServer()
  socket.listen(port,'127.0.0.1')
  await once(socket,'listening')
  const actual=socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  return actual
}
await available(55438)
if(previous)await available(55439)
let port
do { port=await available(0) } while(port===55438||port===55439)
const base='http://127.0.0.1:'+port
const parent=await realpath(tmpdir())
const work=await mkdtemp(join(parent,'depot-package-'))
// Keep the installed names unchanged on upgrade, including the spaces in both paths.
const program=join(work,previous?'Depot Server':'Jarbor Server'), data=join(work,'Depot Daten')
const credentials={username:'test-admin',password:randomUUID()}
const setup=(root,...args)=>promisify(execFile)(
  windows?join(root,'runtime','bin','java.exe'):join(root,'setup'),
  windows?['-jar',join(root,'depot.jar'),'setup',...args]:args,
  {env,windowsHide:true,timeout:180000})
let prior,retained,firstExpiry,integrity,previousReport,plan,grant,originalModules,consumer,restored,ci
const fixture={username:'reader-update',password:randomUUID(),role:'scoped'}
const repo='libs-release-local',path='org/qa/upgrade/1.0/upgrade-1.0.pom'
const pom='<project><modelVersion>4.0.0</modelVersion><groupId>org.qa</groupId><artifactId>upgrade</artifactId><version>1.0</version></project>'
// The same filename under a sibling prefix must stay hidden even after a restart.
const hiddenPath=path.replace('org/qa/','org/qax/'),hiddenPom=pom.replace('org.qa','org.qax')
const nextPom=pom.replace('1.0</version>','1.10</version>').replace('</project>',
  '<dependencies><dependency><groupId>org.qa</groupId><artifactId>runtime</artifactId><version>3</version></dependency></dependencies></project>')
const sources='Quellen des Testmoduls 1.0'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const input='Laufzeitbibliothek 3',inputPath='org/qa/runtime/3/runtime-3.jar'
const inputRef={repo,path:inputPath,sha256:hash(input)}
const outputRef={repo,path:path.replaceAll('1.0','1.10'),sha256:hash(nextPom)}
const inputPom=pom.replace('upgrade','runtime').replace('1.0</version>','3</version>')
const inputPomRef={repo,path:inputPath.replace('.jar','.pom'),sha256:hash(inputPom)}
// Preserve the optional declaration for both transitive analysis and Maven resolution.
const appPom=pom.replace('upgrade','service').replace('</project>',
  '<dependencies><dependency><groupId>org.qa</groupId><artifactId>upgrade</artifactId><version>1.10</version>'+
  '<scope>test</scope><optional>true</optional></dependency></dependencies></project>')
const appRef={repo,path:'org/qa/service/1.0/service-1.0.pom',sha256:hash(appPom)}
const moduleId='org.qa:upgrade:1.10'
async function verifyUpgradeData(headers,create) {
  const request=async (method,route,status=200,body,auth=headers)=>{
    const model=route.endsWith('/resolution')||route.endsWith('/graph')
    const res=await fetch(base+route,{method,headers:auth,redirect:'error',signal:AbortSignal.timeout(route.endsWith('/impact')?70000:model?45000:15000),
      body:typeof body==='string'?body:JSON.stringify(body)})
    assert.equal(res.status,status,method+' '+route+' returned '+res.status)
    return res
  }
  const api='/api/v1/', file='/artifactory/'+repo+'/'+path
  const hiddenFile='/artifactory/'+repo+'/'+hiddenPath
  const get=async (key,auth)=> (await request('GET',api+key,200,undefined,auth)).json()
  const post=async (key,body,status=201)=>request('POST',api+key,status,body)
  const query=new URLSearchParams({repo,path})
  const detail='artifacts/detail?'+query
  const run=async (key,body={})=>{
    const job=await (await post(key,body,202)).json()
    for(let n=0;n<600;n++){
      const state=await get('backups')
      const current=state.jobs.find(row=>row.id===job.id)
      if(current && !state.busy && current.status!=='running'){
        assert.equal(current.status,'success')
        if(current.action==='restore'){
          assert.match(current.id,/^[a-f0-9-]{36}$/)
          assert.equal(current.backupId,job.backupId)
          const target=join(data,'restores',current.id)
          assert.equal(await realpath(target),target)
          assert.equal(await realpath(current.target),target)
          restored=target
        }
        return current.backupId
      }
      await sleep(150)
    }
    throw new Error('Backup timeout')
  }
  if(create) {
    await request('PUT',file,201,pom,{...headers,'Content-Type':'application/xml'})
    await request('PUT',hiddenFile,201,hiddenPom,{...headers,'Content-Type':'application/xml'})
    await request('PUT',file.replaceAll('1.0','1.10'),201,nextPom,{...headers,'Content-Type':'application/xml'})
    await request('PUT','/artifactory/'+repo+'/'+appRef.path,201,appPom,{...headers,'Content-Type':'application/xml'})
    await request('PUT','/artifactory/'+repo+'/'+inputPomRef.path,201,inputPom,{...headers,'Content-Type':'application/xml'})
    await request('PUT','/artifactory/'+repo+'/'+inputPath,201,input,{...headers,'Content-Type':'application/octet-stream'})
    await request('PUT',file.replace('.pom','-sources.jar'),201,sources,{...headers,'Content-Type':'application/octet-stream'})
    const {item,propertyRevision}=await get(detail)
    await request('PUT',api+'artifacts/properties',200,{repo,path,revision:propertyRevision,properties:{stage:['geprüft']}})
    await post('builds',{name:'upgrade',number:'13',artifacts:[{module:'org.qa:upgrade:1.0',repo,path,sha256:item.sha256}],dependencies:[]})
    consumer=(await (await post('builds',{name:'upgrade',number:'14',artifacts:[{...outputRef,module:moduleId}],
      dependencies:[{...inputRef,module:moduleId}]})).json()).build
    await post('users',fixture)
    grant=await (await post('permissions',{subjectType:'user',subject:fixture.username,repo,prefix:'org/qa',level:'read'})).json()
    assert(grant.id)
    const issued=await (await post('tokens',{name:'upgrade-reader',role:'read',owner:fixture.username,
      repo,prefix:'org/qa',days:1})).json()
    assert(issued.token&&issued.id)
    ci={Authorization:'Basic '+Buffer.from('depot:'+issued.token).toString('base64')}
    for(const text of ['original','next']){
      await request('PUT','/artifactory/libs-snapshot-local/org/qa/test/1-SNAPSHOT/test-1-SNAPSHOT.jar',201,
        text,{...headers,'Content-Type':'application/octet-stream'})
    }
    assert.equal((await get('storage')).orphanCount,1)
    const id=await run('backups')
    await run('backups/'+id+'/verify')
    const started=await (await post('storage/integrity',{},202)).json()
    for(let n=0;n<150;n++){
      previousReport=(await get('storage/integrity')).job
      if(previousReport.status!=='running')break
      await sleep(100)
    }
    assert.equal(previousReport.id,started.id)
    assert.equal(previousReport.status,'completed')
    assert.equal(previousReport.errors,0)
    // Keep an actual cleanup entry in addition to the backup and integrity histories.
    const selection={mode:'orphans',repo:'',days:0}
    const preview=await (await post('storage/preview',selection,200)).json()
    assert.deepEqual([preview.objects,preview.heldCount],[0,1])
    const held=await (await post('storage/apply',{...selection,revision:preview.revision,confirm:'LÖSCHEN'},200)).json()
    assert.deepEqual([held.heldCount,held.objects,held.failed],[1,0,0])
    const before=await get('maintenance')
    const revision=task=>before.plans.find(p=>p.task===task).revision
    const later=hours=>new Intl.DateTimeFormat('en-GB',{timeZone:before.zone,hourCycle:'h23',hour:'2-digit',
      minute:'2-digit'}).format(Date.parse(before.time)+hours*3600000)
    await request('PUT',api+'backups/schedule',204,{revision:revision('backup'),enabled:true,time:later(9)})
    await request('PUT',api+'storage/retention',204,{days:3650,orphanDays:7,confirm:'AKTIVIEREN',
      revision:revision('cleanup'),frequency:'weekly',weekday:3,time:later(11)})
    maintenanceBeforeUpdate=await get('maintenance')
    assert(maintenanceBeforeUpdate.runs.some(run=>run.action==='orphans' && run.status==='success'))
  }else{
    const storage=await get('storage')
    const maintenance=await get('maintenance')
    assert(maintenance.runs.some(run=>run.id===previousReport.id && run.task==='integrity' && run.status==='success'))
    assert(maintenance.runs.some(run=>run.action==='verify' && run.status==='success'))
    const cleanup=maintenance.plans.find(p=>p.task==='cleanup')
    assert.equal(cleanup.frequency,'weekly')
    assert.equal(cleanup.weekday,3)
    assert.equal(cleanup.revision,storage.revision)
    assert.equal(cleanup.next,storage.cleanupNext)
    for(const run of maintenanceBeforeUpdate.runs)assert.deepEqual(maintenance.runs.find(r=>r.id===run.id),run)
    for(const old of maintenanceBeforeUpdate.plans){
      if(!firstExpiry||old.task==='backup')assert.deepEqual(maintenance.plans.find(p=>p.task===old.task),old)
    }
    if(!firstExpiry){
      assert(cleanup.enabled && cleanup.days===3650 && cleanup.next)
    }else assert(!cleanup.enabled && cleanup.days===0 && cleanup.next===null)
    console.log('Wartung mit bisherigen Aufträgen, Revisionen, Sicherungsplan und '+(firstExpiry?'deaktivierter':'übernommener wöchentlicher')+' Bereinigung OK')
    assert.equal(storage.heldCount,1)
    assert.equal(storage.heldBytes,8)
    assert.equal(storage.untrackedCount,0)
    assert.equal(storage.eligibleCount,0)
    const check='storage/integrity'
    const history=(await get(check+'/history')).items
    assert.deepEqual(history.map(entry=>entry.id),firstExpiry?[integrity.id,previousReport.id]:[previousReport.id])
    assert(history.every(entry=>!entry.scheduled))
    assert.deepEqual(await get(check+'/history/'+previousReport.id+'/export.json'),previousReport)
    const schedule=await get(check+'/schedule')
    if(!firstExpiry){
      assert.equal(schedule.enabled,false)
      assert.equal(schedule.next,null)
      const weekday=new Date().getUTCDay()+3
      plan=await (await request('PUT',api+check+'/schedule',200,
        {revision:schedule.revision,enabled:true,time:'03:19',weekday:(weekday-1)%7+1})).json()
      assert(plan.enabled && Date.parse(plan.next)>Date.now())
      assert.deepEqual((await get(check)).job,previousReport)
      assert.deepEqual(await get(check+'/'+previousReport.id+'/export.json'),previousReport)
      await post(check+'/'+previousReport.id+'/repair/preview',{backupId:(await get('backups')).items[0].id,sha256:'0'.repeat(64)},404)
      const started=await (await post(check,{},202)).json()
      for(let n=0;n<150;n++){
        integrity=(await get(check)).job
        if(integrity.status!=='running')break
        await sleep(100)
      }
      assert.equal(integrity.id,started.id)
      assert.equal(integrity.status,'completed')
      assert.equal(integrity.errors,0)
      assert.equal(integrity.checked,integrity.total)
      assert(integrity.total>=2)
      assert.equal(storage.orphanDays,7)
      assert(Date.parse(storage.nextEligibleAt)>Date.now()+6*86400000)
      const backup=(await get('backups')).items.find(b=>b.valid&&b.available)
      await run('backups/'+backup.id+'/restore',{sha256:backup.sha256,confirm:'WIEDERHERSTELLEN'})
      await request('PUT',api+'storage/retention',204,{days:0,orphanDays:14,confirm:'AKTIVIEREN',revision:storage.revision})
      firstExpiry=(await get('storage')).nextEligibleAt
      assert.equal(Date.parse(firstExpiry)-Date.parse(storage.nextEligibleAt),7*86400000)
    }else{
      assert.deepEqual((await get(check)).job,integrity)
      assert.deepEqual(await get(check+'/'+integrity.id+'/export.json'),integrity)
      assert.deepEqual(schedule,plan)
      console.log('Prüfplan, übernommener '+fromVersion+'-Bericht und neuer Verlauf nach Neustart unverändert abrufbar')
      assert.equal(storage.orphanDays,14)
      assert.equal(storage.nextEligibleAt,firstExpiry)
    }
  }
  const state=await get('backups')
  assert(state.items.some(item=>item.valid&&item.available))
  const snapshot=await get(detail)
  assert.deepEqual(snapshot.properties,{stage:['geprüft']})
  assert(snapshot.buildLinks.some(link=>link.name==='upgrade'&&link.number==='13'))
  assert.deepEqual((await get('permissions')).filter(p=>p.subjectType==='user'&&p.subject===fixture.username),[grant])
  assert.equal(await (await request('GET',hiddenFile)).text(),hiddenPom)
  assert.equal(await (await request('GET',file,200,undefined,ci)).text(),pom)
  await request('GET',hiddenFile,404,undefined,ci)
  const login=await request('POST',api+'auth/login',204,{username:fixture.username,password:fixture.password},
    {'Content-Type':'application/json','X-Depot-UI':'1',Origin:base})
  const reader={...headers,Cookie:login.headers.getSetCookie().find(v=>v.startsWith('DEPOT_SESSION_'+port+'=')).split(';')[0]}
  try {
    assert.equal((await get('overview',reader)).role,'scoped')
    const build=await get('builds/'+consumer.id,reader)
    assert.deepEqual(build.build,consumer)
    assert.deepEqual(build.dependencies,[{...inputRef,module:moduleId,size:Buffer.byteLength(input),state:'available'}])
    const library=await request('GET','/artifactory/'+repo+'/'+inputPath,200,undefined,reader)
    assert.equal(library.headers.get('X-Depot-Source'),repo)
    assert.equal(library.headers.get('X-Checksum-Sha256'),inputRef.sha256)
    assert.equal(await library.text(),input)
    await request('GET',hiddenFile,404,undefined,reader)
    await request('GET',api+'artifacts/module-files?'+new URLSearchParams({repo,path:hiddenPath,sha256:hash(hiddenPom)}),
      404,undefined,reader)
    await request('GET',api+'artifacts/pom-source?'+new URLSearchParams({repo,path:hiddenPath,sha256:hash(hiddenPom)}),
      404,undefined,reader)
    const sourceFile=await get('artifacts/detail?'+new URLSearchParams({repo,path:path.replace('.pom','-sources.jar')}),reader)
    assert.deepEqual([sourceFile.pomPath,sourceFile.pomSha256],[path,hash(pom)])
    {
      const report='artifacts/usage?'+new URLSearchParams(inputRef)
      let usage
      for(let n=0;n<100;n++){
        usage=await get(report,reader)
        if(usage.coverage.pending===0)break
        await sleep(200)
      }
      assert.deepEqual(usage.coverage,{total:4,pending:0,failed:0,partial:0})
      const {id,name,number,created,actor}=consumer
      assert.deepEqual(usage.builds,[{id,name,number,created,actor}])
      assert.deepEqual([usage.buildCount,usage.pomCount,usage.poms],[1,1,[]])
      const declarations=await get(report+'&view=poms',reader)
      assert.deepEqual(declarations.poms,[{...outputRef,groupId:'org.qa',artifactId:'upgrade',version:'1.10',scopes:['compile']}])
      assert.deepEqual([declarations.buildCount,declarations.pomCount,declarations.builds],[1,1,[]])
      assert.equal(Object.hasOwn(usage,'transitiveCount'),false)
      const downstream=await get('artifacts/usage?'+new URLSearchParams(outputRef)+'&view=poms',reader)
      assert.equal(downstream.pomCount,0) // The app declares a JAR, not its POM.
      {
        const base={groupId:'org.qa',extension:'jar',classifier:''}
        const chain=await get(report+'&view=transitive',reader)
        assert.deepEqual(chain,{...usage,builds:[],transitiveCount:1,truncated:false,transitive:[{steps:[
          {...appRef,...base,artifactId:'service',version:'1.0',scope:'test',optional:true},
          {...outputRef,...base,artifactId:'upgrade',version:'1.10',scope:'compile',optional:false}
        ]}]})
        console.log('Indirekter Verweis über übernommene POMs mit optionaler Testabhängigkeit OK')
      }
      {
        const route=api+'artifacts/resolution'
        for(const [project,scope,steps] of [[outputRef,'compile',[outputRef]],[appRef,'test',[appRef,outputRef]]]){
          const result=await (await request('POST',route,200,{project,target:inputRef},reader)).json()
          assert.deepEqual([result.status,result.selectedVersion,result.scope],['selected','3',scope])
          assert.deepEqual(result.steps.map(({repo,path,sha256})=>({repo,path,sha256})),steps)
          for(const expected of [...steps,inputPomRef])
            assert(result.sources.some(s=>s.repo===expected.repo&&s.path===expected.path&&s.sha256===expected.sha256))
        }
        await request('POST',route,404,{project:appRef,target:{repo,path:hiddenPath,sha256:hash(hiddenPom)}},reader)
        console.log('Maven-Auflösung mit Bestand aus '+fromVersion+' unter Pfadrecht für compile und test OK')
        if(!create){
          const graph=await (await request('POST',api+'artifacts/graph',200,{project:appRef,scope:'test'},reader)).json()
          assert.deepEqual([graph.status,graph.dependencyCount,graph.conflictCount,graph.managedCount],['complete',2,0,0])
          assert.deepEqual(graph.nodes.map(n=>[n.id,n.parentId,n.state,n.scope,n.pom.repo,n.pom.path,n.pom.sha256]),
            [[1,0,'selected','test',outputRef.repo,outputRef.path,outputRef.sha256],
              [2,1,'selected','test',inputPomRef.repo,inputPomRef.path,inputPomRef.sha256]])
          console.log('Graph aus übernommenen POMs mit Pfadrecht, Test-Scope und Quellprüfsummen OK')
          const impact=await (await request('POST',api+'artifacts/impact',200,
            {target:inputRef,projects:[outputRef,appRef]},reader)).json()
          assert.deepEqual(impact.results.map(r=>[r.status,r.steps.length]),[['selected',1],['selected',2]])
          assert.deepEqual([impact.matchCount,impact.openCount,impact.restricted],[2,0,true])
          assert.deepEqual(impact.builds,usage.builds)
          assert.deepEqual(impact.coverage,usage.coverage)
          console.log('Auswirkungen auf zwei übernommene Projekte und Build-Nachweis unter Pfadrecht OK')
        }
      }
      await request('GET',api+'artifacts/usage?'+new URLSearchParams({repo,path:hiddenPath,sha256:hash(hiddenPom)}),
        404,undefined,reader)
      console.log('Build-Eingabe und POM-Verwendung aus '+fromVersion+' unter Pfadrecht OK')
    }
    await request('PUT',file.replace('.pom','-probe.jar'),403,'Keine Schreibfreigabe',
      {...reader,'Content-Type':'application/octet-stream'})
    const response=await request('GET',file,200,undefined,reader)
    assert.equal(await response.text(),pom)
    const requestId=response.headers.get('X-Request-Id')
    assert(requestId)
    // The response can arrive before the diagnostic insert commits.
    for(let n=0;n<50;n++){
      if((await get('retrievals?requestId='+requestId)).items.length)break
      await sleep(100)
    }
    if(create)prior=await get('retrievals/'+requestId+'/export.json')
    else{
      assert.deepEqual((await get('retrievals?requestId='+prior.requestId)).items,[prior])
      const {repositories,repositoryIds}=await get('overview')
      assert.equal(repositoryIds[repo],prior.steps[0].instanceId)
      const revision=repositories.find(row=>row.key===repo).revision
      const proposed={path,repository:{key:repo,type:'local',revision,enabled:false,offline:false,
        members:[],includes:[],excludes:[]}}
      const preview=await (await post('repositories/preview',proposed,200)).json()
      assert.equal(preview.items[0].change,'LOST')
      assert.equal(preview.items[0].before.sha256,snapshot.item.sha256)
      assert.equal(preview.items[0].after.state,'DISABLED')
      assert(preview.items.some(i=>i.repo==='maven-public'&&i.change==='LOST'))
      assert.equal((await get('overview')).repositories.find(row=>row.key===repo).revision,revision)
      await request('POST',api+'repositories/preview',403,proposed,reader)
      await request('GET',api+'retrievals',403,undefined,reader)
      if(retained){
        assert.deepEqual(await get('retrievals/'+retained.requestId+'/export.json'),retained)
        console.log('Historischer Abruf nach Neustart unverändert abrufbar')
      }
      const entry=await get('retrievals/'+requestId+'/export.json')
      assert.equal(entry.actor,fixture.username)
      assert.equal(entry.source,repo)
      assert.equal(entry.path,path)
      assert.equal(entry.outcome,'LOCAL')
      assert.equal(entry.sha256,snapshot.item.sha256)
      assert(entry.steps[0].access.includes('org/qa/'))
      retained=entry
    }
    await request('GET',api+'users',403,undefined,reader)
    {
      const activity=await get('activities?'+query,reader)
      assert.deepEqual(activity.items.map(row=>row.action),['PROPERTIES','UPLOAD'])
      const descriptor=await get('artifacts/dependencies?'+query,reader)
      assert.equal(descriptor.artifactId,'upgrade')
      assert.equal(descriptor.sha256,snapshot.item.sha256)
      const variants=await get('artifacts/variants?'+query,reader)
      assert.equal(variants.total,1)
      const other=variants.items[0]
      assert.equal(other.version,'1.10')
      const compare=new URLSearchParams({repo,path,sha256:snapshot.item.sha256,otherRepo:other.repo,
        otherPath:other.path,otherSha256:other.sha256})
      const change=await get('artifacts/compare?'+compare,reader)
      assert.equal(change.order,'higher')
      assert.equal(change.sameContent,false)
      assert.deepEqual(change.properties,[{key:'stage',before:['geprüft'],after:[]}])
      assert.equal(change.dependencies.length,1)
      assert.equal(change.dependencies[0].change,'added')
      assert.equal(change.dependencies[0].after.artifactId,'runtime')
      assert.deepEqual(await get('artifacts/compare.json?'+compare,reader),change)
      console.log('Versionsvergleich zweier '+fromVersion+'-POMs mit Pfadrecht und JSON-Export OK')
      const modules=[]
      for(const [pomPath,xml] of [[path,pom],[other.path,nextPom]]){
        const params=new URLSearchParams({repo,path:pomPath,sha256:hash(xml)})
        const expected=[{repo,path:pomPath,sha256:hash(xml),size:Buffer.byteLength(xml),classifier:'',extension:'pom'}]
        if(pomPath===path)expected.unshift({repo,path:path.replace('.pom','-sources.jar'),sha256:hash(sources),
          size:Buffer.byteLength(sources),classifier:'sources',extension:'jar'})
        const result=await get('artifacts/module-files?'+params,reader)
        assert.equal(result.total,expected.length)
        assert.deepEqual(result.items.map(({created,...item})=>{
          assert(Number.isFinite(Date.parse(created)))
          return item
        }),expected)
        assert.deepEqual(await get('artifacts/module-files?'+params+'&scope=all',reader),result)
        const entry=await get('artifacts/detail?'+new URLSearchParams({repo,path:pomPath}),reader)
        assert.deepEqual([entry.pomPath,entry.pomSha256],[pomPath,hash(xml)])
        assert.deepEqual(await get('artifacts/pom-source?'+params,reader),
          {repo,path:pomPath,sha256:hash(xml),size:Buffer.byteLength(xml),encoding:'UTF-8',text:xml})
        modules.push(result)
      }
      if(create)originalModules=modules
      else {
        assert.deepEqual(modules,originalModules)
        const search='artifacts/modules?repo='+repo+'&artifactId=upgrade&match=exact'
        const overview=await get(search,reader)
        assert.equal(overview.total,1)
        const [module]=overview.items
        assert.deepEqual([module.groupId,module.artifactId,module.versions,module.sources,module.files],
          ['org.qa','upgrade',2,1,3])
        const visible=await get(search+'&moduleGroup=org.qa&moduleArtifact=upgrade',reader)
        assert.equal(visible.total,2)
        for(const [xml,ref,files] of [[pom,path,2],[nextPom,other.path,1]]){
          const entry=visible.items.find(item=>item.path===ref)
          assert.deepEqual([entry.repo,entry.files,entry.sha256],[repo,files,hash(xml)])
        }
        console.log('Modul-Explorer nach Update mit Pfadrecht, beiden Versionen und Prüfsummen OK')
        const criteria=new URLSearchParams({repo,folder:'org/qa/upgrade',fileName:'-SOURCES.jar',
          kind:'release',source:'local',minBytes:String(Buffer.byteLength(sources)),
          maxBytes:String(Buffer.byteLength(sources)),sort:'name'})
        const filtered=await get('artifacts/modules?'+criteria,reader)
        assert.equal(filtered.total,1)
        const [hit]=filtered.items
        assert.deepEqual([hit.groupId,hit.artifactId,hit.versions,hit.sources,hit.files],['org.qa','upgrade',1,1,1])
        const found=await get('artifacts?'+criteria,reader)
        assert.equal(found.total,1)
        assert.deepEqual([found.items[0].path,found.items[0].sha256],[path.replace('.pom','-sources.jar'),hash(sources)])
        console.log('Erweiterte Suche nach Update mit exakten Bytegrenzen, Ordner und Dateinamen OK')
        console.log('Beide übernommenen POM-Quelltexte und Pfadrechte auf '+toVersion+' geprüft')
      }
      console.log('Moduldateien einschließlich Erstellzeit, SHA-256, Classifier und Pfadgrenzen OK')
      await request('GET',api+'activities/export.csv',403,undefined,reader)
    }
  } finally {await request('POST',api+'auth/logout',204,{},reader)}
  console.log(create?fromVersion+' mit POM, Eigenschaften, Build, Pfadrecht und geprüfter Sicherung OK':
    toVersion+' mit Integritätsprüfung, Haltefrist, Bestandsdaten, Vorschau, Verlauf, POM-Ansicht und Berechtigungen OK')
}
async function verifyFallback(headers){
  // This is a separate copy of the pre-upgrade backup. A post-upgrade setting (14 days)
  // must be absent and automatic tasks must remain disabled.
  const reader={Authorization:'Basic '+Buffer.from(fixture.username+':'+fixture.password).toString('base64')}
  const get=async (route,auth=headers,status=200)=>{
    const response=await fetch(base+route,{headers:auth,redirect:'error',signal:AbortSignal.timeout(15000)})
    assert.equal(response.status,status,route)
    if(status===200)return route.startsWith('/api/')?response.json():response.text()
    await response.arrayBuffer()
  }
  const storage=await get('/api/v1/storage')
  assert.deepEqual([storage.days,storage.orphanDays],[0,7])
  assert.equal((await get('/api/v1/backups')).enabled,false)
  assert.equal((await get('/api/v1/storage/integrity/schedule')).enabled,false)
  const maintenance=await get('/api/v1/maintenance')
  assert(maintenance.plans.every(p=>!p.enabled && p.next===null))
  assert.deepEqual(maintenance.runs,[])
  assert.deepEqual((await get('/api/v1/permissions')).filter(p=>p.subject===fixture.username),[grant])
  assert.equal((await get('/api/v1/overview',reader)).role,'scoped')
  const details=await get('/api/v1/artifacts/detail?'+new URLSearchParams({repo,path}),reader)
  assert.deepEqual(details.properties,{stage:['geprüft']})
  const build=await get('/api/v1/builds/'+consumer.id,reader)
  assert.deepEqual(build.build,consumer)
  assert.deepEqual(build.dependencies,[{...inputRef,module:moduleId,size:Buffer.byteLength(input),state:'available'}])
  for(const [name,bytes] of [[path,pom],[outputRef.path,nextPom],[appRef.path,appPom],
    [inputPomRef.path,inputPom],[inputPath,input]]){
    assert.equal(await get('/artifactory/'+repo+'/'+name,reader),bytes)
  }
  await get('/artifactory/'+repo+'/'+hiddenPath,reader,404)
  assert.equal(await get('/artifactory/'+repo+'/'+path,ci),pom)
  await get('/artifactory/'+repo+'/'+hiddenPath,ci,404)
  console.log('Jarbor '+fromVersion+' mit separater Rücksicherung, Pfadgrenzen, Eigenschaften, Builds und Dateien OK')
}

async function checkLaunchers(){
  const files=(await readFile(join(program,'files.sha256'),'utf8')).split('\n')
  assert.deepEqual(await readFile(join(program,windows?'Jarbor.cmd':'jarbor')),
    await readFile(join(program,windows?'Depot.cmd':'depot')))
  for(const name of windows?['Depot.cmd','Jarbor.cmd','DepotService.exe','DepotService.ps1']:['depot','jarbor','depot.service','service']){
    const path=join(program,name)
    const info=await stat(path)
    assert(info.isFile())
    if(!windows&&!name.endsWith('.service'))assert.equal(info.mode&0o111,0o111)
    assert(files.includes(hash(await readFile(path))+'  '+name))
  }
}

let safe=true
async function cycle(first,{root=program,database=data,rollback=false,launcher=false}={}) {
  const old=rollback||!!previous&&first
  const brand='Jarbor'
  const currentEnv={...env,DEPOT_DATA:database}
  // The Windows host uses its normal console-test entry point. For the extra CMD smoke
  // test, request the private stdin stop protocol, without registering an OS service.
  if(launcher&&windows)currentEnv.DEPOT_SERVICE='windows-service'
  const command=windows
    ? launcher?join(process.env.SystemRoot,'System32','cmd.exe'):join(root,'DepotService.exe')
    : join(root,launcher?'jarbor':'depot')
  const args=windows?(launcher?['/d','/c','Jarbor.cmd']:['--console-test']):[]
  const child=spawn(command,args,{cwd:root,env:currentEnv,windowsHide:true})
  safe=false
  const exit=once(child,'exit')
  let output=''
  child.stdout.on('data',chunk=>{output=(output+chunk).slice(-4096)})
  child.stderr.resume()
  try {
    const ready=windows&&!launcher?brand+' service host ready':brand+' '+base+'/'
    for(let i=0;i<950 && child.exitCode===null && !output.includes(ready);i++) await sleep(100)
    assert(output.includes(ready),'Start fehlgeschlagen oder Bereitschaftsmeldung fehlt: '+ready)
    const call=(path,options={})=>fetch(base+'/api/v1/'+path,{redirect:'error',signal:AbortSignal.timeout(6000),...options})
    assert.equal((await call('health/ready')).status,200)
    const home=await fetch(base+'/',{redirect:'error',signal:AbortSignal.timeout(6000)})
    assert.equal(home.status,200)
    const html=await home.text()
    assert(html.includes('<title>'+brand),'Falscher Produkttitel')
    assert(html.includes('href="/jarbor-icon.svg"'))
    for(const path of ['/jarbor.svg','/jarbor-icon.svg']){
      const icon=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(6000)})
      assert.equal(icon.status,200)
      assert.match(icon.headers.get('content-type')||'',/^image\/svg\+xml\b/)
      assert.match(await icon.text(),/<title[^>]*>Jarbor<\/title>/)
    }
    assert.equal((await (await call('auth/status')).json()).setup,first)
    const headers={'Content-Type':'application/json','X-Depot-UI':'1',Origin:base}
    const login=await call(first?'auth/setup':'auth/login',{method:'POST',headers,body:JSON.stringify(credentials)})
    assert.equal(login.status,204)
    headers.Cookie=login.headers.getSetCookie().find(s=>s.startsWith('DEPOT_SESSION_'+port+'=')).split(';')[0]
    const info=await (await call('operations',{headers})).json()
    assert.equal(info.version,old?fromVersion:toVersion)
    assert.equal(info.platform,windows?'windows':'linux')
    assert.equal(info.product,brand)
    assert.equal(info.serviceName,windows?'Depot':'depot.service')
    assert(info.ready && !info.externalDatabase && !info.https)
    assert.equal(info.mode,windows?'windows-service':'console')
    assert.equal(await realpath(info.dataPath),database)
    assert.equal(await realpath(info.programPath),root)
    if(!rollback){
      const readPolicy=async()=> (await (await call('monitoring',{headers})).json()).settings
      const policy=await readPolicy()
      if(previous && first){
        const change=await call('monitoring/settings',{method:'PUT',headers,body:JSON.stringify({...policy,heapPercent:94,
          failures:19,cpuPercent:95,databaseMs:1250,requests5m:75000})})
        assert.equal(change.status,204)
        policyBeforeUpdate=await readPolicy()
        assert.equal(policyBeforeUpdate.heapPercent,94)
        assert.equal(policyBeforeUpdate.failures,19)
      }else{
        if(previous)assert.deepEqual(policy,policyBeforeUpdate)
        assert.deepEqual([policy.cpuPercent,policy.databaseMs,policy.requests5m],previous?[95,1250,75000]:[0,0,0])
        const response=await call('monitoring/history?range=7d',{headers})
        assert.equal(response.status,200)
        assert.equal((await response.json()).points.length,168)
        console.log('Monitoring auf '+toVersion+' mit '+(previous?'übernommenen Werten und Revision':'Werkseinstellungen')+' OK')
      }
    }
    if(rollback)await verifyFallback(headers)
    else if(previous)await verifyUpgradeData(headers,first)
    else {
      // Check the fresh install and its restart, independently of any upgrade fixture.
      const read=async key=>{
        const response=await call(key,{headers})
        assert.equal(response.status,200)
        return response.json()
      }
      assert.deepEqual(await read('users'),[{username:credentials.username,role:'admin'}])
      assert.deepEqual(await read('permissions'),[])
      const maintenance=await read('maintenance')
      assert.equal(maintenance.plans.length,3)
      assert(maintenance.plans.every(plan=>!plan.enabled && plan.next===null))
      assert.deepEqual(maintenance.runs,[])
      assert.equal((await read('artifacts?limit=1')).total,0)
    }
    assert.equal((await call('auth/logout',{method:'POST',headers})).status,204)
  } finally {
    if(child.exitCode===null) {
      if(windows) child.stdin.end(launcher?'stop\n':'\n')
      else child.kill('SIGTERM')
    }
    const [code,signal]=await Promise.race([exit,sleep(105000,null,{ref:false}).then(()=>{
      child.unref()
      for(const stream of child.stdio) stream?.destroy()
      throw new Error('Zeitüberschreitung beim Stopp. Dienst und Datenordner prüfen.')
    })])
    assert(windows?code===0:[0,143].includes(code)||signal==='SIGTERM')
    await assert.rejects(stat(join(database,'postgres','postmaster.pid')),{code:'ENOENT'})
    await available(55438)
    safe=true
  }
  console.log(brand+' '+(old?fromVersion+' (Altbestand)':toVersion)+' · '+(launcher?(windows?'Jarbor.cmd':'jarbor'):basename(command))+
    (first?' · Ersteinrichtung und Stopp OK':' · Neustart, Anmeldung und Stopp OK'))
}
// The signed path must yield the same inventory as the separately trusted setup.
async function deploySigned(bundle,update){
  if(update){
    const snapshot=async()=>({
      siblings:(await readdir(work)).sort(),
      marker:hash(await readFile(join(data,'objects','.depot-store'))),
      settings:hash(await readFile(join(data,'server.properties'))),
      backups:(await readdir(join(data,'backups'))).sort(),
      inventory:hash(await readFile(join(program,'files.sha256')))
    })
    const before=await snapshot()
    await assert.rejects(setup(source,'update-signed',bundle.dir,toVersion,bundle.other,program,data),
      err=>err.code===1 && /Signatur|Schl.ssel/.test(err.stderr))
    assert.deepEqual(await snapshot(),before)
    await setup(program,'verify')
    // Recoveries belong to the old service. Even a verified update must leave their evidence intact.
    const pending=join(data,'.settings-qa-interrupted.pending')
    await writeFile(pending,'pending',{flag:'wx'})
    try{
      await assert.rejects(setup(source,'update-signed',...bundle.args,program,data),
        err=>err.code===1 && /Offene Einstellungs.nderung/.test(err.stderr))
      assert.equal(await readFile(pending,'utf8'),'pending')
      assert.deepEqual(await snapshot(),before)
      await setup(program,'verify')
    }finally{
      await rm(pending)
    }
    await setup(source,'update-signed',...bundle.args,program,data)
  }else await setup(source,'install-signed',...bundle.args,program)
  console.log('Jarbor '+toVersion+' · '+(update?'update-signed mit vorheriger Abweisung des falschen Schlüssels':'install-signed')+' OK')
}

// Do not run the old server or touch its source package. Compatibility must be checked
// before opening the data directory, validating a backup, or staging a replacement.
async function rejectUnsupported(bundle,legacyJar,currentJar){
  await setup(unsupported,'verify')
  const jar=await verifiedJar(unsupported)
  assert.notEqual(jar,legacyJar)
  assert.notEqual(jar,currentJar)
  const target=join(work,'Jarbor 3.8.0'), database=join(work,'Daten 3.8.0')
  await setup(unsupported,'install',target)
  await mkdir(database,{mode:0o700})
  const marker=join(database,'marker.txt'), content=randomUUID()
  await writeFile(marker,content,{flag:'wx'})
  const before=(await readdir(work)).sort()
  const command=bundle?['update-signed',...bundle.args]:['update']
  await assert.rejects(setup(source,...command,target,database),
    err=>err.code===1 && /Dieses Update erfordert Jarbor 3\.9\.0/.test(err.stderr))
  assert.deepEqual((await readdir(work)).sort(),before)
  assert.deepEqual(await readdir(database),['marker.txt'])
  assert.equal(await readFile(marker,'utf8'),content)
  assert.deepEqual(await readFile(join(target,'files.sha256')),await readFile(join(unsupported,'files.sha256')))
  await setup(target,'verify')
  console.log('Altbestand 3.8.0 vor Datenprüfung abgelehnt, Installation und Daten unverändert.')
}

async function verifyInstallation(expected){
  assert.deepEqual(await readFile(join(program,'files.sha256')),await readFile(join(expected,'files.sha256')))
  await setup(program,'verify')
}

try {
  await setup(source,'verify')
  const currentJar=await verifiedJar(source)
  const bundle=signed?await signedFixture(work):null
  if(previous){
    await setup(previous,'verify')
    const legacyJar=await verifiedJar(previous)
    // A restart of the same JAR is no upgrade, even if a package has been renamed.
    assert.notEqual(legacyJar,currentJar,'Für das Update das ursprüngliche '+fromVersion+'-Paket verwenden.')
    if(unsupported)await rejectUnsupported(bundle,legacyJar,currentJar)
  }
  if(bundle&&!previous)await deploySigned(bundle,false)
  else await setup(previous||source,'install',program)
  await verifyInstallation(previous||source)
  await checkLaunchers()
  await mkdir(data,{mode:0o700})
  await writeFile(join(data,'server.properties'),'port='+port+'\n')
  await setup(program,'check',data)
  await cycle(true)
  let oldProgram
  if(previous){
    if(bundle)await deploySigned(bundle,true)
    else await setup(source,'update',program,data)
    await verifyInstallation(source)
    const saved=(await readdir(work,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&
      entry.name.startsWith(basename(program)+'.previous-')&&/\.previous-[a-f0-9-]{36}$/.test(entry.name))
    assert.equal(saved.length,1)
    oldProgram=join(work,saved[0].name)
    assert.equal(await realpath(oldProgram),oldProgram)
    await setup(oldProgram,'verify')
    assert.deepEqual(await readFile(join(oldProgram,'files.sha256')),await readFile(join(previous,'files.sha256')))
    await cycle(false)
  }
  if(previous)await checkLaunchers()
  await cycle(false)
  await setup(program,'verify')
  if(previous){
    // Never start old code on a database already used by the upgraded application.
    assert(restored&&dirname(restored)===join(data,'restores')&&await realpath(restored)===restored)
    const marker=folder=>readFile(join(folder,'objects','.depot-store'),'utf8')
    assert(await marker(data)!==await marker(restored),'Die Rücksicherung benötigt einen eigenen Objektspeicher.')
    await writeFile(join(restored,'server.properties'),'port='+port+'\n',{flag:'wx'})
    await setup(oldProgram,'check',restored)
    await cycle(false,{root:oldProgram,database:restored,rollback:true})
    await setup(oldProgram,'verify')
  }else{
    await cycle(false,{launcher:true})
    await setup(program,'verify')
  }
} finally {
  if(safe && dirname(work)===parent && basename(work).startsWith('depot-package-') && await realpath(work)===work)
    await rm(work,{recursive:true,maxRetries:4,retryDelay:500})
  else console.error('Testordner für Diagnose beibehalten',work)
}
