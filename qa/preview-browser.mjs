// Isolierte Instanz, Node, Chrome und playwright-core. Eigene Repositories bleiben
// als Testdaten erhalten. Das temporäre Lesekonto wird am Ende entfernt.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

assert.equal(process.env.DEPOT_QA_FIXTURE,'1','Nur auf einem entbehrlichen Testserver ausführen.')
const server=new URL(process.env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.hash&&!server.search&&server.pathname==='/')
const {DEPOT_USERNAME:username,DEPOT_PASSWORD:password}=process.env
assert(username&&password)
const {chromium}=createRequire(import.meta.url)('playwright-core')
const browser=await chromium.launch({
  channel:process.env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('DEPOT_')))
})
const admin={username,password}
const id=randomUUID().slice(0,10)
const repo='qa-view-ui-'+id
const reader={username:repo+'-reader',password:randomUUID(),role:'read'}
const name=repo+'-1.0+qa.jar'
const path='com/example/'+repo+'/1.0+qa/'+name
const api='/api/v1/', endpoint=api+'repositories/preview'
const pick=(parent,name)=>parent.getByRole('button',{name,exact:true})
const options=width=>({
  viewport:{width,height:width===320?690:900},isMobile:width<600,hasTouch:width<600,
  locale:'de-DE',timezoneId:'Europe/Berlin',serviceWorkers:'block',reducedMotion:'reduce'
})
let created=false
const context=await browser.newContext(options(1440))
const direct=async(route,method,data,status)=>{
  const response=await sessionRequest(context, 'fetch', new URL(route,server).href,{
    method,data,maxRedirects:0,headers:{'X-Depot-UI':'1',Origin:server.origin}
  })
  assert.equal(response.status(),status,'HTTP '+method+' '+route.split('?')[0])
  return response
}

const other=repo+'-next', group=repo+'-group', reused=repo+'-again', fresh=repo+'-remote'
const virtual=key=>({key,type:'virtual',policy:'mixed',members:[repo,other]})
let historical,replaced,oldInstance,currentInstance
async function setup(){
  for(const key of [repo,other]){
    await direct(api+'repositories','POST',{key,type:'local',policy:'release'},201)
    await direct('/artifactory/'+key+'/'+path,'PUT',Buffer.from(randomUUID()),201)
  }
  for(const key of [group,reused])await direct(api+'repositories','POST',virtual(key),201)
  const fetchId=async key=>{
    const response=await direct('/artifactory/'+key+'/'+path+'.sha512','GET',undefined,200)
    return response.headers()['x-request-id']
  }
  historical=await fetchId(group)
  replaced=await fetchId(reused)
  assert(historical&&replaced)
  const {repositoryIds}=await (await direct(api+'overview','GET',undefined,200)).json()
  oldInstance=repositoryIds[reused]
  currentInstance=repositoryIds[group]
  assert(oldInstance&&currentInstance)
  await direct(api+'repositories/'+reused+'?revision=1','DELETE',undefined,204)
  await direct(api+'repositories','POST',virtual(reused),201)
  await direct(api+'users','POST',reader,201)
  created=true
}

async function exercise(ctx,width,account){
  const page=await ctx.newPage()
  const isAdmin=account===admin
  page.setDefaultTimeout(12000)
  const errors=[]
  let stage='Anmeldung',checks=0,conflict=false,delay
  const allowedFields=['key','type','enabled','offline','members','includes','excludes']
  // Device requests are restricted to UI login/logout and the read-only preview.
  // All fixture writes above use a separate API request context.
  await page.route('**/*',async route=>{
    const req=route.request()
    const {origin,pathname}=new URL(req.url())
    let ok=origin===server.origin&&!req.headers().authorization
    if(!['GET','HEAD'].includes(req.method())){
      ok=ok&&req.method()==='POST'&&req.headers()['x-depot-ui']==='1'
      if(pathname===endpoint&&isAdmin){
        const {repository:r,path:input,...extra}=req.postDataJSON()
        const fields=r.key===fresh?allowedFields:[...allowedFields,'revision']
        ok=ok&&[repo,group,fresh].includes(r.key)&&!!input&&!Object.keys(extra).length&&
          Object.keys(r).length===fields.length&&fields.every(k=>Object.hasOwn(r,k))
        checks++
      }else ok=ok&&[api+'auth/login',api+'auth/logout'].includes(pathname)
    }
    if(!ok){errors.push('Unerwartete Anfrage');return route.abort()}
    if(delay&&pathname===endpoint){
      const held=delay
      delay=undefined
      const response=await route.fetch()
      held.ready()
      await held.resume
      try{await route.fulfill({response})}finally{held.done()}
      return
    }
    return route.continue()
  })
  page.on('pageerror',e=>errors.push(e.name))
  page.on('response',r=>{
    if(r.status()>=400&&!(conflict&&r.status()===409&&new URL(r.url()).pathname===endpoint))errors.push(r.status())
  })
  const button=(name,root=page)=>pick(root,name)
  const dialog=page.getByRole('dialog')
  const field=name=>dialog.getByLabel(name,{exact:true})
  const click=name=>button(name,dialog).click()
  const visit=async hash=>page.evaluate(hash=>{location.hash=hash},hash)
  const preview=dialog.locator('.repo-preview')
  const input=field('Maven-Pfad')
  const result=preview.locator('.preview-results')
  const summary=preview.locator('.preview-summary')
  const focus=el=>el.evaluate(n=>document.activeElement===n)
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('dialog[open],.repo-preview,.preview-controls,.preview-result,.preview-state,.preview-summary')]
    .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[])
  const run=async(enter=false)=>{
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===endpoint),
      enter?input.press('Enter'):click('Vorschau anzeigen')
    ])
    assert.equal(response.status(),200)
    await summary.waitFor()
    assert(await focus(summary))
    await fit()
    return response.json()
  }
  const hide=async()=>{
    await click('Abbrechen')
    await dialog.waitFor({state:'hidden'})
  }
  const edit=async key=>{
    await page.getByLabel('Repositories durchsuchen',{exact:true}).fill(repo)
    await button(key+' bearbeiten').click()
    await preview.locator('summary').first().click()
    await input.waitFor()
  }
  const stale=async()=>{
    await preview.getByText('Die Vorschau ist veraltet.',{exact:false}).waitFor()
    assert.equal(await result.count(),0)
  }
  const detail=async id=>{
    await visit('#retrievals?requestId='+id)
    const open=page.locator('.retrieval-open')
    await open.click()
    await dialog.locator('.retrieval-overview').waitFor()
  }
  try{
    await page.goto(server.href)
    await page.locator('#username').fill(account.username)
    await page.locator('#password').fill(account.password)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    if(ctx===context){
      await setup()
      await page.reload()
      await page.locator('.workspace').waitFor()
    }
    const jump=dialog.getByRole('link',{name:'Pfad im Editor prüfen',exact:true})
    if(isAdmin){
      stage='Wiederverwendeter Repository-Schlüssel'
      await detail(replaced)
      assert.equal(await jump.count(),0)
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      await visit('#repositories?'+new URLSearchParams({preview:reused,path,instanceId:oldInstance}))
      await page.waitForFunction(()=>location.hash==='#repositories')
      await page.getByRole('status').filter({hasText:'aktuellen Repository-Instanz'}).waitFor()
      assert.equal(await dialog.count(),0)
      stage='Manueller Einstieg mit Anfragepfad'
      await detail(historical)
      assert.equal(new URLSearchParams((await jump.getAttribute('href')).split('?')[1]).get('instanceId'),currentInstance)
      await jump.click()
      await input.waitFor()
      await page.waitForFunction(()=>document.activeElement?.closest('.preview-controls')!==null)
      assert(await focus(input))
      assert.equal(await input.inputValue(),path+'.sha512')
      assert.equal(await page.evaluate(()=>location.hash),'#repositories')
      assert.equal(checks,0)
      await fit()
      stage='Enter und Reihenfolge'
      const original=await run(true)
      assert.equal(original.items[0].change,'UNCHANGED')
      assert.equal(original.checksum,'sha512')
      assert.equal(original.path,path)
      assert.equal(checks,1)
      await click(other+' nach oben')
      await stale()
      const change=await run()
      assert.equal(change.items[0].change,'CONTENT')
      assert.deepEqual(change.items[0].before.sources,[repo])
      assert.deepEqual(change.items[0].after.sources,[other])
      await preview.getByText('Anderer Inhalt',{exact:true}).waitFor()
      const states=preview.locator('.preview-state')
      for(const item of await states.all())await item.locator('summary').click()
      assert.equal(await states.locator('details code').count(),2)
      await fit()
      stage='Offener Entwurf bleibt erhalten'
      await field('Beschreibung').fill('Entwurf '+repo)
      await stale()
      await visit('#repositories?'+new URLSearchParams({preview:group,path:'anderer/pfad.jar',instanceId:currentInstance}))
      await page.waitForFunction(()=>location.hash==='#repositories')
      assert.equal(await field('Beschreibung').inputValue(),'Entwurf '+repo)
      assert.equal(await input.inputValue(),path+'.sha512')
      await hide()
      stage='Veraltete Antwort'
      await edit(repo)
      await input.fill(path)
      let ready,resume,done
      const started=new Promise(resolve=>{ready=resolve})
      const returned=new Promise(resolve=>{done=resolve})
      delay={ready,resume:new Promise(resolve=>{resume=resolve}),done}
      await click('Vorschau anzeigen')
      await started
      await input.fill(path+'.pom')
      resume()
      await returned
      await stale()
      await input.fill('/ungueltig')
      const previous=checks
      await input.press('Enter')
      await preview.getByRole('alert').waitFor()
      assert.equal(checks,previous)
      assert(await focus(input))
      stage='Pfadlänge einschließlich Prüfsumme'
      const max='q'.repeat(1496)+'.jar'
      await input.fill(max+'.sha512')
      const long=await run()
      assert.equal(long.path,max)
      assert.equal(long.checksum,'sha512')
      stage='Mitglied und virtuelle Gruppe'
      await input.fill(path)
      await stale()
      await field('Repository aktiv').uncheck()
      const filtered=await run(true)
      assert.equal(filtered.items[0].change,'LOST')
      assert.equal(filtered.items[0].after.state,'DISABLED')
      assert(filtered.items.some(e=>e.repo===group&&e.change==='CONTENT'))
      await hide()
      stage='Keine URL oder Zugangsdaten in der Vorschau'
      await button('Repository anlegen').click()
      await click('Remote')
      await field('Repository-Schlüssel').fill(fresh)
      await field('Quell-URL').fill('https://example.invalid/repository')
      await field('Authentifizierung').selectOption('bearer')
      await field('Bearer-Token').fill(randomUUID())
      await field('Testpfad').fill(path)
      await preview.locator('summary').first().click()
      await click('Testpfad übernehmen')
      assert.equal(await input.inputValue(),path)
      const remote=await run()
      assert.equal(remote.items[0].before,null)
      assert.equal(remote.items[0].after.uncertain,true)
      await preview.locator('.preview-warning').waitFor()
      await field('Bearer-Token').fill(randomUUID())
      await stale()
      await dialog.getByText('Cache und Abrufe',{exact:true}).click()
      await field('Nur Cache').check()
      const offline=await run()
      assert.equal(offline.items[0].after.uncertain,false)
      await hide()
      if(ctx===context){
        stage='Konflikt bei geänderter Revision'
        await edit(group)
        await input.fill(path)
        await direct(api+'repositories/'+group,'PATCH',{revision:1,enabled:false},200)
        conflict=true
        await click('Vorschau anzeigen')
        await preview.getByRole('alert').filter({hasText:'inzwischen geändert'}).waitFor()
        conflict=false
        await hide()
        await direct(api+'repositories/'+group,'PATCH',{revision:2,enabled:true},200)
      }
    }else{
      stage='Lesekonto ohne Entwurfszugriff'
      await visit('#repositories?'+new URLSearchParams({preview:group,path,instanceId:currentInstance}))
      await page.waitForFunction(()=>location.hash==='#repositories')
      await page.locator('.repo-list').waitFor()
      assert.equal(await dialog.count(),0)
      assert.equal(await button(repo+' bearbeiten').count(),0)
      assert.equal(checks,0)
    }
    stage='Abmeldung'
    if(width<600)await button('Menü öffnen').click()
    if(ctx!==context){
      await button('Abmelden').click()
      await button('Anmelden').waitFor()
    }
    assert.deepEqual(errors,[])
    console.log('Vorschau',width,isAdmin?'Admin':'Lesekonto','OK')
  }catch(error){
    console.error('Fehler bei',stage,width,errors)
    throw error
  }finally{await page.close()}
}

try{
  await exercise(context,1440,admin)
  for(const [width,account] of [[390,admin],[320,admin],[320,reader]]){
    const test=await browser.newContext(options(width))
    try{await exercise(test,width,account)}finally{await test.close()}
  }
}finally{
  try{
    if(created)await direct(api+'users/'+reader.username,'DELETE',undefined,204)
    await direct(api+'auth/logout','POST',{},204)
  }finally{await browser.close()}
}
