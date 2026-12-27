// Node 24, playwright-core, Chrome and axe-core. Only on a disposable loopback instance.
// --api-only skips browser checks. Repositories remain. The account and grants are removed.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.NODE_USE_ENV_PROXY!=='1')
assert(process.argv.length===2 || process.argv.length===3 && process.argv[2]==='--api-only')
const require=createRequire(import.meta.url), {chromium,request}=require('playwright-core')
const api='/api/v1/', files=api+'artifacts', headers={Origin:base,'X-Depot-UI':'1'}
const id=randomUUID().slice(0,8), repo='versand-'+id, stage='staging-'+id, hidden='intern-'+id, disabled='pausiert-'+id
const team='public-'+id, deploy='team-'+id, snapshot='snapshots-'+id, release='releases-'+id
const gate=env.DEPOT_RELEASE_REPOS?.split(',').includes('qa-portal-freigabe')?'qa-portal-freigabe':null
const reader={username:'reader-'+id,password:randomUUID(),role:'scoped'}
const group='com.firma.versand', prefix=group.replaceAll('.','/'), name='paket-client', version='4.1.0'
const longName='adressnormalisierung'.repeat(7)
const admin=await request.newContext({baseURL:base}), scoped=await request.newContext({baseURL:base})
const grants=new Set(), allowed=[repo,stage,team,deploy,snapshot,release,...(gate?[gate]:[])]
let minContrast=Infinity, created=false, browser, out, audits=0, incomplete=0, checks=0

async function call(ctx,path,method='GET',expected=200,data){
  assert.equal(new URL(path,base).origin,base)
  const response=await ctx.fetch(base+path,{method,headers,data,maxRedirects:0,timeout:30000})
  try{
    assert.equal(response.status(),expected,method+' '+path+' HTTP '+response.status())
    checks++
    if(expected===200 || path===api+'permissions' && expected===201) return await response.json()
  }finally{await response.dispose()}
}
const post=(path,data,status=201)=>call(admin,api+path,'POST',status,data)
async function grant(key,level='read',path=prefix){
  const rule=await post('permissions',{subjectType:'user',subject:reader.username,
    repo:key,level,prefix:path})
  assert(rule.id)
  grants.add(rule.id)
  return rule.id
}
async function revoke(rule){
  await call(admin,api+'permissions/'+encodeURIComponent(rule),'DELETE',204)
  grants.delete(rule)
}
const jar=(module,v=version,suffix='',versionFile=v)=>prefix+'/'+module+'/'+v+'/'+module+'-'+versionFile+suffix+'.jar'
const path=jar(name), sources=jar(name,version,'-sources'), snapPath=jar(name,'4.3-SNAPSHOT','','4.3-20260101.120000-8')
const sibling=prefix+'x/privat/1.0/privat-1.0.jar'
const descriptor=path.replace(/\.jar$/,'.pom')
const pom='<project><modelVersion>4.0.0</modelVersion><groupId>'+group+'</groupId><artifactId>'+name+
  '</artifactId><version>'+version+'</version></project>'
async function upload(key,file,contents){
  // Empty ZIP with a small ASCII comment. The physical sources have distinct hashes.
  const bytes=contents?Buffer.from(contents):Buffer.concat([
    Buffer.from('504b0506'+'00'.repeat(16),'hex'),Buffer.from([key.length,0]),Buffer.from(key)])
  await call(admin,'/artifactory/'+key+'/'+file,'PUT',201,bytes)
  return {repo:key,path:file,sha256:createHash('sha256').update(bytes).digest('hex')}
}
async function seed(){
  await post('auth/login',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  for(const key of [repo,stage,deploy,hidden,disabled,snapshot,release,...(gate?[gate]:[])]){
    const policy=key===release||key===gate?'release':key===snapshot?'snapshot':'mixed'
    await post('repositories',{key,type:'local',policy,enabled:key!==disabled})
  }
  await post('repositories',{key:team,type:'virtual',members:[repo,stage,hidden]})
  await post('users',reader)
  created=true
  for(const key of [repo,stage,team,disabled])await grant(key)
  for(const key of [deploy,snapshot,release,...(gate?[gate]:[])])await grant(key,'deploy','')
  await call(scoped,api+'auth/login','POST',204,{username:reader.username,password:reader.password})
  await upload(repo,descriptor,pom)
  await upload(repo,sibling)
  await upload(hidden,path)
  for(const module of ['porto','etiketten-service','adresskern','abholung'])await upload(repo,jar(module))
  return {
    main:await upload(repo,path),
    src:await upload(repo,sources),
    snap:await upload(repo,snapPath),
    long:await upload(repo,jar(longName)),
    other:await upload(stage,path)
  }
}
async function checkApi({main,other,src,snap}){
  const overview=async()=>call(scoped,api+'overview')
  const info=await overview()
  assert.deepEqual(info.repositories.filter(r=>r.enabled).map(r=>r.key).sort(),[...allowed].sort())
  assert(!JSON.stringify(info).includes(hidden))
  assert.deepEqual([...info.writable].sort(),[deploy,snapshot,release].sort())
  if(gate)assert(info.releaseProtected.includes(gate)&&info.releaseWritable.includes(gate))
  const list=params=>call(scoped,files+'?'+new URLSearchParams({repo:team,extension:'jar',match:'exact',...params}))
  const detail=({repo,path},status=200)=>call(scoped,files+'/detail?'+new URLSearchParams({repo,path}),'GET',status)
  const matches=await list({limit:5})
  assert.equal(matches.total,9)
  assert.equal(matches.items.length,5)
  assert((await list({offset:5,limit:5})).items.every(i=>i.path.startsWith(prefix+'/')))
  const d=await detail(main)
  assert.equal(d.item.sha256,main.sha256)
  assert.equal(d.pomPath,descriptor)
  assert(!JSON.stringify(d).includes(hidden))
  assert.equal((await detail(src)).maven.classifier,'sources')
  assert.equal((await detail(snap)).maven.version,'4.3-SNAPSHOT')
  const conflict=(await detail(other)).locations.find(l=>l.repo===team)
  assert.equal(conflict.state,'different')
  assert.equal(conflict.source,repo)
  assert.equal(conflict.sha256,main.sha256)
  assert.notEqual(other.sha256,main.sha256)
  await detail({repo,path:sibling},404)
  await detail({repo:hidden,path},404)
  const temporary=await grant(hidden)
  assert.equal((await detail({repo:hidden,path})).item.path,path)
  await revoke(temporary)
  await detail({repo:hidden,path},404)
  console.log('Quellen, JAR-Auswahl, Prüfsummen, Pfadgrenzen, Rechteentzug und Schreibziele OK')
}

async function exercise(width,height,samples){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<=768,hasTouch:width<=768,serviceWorkers:'block',acceptDownloads:true})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  // Never read or replace the real system clipboard.
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async text=>{
      if(window.denyCopy)throw new Error('test')
      window.copiedText=text
    }
  }}))
  const page=await ctx.newPage()
  page.setDefaultTimeout(15000)
  let step='Anmeldung', errors=0, oidc=false, empty=false, simulate=false
  const requests=[]
  page.on('pageerror',()=>errors++)
  page.on('response',response=>{
    if(response.status()>=400 && response.headers()['x-qa']!=='simulated')errors++
  })
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url())
    const login=req.method()==='POST' && req.headers()['x-depot-ui']==='1'
      && [api+'auth/login',api+'auth/logout'].includes(url.pathname)
    if(url.origin!==base || req.headers().authorization || !login && req.method()!=='GET'
      || url.pathname.startsWith('/artifactory/')){
      errors++
      return route.abort()
    }
    if((oidc||empty) && url.pathname===api+'overview'){
      const response=await route.fetch()
      const info=await response.json()
      return route.fulfill({response,json:empty?{...info,repositories:[],writable:[]}:
        {...info,name:'oidc:qa-portal',federated:true}})
    }
    if(url.pathname===files || url.pathname===files+'/detail'){
      requests.push({path:url.pathname,query:Object.fromEntries(url.searchParams)})
      if(simulate && url.pathname===files){
        simulate=false
        return route.fulfill({status:503,headers:{'X-QA':'simulated'},json:{message:'Dienst nicht verfügbar.'}})
      }
    }
    return route.continue()
  })
  const panel=page.locator('.portal38'), selection=panel.locator('.portal38-selection')
  const preview=panel.locator('.portal38-preview'), code=preview.locator('pre code')
  const picker=panel.locator('.portal38-picker'), chosen=panel.locator('.portal38-chosen')
  const results=picker.locator('.portal38-result')
  const button=(name,root=panel)=>root.getByRole('button',{name,exact:true})
  const combo=name=>selection.getByRole('combobox',{name,exact:true})
  const source=combo('Repository'), mode=combo('Zugang'), task=combo('Aufgabe')
  const search=picker.getByRole('searchbox',{name:'JAR suchen'})
  const focused=async el=>{
    await el.waitFor()
    await page.waitForFunction(e=>e===document.activeElement,await el.elementHandle(),{timeout:3000})
  }
  const enter=async el=>{
    await el.focus()
    await focused(el)
    await page.keyboard.press('Enter')
  }
  const assertClean=async()=>{
    const content=await panel.innerText()
    assert(!content.includes(hidden)&&!content.includes(disabled)&&!content.includes(sibling))
    for(const secret of [reader.password,env.DEPOT_PASSWORD]){
      assert(!content.includes(secret))
      assert(!page.url().includes(secret))
    }
  }
  const audit=async label=>{
    await assertClean()
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '.portal38,.portal38-workspace,.portal38-workspace > section,.portal38-result,.portal38-chosen,.portal38-tabs,.portal38-file,.portal38-command,.portal38 button')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    // axe may return "incomplete" for wrapped text. Cross-check solid CSS
    // foreground/background pairs in the code preview at each viewport.
    const contrast=await code.evaluate(root=>{
      function light(rgb){
        const match=/^rgb\((\d+), (\d+), (\d+)\)$/.exec(rgb)
        if(!match)throw new Error('Expected opaque sRGB')
        const [r,g,b]=match.slice(1).map(v=>Number(v)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
        return 0.2126*r+0.7152*g+0.0722*b
      }
      const ratios=[root,...root.querySelectorAll('.portal38-line,.portal38-tag,.portal38-value')].map(node=>{
        const fg=light(getComputedStyle(node).color)
        for(let el=node;el;el=el.parentElement){
          const style=getComputedStyle(el)
          if(style.opacity!=='1'||style.backgroundImage!=='none')throw new Error('Non-solid background')
          if(style.backgroundColor==='rgba(0, 0, 0, 0)')continue
          const bg=light(style.backgroundColor)
          return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)
        }
        throw new Error('Missing solid background')
      })
      return Math.min(...ratios)
    })
    minContrast=Math.min(minContrast,contrast)
    assert(contrast>=4.5)
    const report=await page.evaluate(async()=>{
      const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      return {violations:result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),incomplete:result.incomplete.map(v=>[v.id,v.nodes.length,v.nodes[0]?.target])}
    })
    audits++
    incomplete+=report.incomplete.length
    if(report.incomplete.length)console.log(width,label,JSON.stringify(report.incomplete))
    if(report.violations.length)console.log(width,label,JSON.stringify(report.violations))
    assert.deepEqual(report.violations,[])
  }
  const open=async params=>{
    const previous=await panel.count()?await panel.elementHandle():null
    await page.goto(base+'/#portal'+(params?'?'+new URLSearchParams(params):''))
    if(previous)await page.waitForFunction(old=>!old.isConnected,previous)
    await panel.getByRole('heading',{name:'Entwicklerportal',exact:true}).waitFor()
    await source.waitFor()
  }
  const tab=async file=>{
    const el=button(file,preview)
    await enter(el)
    assert.equal(await el.getAttribute('aria-pressed'),'true')
    const content=await code.textContent()
    for(const secret of [reader.password,env.DEPOT_PASSWORD])assert(!content.includes(secret))
    return content
  }
  const xml=async (file,tags)=>{
    const text=await tab(file)
    const actual=await page.evaluate(({text,tags})=>{
      const doc=new DOMParser().parseFromString(text,'application/xml')
      if(doc.querySelector('parsererror'))return null
      return Object.fromEntries(tags.map(tag=>[tag,Array.from(doc.querySelectorAll(tag),node=>node.textContent.trim())]))
    },{text,tags:Object.keys(tags)})
    assert.deepEqual(actual,tags)
    return text
  }
  const download=async(file,dir)=>{
    const text=await code.textContent()
    const [download]=await Promise.all([page.waitForEvent('download'),enter(button(file+' herunterladen',preview))])
    assert.equal(download.suggestedFilename(),file)
    const chunks=[]
    for await(const part of await download.createReadStream())chunks.push(part)
    assert.equal(Buffer.concat(chunks).toString('utf8'),text)
    if(dir)await download.saveAs(join(dir,file))
    await download.delete()
  }
  const copy=async file=>{
    const text=await code.textContent()
    await page.evaluate(()=>{window.copiedText=null})
    await enter(button(file+' kopieren',preview))
    await page.waitForFunction(()=>window.copiedText!==null)
    assert.equal(await page.evaluate(()=>window.copiedText),text)
  }

  const endpoint=key=>base+'/artifactory/'+key
  const verifyServer=(key,ci=false)=>xml('settings.xml',{
    'servers > server > id':[key],'server > username':[ci?'depot':reader.username],
    'server > password':[ci?'${env.DEPOT_TOKEN}':'${env.DEPOT_PASSWORD}']
  })
  const dependency=(key,v=version,classifier='')=>xml('pom.xml',{
    'repositories > repository > id':[key],'repositories > repository > url':[endpoint(key)],
    'dependency > groupId':[group],'dependency > artifactId':[name],'dependency > version':[v],
    'dependency > classifier':classifier?[classifier]:[],distributionManagement:[]
  })
  const gradle=async(key,ci=false)=>{
    await enter(button('Gradle Kotlin'))
    const text=await code.textContent()
    assert(text.includes('url = uri("'+endpoint(key)+'")'))
    assert(text.includes('username = "'+(ci?'depot':reader.username)+'"'))
    assert(text.includes('System.getenv("'+(ci?'DEPOT_TOKEN':'DEPOT_PASSWORD')+'")'))
    assert(!text.includes('isAllowInsecureProtocol')&&!text.includes(ci?'DEPOT_PASSWORD':'DEPOT_TOKEN'))
    return text
  }
  const command=async expected=>assert.equal(await preview.locator('.portal38-command code').textContent(),expected)
  const searchFor=async(q,count)=>{
    await search.fill(q)
    await picker.getByText(count?'1–'+count+' von '+count:'Keine passende JAR gefunden.',{exact:true}).waitFor()
    assert.equal(await results.count(),count)
  }
  const selected=async ref=>{
    await panel.locator('.portal38-chosen[data-state="selected"]').waitFor()
    assert((await chosen.innerText()).includes(ref.path.split('/').at(-1)))
    const check=requests.filter(r=>r.path===files+'/detail').at(-1)
    assert.deepEqual(check.query,{repo:ref.repo,path:ref.path})
    const folder=picker.getByRole('link',{name:'Ordner öffnen'})
    const href=await folder.getAttribute('href')
    assert.equal(href.split('?')[0],'#artifacts')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(href.split('?')[1])),
      {repo:ref.repo,path:ref.path.split('/').slice(0,-1).join('/')})
  }
  const choose=async ref=>{
    await enter(results.filter({hasText:ref.repo}).filter({hasText:ref.path.split('/').at(-1)}))
    await selected(ref)
    await focused(chosen)
  }
  const remove=async()=>{
    await enter(button('Abhängigkeit entfernen'))
    await focused(search)
    assert.equal(await chosen.count(),0)
  }
  const blocked=async()=>{
    await panel.locator('[role="alert"]').waitFor()
    assert.equal(await code.count(),0)
    assert.equal(await preview.locator('.portal38-command').count(),0)
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(reader.username)
    await page.locator('#password').fill(reader.password)
    await button('Anmelden',page).click()
    await page.locator('.workspace').waitFor()
    step='Haupteinstieg, Rollen und Blättern'
    await open()
    assert.equal(await source.inputValue(),team)
    assert.equal(await mode.inputValue(),'account')
    assert.equal(await task.count(),0)
    assert.deepEqual((await source.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value))).sort(),[...allowed].sort())
    await picker.getByText('1–5 von 9',{exact:true}).waitFor()
    assert.equal(await results.count(),5)
    assert(requests.some(r=>r.path===files&&r.query.repo===team&&r.query.extension==='jar'&&r.query.match==='exact'))
    await command('mvn -s settings.xml validate')
    const plain=await gradle(team)
    assert(!plain.includes('resolveJarbor')&&!plain.includes('implementation('))
    await command('gradle help')
    await enter(button('Maven'))
    await enter(button('Nächste Seite'))
    await picker.getByText('6–9 von 9',{exact:true}).waitFor()
    assert.equal(await results.count(),4)
    await enter(button('Vorherige Seite'))
    await picker.getByText('1–5 von 9',{exact:true}).waitFor()
    step='Konkrete Release-JAR mit Konto'
    await source.selectOption(repo)
    await searchFor('paket-client-4.1.0.jar',1)
    await choose(samples.main)
    assert.equal(await button('pom.xml',preview).getAttribute('aria-pressed'),'true')
    if(width<=390){
      await enter(button('Zu den Vorlagen'))
      await focused(preview.getByRole('heading',{name:'Projektvorlagen'}))
    }
    await dependency(repo)
    await command('mvn -s settings.xml dependency:resolve')
    await audit('maven')
    const save=width===1440?out:undefined
    await download('pom.xml',save)
    await copy('pom.xml')
    await verifyServer(repo)
    await download('settings.xml',save)
    const build=await gradle(repo)
    assert(build.includes('implementation("'+group+':'+name+':'+version+'")'))
    await command('gradle resolveJarbor')
    await download('build.gradle.kts',save)
    await copy('build.gradle.kts')
    step='Gradle und technischer Zugang'
    await mode.selectOption('ci')
    await gradle(repo,true)
    await audit('gradle')
    await enter(button('Maven'))
    await verifyServer(repo,true)
    await mode.selectOption('account')
    step='Classifier und Snapshot-Basisversion'
    await remove()
    await searchFor('4.1.0-sources',1)
    await choose(samples.src)
    await dependency(repo,version,'sources')
    assert((await gradle(repo)).includes('implementation("'+group+':'+name+':'+version+':sources")'))
    await remove()
    await searchFor('4.3-SNAPSHOT',1)
    await choose(samples.snap)
    await enter(button('Maven'))
    const snap=await dependency(repo,'4.3-SNAPSHOT')
    assert(!snap.includes('20260101.120000'))
    assert((await preview.innerText()).includes('SNAPSHOT'))
    step='Schreibziel und Deployment-Vorlagen'
    await source.selectOption(deploy)
    assert.equal(await chosen.count(),0)
    assert.equal(await task.inputValue(),'read')
    await task.selectOption('publish')
    assert.equal(await picker.count(),0)
    const pub=save?join(save,'publish'):undefined
    if(pub)await mkdir(pub)
    await verifyServer(deploy)
    await download('settings.xml',pub)
    await xml('pom.xml',{'project > version':['1.0.0-SNAPSHOT'],
      'distributionManagement > repository > url':[endpoint(deploy)],
      'distributionManagement > snapshotRepository > url':[endpoint(deploy)],dependency:[]})
    await command('mvn -s settings.xml deploy')
    await audit('publizieren')
    await download('pom.xml',pub)
    const publish=await gradle(deploy)
    assert(publish.includes('maven-publish')&&!publish.includes('implementation('))
    await command('gradle publish')
    await download('build.gradle.kts',pub)
    await enter(button('Maven'))
    for(const key of [snapshot,release]){
      await source.selectOption(key)
      assert.equal(await task.inputValue(),'read')
      await xml('pom.xml',{'releases > enabled':[String(key===release)],'snapshots > enabled':[String(key===snapshot)]})
      await task.selectOption('publish')
      await xml('pom.xml',{'project > version':[key===release?'1.0.0':'1.0.0-SNAPSHOT'],
        'distributionManagement > repository > url':key===release?[endpoint(key)]:[],
        'distributionManagement > snapshotRepository > url':key===snapshot?[endpoint(key)]:[]})
    }
    await source.selectOption(gate||stage)
    if(gate)assert.equal(await selection.getByRole('link',{name:'Builds'}).getAttribute('href'),'#builds')
    assert.equal(await task.count(),0)
    await command('mvn -s settings.xml validate')
    step='Mehrdeutige virtuelle Quelle'
    await source.selectOption(team)
    await searchFor('paket-client-4.1.0.jar',2)
    await enter(results.filter({hasText:stage}))
    await blocked()
    assert((await picker.innerText()).includes('andere Datei'))
    await remove()
    await searchFor('paket-client-4.1.0.jar',2)
    await choose(samples.main)
    await dependency(team)
    if(width===320){
      step='Lange Koordinaten'
      await source.selectOption(repo)
      await searchFor('adressnormalisierung',1)
      await choose(samples.long)
      await audit('lang')
    }
    if(width===1440){
      step='Ungültige, veraltete und unsichtbare Vorauswahl'
      await open({...samples.main,sha256:'0'.repeat(64)})
      await blocked()
      assert((await picker.innerText()).includes('geändert'))
      await remove()
      assert.equal(new URL(page.url()).hash,'#portal')
      await open({repo,path})
      await blocked()
      assert.equal(await source.inputValue(),'')
      await open({repo:hidden})
      await blocked()
      assert.equal(await source.inputValue(),'')
      await assertClean()
      await open(samples.main)
      await selected(samples.main)
      await dependency(repo)
      step='Verweigerter Zugriff auf die Zwischenablage'
      await page.evaluate(()=>{window.denyCopy=true})
      const opener=button('pom.xml kopieren')
      await enter(opener)
      const dialog=page.getByRole('dialog',{name:'Manuell kopieren'})
      await dialog.waitFor()
      assert.equal(await dialog.getByLabel('Inhalt').inputValue(),await code.textContent())
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      await focused(opener)
      await page.evaluate(()=>{window.denyCopy=false})
      step='Fehler und Wiederholung der JAR-Suche'
      simulate=true
      await open({repo})
      await enter(button('Erneut versuchen',picker))
      await picker.getByText('1–5 von 8',{exact:true}).waitFor()
      await searchFor('nicht-im-testbestand',0)
      step='Einstieg über Dateidetails'
      const file=path.split('/').at(-1)
      await page.goto(base+'/#artifacts?'+new URLSearchParams({repo,q:file}))
      await enter(button(file,page))
      const target=page.getByRole('link',{name:'Im Entwicklerportal öffnen',exact:true})
      const link=await target.getAttribute('href')
      assert.equal(link.split('?')[0],'#portal')
      assert.deepEqual(Object.fromEntries(new URLSearchParams(link.split('?')[1])),samples.main)
      await enter(target)
      await selected(samples.main)
      await dependency(repo)
      step='Einstieg über Projekt verbinden'
      await page.goto(base+'/#repositories?action=connect')
      const connect=page.getByRole('dialog',{name:'Projekt verbinden'})
      await connect.getByRole('combobox',{name:'Repository',exact:true}).selectOption(stage)
      await enter(connect.getByRole('link',{name:'Zum Entwicklerportal'}))
      await source.waitFor()
      assert.equal(await source.inputValue(),stage)
      await verifyServer(stage)
      step='Simulierte OIDC-Anmeldung und leere Repository-Auswahl'
      oidc=true
      await page.reload()
      await mode.waitFor()
      assert.equal(await mode.inputValue(),'ci')
      assert.equal(await mode.locator('option').count(),1)
      await verifyServer(stage,true)
      await gradle(stage,true)
      oidc=false
      empty=true
      await page.reload()
      await panel.getByText('Kein aktives Repository verfügbar').waitFor()
      assert.equal(await code.count(),0)
    }
    assert.equal(errors,0)
    console.log('Entwicklerportal '+width+'×'+height+' OK')
  }catch(error){
    console.log('Letzter Testschritt',width,step,'Zeile',error.stack?.match(/portal38\.mjs:(\d+):/)?.[1]||'?')
    throw error
  }finally{await ctx.close()}
}

try{
  const samples=await seed()
  await checkApi(samples)
  console.log(checks+' HTTP-Prüfungen einschließlich Testdaten bestanden.')
  if(process.argv[2]!=='--api-only'){
    const folder=resolve('tmp/portal38-review')
    await mkdir(folder,{recursive:true})
    assert.equal(await realpath(folder),folder)
    out=await mkdtemp(join(folder,'run-'))
    console.log(out)
    browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
      env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})
    for(const [w,h] of [[1440,900],[768,1024],[390,844],[320,680]])await exercise(w,h,samples)
    console.log('Minimaler Farbkontrast im Code laut CSS · '+minContrast.toFixed(2)+':1')
    console.log(audits+' axe-Läufe, 0 Verstöße, '+incomplete+' maschinell unentschiedene Regelprüfungen.')
  }
}finally{
  await browser?.close()
  try{
    for(const grant of grants)await revoke(grant)
    if(created)await call(admin,api+'users/'+reader.username,'DELETE',204)
  }finally{await Promise.all([admin.dispose(),scoped.dispose()])}
}
