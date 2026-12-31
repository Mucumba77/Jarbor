// Isolierte Instanz, Node, Chrome und playwright-core. Erstellt ein eigenes
// Repository mit einer Datei und entfernt das temporäre Lesekonto am Ende.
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
const repo='qa-act-ui-'+id
const reader={username:repo+'-reader',password:randomUUID(),role:'read'}
const name=repo+'-1.0+qa.jar'
const path='com/example/'+repo+'/1.0+qa/'+name
const api='/api/v1/', endpoint=api+'activities'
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

async function setup(){
  await direct(api+'repositories','POST',{key:repo,type:'local',policy:'release'},201)
  await direct('/artifactory/'+repo+'/'+path,'PUT',Buffer.from(randomUUID()),201)
  const detail=await direct(api+'artifacts/detail?'+new URLSearchParams({repo,path}),'GET',undefined,200)
  let revision=(await detail.json()).propertyRevision
  for(let i=0;i<32;i++){
    const response=await direct(api+'artifacts/properties','PUT',{repo,path,revision,properties:{qa:[String(i)]}},200)
    revision=(await response.json()).revision
  }
  await direct(api+'users','POST',reader,201)
  created=true
}

async function exercise(ctx,width,account){
  const page=await ctx.newPage()
  const isAdmin=account===admin
  page.setDefaultTimeout(12000)
  const errors=[]
  let stage='Anmeldung',simulated=false
  page.on('pageerror',e=>errors.push(e.name))
  page.on('response',response=>{
    if(response.status()>=400&&!(simulated&&response.status()===413))errors.push(response.status())
  })
  const button=name=>pick(page,name)
  const rows=page.locator('.events tbody tr')
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('.activity-panel,.activity-toolbar,.activity-active,.activity-filters,.activity-page,.activity-results,dialog[open]')]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[])
  const visit=async hash=>page.evaluate(hash=>{location.hash=hash},hash)
  const load=async(action,match=()=>true)=>{
    const [response]=await Promise.all([
      page.waitForResponse(response=>{
        const url=new URL(response.url())
        return url.pathname===endpoint&&match(url.searchParams)
      }),action()
    ])
    assert.equal(response.status(),200)
    const result=await response.json()
    await page.locator('.activity-results [role=status]').filter({hasText:/Seite /}).waitFor()
    assert.equal(await rows.count(),result.items.length)
    return result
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
    stage='Repository-Verlauf'
    await visit('#repositories?setup='+repo)
    const dialog=page.getByRole('dialog')
    const link=dialog.getByRole('link',{name:'Aktivitäten anzeigen',exact:true})
    if(isAdmin){
      const selection=await load(()=>link.click(),q=>q.get('repo')===repo&&!q.has('path'))
      assert(selection.items.length>0&&selection.items.every(e=>e.repo===repo))
    }
    stage='Dateidetails mit Pluszeichen'
    await visit('#artifacts?'+new URLSearchParams({repo,q:path}))
    await button(name).click()
    await link.waitFor()
    await fit()
    const first=await load(()=>link.click(),q=>q.get('repo')===repo&&q.get('path')===path)
    assert.equal(first.items.length,30)
    assert(first.next&&first.items.every(e=>e.repo===repo&&e.path===path))
    assert.equal(await button('CSV exportieren').count(),isAdmin?1:0)
    assert.equal(await page.locator('option[value=CREATE_USER]').count(),isAdmin?1:0)
    await fit()
    stage='Cursor und Tastatur'
    await button('Nächste Seite').focus()
    const second=await load(()=>page.keyboard.press('Enter'),q=>q.get('before')===first.next)
    assert.equal(second.items.length,3)
    assert.equal(await page.evaluate(()=>document.activeElement?.className),'activity-results')
    assert(!second.items.some(e=>first.items.some(f=>e.id===f.id)))
    await fit()
    stage='Erste Seite und Suche'
    const back=await load(()=>button('Vorherige Seite').click(),q=>!q.has('before'))
    assert.deepEqual(back.items.map(e=>e.id),first.items.map(e=>e.id))
    await load(()=>button('Nächste Seite').click(),q=>q.has('before'))
    const search=page.getByRole('searchbox',{name:'Aktivitäten durchsuchen'})
    const uploads=await load(()=>search.fill('Hochgeladen'),q=>q.get('q')==='Hochgeladen'&&!q.has('before'))
    assert.deepEqual(uploads.items.map(e=>e.action),['UPLOAD'])
    await load(()=>search.fill(''),q=>!q.has('q'))
    const action=page.getByRole('combobox',{name:'Aktion',exact:true})
    await load(()=>action.selectOption('PROPERTIES'),q=>q.get('action')==='PROPERTIES')
    stage='Tagesgrenzen und Formularvalidierung'
    await button('Weitere Filter').click()
    const field=key=>page.locator('.activity-filters').getByLabel(key,{exact:true})
    assert.equal(await field('Pfad').inputValue(),path)
    assert.equal(await field('Repository').inputValue(),repo)
    await field('Ausgeführt von').fill(username)
    await field('Von').fill('2025-03-30')
    await field('Bis').fill('2025-03-29')
    await button('Filter anwenden').click()
    await page.locator('.activity-filters [role=alert]').waitFor()
    await fit()
    await field('Bis').fill('2025-03-30')
    const day=await load(()=>button('Filter anwenden').click(),q=>q.get('from')==='2025-03-29T23:00:00.000Z'&&q.get('to')==='2025-03-30T22:00:00.000Z')
    assert.equal(day.items.length,0)
    await page.getByText('Keine Treffer',{exact:true}).waitFor()
    await button('Weitere Filter').click()
    await field('Von').fill('2000-01-01')
    await field('Bis').fill('2099-12-31')
    let active
    const result=await load(()=>button('Filter anwenden').click(),q=>{
      if(q.get('actor')!==username||!q.has('to')||!q.has('from'))return false
      active=new URLSearchParams(q)
      active.delete('limit')
      return true
    })
    assert(result.next)
    await load(()=>button('Nächste Seite').click(),q=>q.has('before'))
    await fit()
    if(isAdmin){
      stage='CSV über alle Seiten'
      const [file,request]=await Promise.all([
        page.waitForEvent('download'),
        page.waitForRequest(r=>new URL(r.url()).pathname===endpoint+'/export.csv'),
        button('CSV exportieren').click()
      ])
      assert.equal(request.method(),'GET')
      assert.deepEqual([...new URL(request.url()).searchParams].sort(),[...active].sort())
      const params=new URL(file.url())
      // The response reaches the browser as a blob, with no filters in the download name.
      assert.equal(params.protocol,'blob:')
      const lines=(await readFile(await file.path(),'utf8')).trim().split(/\r?\n/)
      assert.equal(lines.length,33)
      assert(lines.slice(1).every(line=>line.includes('"PROPERTIES"')&&line.includes(path)))
      await file.delete()
      stage='CSV-Grenze ohne Massenlast'
      simulated=true
      await page.route('**/activities/export.csv*',route=>route.fulfill({status:413,json:{message:'Mehr als 10.000 Treffer.'}}),{times:1})
      await button('CSV exportieren').click()
      await page.getByRole('alert').filter({hasText:'10.000'}).waitFor()
      simulated=false
    }
    stage='Filter zurücksetzen'
    await load(()=>button('Zurücksetzen').click(),q=>q.size===1&&q.has('limit'))
    assert.equal(await page.evaluate(()=>location.hash),'#activities')
    assert.equal(await action.inputValue(),'')
    assert.equal(await page.locator('.activity-active').count(),0)
    assert.equal(await search.evaluate(el=>el===document.activeElement),true)
    await fit()
    stage='Abmeldung'
    if(width<600)await button('Menü öffnen').click()
    if(ctx!==context){
      await button('Abmelden').click()
      await button('Anmelden').waitFor()
    }
    assert.deepEqual(errors,[])
    console.log('Aktivitäten',width,isAdmin?'Admin':'Lesekonto','OK')
  }catch(error){
    console.error('Fehler bei',stage,width,errors)
    throw error
  }finally{await page.close()}
}

try{
  await exercise(context,1440,admin)
  for(const [width,account] of [[390,admin],[320,reader]]){
    const test=await browser.newContext(options(width))
    try{await exercise(test,width,account)}finally{await test.close()}
  }
}finally{
  try{
    if(created)await direct(api+'users/'+reader.username,'DELETE',undefined,204)
    await direct(api+'auth/logout','POST',{},204)
  }finally{await browser.close()}
}
