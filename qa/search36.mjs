// Node 24, playwright-core, Chrome and axe-core. Only on a disposable loopback installation.
// Test repositories and artifacts remain. Only the temporary reader and its grants are removed.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir, mkdtemp, realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD)
const require=createRequire(import.meta.url), {chromium,request}=require('playwright-core')
const folder=resolve('tmp/search36-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'run-'))
console.log(out)

const api='/api/v1/', files=api+'artifacts', modules=files+'/modules'
const headers={Origin:base,'X-Depot-UI':'1'}
const id=randomUUID().slice(0,8), repo='versand-'+id, stage='staging-'+id, team='public-'+id
const reader={username:'reader-'+id,password:randomUUID(),role:'scoped'}
const group='com.firma.versand', prefix=group.replaceAll('.','/'), name='paket-client'
const folderPath=prefix+'/'+name, sources='paket-client-4.1.0-sources.jar'
const selected={moduleGroup:group,moduleArtifact:name}, grants=[]
const release=folderPath+'/4.1.0/', sourcePath=release+sources
const admin=await request.newContext({baseURL:base})
let created=false, browser, audits=0, incomplete=0

async function call(ctx,path,method='GET',expected=200,data){
  assert(new URL(path,base).origin===base)
  const response=await ctx.fetch(base+path,{method,headers,data,maxRedirects:0,timeout:20000})
  assert.equal(response.status(),expected,method+' '+path+' HTTP '+response.status())
  if(expected===200 || path===api+'permissions' && expected===201) return response.json()
}
const post=(path,data,status=201)=>call(admin,api+path,'POST',status,data)
const store=(key,path,bytes)=>call(admin,'/artifactory/'+key+'/'+path,'PUT',201,Buffer.alloc(bytes, key===repo?65:66))

async function seed(){
  await post('auth/login',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  for(const key of [repo,stage]) await post('repositories',{key,type:'local',policy:'mixed'})
  await post('repositories',{key:team,type:'virtual',policy:'mixed',members:[repo,stage]})
  await post('users',reader)
  created=true
  for(const key of [team,repo,stage]){
    const grant=await post('permissions',{subjectType:'user',subject:reader.username,
      repo:key,level:'read',prefix:key===team?'':prefix})
    assert(grant.id)
    grants.push(grant.id)
  }
  await store(repo,release+name+'-4.1.0.jar',1024)
  await store(repo,sourcePath,2048)
  await store(stage,sourcePath,2048)
  await store(repo,folderPath+'/4.2.0/'+name+'-4.2.0.jar',4096)
  await store(repo,folderPath+'/4.3-SNAPSHOT/'+name+'-4.3-20260101.120000-8.jar',2048)
  await store(repo,release+'hinweise_alt.txt',32)
  await store(repo,release+'hinweiseXalt.txt',32)
  await store(repo,folderPath+'-extra/1.0/'+name+'-extra-1.0.jar',512)
  await store(repo,prefix+'/intern/etikett/1.0/etikett-1.0.jar',512)
  await store(repo,prefix+'x/privat/1.0/privat-1.0.jar',512)
  const {item,propertyRevision}=await call(admin,files+'/detail?'+new URLSearchParams({repo,path:sourcePath}))
  await call(admin,files+'/properties','PUT',200,{repo,path:sourcePath,revision:propertyRevision,properties:{stage:['freigabe']}})
  return item
}

async function checkApi(ctx,sample){
  const search=(endpoint,params={})=>call(ctx,endpoint+'?'+new URLSearchParams({repo:team,...params}))
  const list=params=>search(files,params)
  const groups=params=>search(modules,params)
  const versions=params=>groups({...selected,...params})
  const all=await list()
  assert.equal(all.total,9)
  assert(all.items.every(i=>i.path.startsWith(prefix+'/')))
  assert.equal((await list({folder:prefix+'x'})).total,0)
  assert.equal((await groups({folder:prefix+'x'})).total,0)
  assert.equal((await list({folder:folderPath})).total,7)
  assert.deepEqual(await list({folder:folderPath+'/'}),await list({folder:folderPath}))
  assert.equal((await list({folder:sourcePath})).total,0)
  assert.equal((await list({folder:folderPath.toUpperCase()})).total,0)
  assert.equal((await list({fileName:'VeRSaNd'})).total,0)
  assert.equal((await list({fileName:'HINWEISE_ALT'})).total,1)
  assert.equal((await list({fileName:'.txt'})).total,2)
  assert.equal((await groups({fileName:'.txt'})).total,0)
  assert.equal((await list({kind:'release'})).total,6)
  assert.equal((await list({kind:'snapshot'})).total,1)
  assert.equal((await list({source:'remote'})).total,0)
  assert.deepEqual(await list({source:'local'}),all)
  assert.deepEqual(await list({minBytes:0,maxBytes:'9007199254740991'}),all)
  assert.equal((await list({maxBytes:0})).total,0)
  assert.equal((await list({minBytes:2048,maxBytes:2048})).total,3)
  assert.equal((await list({minBytes:2049})).total,1)
  const day=sample.created.slice(0,10)
  const near=delta=>new Date(Date.parse(day)+delta*86400000).toISOString().slice(0,10)
  const base={source:'local',kind:'release',folder:folderPath,fileName:'-SOURCES.',minBytes:2048,maxBytes:2048}
  const scoped={...base,q:group+':'+name+':4.1.0:sources:jar',groupId:group,artifactId:name,match:'exact',
    property:'stage',value:'freigabe',storedFrom:day,storedTo:day}
  assert.deepEqual((await list(scoped)).items,[sample])
  assert.deepEqual((await list({...base,q:sample.sha256})).items,[sample])
  for(const query of [list,groups,versions]){
    assert.equal((await query({...scoped,storedFrom:near(1),storedTo:near(1)})).total,0)
    assert.equal((await query({...scoped,storedFrom:near(-1),storedTo:near(-1)})).total,0)
    assert.equal((await query({...base,source:'remote'})).total,0)
  }
  const exact=await groups(base)
  assert.equal(exact.total,1)
  assert.deepEqual([exact.items[0].versions,exact.items[0].sources,exact.items[0].files],[1,2,2])
  assert.equal((await groups(scoped)).items[0].files,1)
  const rows=await versions(base)
  assert.equal(rows.total,2)
  for(const row of rows.items)assert.deepEqual([row.files,row.version,row.path],[1,'4.1.0',sourcePath])
  const picked=await versions(scoped)
  assert.equal(picked.total,1)
  assert.deepEqual([picked.items[0].repo,picked.items[0].sha256],[repo,sample.sha256])
  assert.equal((await versions({kind:'snapshot'})).items[0].version,'4.3-SNAPSHOT')
  for(const query of [list,groups,versions]){
    assert.deepEqual(await query({sort:'newest'}),await query({}))
    for(const sort of ['name','oldest','newest']){
      const result=await query({sort})
      const {items,total}=result
      if(sort==='name' && query!==versions){
        const names=items.map(i=>(i.artifactId??i.path.split('/').at(-1)).toLowerCase())
        assert.deepEqual(names,[...names].sort())
      }else{
        const times=items.map(i=>Date.parse(i.created))
        assert.deepEqual(times,[...times].sort((a,b)=>sort==='oldest'?a-b:b-a))
      }
      for(let offset=0;offset<=total+1;offset+=2){
        const part=await query({sort,limit:2,offset})
        assert.equal(part.total,total)
        assert.deepEqual(part.items,items.slice(offset,offset+2))
      }
    }
  }
  for(const endpoint of [files,modules]){
    for(const bad of [...Object.keys({...base,storedFrom:day,storedTo:day,sort:'name'}).map(k=>k+'='),'folder=../test','folder=/org','folder=org//qa','fileName=org/a','fileName=ha*',
       'fileName='+'a'.repeat(513),'folder='+'a'.repeat(1501),'kind=releases','source=virtual','sort=none',
       'storedFrom=2025-02-29','storedTo=2025-2-02','storedFrom=2025-02-03&storedTo=2025-02-02',
       'maxBytes=1.5','minBytes=-1','minBytes=2&maxBytes=1','minBytes=1e2','maxBytes=9007199254740992',
       'sort=name&sort=oldest','folder=org&folder=org','unknown=x'])
      await call(ctx,endpoint+'?'+bad,'GET',400)
  }
  console.log('Erweiterte Suche · Dateiliste, Module und Quellen, UTC-Tage, Größen, Sortierung, Seiten und Rechte OK')
}

async function exercise(width,height,seeded){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<=768,hasTouch:width<=768,serviceWorkers:'block'})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await ctx.newPage()
  page.setDefaultTimeout(15000)
  let simulate=false, errors=0, step='Anmeldung'
  const sent=new Set()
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
    if(simulate && url.pathname===files && url.searchParams.has('folder')){
      simulate=false
      return route.fulfill({status:503,headers:{'X-QA':'simulated'},json:{message:'Simulierter Abruffehler'}})
    }
    const active={folder:folderPath,fileName:'-SoUrCeS.',kind:'release',source:'local',sort:'name',
      minBytes:'2048',maxBytes:'2048',storedFrom:'2000-01-01',storedTo:'2099-12-31'}
    if(Object.entries(active).every(([key,value])=>url.searchParams.get(key)===value)) {
      if(url.pathname===files)sent.add('files')
      if(url.pathname===modules)sent.add(url.searchParams.has('moduleGroup')?'versions':'modules')
    }
    return route.continue()
  })
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const toggle=button('Weitere Filter'), form=page.locator('#advanced-filter')
  const field=name=>form.locator('#advanced-'+name)
  const chips=page.getByRole('group',{name:'Aktive weitere Filter'})
  const rows=page.locator('table.artifacts tbody tr')
  const hits=rows.filter({has:page.getByRole('button',{name:sources,exact:true})})
  const summary=page.locator('button.module-disclosure')
  const entries=page.locator('ol.module-entries > li')
  const search=page.locator('.explorer').getByRole('searchbox')
  const apply=()=>button('Filter anwenden',form).click()
  const checkPrivate=async()=>{
    assert(!await page.evaluate(()=>[location.href,decodeURIComponent(location.hash),JSON.stringify(history.state),
      JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(s=>s && /-SoUrCeS\.|2000-01-01|2099-12-31/.test(s))))
  }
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
      '.explorer,.file-toolbar,.advanced-filter,.advanced-applied,.advanced-range,.advanced-selects,.module-explorer,.module-disclosure,.module-versions,.module-entries li,dialog[open]')]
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

    step='Direktaufruf und Abbrechen'
    await page.goto(base+'/#artifacts?filter=advanced')
    await form.waitFor()
    await field('fileName').fill('Entwurf')
    await field('fileName').press('Escape')
    await form.waitFor({state:'hidden'})
    assert(await focused(toggle))
    assert.equal(await chips.count(),0)

    step='Aktuellen Ordner übernehmen'
    await page.goto(base+'/#artifacts?'+new URLSearchParams({repo:team,path:folderPath}))
    await page.getByRole('navigation',{name:'Ordnerpfad'}).getByRole('button',{name,exact:true}).waitFor()
    await activate(toggle)
    assert(await focused(field('folder')))
    await button('Aktueller Ordner').click()
    assert.equal(await field('folder').inputValue(),folderPath)
    assert.equal(await field('fileName').inputValue(),'')
    await field('fileName').fill('-SoUrCeS.')
    await field('kind').selectOption('release')
    await field('source').selectOption('local')
    await field('sort').selectOption('name')
    await field('storedFrom').fill('2000-01-01')
    await field('storedTo').fill('2099-12-31')
    await field('unit').selectOption('KiB')
    await field('minBytes').fill('2')
    await field('maxBytes').fill('2')
    await audit('filter')

    step='Validierung ohne Abfrage'
    await field('maxBytes').fill('1')
    await apply()
    await form.getByRole('alert').waitFor()
    assert(await focused(field('maxBytes')))
    assert.equal(await field('maxBytes').getAttribute('aria-invalid'),'true')
    assert.equal(await chips.count(),0)
    await field('maxBytes').fill('2')
    if(width===1440){
      for(const [key,bad,good] of [['folder','../test',folderPath],['fileName','*.jar','-SoUrCeS.'],
        ['storedTo','1999-12-31','2099-12-31'],['minBytes','9007199254740991','2']]){
        await field(key).fill(bad)
        await apply()
        await form.getByRole('alert').waitFor()
        assert(await focused(field(key)))
        await field(key).fill(good)
      }
    }

    step='Serverfehler, Wiederholung und Dateitreffer'
    simulate=true
    await apply()
    await form.waitFor({state:'hidden'})
    assert(await focused(toggle))
    await button('Erneut versuchen').waitFor()
    assert(!simulate)
    await button('Erneut versuchen').click()
    await hits.nth(1).waitFor()
    assert.equal(await rows.count(),2)
    assert.deepEqual(await rows.locator('.source-link').allInnerTexts(),[stage,repo])
    assert.equal(await chips.getByRole('button').count(),10)
    await checkPrivate()
    await audit('dateien')
    await toggle.click()
    assert.equal(await field('unit').inputValue(),'KiB')
    assert.equal(await field('minBytes').inputValue(),'2')
    await field('source').selectOption('remote')
    await button('Abbrechen',form).click()
    assert.equal(await rows.count(),2)

    step='Module, Ordner und Zurück'
    await button('Maven-Module').click()
    await summary.waitFor()
    assert.equal(await summary.count(),1)
    assert.match(await summary.textContent(),/1 Version.*2 Quellen.*2 Dateien/)
    await summary.click()
    await entries.nth(1).waitFor()
    assert.equal(await entries.count(),2)
    assert.deepEqual(sent,new Set(['files','modules','versions']))
    await audit('modul')
    await button('Ordner öffnen · '+sources+' · '+repo).click()
    await button(name+'-4.1.0.jar',page.locator('table.artifacts')).waitFor()
    await page.goBack()
    await entries.nth(1).waitFor()
    await checkPrivate()
    await button('Dateien').click()
    await hits.nth(1).waitFor()

    step='Einzelne Bedingung entfernen und leere Trefferliste'
    await button('Releases entfernen',chips).click()
    assert.equal(await chips.getByRole('button').count(),9)
    await toggle.click()
    await field('source').selectOption('remote')
    await apply()
    await button('Filter zurücksetzen').waitFor()
    await button('Filter zurücksetzen').click()
    await chips.waitFor({state:'hidden'})
    await page.getByRole('navigation',{name:'Ordnerpfad'}).getByRole('button',{name,exact:true}).waitFor()
    assert.equal(await search.inputValue(),'')

    if(width===1440){
      step='Kombination mit Maven- und Eigenschaftsfilter'
      await toggle.click()
      await field('kind').selectOption('release')
      await field('sort').selectOption('oldest')
      await apply()
      await hits.nth(1).waitFor()
      await button('Maven-Filter').click()
      const maven=page.getByRole('form',{name:'Maven-Filter'})
      await maven.getByLabel('artifactId',{exact:true}).fill(name)
      await maven.getByLabel('Classifier',{exact:true}).fill('sources')
      await button('Exakt',maven).click()
      await button('Maven-Filter anwenden',maven).click()
      await page.locator('.file-counter',{hasText:'2 Treffer'}).waitFor()
      assert.deepEqual(await rows.locator('.source-link').allInnerTexts(),[repo,stage])
      await button('Eigenschaften').click()
      const prop=page.getByRole('form',{name:'Eigenschaften filtern'})
      await prop.getByLabel('Schlüssel',{exact:true}).fill('stage')
      await prop.getByLabel('Wert (optional)').fill('freigabe')
      await button('Filter anwenden',prop).click()
      await page.locator('.file-counter',{hasText:'1 Treffer'}).waitFor()
      assert.equal(await rows.count(),1)
      assert.equal(await hits.locator('.source-link').innerText(),repo)
      // The old and refreshed pages both have one matching row. Wait for the new
      // query before reading the table so the previous row cannot satisfy waitFor.
      const refreshed=page.waitForResponse(response=>{
        const url=new URL(response.url())
        return url.pathname===files&&!url.searchParams.has('fileName')&&url.searchParams.get('artifactId')===name
      })
      await button('Weitere Filter entfernen',chips).click()
      assert.equal((await refreshed).status(),200)
      await hits.first().waitFor()
      assert.equal(await rows.count(),1)
      assert.equal(await hits.locator('.source-link').innerText(),repo)
      assert.equal(await chips.count(),0)
    }
    if(width===320){
      step='Zugriffsänderung'
      await call(admin,api+'permissions/'+grants.at(-1),'DELETE',204)
      grants.pop()
      await toggle.click()
      await field('fileName').fill('-SoUrCeS.')
      await apply()
      await hits.first().waitFor()
      assert.equal(await rows.count(),1)
      assert.equal(await hits.locator('.source-link').innerText(),repo)
      await checkPrivate()
    }
    assert.equal(errors,0)
    console.log('Erweiterte Suche '+width+'×'+height+' OK')
  }catch(error){
    const line=error.stack?.match(/search36\.mjs:(\d+):/)?.[1]||'?'
    console.log('Letzter Testschritt',width,step,'Zeile',line)
    throw error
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
