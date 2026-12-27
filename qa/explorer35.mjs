// Node 24, playwright-core, Chrome and axe-core. Only on a disposable loopback installation.
// Test repositories and artifacts remain. Only the temporary reader and its grants are removed.
import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import {mkdir, mkdtemp, realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD)
const require=createRequire(import.meta.url), {chromium,request}=require('playwright-core')
const folder=resolve('tmp/explorer-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'run-'))
console.log(out)

const api='/api/v1/', modules=api+'artifacts/modules', headers={Origin:base,'X-Depot-UI':'1'}
const id=randomUUID().slice(0,8), repo='releases-'+id, stage='staging-'+id, team='public-'+id
const reader={username:'reader-'+id,password:randomUUID(),role:'scoped'}
const group='com.firma.billing', prefix=group.replaceAll('.','/'), name='invoice-client'
const long='invoice-processing-integration-adapter-for-distributed-accounting'
const series='payment-api', version='3.2.0', file=name+'-'+version+'.jar'
const selected={moduleGroup:group,moduleArtifact:name}, grants=[]
const admin=await request.newContext({baseURL:base})
let created=false, browser, audits=0, incomplete=0

async function call(ctx,path,method='GET',expected=200,data){
  assert(new URL(path,base).origin===base)
  const response=await ctx.fetch(base+path,{method,headers,data,maxRedirects:0,timeout:20000})
  assert.equal(response.status(),expected,method+' '+path+' HTTP '+response.status())
  if(expected===200 || path===api+'permissions' && expected===201) return response.json()
}
const post=(path,data,status=201)=>call(admin,api+path,'POST',status,data)
async function store(key,artifact,v,suffix='.jar',groupId=group){
  const path=groupId.replaceAll('.','/')+'/'+artifact+'/'+v+'/'+artifact+'-'+v+suffix
  const body=Buffer.from(suffix==='.pom'?
    '<project><modelVersion>4.0.0</modelVersion><groupId>'+groupId+'</groupId><artifactId>'+artifact+
    '</artifactId><version>'+v+'</version></project>':key+'/'+path)
  await call(admin,'/artifactory/'+key+'/'+path,'PUT',201,body)
  return {repo:key,path,sha256:createHash('sha256').update(body).digest('hex')}
}

async function seed(){
  await post('auth/login',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  for(const key of [repo,stage]) await post('repositories',{key,type:'local',policy:'release'})
  await post('repositories',{key:team,type:'virtual',policy:'mixed',members:[repo,stage]})
  await post('users',reader)
  created=true
  for(const key of [team,repo,stage]){
    const grant=await post('permissions',{subjectType:'user',subject:reader.username,
      repo:key,level:'read',prefix:key===team?'':prefix})
    assert(grant.id)
    grants.push(grant.id)
  }
  for(const artifact of ['tax-engine','accounts','bank-connector','credit-notes','ledger','model',
      'payment-terms','reminders','reports','statement-parser','validation'])
    await store(repo,artifact,'1.0.0')
  await store(repo,name,'2.1.0','.jar',group+'.legacy')
  for(let i=0;i<12;i++) await store(repo,series,'1.'+i+'.0')
  await store(repo,long,'1.0.0')
  await store(repo,name,'2.9.0','-tests.jar')
  const pom=await store(repo,name,'3.0.0','.pom')
  await store(repo,name,'3.0.0','-sources.jar')
  await store(repo,name,'3.1.0')
  const alternative=await store(stage,name,version)
  const main=await store(repo,name,version)
  await store(repo,name,version,'.pom')
  const sources=await store(repo,name,version,'-sources.jar')
  const details=await call(admin,api+'artifacts/detail?'+new URLSearchParams({repo,path:sources.path}))
  await call(admin,api+'artifacts/properties','PUT',200,{repo,path:sources.path,
    revision:details.propertyRevision,properties:{stage:['freigabe']}})
  // Neither an unclassified file nor a similarly named but forbidden prefix may affect the counts.
  await call(admin,'/artifactory/'+repo+'/'+prefix+'/'+name+'/'+version+'/notes.txt','PUT',201,Buffer.from('QA'))
  await store(repo,'private-module','1.0.0','.jar',group+'x')
  // Distinct timestamped builds in one SNAPSHOT directory remain one Maven version.
  const snapshots='snapshots-'+id
  await post('repositories',{key:snapshots,type:'local',policy:'snapshot'})
  for(const stamp of ['20260401.121212-1','20260402.121212-2']){
    const path='org/qa/sample/1.0-SNAPSHOT/sample-1.0-'+stamp+'.jar'
    await call(admin,'/artifactory/'+snapshots+'/'+path,'PUT',201,Buffer.from(path))
  }
  const snapshotList=modules+'?repo='+snapshots
  const summary=await call(admin,snapshotList)
  assert.equal(summary.total,1)
  assert.deepEqual([summary.items[0].versions,summary.items[0].files],[1,2])
  const builds=await call(admin,snapshotList+'&moduleGroup=org.qa&moduleArtifact=sample')
  assert.equal(builds.total,1)
  assert.deepEqual([builds.items[0].version,builds.items[0].files],['1.0-SNAPSHOT',2])
  console.log('Zeitgestempelte Snapshots als eine Maven-Version mit zwei Dateien OK')
  return {main,pom,sources,alternative}
}

async function checkApi(ctx,{main,pom,sources,alternative}){
  const list=params=>call(ctx,modules+'?'+new URLSearchParams({repo:team,...params}))
  const versions=params=>list({...selected,...params})
  const all=await list({limit:200})
  assert.equal(all.total,15)
  assert.equal(all.items.length,15)
  assert.equal((await list({repo:''})).total,15)
  assert.equal((await list({repo:stage})).total,1)
  assert.equal((await list({artifactId:name,match:'exact'})).total,2)
  assert.equal((await list({groupId:group+'x',match:'exact'})).total,0)
  assert.equal((await versions({moduleGroup:group+'x',moduleArtifact:'private-module'})).total,0)
  assert.equal((await list({artifactId:'INVOICE-CLIENT',match:'exact'})).total,0)
  assert.equal((await list({artifactId:'INVOICE-CLIENT'})).total,2)
  const [first]=all.items
  assert.deepEqual([first.groupId,first.artifactId,first.versions,first.sources,first.files],[group,name,4,2,8])
  assert(all.items.every((item,i)=>Date.parse(item.created)>0 && (!i||Date.parse(item.created)<=Date.parse(all.items[i-1].created))))
  const rows=await versions({})
  assert.equal(rows.total,5)
  assert.equal(rows.items.length,5)
  assert(rows.items.every((item,i)=>Date.parse(item.created)>0 &&
    (!i||Date.parse(item.created)<=Date.parse(rows.items[i-1].created))))
  const expectRow=(items,expected,files)=>{
    const row=items.find(r=>r.path===expected.path&&r.repo===expected.repo)
    assert(row)
    assert.deepEqual([row.files,row.sha256,row.version],[files,expected.sha256,expected.path.split('/').at(-2)])
  }
  expectRow(rows.items,main,3)
  expectRow(rows.items,alternative,1)
  expectRow(rows.items,pom,2)
  const filters={q:group+':'+name+':'+version,extension:'jar',classifier:'sources',
    property:'stage',value:'freigabe',match:'exact'}
  const filtered=await list(filters)
  assert.equal(filtered.total,1)
  assert.deepEqual([filtered.items[0].versions,filtered.items[0].sources,filtered.items[0].files],[1,1,1])
  expectRow((await versions(filters)).items,sources,1)
  expectRow((await versions({q:alternative.sha256})).items,alternative,1)
  assert.equal((await versions({offset:5})).total,5)
  assert.deepEqual((await versions({offset:10})).items,[])
  for(const [expected,query] of [[all,list],[rows,versions]]){
    const paged=[]
    for(let offset=0;offset<=expected.total;offset+=3){
      const page=await query({offset,limit:3})
      assert.equal(page.total,expected.total)
      assert.deepEqual(page.items,expected.items.slice(offset,offset+3))
      paged.push(...page.items)
    }
    assert.deepEqual(paged,expected.items)
  }
  for(const invalid of ['moduleGroup=x','moduleArtifact=y','unknown=z','repo='+repo+'&repo='+repo,'moduleGroup=abc&moduleArtifact=*',
      'match=invalid','limit=0','limit=201','offset=-1','extension=.jar'])
    await call(ctx,modules+'?'+invalid,'GET',400)
  console.log('Modul-API · Gruppierung, Filter, Quellenauswahl, Rechte, Seiten und Validierung OK')
}

async function exercise(width,height,seeded){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<=768,hasTouch:width<=768,serviceWorkers:'block'})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await ctx.newPage()
  page.setDefaultTimeout(15000)
  let simulate=false, stale=false, errors=0, step='Anmeldung'
  page.on('pageerror',()=>errors++)
  page.on('response',response=>{
    if(response.status()>=400 && response.headers()['x-qa']!=='simulated') errors++
  })
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url())
    const session=req.method()==='POST' && req.headers()['x-depot-ui']==='1'
      && [api+'auth/login',api+'auth/logout'].includes(url.pathname)
    if(url.origin!==base || req.headers().authorization || !session && req.method()!=='GET'
       || url.pathname.startsWith('/artifactory/')){
      errors++
      return route.abort()
    }
    if(simulate && url.pathname===modules && url.searchParams.has('moduleGroup')){
      simulate=false
      return route.fulfill({status:503,headers:{'X-QA':'simulated'},json:{message:'Simulierter Abruffehler'}})
    }
    if(stale && url.pathname===api+'artifacts/detail'){
      const response=await route.fetch({maxRedirects:0})
      assert.equal(response.status(),200)
      const json=await response.json()
      assert.equal(json.item.sha256,seeded.alternative.sha256)
      json.item.sha256=seeded.main.sha256
      stale=false
      return route.fulfill({response,json})
    }
    return route.continue()
  })
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const list=page.locator('.module-explorer'), panel=list.locator('.module-versions:not([hidden])')
  const entries=panel.locator('ol.module-entries > li'), dialog=page.getByRole('dialog')
  const disclosure=artifact=>list.locator('button.module-disclosure').filter({
    has:page.getByText(artifact,{exact:true})
  }).filter({has:page.getByText(group,{exact:true})})
  const invoice=disclosure(name)
  const search=page.locator('.explorer').getByRole('searchbox')
  const focused=el=>el.evaluate(n=>document.activeElement===n)
  const activate=async(el,key='Enter')=>{
    await el.focus()
    assert(await focused(el))
    await page.keyboard.press(key)
  }
  const audit=async label=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '.explorer,.file-toolbar,.module-explorer,.module-disclosure,.module-versions,.module-entries li,dialog[open]')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const report=await page.evaluate(async()=>{
      const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      return {violations:result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),incomplete:result.incomplete.length}
    })
    audits++
    incomplete+=report.incomplete
    if(report.violations.length) console.log(width,label,JSON.stringify(report.violations))
    assert.deepEqual(report.violations,[])
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(reader.username)
    await page.locator('#password').fill(reader.password)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    if(width===1440){
      step='API'
      await checkApi(ctx.request,seeded)
    }

    step='Modulansicht und erneutes Laden'
    await page.goto(base+'/#artifacts?repo='+team)
    await activate(button('Maven-Module'))
    await invoice.waitFor()
    assert.equal(await button('Maven-Module').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('#repository-tree').count(),0)
    assert.equal(await button('Datei hochladen').count(),0)
    assert.equal(await button('Papierkorb').count(),0)
    assert.equal(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('view'),'modules')
    await page.reload()
    await invoice.waitFor()
    assert.equal(await page.getByRole('combobox',{name:'Repository',exact:true}).inputValue(),team)
    assert.match(await invoice.textContent(),/4 Versionen.*2 Quellen.*8 Dateien/)
    assert(!await page.getByText('private-module',{exact:true}).count())

    step='Erneuter Versuch und Aufklappen'
    simulate=true
    await activate(invoice)
    await panel.getByRole('alert').waitFor()
    assert(!simulate)
    await activate(button('Erneut versuchen',panel))
    await entries.nth(4).waitFor()
    assert.equal(await entries.count(),5)
    assert.equal(await invoice.getAttribute('aria-expanded'),'true')
    await audit('module')

    step='Physischer Fundort und Dateidetails'
    const details=button('Details · '+file+' · '+stage,panel)
    await activate(details)
    await dialog.getByText(seeded.alternative.sha256,{exact:true}).waitFor()
    assert.equal(await button('Eigenschaften bearbeiten',dialog).count(),0)
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert(await focused(details))
    if(width===1440){
      step='Zwischen Auswahl und Abruf ausgetauschte Datei'
      stale=true
      await activate(details)
      await dialog.getByRole('alert').filter({hasText:'geändert'}).waitFor()
      assert(!stale)
      assert.equal(await button('Herunterladen',dialog).count(),0)
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      assert(await focused(details))
    }
    step='Direkteinstieg in den Versionsvergleich'
    const compare=button('Versionen vergleichen · '+file+' · '+repo,panel)
    await activate(compare)
    await dialog.locator('.version-basis').getByText(repo+' · '+file,{exact:true}).waitFor()
    await button('Vergleichen · Version 3.1.0',dialog).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert(await focused(compare))
    await page.keyboard.press('Escape')
    await panel.waitFor({state:'hidden'})
    assert(await focused(invoice))

    step='Blättern in Modul und Versionen'
    await activate(disclosure(series),'Space')
    await entries.nth(9).waitFor()
    const firstNames=await entries.locator('.name-btn').allInnerTexts()
    await button('Weitere Versionen',panel).click()
    await entries.nth(9).waitFor({state:'hidden'})
    await entries.nth(1).waitFor()
    const secondNames=await entries.locator('.name-btn').allInnerTexts()
    assert.deepEqual([firstNames.length,secondNames.length,new Set([...firstNames,...secondNames]).size],[10,2,12])
    await button('Ordner öffnen · '+secondNames[0]+' · '+repo,panel).click()
    await button(secondNames[0],page.locator('table.artifacts')).waitFor()
    await page.goBack()
    await entries.nth(1).waitFor()
    assert.deepEqual(await entries.locator('.name-btn').allInnerTexts(),secondNames)
    assert(await focused(disclosure(series)))
    await button('Vorherige Versionen',panel).click()
    await entries.nth(9).waitFor()
    assert.deepEqual(await entries.locator('.name-btn').allInnerTexts(),firstNames)
    await disclosure(series).click()
    await panel.waitFor({state:'hidden'})
    await disclosure(long).click()
    await entries.first().waitFor()
    await audit('lang')
    await page.getByRole('combobox',{name:'Einträge pro Seite'}).selectOption('10')
    await list.locator('.module-disclosure').nth(10).waitFor({state:'hidden'})
    await button('Nächste Seite').click()
    await invoice.waitFor({state:'hidden'})
    await list.locator('.module-disclosure').nth(4).waitFor()
    assert.equal(await list.locator('.module-disclosure').count(),5)
    await button('Vorherige Seite').click()
    await invoice.waitFor()

    step='Suche, Dateimodus und Zurück'
    const q=group+':'+name+':'+version+':sources:jar'
    await search.fill(q)
    await list.locator('.module-disclosure').nth(1).waitFor({state:'hidden'})
    await invoice.click()
    const sourceFile=name+'-'+version+'-sources.jar'
    await button(sourceFile+' · '+repo,panel).waitFor()
    assert.equal(await entries.count(),1)
    assert(!(await page.evaluate(q=>[location.href,decodeURIComponent(location.hash),JSON.stringify(history.state),
      JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(s=>s?.includes(q)),q)))
    await button('Dateien').click()
    await button(sourceFile,page.locator('table.artifacts')).waitFor()
    assert.equal(await search.inputValue(),q)
    await button('Maven-Module').click()
    await invoice.click()
    await button('Ordner öffnen · '+sourceFile+' · '+repo,panel).click()
    await button(file,page.locator('table.artifacts')).waitFor()
    await page.goBack()
    await invoice.waitFor()
    assert.equal(await search.inputValue(),q)
    await button(sourceFile+' · '+repo,panel).waitFor()
    assert.equal(await entries.count(),1)

    step='Leere Trefferliste und Zurücksetzen'
    await search.fill('no-matching-module')
    await button('Filter zurücksetzen').waitFor()
    await audit('leer')
    await button('Filter zurücksetzen').click()
    await invoice.waitFor()
    assert.equal(await search.inputValue(),'')

    if(width===1440){
      step='Maven- und Eigenschaftsfilter'
      await button('Maven-Filter').click()
      const maven=page.getByRole('form',{name:'Maven-Filter'})
      await maven.getByLabel('artifactId',{exact:true}).fill(name)
      await maven.getByLabel('Classifier',{exact:true}).fill('sources')
      await button('Exakt',maven).click()
      await button('Maven-Filter anwenden',maven).click()
      await list.locator('.module-disclosure').nth(1).waitFor({state:'hidden'})
      await invoice.waitFor()
      assert.match(await invoice.textContent(),/2 Versionen.*1 Quelle.*2 Dateien/)
      await button('Eigenschaften').click()
      const prop=page.getByRole('form',{name:'Eigenschaften filtern'})
      await prop.getByLabel('Schlüssel',{exact:true}).fill('stage')
      await prop.getByLabel('Wert (optional)').fill('freigabe')
      await button('Filter anwenden',prop).click()
      await invoice.click()
      await button(sourceFile+' · '+repo,panel).waitFor()
      assert.equal(await entries.count(),1)
      assert.match(await invoice.textContent(),/1 Version.*1 Quelle.*1 Datei/)
      assert(!await page.evaluate(()=>[location.href,JSON.stringify(history.state),JSON.stringify(localStorage),
        JSON.stringify(sessionStorage)].some(s=>s?.includes('freigabe'))))

      step='Repositorywechsel'
      await button('Suche leeren').click()
      await disclosure(series).waitFor()
      await invoice.click()
      await entries.nth(4).waitFor()
      await page.getByRole('combobox',{name:'Repository',exact:true}).selectOption(stage)
      await disclosure(series).waitFor({state:'hidden'})
      await invoice.waitFor()
      assert.equal(await invoice.getAttribute('aria-expanded'),'false')
      assert.match(await invoice.textContent(),/1 Version.*1 Quelle.*1 Datei/)
    }
    if(width===320){
      step='Entzug der zweiten Quelle'
      await call(admin,api+'permissions/'+encodeURIComponent(grants.at(-1)),'DELETE',204)
      grants.pop()
      const after=await call(ctx.request,modules+'?'+new URLSearchParams({repo:team,...selected}))
      assert.equal(after.total,4)
      assert(after.items.every(entry=>entry.repo===repo))
      await page.reload()
      await invoice.waitFor()
      assert.match(await invoice.textContent(),/4 Versionen.*1 Quelle.*7 Dateien/)
      assert(!await page.getByText(stage,{exact:true}).count())
    }
    assert.equal(errors,0)
    console.log('Modul-Explorer '+width+'×'+height+' OK')
  }catch(error){
    const line=error.stack?.match(/explorer35\.mjs:(\d+):/)?.[1]||'?'
    throw new Error(width+' · '+step+' · '+error.name+' · Zeile '+line)
  }finally{await ctx.close()}
}

try{
  const fixtures=await seed()
  browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
    env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})
  for(const [w,h] of [[1440,900],[768,1024],[390,844],[320,680]]) await exercise(w,h,fixtures)
  console.log(audits+' axe-Läufe, 0 Verstöße, '+incomplete+' maschinell unentschiedene Regelprüfungen.')
}finally{
  await browser?.close()
  try{
    for(const grant of grants) await call(admin,api+'permissions/'+encodeURIComponent(grant),'DELETE',204)
    if(created) await call(admin,api+'users/'+reader.username,'DELETE',204)
  }finally{await admin.dispose()}
}
