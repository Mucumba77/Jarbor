// Run on a loopback QA installation with DEPOT_IMPACT_ID from qa/impact.mjs.
// Never send actual uploads or destructive requests. Simulate a competing snapshot overwrite.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const env=process.env, server=new URL(env.DEPOT_URL), id=env.DEPOT_IMPACT_ID
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&/^qa-impact-[a-f0-9]{8}$/.test(id))
assert(['http:','https:'].includes(server.protocol)&&server.hostname==='127.0.0.1'&&server.origin===env.DEPOT_URL)
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const base=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','impact-review')
await mkdir(base,{recursive:true})
assert.equal(await realpath(base),base)
const out=await mkdtemp(join(base,'review-'))
console.log(out)
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
const api='/api/v1/', impact=api+'artifacts/impact', preview=api+'artifacts/preview'
const repo=id+'-local', prefix='com/firma/'+id+'/', file='seekarten-1.0.jar', path=prefix+'seekarten/1.0/'+file
const snapshot=prefix+'seekarten/1.1-SNAPSHOT/seekarten-1.1-SNAPSHOT.jar'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const hash=sha('Karten '+id), old=sha('Entwurf '+id)
const url=server.origin+'/#artifacts?'+new URLSearchParams({repo,q:path})
async function run(width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    serviceWorkers:'block',isMobile:width<600,hasTouch:width<600})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  const modal=page.locator('dialog[open]'),view=modal.locator('.impact')
  const button=(name,root=modal)=>root.getByRole('button',{name,exact:true})
  const trigger=button('Auswirkungen prüfen'),search=view.getByRole('searchbox')
  const back=button('Zurück',view), start=button('Auswahl prüfen',view),edit=button('Auswahl ändern',view)
  const result=view.locator('.impact-result'),profiles=view.getByLabel('Profile',{exact:true})
  const assertFocus=async item=>{
    await item.waitFor()
    await page.waitForFunction(el=>document.activeElement===el,await item.elementHandle(),{timeout:3000})
  }
  const enter=async item=>{await item.focus();await page.keyboard.press('Enter')}
  const escape=()=>page.keyboard.press('Escape')
  const audit=async label=>{
    await page.screenshot({path:join(out,width+'-'+label+'.png')})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.impact,.impact li,.impact .impact-info,.impact-replace,.impact-entry')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const violations=await page.evaluate(async()=>(await window.axe.run('dialog[open]',
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>v.id))
    assert.deepEqual(violations,[])
  }
  const pick=async name=>{
    await search.fill(prefix+name+'/')
    const box=view.getByRole('checkbox',{name:new RegExp(name+'-1[.]0[.]pom')})
    await box.waitFor()
    await box.focus()
    await page.keyboard.press('Space')
    assert(await box.isChecked())
  }
  const calculate=async counts=>{
    const response=page.waitForResponse(r=>new URL(r.url()).pathname===impact,{timeout:85000})
    await enter(start)
    const received=await response
    if(received.status()!==200){
      const {message}=await received.json().catch(()=>({}))
      assert.fail('Auswirkungsanalyse '+received.status()+' '+(message||'kein Fehlertext'))
    }
    await assertFocus(result.locator('h3'))
    assert.deepEqual(await result.locator('.impact-totals dd').allTextContents(),counts)
    assert.equal(await result.locator('.impact-build').count(),2)
    assert.match(await result.innerText(),/Weitere Projekte können betroffen sein/)
    assert.match(await result.innerText(),/POM-Index ist unvollständig/)
  }
  let phase='Anmelden',errors=0,staleUpload=0,previews=0,logged=false,simulate='',pendingId,aborted=false
  const release=Promise.withResolvers()
  page.on('pageerror',()=>errors++)
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method()
    const block=()=>{errors++;return route.abort()}
    if(u.origin!==server.origin||req.headers().authorization)return block()
    if(method==='GET'&&simulate==='lazy'&&/^\/assets\/UploadForm-[\w-]+\.js$/.test(u.pathname))
      return route.fulfill({status:503,body:'QA'})
    if(method==='GET')return route.continue()
    if(req.headers()['x-depot-ui']!=='1')return block()
    if(method==='POST'&&[api+'auth/login',api+'auth/logout'].includes(u.pathname))return route.continue()
    if(method==='POST'&&u.pathname===preview){
      const params=req.postDataJSON()
      if(params.expectedSha256!==hash||params.path!==path||params.repo!==repo)return block()
      previews++
      return route.continue()
    }
    if(method==='POST'&&u.pathname===impact){
      const {target,projects,requestId}=req.postDataJSON()
      if(!/^[a-f0-9-]{36}$/.test(requestId)||target.repo!==repo||target.path!==path||target.sha256!==hash||
        projects.length>6||!projects.every(p=>p.repo===repo&&p.path.startsWith(prefix)))return block()
      if(simulate==='cancel'){
        pendingId=requestId
        await release.promise
        return route.abort().catch(()=>{})
      }
      if(simulate==='stale')return route.fulfill({status:409,json:{message:'Geänderte Auswahl'}})
      return route.continue()
    }
    if(method==='DELETE'&&pendingId&&u.pathname===impact+'/'+pendingId){
      aborted=true
      release.resolve()
      return route.fulfill({status:204})
    }
    if(method==='PUT'&&u.pathname==='/artifactory/'+repo+'/'+snapshot&&req.headers()['x-depot-expected-sha256']===old){
      staleUpload++
      return route.fulfill({status:412,json:{message:'Inzwischen ersetzt'}})
    }
    return block()
  })
  try{
    await page.goto(server.href)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden',page).click()
    await page.locator('.workspace').waitFor()
    logged=true
    await page.goto(url)
    await page.locator('table.artifacts tbody tr').filter({hasText:repo}).getByRole('button',{name:file,exact:true}).click()
    phase='Mehrfachauswahl'
    await enter(trigger)
    await assertFocus(back)
    assert(await start.isDisabled())
    await search.fill(prefix)
    await button('Nächste Seite',view).click()
    await assertFocus(view.locator('.impact-finder [role=status]'))
    await button('Vorherige Seite',view).click()
    for(const name of ['hafenportal','leitstelle','werft','atlas'])await pick(name)
    await profiles.fill('flotte, !flotte')
    assert(await start.isDisabled())
    await profiles.fill('')
    await audit('auswahl')
    phase='Ergebnis'
    await calculate(['2','2','1'])
    await audit('ergebnis')
    const portal=result.locator('details').filter({hasText:'hafenportal-1.0.pom'}).first()
    await enter(portal.locator('summary'))
    assert.match(await portal.innerText(),/routenplaner/)
    const source=portal.locator('.pom-open')
    await enter(source)
    await modal.locator('.pom-code').waitFor()
    await escape()
    await assertFocus(source)
    await enter(edit)
    assert.equal(await result.count(),0)
    assert.equal(await view.locator('.impact-picked li').count(),4)
    phase='Profilwechsel'
    await profiles.fill('flotte')
    await calculate(['1','2','1'])
    assert.match(await result.innerText(),/Andere Version ausgewählt · 2[.]0/)
    await enter(result.locator('[data-kind=open] summary'))
    await audit('offen')
    await edit.click()
    phase='Abbruch'
    simulate='cancel'
    const sent=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname===impact)
    await enter(start)
    const stop=button('Prüfung abbrechen')
    await assertFocus(stop)
    const sentId=(await sent).postDataJSON().requestId
    const deleted=page.waitForResponse(r=>new URL(r.url()).pathname===impact+'/'+sentId)
    await enter(stop)
    assert.equal((await deleted).status(),204)
    assert(aborted)
    await view.getByText(/Prüfung abgebrochen/).waitFor()
    assert.equal(await profiles.inputValue(),'flotte')
    assert.equal(await result.count(),0)
    await audit('abbruch')
    simulate='stale'
    await start.click()
    await view.getByText(/kein vollständiges Ergebnis.*erneut/).waitFor()
    assert.equal(await result.count(),0)
    await escape()
    await assertFocus(trigger)
    phase='Vorschau'
    await button('Löschen').click()
    await button('Vorschau').click()
    await button('In den Papierkorb').waitFor()
    assert.equal(previews,1)
    await trigger.click()
    await assertFocus(back)
    await escape()
    await assertFocus(trigger)
    await button('Abbrechen').click()
    await modal.waitFor({state:'hidden'})
    phase='Verschieben'
    await page.locator('table.artifacts tbody tr').filter({hasText:repo}).getByRole('button',{name:file,exact:true}).click()
    await button('Verschieben').click()
    await button('Ganze Version').click()
    await trigger.click()
    await view.getByText(/übrigen Dateien der Version/).waitFor()
    await escape()
    await assertFocus(trigger)
    await button('Abbrechen').click()
    await modal.waitFor({state:'hidden'})
    phase='Snapshot'
    await button('Datei hochladen',page).click()
    await modal.locator('input[type=file]').setInputFiles({name:'seekarten-1.1-SNAPSHOT.jar',mimeType:'application/octet-stream',buffer:Buffer.from('QA')})
    await modal.getByLabel('Zielpfad mit Dateiname',{exact:false}).fill(snapshot)
    await button('Hochladen').click()
    await trigger.waitFor()
    assert.equal(staleUpload,0)
    await audit('snapshot')
    await trigger.click()
    await assertFocus(back)
    assert.match(await view.innerText(),/1[.]1-SNAPSHOT/)
    await escape()
    await assertFocus(trigger)
    await button('Snapshot ersetzen').click()
    await modal.getByText(/Datei am Ziel hat sich geändert/).waitFor()
    assert.equal(staleUpload,1)
    assert.equal(await button('Snapshot ersetzen').count(),0)
    await escape()
    await assertFocus(button('Datei hochladen',page))
    if(width===1440){
      phase='Upload-Modul nicht erreichbar'
      simulate='lazy'
      await page.reload()
      const upload=button('Datei hochladen',page)
      await enter(upload)
      await modal.getByText(/Uploadformular konnte nicht geladen werden/).waitFor()
      await escape()
      await assertFocus(upload)
    }
    assert.equal(errors,0)
    console.log(width+' px · Mehrfachauswahl, Profilwechsel, Quellen, Abbruch, Konflikte, Aktionsvorschau, Snapshot-Schutz und axe OK')
  }catch(e){
    console.error(width+' px · '+phase)
    await page.screenshot({path:join(out,width+'-error.png')}).catch(()=>{})
    throw e
  }finally{
    release.resolve()
    if(logged)await sessionRequest(context, 'post', server.origin+api+'auth/logout',{headers:{Origin:server.origin,'X-Depot-UI':'1'},data:{}})
    await context.close()
  }
}
try{
  for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(w,h)
}finally{await browser.close()}
