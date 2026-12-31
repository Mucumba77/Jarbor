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
const repo='qa-get-ui-'+id
const reader={username:repo+'-reader',password:randomUUID(),role:'read'}
const name=repo+'-1.0+qa.jar'
const path='com/example/'+repo+'/1.0+qa/'+name
const api='/api/v1/', endpoint=api+'retrievals'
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

const group=repo+'-group', preferred=repo+'-first'
const physical='/artifactory/'+repo+'/'+path
const virtual='/artifactory/'+group+'/'+path
let initial,checksum,missing
async function setup(){
  for(const key of [preferred,repo]){
    await direct(api+'repositories','POST',{key,type:'local',policy:'release'},201)
  }
  await direct(api+'repositories','POST',{key:group,type:'virtual',policy:'mixed',members:[preferred,repo]},201)
  await direct(physical,'PUT',Buffer.from(randomUUID()),201)
  for(let i=0;i<30;i++)await direct(physical,'HEAD',undefined,200)
  const hit=await direct(virtual,'GET',undefined,200)
  assert.equal(hit.headers()['x-depot-source'],repo)
  initial=hit.headers()['x-request-id']
  checksum=(await direct(virtual+'.sha1','HEAD',undefined,200)).headers()['x-request-id']
  // A later file in the first member must not retrospectively change the GET.
  await direct('/artifactory/'+preferred+'/'+path,'PUT',Buffer.from(randomUUID()),201)
  const later=await direct(virtual,'GET',undefined,200)
  assert.equal(later.headers()['x-depot-source'],preferred)
  missing=(await direct(virtual+'.absent','GET',undefined,404)).headers()['x-request-id']
  assert(initial&&checksum&&missing)
  await direct(api+'users','POST',reader,201)
  created=true
}

async function exercise(ctx,width,account){
  const page=await ctx.newPage()
  const isAdmin=account===admin
  page.setDefaultTimeout(12000)
  const errors=[]
  let stage='Anmeldung'
  page.on('pageerror',e=>errors.push(e.name))
  page.on('response',response=>{
    if(response.status()>=400)errors.push(response.status())
  })
  const button=name=>pick(page,name)
  const rows=page.locator('.retrieval-list tbody tr')
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('.activity-panel,.activity-toolbar,.activity-active,.activity-filters,.activity-page,.activity-results,dialog[open],.retrieval-steps,.retrieval-data,.retrieval-overview,.retrieval-list')]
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
    const dialog=page.getByRole('dialog')
    const detail=page.getByRole('dialog',{name:'Abrufdetails',exact:true})
    const link=dialog.getByRole('link',{name:'Abrufe anzeigen',exact:true})
    const search=page.getByRole('searchbox',{name:'Abrufe durchsuchen'})
    const open=rows.locator('.retrieval-open').first()
    const exact=requestId=>'#retrievals?'+new URLSearchParams({requestId})
    const file=async()=>{
      await visit('#artifacts?'+new URLSearchParams({repo,q:path}))
      await button(name).click()
      await dialog.locator('.activity-links').waitFor()
    }
    const nav=page.getByRole('link',{name:'Abrufe',exact:true})
    if(isAdmin){
      stage='Admin-Navigation und Filter'
      if(width<600)await button('Menü öffnen').click()
      await load(()=>nav.click())
      assert.equal(await page.evaluate(()=>document.activeElement?.tagName),'H1')
      const subset=await load(()=>search.fill(repo),q=>q.get('q')===repo)
      assert(subset.next)
      await fit()
      await button('Nächste Seite').focus()
      const more=await load(()=>page.keyboard.press('Enter'),q=>q.get('before')===subset.next)
      assert(!more.items.some(entry=>subset.items.some(item=>item.id===entry.id)))
      assert.equal(await page.evaluate(()=>document.activeElement?.className),'activity-results')
      await load(()=>button('Vorherige Seite').click(),q=>!q.has('before'))
      stage='Repository als angefragtes Ziel'
      await visit('#repositories?setup='+group)
      const targets=await load(()=>link.click(),q=>q.get('repo')===group)
      assert.equal(targets.items.length,4)
      assert(targets.items.every(e=>e.repo===group))
      stage='Abruf der Datei aus früherer Quelle'
      await file()
      await fit()
      const hits=await load(()=>link.click(),q=>q.get('source')===repo&&q.get('path')===path)
      assert(hits.items.every(e=>e.source===repo&&e.path===path))
      assert(hits.items.some(e=>e.requestId===initial))
      await button('Weitere Filter').click()
      const field=key=>page.locator('.retrieval-filters').getByLabel(key,{exact:true})
      await field('Anfrage-ID').fill(initial)
      await page.getByRole('combobox',{name:'Methode',exact:true}).selectOption('GET')
      await field('Angefragtes Repository').fill(group)
      await field('HTTP-Status').fill('200')
      await field('Ausgeführt von').fill(username)
      assert.equal(await field('Quelle').inputValue(),repo)
      assert.equal(await field('Pfad').inputValue(),path)
      await fit()
      const filtered=await load(()=>button('Filter anwenden').click(),
        q=>q.get('requestId')===initial&&q.get('actor')===username&&q.get('repo')===group&&q.get('source')===repo&&
          q.get('path')===path&&q.get('method')==='GET'&&q.get('status')==='200'&&!q.has('before'))
      assert.equal(filtered.items.length,1)
      assert.equal(filtered.items[0].source,repo)
      const outcome=page.getByRole('combobox',{name:'Ergebnis',exact:true})
      await load(()=>outcome.selectOption('LOCAL'),q=>q.get('outcome')==='LOCAL')
      await fit()
      stage='Suchweg und JSON'
      await open.focus()
      await page.keyboard.press('Enter')
      await detail.waitFor()
      assert.deepEqual(await detail.locator('.retrieval-steps li strong').allTextContents(),[group,preferred,repo])
      assert((await detail.innerText()).includes(initial))
      await detail.locator('summary').first().click()
      await fit()
      const [report]=await Promise.all([page.waitForEvent('download'),button('Bericht speichern').click()])
      const data=JSON.parse(await readFile(await report.path(),'utf8'))
      assert.equal(data.requestId,initial)
      assert.equal(data.source,repo)
      assert.deepEqual(data.steps.map(step=>step.result),['ACCEPTED','MISS','LOCAL'])
      await report.delete()
      await page.keyboard.press('Escape')
      await detail.waitFor({state:'hidden'})
      assert(await open.evaluate(el=>document.activeElement===el))
      stage='Prüfsumme und HEAD'
      const sidecar=await load(()=>visit(exact(checksum)),q=>q.get('requestId')===checksum)
      assert.equal(sidecar.items[0].checksum,'sha1')
      await open.click()
      await detail.getByText('SHA-256 der Basisdatei',{exact:true}).waitFor()
      await detail.getByText('HEAD fragt nur die Antwortheader ab.').waitFor()
      await fit()
      await button('Zurück zur Liste').click()
      stage='Vom Fehlerprotokoll zum historischen Fehltreffer'
      await visit('#monitoring?action=errors')
      const error=page.locator('.failure-table tbody tr').filter({hasText:missing})
      const jump=error.getByRole('link',{name:'Abruf prüfen',exact:true})
      const fault=await load(()=>jump.click(),q=>q.get('requestId')===missing)
      assert.equal(fault.items[0].status,404)
      assert.equal(fault.items[0].outcome,'MISS')
      await open.click()
      await detail.getByText('HTTP 404',{exact:true}).waitFor()
      await fit()
      await page.keyboard.press('Escape')
      stage='Nicht protokollierter Abruf und Zurücksetzen'
      const absent=randomUUID()
      const empty=await load(()=>visit(exact(absent)),q=>q.get('requestId')===absent)
      assert.equal(empty.items.length,0)
      await page.getByText('Keine passenden Abrufe').waitFor()
      await load(()=>button('Zurücksetzen').click(),q=>q.size===1&&q.has('limit'))
      assert.equal(await page.evaluate(()=>location.hash),'#retrievals')
      assert.equal(await search.evaluate(el=>el===document.activeElement),true)
    }else{
      stage='Keine Diagnose für Lesekonten'
      assert.equal(await page.locator('a[href^="#retrievals"]').count(),0)
      let forbidden=false
      page.on('request',req=>{if(new URL(req.url()).pathname.startsWith(endpoint))forbidden=true})
      await file()
      assert.equal(await link.count(),0)
      await page.keyboard.press('Escape')
      await visit(exact(initial))
      await page.waitForFunction(()=>location.hash==='#repositories')
      assert.equal(await page.locator('.retrievals').count(),0)
      assert.equal(forbidden,false)
    }
    stage='Abmeldung'
    if(width<600)await button('Menü öffnen').click()
    if(ctx!==context){
      await button('Abmelden').click()
      await button('Anmelden').waitFor()
    }
    assert.deepEqual(errors,[])
    console.log('Abrufe',width,isAdmin?'Admin':'Lesekonto','OK')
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
