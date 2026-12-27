// Node 24, playwright-core, Chrome and axe-core. --api-only skips browser checks.
// Only on an isolated loopback instance. Repositories and fixtures remain, grants and reader are removed.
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
const api='/api/v1/', headers={Origin:base,'X-Depot-UI':'1'}
const id=randomUUID().slice(0,8), repo='versand-'+id, hidden='intern-'+id
const reader={username:'reader-'+id,password:randomUUID(),role:'scoped'}
const group='com.firma.versand', prefix=group.replaceAll('.','/')
const admin=await request.newContext({baseURL:base}), scoped=await request.newContext({baseURL:base})
const grants=new Set(), models=new Map()
let created=false, browser, out, audits=0, incomplete=0, checks=0

async function call(ctx,path,method='GET',expected=200,data){
  assert.equal(new URL(path,base).origin,base)
  const response=await ctx.fetch(base+path,{method,headers,data,maxRedirects:0,timeout:70000})
  try{
    assert.equal(response.status(),expected,method+' '+path+' HTTP '+response.status())
    checks++
    if(expected===200 || path===api+'permissions' && expected===201) return await response.json()
  }finally{await response.dispose()}
}
const post=(path,data,status=201)=>call(admin,api+path,'POST',status,data)
async function grant(key){
  const rule=await post('permissions',{subjectType:'user',subject:reader.username,
    repo:key,level:'read',prefix})
  assert(rule.id)
  grants.add(rule.id)
  return rule.id
}
async function revoke(rule){
  await call(admin,api+'permissions/'+encodeURIComponent(rule),'DELETE',204)
  grants.delete(rule)
}
const tag=(name,value)=>'<'+name+'>'+value+'</'+name+'>'
const ga=name=>tag('groupId',group)+tag('artifactId',name)
const gav=(name,version)=>ga(name)+tag('version',version)
const dep=(name,version='1.0',extra='')=>tag('dependency',gav(name,version)+extra)
const deps=(...entries)=>tag('dependencies',entries.join(''))
const scope=name=>tag('scope',name)
const pathOf=(name,version='1.0')=>[prefix,name,version,name+'-'+version+'.pom'].join('/')
const pom=(name,version)=>models.get(pathOf(name,version))
const upload=async(key,path,content)=>{
  const sha256=createHash('sha256').update(content).digest('hex')
  await call(admin,'/artifactory/'+key+'/'+path,'PUT',201,Buffer.from(content))
  return {repo:key,path,sha256}
}
async function model(name,body='',version='1.0',key=repo){
  const path=pathOf(name,version)
  const xml='<project xmlns="http://maven.apache.org/POM/4.0.0">'+tag('modelVersion','4.0.0')+
    gav(name,version)+body+'</project>'
  assert(!models.has(path))
  models.set(path,await upload(key,path,xml))
}
const project='versand-portal', first='etiketten-service', second='paket-client', core='adresskern'
const old='2.1.0', next='2.3.0', managed='2.4.0', bom='versand-bom'
const longName='adressnormalisierung'.repeat(7)
async function seed(){
  await post('auth/login',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  for(const key of [repo,hidden])await post('repositories',{key,type:'local',policy:'mixed'})
  await post('users',reader)
  created=true
  await grant(repo)
  await call(scoped,api+'auth/login','POST',204,{username:reader.username,password:reader.password})
  for(const v of [old,next,managed])await model(core,'',v)
  await model('porto')
  await model(first,deps(dep(core,old)))
  await model(second,deps(dep(core,next),dep('porto')))
  await model(bom,tag('packaging','pom')+tag('dependencyManagement',deps(dep(core,managed))))
  const profile=tag('profiles',tag('profile',tag('id','ladenetz')+
    tag('dependencyManagement',deps(dep(bom,'1.0',tag('type','pom')+scope('import'))))))
  await model(project,deps(dep(first),dep(second))+profile)
  await model('tausch',deps(dep(second),dep(first)))
  await model('direkt',deps(dep(first),dep(core,next)))
  await model('gleich',deps(dep(first),dep('doppel')))
  await model('doppel',deps(dep(core,old)))
  await model('ausnahme',deps(dep(first,'1.0',tag('exclusions',tag('exclusion',ga(core)))),dep(second)))
  await model('optional',deps(dep(core,old,tag('optional','true'))))
  await model('varianten',deps(dep('optional'),dep(core,next,tag('type','test-jar')),dep(core,old)))
  await model('testfall',deps(dep(first,'1.0',scope('test')),dep('porto')))
  await model('zwischenstufe',deps(dep(first,'1.0',scope('test')),dep(core,next)))
  await model('parameter',tag('properties',tag('kern.version',old))+deps(dep(core,'${kern.version}')))
  await model('bereich',deps(dep(core,'[2.0,2.4.0)')))
  await model('mitbereich',deps(dep(core,old),dep('bereich')))
  await model('widerspruch',deps(dep(core,'[2.4.0]')))
  await model('bruch',deps(dep('widerspruch'),dep('bereich')))
  await model('gross',deps(...Array.from({length:51},(_,i)=>dep(core,old,tag('classifier','bezirk-'+(i+1))))))
  await model('unvollstaendig',deps(dep(first),dep('unbekannt')))
  await model('intern',deps(dep('porto')),'1.0',hidden)
  await model('eingeschraenkt',deps(dep('intern')))
  await model(longName)
  for(let n=6;n>=1;n--)await model('ebene-'+n,deps(dep(n===6?longName:'ebene-'+(n+1))))
}

const endpoint=api+'artifacts/graph'
const requestGraph=(body,status=200)=>call(scoped,endpoint,'POST',status,body)
const graph=(name,options={})=>requestGraph({project:pom(name),...options})
const byState=(nodes,state)=>nodes.filter(n=>n.state===state)
function verify(g,expected){
  assert.equal(g.status,'complete',JSON.stringify(g.issues))
  assert.deepEqual(g.issues,[])
  const {nodes,dependencyCount,conflictCount,managedCount}=g
  assert.deepEqual([dependencyCount,conflictCount,managedCount],expected)
  assert.equal(byState(nodes,'selected').length,dependencyCount)
  assert.equal(byState(nodes,'conflict').length,conflictCount)
  assert.equal(nodes.filter(n=>n.managedFrom!=null).length,managedCount)
  for(const [index,n] of nodes.entries()){
    assert.equal(n.id,index+1)
    assert(Number.isInteger(n.parentId)&&n.parentId>=0&&n.parentId<n.id)
    if(n.parentId)assert(['selected','context'].includes(nodes[n.parentId-1].state))
    assert.equal(n.groupId,group)
    assert.equal(n.extension,'jar')
    assert.equal(typeof n.classifier,'string')
    assert.equal(typeof n.scope,'string')
    assert.equal(typeof n.optional,'boolean')
    assert.deepEqual(n.pom,{...pom(n.artifactId,n.version),groupId:group,artifactId:n.artifactId,version:n.version})
    if(n.state==='selected'||n.state==='context'){
      assert.equal(n.winnerId,null)
    }else{
      const winner=nodes[n.winnerId-1]
      assert.equal(winner?.state,'selected')
      assert.equal(n.state,winner.version===n.version?'duplicate':'conflict')
      for(const field of ['groupId','artifactId','classifier','extension'])assert.equal(n[field],winner[field])
    }
  }
  return nodes
}
function gap(g){
  assert.equal(g.status,'incomplete')
  assert(g.issues.length)
  assert.deepEqual(g.nodes,[])
  assert.deepEqual([g.dependencyCount,g.conflictCount,g.managedCount],[0,0,0])
  const json=JSON.stringify(g)
  assert(!json.includes(hidden)&&!json.includes(pom('intern').sha256)&&!json.includes(pom('intern').path))
}
async function checkApi(){
  const root=pom(project), target=await upload(repo,pathOf(core,old).replace(/\.pom$/,'.jar'),Buffer.alloc(64))
  for(const body of [{},{target,project:root},{project:target},{project:null},{project:{...root,path:'/'+root.path}},
    {project:{...root,sha256:'A'.repeat(64)}},{project:{...root,unbekannt:1}},{project:root,scope:'provided'},
    {project:root,properties:{wort:5}},{project:root,profiles:['profil','!profil']}])await requestGraph(body,400)
  await requestGraph({project:{...root,sha256:'0'.repeat(64)}},409)
  await requestGraph({project:pom('intern')},404)
  for(const [name,selected,via,other] of [[project,old,first,second],['tausch',next,second,first],['direkt',next,null,first]]){
    const nodes=verify(await graph(name),[name==='direkt'?2:4,1,0])
    const [loser]=byState(nodes,'conflict'), winner=nodes[loser.winnerId-1]
    assert.equal(winner.artifactId,core)
    assert.equal(winner.version,selected)
    assert.equal(winner.parentId?nodes[winner.parentId-1].artifactId:null,via)
    assert.equal(nodes[loser.parentId-1].artifactId,other)
    assert.equal(loser.version,selected===old?next:old)
    const report=await call(scoped,api+'artifacts/resolution','POST',200,{target,project:pom(name)})
    assert.equal(report.selectedVersion,selected)
    assert.deepEqual(report.steps.map(s=>s.artifactId),via?[name,via]:[name])
    const normalize=items=>items.map(n=>[n.groupId,n.artifactId,n.version,n.extension,n.classifier,n.scope,n.optional].join(':')).sort()
    assert.deepEqual(normalize(byState(nodes,'selected')),normalize(report.dependencies))
  }
  const profiled=await graph(project,{profiles:['ladenetz']})
  const resolved=verify(profiled,[4,0,2]).filter(n=>n.artifactId===core)
  assert.deepEqual(profiled.activeProfiles,['ladenetz'])
  assert.deepEqual(resolved.map(n=>n.managedFrom).sort(),[old,next])
  assert(resolved.every(n=>n.version===managed))
  assert.equal(byState(resolved,'duplicate').length,1)
  const same=verify(await graph('gleich'),[3,0,0])
  assert.equal(byState(same,'duplicate').length,1)
  const variants=verify(await graph('varianten'),[3,0,0])
  assert.deepEqual(variants.filter(n=>n.artifactId===core).map(n=>n.classifier).sort(),['','tests'])
  assert.equal(variants.length,3)
  const excluded=verify(await graph('ausnahme'),[4,0,0])
  assert.equal(excluded.find(n=>n.artifactId===core).version,next)
  const filtered=verify(await graph('testfall',{scope:'runtime'}),[1,0,0])
  assert.deepEqual(filtered.map(n=>n.artifactId),['porto'])
  const all=verify(await graph('testfall',{scope:'test'}),[3,0,0])
  assert.equal(all.find(n=>n.artifactId===core).scope,'test')
  const context=verify(await graph('zwischenstufe',{scope:'runtime'}),[1,1,0])
  const [cut]=byState(context,'context'), [rejected]=byState(context,'conflict')
  assert.equal(cut.artifactId,first)
  assert.equal(rejected.parentId,cut.id)
  assert.equal(context[rejected.winnerId-1].version,next)
  const [property]=verify(await graph('parameter',{properties:{'kern.version':next}}),[1,0,0])
  assert.equal(property.version,next)
  assert.deepEqual(verify(await graph('porto'),[0,0,0]),[])
  gap(await graph('unvollstaendig'))
  gap(await graph(project,{profiles:['unbekannt']}))
  gap(await graph('eingeschraenkt'))
  const access=await grant(hidden)
  const allowed=verify(await graph('eingeschraenkt'),[2,0,0])
  assert.equal(allowed.find(n=>n.artifactId==='intern').pom.repo,hidden)
  await revoke(access)
  gap(await graph('eingeschraenkt'))
  const rangeReport=await graph('bereich')
  assert.equal(rangeReport.nodes.length,1,'Bereichskandidaten dürfen nicht als Konflikt erscheinen.')
  const [range]=verify(rangeReport,[1,0,0])
  assert.equal(range.version,next)
  assert.equal(range.constraint,'[2.0,2.4.0)')
  const both=verify(await graph('mitbereich'),[2,0,0])
  const duplicates=byState(both,'duplicate')
  assert.equal(duplicates.length,1)
  const [duplicate]=duplicates, fixed=both[duplicate.winnerId-1]
  assert.deepEqual([fixed.artifactId,fixed.version,fixed.parentId,fixed.constraint],[core,old,0,null])
  assert.equal(duplicate.constraint,range.constraint)
  assert.equal(both[duplicate.parentId-1].artifactId,'bereich')
  gap(await graph('bruch'))
  console.log('Graph-API · Konfliktpfade, Reihenfolge, BOM, Scope, Varianten, Versionsbereiche, Lücken und Entzug von Leserechten OK')
}

async function exercise(width,height){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<=768,hasTouch:width<=768,serviceWorkers:'block'})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await ctx.newPage()
  page.setDefaultTimeout(15000)
  let step='Anmeldung', errors=0, simulate=0
  const sent=[]
  page.on('pageerror',()=>errors++)
  page.on('response',response=>{
    if(response.status()>=400 && response.headers()['x-qa']!=='simulated')errors++
  })
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url())
    const permitted=req.method()==='POST' && req.headers()['x-depot-ui']==='1'
      && [api+'auth/login',api+'auth/logout',endpoint].includes(url.pathname)
    if(url.origin!==base || req.headers().authorization || !permitted && req.method()!=='GET'
      || url.pathname.startsWith('/artifactory/')){
      errors++
      return route.abort()
    }
    if(url.pathname===endpoint){
      sent.push(req.postDataJSON())
      if(simulate){
        const status=simulate
        simulate=0
        return route.fulfill({status,headers:{'X-QA':'simulated'},json:{message:'Prüfung vorübergehend nicht verfügbar.'}})
      }
    }
    return route.continue()
  })
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const panel=page.locator('.graph37'), run=button('Graph erstellen',panel)
  const result=panel.locator('.graph37-result'), title=result.locator('h3').first()
  const tree=panel.locator('.graph37-tree'), nodes=tree.locator('.graph37-node')
  const conflict=tree.locator('li[data-state=conflict] .graph37-node')
  const details=panel.locator('.graph37-detail'), paths=details.locator('.graph37-paths')
  const filter=panel.getByLabel('Graph filtern',{exact:true})
  const search=panel.getByRole('searchbox',{name:'Graph durchsuchen'})
  const profile=panel.getByLabel('Profile',{exact:true}), props=panel.getByRole('textbox',{name:'Properties',exact:true})
  const focused=async el=>{
    await el.waitFor()
    await page.waitForFunction(e=>e===document.activeElement,await el.elementHandle(),{timeout:3000})
  }
  const enter=async el=>{
    await el.focus()
    await focused(el)
    await page.keyboard.press('Enter')
  }
  const open=async name=>{
    const count=sent.length
    await page.goto(base+'/#dependencies?'+new URLSearchParams({repo,path:pathOf(name)}))
    await button('Graph & Konflikte').waitFor()
    assert.equal(await button('Direkt').getAttribute('aria-pressed'),'true')
    await enter(button('Graph & Konflikte'))
    await run.waitFor()
    assert.equal(await button('Graph & Konflikte').getAttribute('aria-pressed'),'true')
    assert.equal(sent.length,count)
  }
  const calculate=async name=>{
    const count=sent.length
    await enter(run)
    await title.waitFor({timeout:45000})
    await focused(title)
    assert.equal(sent.length,count+1)
    assert.deepEqual(sent.at(-1).project,pom(name))
    assert(!Object.hasOwn(sent.at(-1),'target'))
  }
  const checkSource=async(source,expected)=>{
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===api+'artifacts/pom-source'),enter(source)])
    assert.equal(response.status(),200)
    assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),expected)
    const code=page.locator('dialog[open] .pom-code')
    await code.waitFor()
    assert((await code.textContent()).includes('<artifactId>'+expected.path.split('/').at(-3)+'</artifactId>'))
    await page.keyboard.press('Escape')
    await focused(source)
  }
  const audit=async label=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '.dependencies,.graph37,.graph37-options,.graph37-result,.graph37-tree,.graph37-line,.graph37-node,.graph37-name,.graph37-detail,.graph37-paths,dialog[open]')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const report=await page.evaluate(async()=>{
      const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      return {violations:result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),incomplete:result.incomplete.length}
    })
    audits++
    incomplete+=report.incomplete
    if(report.violations.length)console.log(width,label,JSON.stringify(report.violations))
    assert.deepEqual(report.violations,[])
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(reader.username)
    await page.locator('#password').fill(reader.password)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    step='Graph manuell starten'
    await open(project)
    await calculate(project)
    assert.match(await title.textContent(),/4 Abhängigkeiten.*1 Versionskonflikt/)
    assert.equal(await nodes.count(),5)
    assert.match(await conflict.textContent(),/adresskern.*2\.3\.0/)
    await audit('graph')
    step='Zweig ein- und ausklappen'
    await enter(button('Zweig einklappen · paket-client 1.0'))
    await conflict.waitFor({state:'hidden'})
    await enter(button('Zweig ausklappen · paket-client 1.0'))
    await conflict.waitFor()
    step='Pfade beider Versionen und POM-Quelltext'
    await enter(conflict)
    await paths.waitFor()
    for(const [state,via,version] of [['selected',first,old],['conflict',second,next]]){
      const path=paths.locator('div[data-state='+state+'] ol li')
      assert.equal(await path.count(),3)
      const labels=await path.allTextContents()
      assert(labels[0].includes(project)&&labels[1].includes(via))
      assert(labels[2].includes(core)&&labels[2].includes(version))
    }
    await audit('konflikt')
    assert.match(await details.textContent(),/2 Schritte.*Reihenfolge/)
    await checkSource(paths.locator('div[data-state=conflict] .pom-open'),pom(core,next))
    await checkSource(button('POM von '+second,paths),pom(second))
    await checkSource(button('POM von '+first,paths),pom(first))
    step='Konfliktfilter, lokale Suche und Wechsel zur direkten Ansicht'
    await filter.selectOption('conflict')
    assert.equal(await nodes.count(),2)
    assert.equal(await conflict.count(),1)
    await search.fill('NICHT-VORHANDEN')
    await panel.getByText('Keine Treffer',{exact:true}).waitFor()
    assert.equal(await nodes.count(),0)
    await search.fill('ADRESSKERN')
    await conflict.waitFor()
    await button('Direkt').click()
    await panel.waitFor({state:'hidden'})
    await button('Graph & Konflikte').click()
    await conflict.waitFor()
    assert.equal(await search.inputValue(),'ADRESSKERN')
    assert.equal(await filter.inputValue(),'conflict')
    assert.equal(sent.length,1)
    step='Profil, lokale Validierung und BOM'
    await panel.locator('.graph37-options summary').click()
    await profile.fill('ladenetz,!ladenetz')
    await result.waitFor({state:'hidden'})
    assert(await run.isDisabled())
    await profile.fill('ladenetz')
    await props.fill('ungueltig')
    assert(await run.isDisabled())
    await props.fill('region=west-37')
    assert(await run.isEnabled())
    assert.equal(sent.length,1)
    await panel.locator('.graph37-options summary').click()
    await calculate(project)
    assert.deepEqual(sent.at(-1).profiles,['ladenetz'])
    assert.deepEqual(sent.at(-1).properties,{region:'west-37'})
    assert.match(await title.textContent(),/0 Versionskonflikte/)
    await filter.selectOption('managed')
    const changed=tree.locator('li[data-managed=true] .graph37-node')
    assert.equal(await changed.count(),2)
    await enter(changed.first())
    assert.match(await details.textContent(),/2\.1\.0.*2\.4\.0/)
    await audit('bom')
    assert(!await page.evaluate(()=>[location.href,JSON.stringify(history.state),JSON.stringify(localStorage),
      JSON.stringify(sessionStorage)].some(s=>s && /west-37|ladenetz/.test(s))))
    await filter.selectOption('duplicate')
    assert.equal(await tree.locator('li[data-state=duplicate]').count(),1)
    await panel.locator('.graph37-options select').selectOption('runtime')
    await result.waitFor({state:'hidden'})
    assert.equal(sent.length,2)
    if(width===1440){
      step='Veraltete POM, Wiederholung und Teilbefund'
      simulate=409
      await enter(run)
      const error=panel.locator('.dep-error')
      await focused(error)
      assert.match(await error.textContent(),/POM.*geändert/)
      assert.equal(simulate,0)
      assert.equal(await result.count(),0)
      await calculate(project)
      assert.equal(sent.at(-1).scope,'runtime')
      await open('eingeschraenkt')
      await enter(run)
      await focused(panel.locator('.dep-warning'))
      assert.match(await panel.textContent(),/Auflösung unvollständig/)
      assert(!(await panel.textContent()).includes(hidden))
      assert.equal(await result.count(),0)
      step='Kürzerer Pfad und Scope mit Zwischenstufe'
      await open('zwischenstufe')
      await panel.locator('.graph37-options select').selectOption('runtime')
      await calculate('zwischenstufe')
      assert.equal(await tree.locator('li[data-state=context]').count(),1)
      await enter(conflict)
      assert.match(await details.textContent(),/1 Schritt.*2 Schritte.*kürzeren Pfad/)
      await checkSource(button('POM von zwischenstufe',paths),pom('zwischenstufe'))
      step='Leerer Graph und zweite Seite mit gleichem Artefakt und verschiedenen Classifiern'
      await open('porto')
      await calculate('porto')
      assert.equal(await nodes.count(),0)
      assert.match(await title.textContent(),/0 Abhängigkeiten/)
      await open('gross')
      await calculate('gross')
      assert.equal(await nodes.count(),50)
      const before=sent.length
      await enter(button('Nächste Seite',result))
      await focused(title)
      assert.equal(await nodes.count(),1)
      assert.match(await nodes.textContent(),/bezirk-51/)
      await search.fill('bezirk-49')
      assert.equal(await nodes.count(),1)
      assert.match(await nodes.textContent(),/bezirk-49/)
      assert.equal(sent.length,before)
    }
    if(width===320){
      step='Tiefe Pfade und lange Modulnamen'
      await open('ebene-1')
      await calculate('ebene-1')
      await search.fill(longName)
      const deep=nodes.filter({hasText:longName})
      await enter(deep)
      assert.equal(await paths.locator('ol li').count(),7)
      await audit('tiefe')
    }
    assert.equal(errors,0)
    console.log('Abhängigkeitsgraph '+width+'×'+height+' OK')
  }catch(error){
    console.log('Letzter Testschritt',width,step,'Zeile',error.stack?.match(/graph37\.mjs:(\d+):/)?.[1]||'?')
    throw error
  }finally{await ctx.close()}
}

try{
  await seed()
  await checkApi()
  console.log(checks+' HTTP-Prüfungen einschließlich Testdaten bestanden.')
  if(process.argv[2]!=='--api-only'){
    const folder=resolve('tmp/graph37-review')
    await mkdir(folder,{recursive:true})
    assert.equal(await realpath(folder),folder)
    out=await mkdtemp(join(folder,'run-'))
    console.log(out)
    browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
      env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})
    for(const [w,h] of [[1440,900],[768,1024],[390,844],[320,680]])await exercise(w,h)
    console.log(audits+' axe-Läufe, 0 Verstöße, '+incomplete+' maschinell unentschiedene Regelprüfungen.')
  }
}finally{
  await browser?.close()
  try{
    for(const grant of grants)await revoke(grant)
    if(created)await call(admin,api+'users/'+reader.username,'DELETE',204)
  }finally{await Promise.all([admin.dispose(),scoped.dispose()])}
}
