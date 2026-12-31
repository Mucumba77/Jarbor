// Node 24, Chrome, playwright-core, axe-core. Only on a dedicated local test instance.
// "setup" creates the first admin, normal mode changes only DEPOT_SCAN_DAYS and restores it.
// Neither mode restarts Jarbor. The configuration history remains available for review.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {lstat,mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const env=process.env,base=env.DEPOT_URL,setup=process.argv[2]==='setup'
assert(setup||process.argv.length===2)
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&new URL(base).origin===base)
const data=await realpath(env.DEPOT_DATA)
const marker=await lstat(join(data,'objects','.depot-store'))
assert(marker.isFile()&&marker.nlink===1)
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const folder=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','settings-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'review-'))
console.log(out)

async function run(browser,width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  const api='/api/v1/',settings=api+'settings',preview=settings+'/preview',apply=settings+'/apply'
  const headers={Origin:base,'X-Depot-UI':'1'}
  const area=page.locator('.settings'),dialog=page.locator('dialog[open]')
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const enter=async item=>{await item.focus();await page.keyboard.press('Enter')}
  const focus=async item=>page.waitForFunction(el=>document.activeElement===el,await item.elementHandle(),{timeout:3000})
  const next=()=>enter(button('Weiter',area))
  const days=page.locator('#DEPOT_SCAN_DAYS')
  let phase='Anmelden',errors=0,logged=false,allowedTicket='',baseline='',value=''
  const request=async(path,body)=>{
    const res=await sessionRequest(context, 'fetch', base+path,{method:body?'POST':'GET',headers,data:body,maxRedirects:0})
    assert.equal(res.status(),path.endsWith('/logout')?204:200,path)
    if(res.status()===204)return
    return res.json()
  }
  const audit=async label=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    const modal=!!(await dialog.count())
    const target=modal?dialog:area
    // Keep sticky navigation anchored at its real origin in full-page captures.
    if(!modal)await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:!modal})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.settings,.settings-body,.settings-fields,.settings-section,.settings-review,.settings-actions,.settings-values')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const violations=await target.evaluate(async el=>(await window.axe.run(el,
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations
      .map(v=>[v.id,v.nodes.map(n=>n.target)]))
    assert.deepEqual(violations,[])
  }
  const send=async(item,path,status=200)=>{
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===base+path)
    await enter(item)
    const result=await response
    assert.equal(result.status(),status,path)
    return status===200?result.json():undefined
  }
  const cancel=async()=>{
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
  }
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method()
    const block=()=>{errors++;return route.abort()}
    if(u.origin!==base||req.headers().authorization)return block()
    if(method==='GET')return route.continue()
    if(method!=='POST'||req.headers()['x-depot-ui']!=='1')return block()
    if(u.pathname===api+(setup?'auth/setup':'auth/login'))return route.continue()
    const body=req.postDataJSON()
    if(u.pathname===preview){
      if(!setup&&body.restore===baseline)return route.continue()
      if(!body.changes||body.secret||Object.keys(body.addCertificates??{}).length||body.removeCertificates?.length)return block()
      if(Object.keys(body.changes).every(k=>k==='DEPOT_SCAN_DAYS'&&[value,'0'].includes(body.changes[k])))return route.continue()
    }
    if(!setup&&u.pathname===apply&&allowedTicket&&body.ticket===allowedTicket)return route.continue()
    return block()
  })
  try{
    const auth=await request(api+'auth/status')
    assert.equal(auth.setup,setup)
    assert(auth.local&&!auth.authenticated)
    await page.goto(base)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    if(setup)await page.locator('#confirm').fill(env.DEPOT_PASSWORD)
    await button(setup?'Administratorkonto anlegen':'Anmelden').click()
    await page.locator('.workspace').waitFor()
    logged=true
    const ops=await request(api+'operations')
    assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
    const initial=await request(settings)
    assert(!initial.pending&&!initial.locked.includes('DEPOT_SCAN_DAYS'))
    baseline=initial.revision
    value=initial.saved.values.DEPOT_SCAN_DAYS==='24'?'25':'24'
    if(!setup){
      await page.goto(base+'/#settings')
      await enter(button('Einrichtung starten'))
    }
    phase='Einrichtungsassistent'
    await area.locator('.settings-steps [aria-current=step] button').filter({hasText:'Netzwerk'}).waitFor()
    for(const key of initial.locked.filter(k=>['DEPOT_BIND','DEPOT_PORT'].includes(k)))assert(await page.locator('#'+key).isDisabled())
    await audit('assistent')
    await next()
    await focus(area.getByRole('heading',{name:'Zertifikate',exact:true}))
    await audit('zertifikate')
    await page.locator('#settings-pem').setInputFiles({name:'invalid.pem',mimeType:'text/plain',buffer:Buffer.from('No PEM')})
    await area.getByRole('alert').waitFor()
    await next()
    await focus(area.getByRole('heading',{name:'Firmenanmeldung',exact:true}))
    const oidc=area.getByRole('checkbox',{name:/Firmenanmeldung aktivieren/})
    if(await oidc.isEnabled()&&!(await oidc.isChecked())){
      await oidc.check()
      await page.locator('#DEPOT_OIDC_ISSUER').fill('https://login.example.org/realms/firma')
      await page.locator('#DEPOT_OIDC_CLIENT_ID').fill('jarbor')
      await page.locator('#DEPOT_OIDC_ORIGIN').fill('https://jarbor.example.org')
      if(initial.groups.length){
        await enter(button('Gruppe zuordnen'))
        await area.getByLabel('Externe Gruppe 1').fill('engineering')
        await area.getByLabel('Jarbor-Gruppe 1').selectOption(initial.groups[0])
      }
      await audit('firmenanmeldung')
      const secret=page.locator('#settings-secret')
      await secret.fill(randomUUID())
      await oidc.uncheck()
      await oidc.check()
      assert.equal(await secret.inputValue(),'')
      await oidc.uncheck()
    }
    await next()
    await focus(area.getByRole('heading',{name:'Freigaben für Builds',exact:true}))
    const result=await send(button('Einrichtung prüfen'),preview)
    assert.equal(result.ticket,'')
    await enter(button('Einrichtung abschließen',dialog))
    await dialog.getByRole('link',{name:'Repositories öffnen'}).waitFor()
    await cancel()
    assert.equal((await request(settings)).revision,baseline)
    if(setup){
      assert.equal(errors,0)
      console.log('Erstkonto öffnet den Assistenten. Keine Änderung der Vorgaben, lokale Sitzung aktiv.')
      return
    }

    phase='Prüfung und Wechsel zwischen Bereichen'
    await days.fill('0')
    await send(button('Änderungen prüfen',area),preview,400)
    await dialog.getByRole('alert').waitFor()
    await cancel()
    await days.fill(value)
    await enter(button('Verwerfen',area))
    await enter(button('Abbrechen',dialog))
    assert.equal(await days.inputValue(),value)
    await enter(button('Netzwerk',area))
    await audit('netzwerk')
    await enter(area.locator('.settings-nav button').filter({hasText:'Freigaben'}))
    assert.equal(await days.inputValue(),value)
    await audit('freigaben')
    const check=button('Änderungen prüfen',area)
    const plan=await send(check,preview)
    assert(plan.ticket&&plan.pending&&plan.changes.length===1&&plan.changes[0].field==='DEPOT_SCAN_DAYS')
    assert.equal(plan.changes[0].after,value)
    await button('Speichern',dialog).waitFor()
    await audit('vorschau')
    await cancel()
    await focus(check)
    assert.equal((await request(settings)).revision,baseline)

    phase='Speichern und Neustarthinweis'
    const ready=await send(check,preview)
    assert.equal(ready.changes.length,1)
    allowedTicket=ready.ticket
    const saved=await send(button('Speichern',dialog),apply)
    allowedTicket=''
    assert(saved.pending&&saved.saved.values.DEPOT_SCAN_DAYS===value)
    assert.deepEqual(saved.active,initial.active)
    await area.getByText('Neustart ausstehend',{exact:true}).waitFor()

    phase='Rücknahme im Verlauf'
    await enter(button('Verlauf',area))
    const rows=dialog.locator('.settings-history > li')
    await rows.nth(1).waitFor()
    await audit('verlauf')
    const undo=await send(button('Rücknahme prüfen',rows.nth(1)),preview)
    assert(undo.ticket&&!undo.pending&&undo.changes.length===1&&undo.changes[0].field==='DEPOT_SCAN_DAYS')
    allowedTicket=undo.ticket
    const restored=await send(button('Stand übernehmen',dialog),apply)
    allowedTicket=''
    assert(!restored.pending)
    assert.deepEqual(restored.saved,initial.saved)
    await area.getByText('Konfiguration aktiv',{exact:true}).waitFor()

    phase='Revisionskonflikt und Neu laden'
    await days.fill(value)
    const obsolete=await send(check,preview)
    const other=await request(preview,{revision:restored.revision,changes:{DEPOT_SCAN_DAYS:value}})
    assert(other.ticket&&other.changes.length===1)
    const changed=await request(apply,{ticket:other.ticket})
    const previous=await request(preview,{revision:changed.revision,restore:restored.revision})
    assert(previous.ticket&&previous.changes.length===1&&!previous.pending)
    const back=await request(apply,{ticket:previous.ticket})
    assert.deepEqual(back.saved,initial.saved)
    allowedTicket=obsolete.ticket
    await send(button('Speichern',dialog),apply,409)
    allowedTicket=''
    await enter(button('Neu laden',dialog))
    await enter(button('Verwerfen und neu laden',dialog))
    await dialog.waitFor({state:'hidden'})
    assert.equal(await days.inputValue(),initial.saved.values.DEPOT_SCAN_DAYS)
    assert.equal(errors,0)
    console.log(width+' px · Assistent, Bereiche, Validierung, Vorschau, Speicherung, Rücknahme, Konflikt, Fokus und axe OK')
  }catch(error){
    console.error(width+' px · '+phase)
    if(logged)await page.screenshot({path:join(out,width+'-error.png')}).catch(()=>{})
    throw error
  }finally{
    try{if(logged)await request(api+'auth/logout',{})}
    finally{await context.close()}
  }
}

const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
try{
  if(setup)await run(browser,1440,940)
  else for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(browser,w,h)
}finally{await browser.close()}
