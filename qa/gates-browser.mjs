// Node 24, playwright-core, Chrome and axe-core, dedicated local test server only.
// Configure qa-gate-ui-local in DEPOT_RELEASE_REPOS. Test repositories and builds
// stay in the disposable fixture for follow-up checks. No external traffic.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const env=process.env,base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&new URL(base).origin===base)
const data=await realpath(env.DEPOT_DATA)
assert((await lstat(join(data,'objects','.depot-store'))).isFile())
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const folder=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','gate-review')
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
  const id=randomUUID().slice(0,8),repo='stage-'+id,other='test-'+id,target='qa-gate-ui-local'
  const path='org/qa/'+id+'/routenplaner/2.0/routenplaner-2.0.jar'
  const content=Buffer.from('routenplaner-'+id),sha256=createHash('sha256').update(content).digest('hex')
  const api='/api/v1/',builds=api+'builds'
  const gate=page.locator('.gate'),dialog=page.locator('dialog[open]')
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const enter=async item=>{await item.focus();await page.keyboard.press('Enter')}
  const focus=async item=>page.waitForFunction(el=>document.activeElement===el,await item.elementHandle(),{timeout:3000})
  const visibleFocus=async()=>assert(await page.evaluate(()=>{
    const {top,bottom}=document.activeElement.getBoundingClientRect()
    const area=document.querySelector('dialog[open]').getBoundingClientRect()
    return top>=area.top&&bottom<=area.bottom
  }),'Das fokussierte Element muss vollständig im Dialog sichtbar sein.')
  const headers={Origin:base,'X-Depot-UI':'1'}
  let phase='Anmelden',errors=0,build='',logged=false
  const request=async(method,path,status,body)=>{
    assert(path.startsWith(api)||path.startsWith('/artifactory/'))
    const res=await sessionRequest(context, 'fetch', base+path,{method,headers,data:body,maxRedirects:0})
    assert.equal(res.status(),status,method+' '+path+' → HTTP '+res.status())
    if(status===204||status===404)return
    return path.startsWith(api)?res.json():res.body()
  }
  const audit=async label=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.screenshot({path:join(out,width+'-'+label+'.png')})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.gate,.gate-file,.gate-note,.gate-form,.gate-findings,.gate-summary,.gate-facts')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const violations=await page.evaluate(async()=>(await window.axe.run(document.querySelector('dialog[open]')||document.querySelector('.gate,table.trash'),
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations
      .map(v=>[v.id,v.nodes.map(n=>n.target)]))
    assert.deepEqual(violations,[])
  }
  const send=async(label,suffix,status=200)=>{
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===base+build+suffix)
    await enter(button(label,dialog))
    const result=await response
    assert.equal(result.status(),status,label)
    return result.json()
  }
  const cancel=async()=>{
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
  }
  const status=async state=>gate.locator('.gate-file[data-state="'+state+'"]').waitFor()
  const promotion=async()=>{
    await enter(button('Build freigeben'))
    const select=dialog.getByRole('combobox',{name:'Ziel-Repository'})
    await select.selectOption(target)
    await dialog.locator('.gate-note').waitFor()
    return select
  }
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method()
    const block=()=>{errors++;return route.abort()}
    if(u.origin!==base||req.headers().authorization)return block()
    if(method==='GET')return route.continue()
    if(method!=='POST'||req.headers()['x-depot-ui']!=='1')return block()
    if(u.pathname===api+'auth/login')return route.continue()
    if(build&&[build+'/checks',build+'/decision'].includes(u.pathname)&&req.postDataJSON().sha256===sha256)return route.continue()
    if(build&&[build+'/preview',build+'/promote'].includes(u.pathname)&&req.postDataJSON().targetRepo===target)return route.continue()
    if(build&&[api+'artifacts/preview',api+'artifacts/apply'].includes(u.pathname)){
      const item=req.postDataJSON()
      if(item.repo===target&&item.path===path&&item.expectedSha256===sha256&&item.scope==='version'&&
        (item.action==='delete'||(u.pathname.endsWith('/preview')&&item.action==='move'&&item.targetRepo===other)))return route.continue()
    }
    return block()
  })
  try{
    await page.goto(base)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    logged=true
    const ops=await request('GET',api+'operations',200)
    assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
    const overview=await request('GET',api+'overview',200)
    assert.equal(overview.role,'admin')
    phase='Build einrichten'
    for(const key of [repo,other,target]){
      const current=overview.repositories.find(r=>r.key===key)
      if(current)assert(key===target&&current.enabled&&current.type==='local'&&current.policy==='release')
      else await request('POST',api+'repositories',201,{key,type:'local',policy:'release'})
    }
    await request('PUT','/artifactory/'+repo+'/'+path,201,content)
    const info=await request('POST',builds,201,{name:'Hafenportal',number:'42-'+id,artifacts:[{
      module:'org.qa:routenplaner:2.0',repo,path,sha256
    }],dependencies:[]})
    build=builds+'/'+info.build.id
    const current=()=>request('GET',build+'/checks',200)
    const before=await current()
    assert(before.targets.includes(target)&&!before.targets.includes(other)&&before.status==='missing')
    await page.goto(base+'/#builds?id='+info.build.id)
    await page.reload()
    phase='Fehlende Prüfung und Zielwechsel'
    await enter(button('Prüfung ansehen'))
    await enter(gate.locator('summary'))
    await gate.getByText(sha256,{exact:true}).waitFor()
    await status('warn')
    const select=await promotion()
    assert.equal(await button('Vorschau',dialog).count(),0)
    await select.selectOption(other)
    assert(await button('Vorschau',dialog).isEnabled())
    await cancel()
    await focus(button('Build freigeben'))

    phase='Import mit abweichender Prüfsumme'
    const open=button('Scannerbericht importieren',gate)
    await enter(open)
    const input=dialog.locator('input[type="file"]')
    await focus(input)
    const json=dialog.getByRole('textbox',{name:'Bericht als JSON'})
    const finding={id:'CVE-2026-12345',severity:'high'}
    const report={scanner:'Jarbor QS',scannedAt:new Date(Date.now()-60000).toISOString(),
      licenses:['Apache-2.0'],vulnerabilities:[finding]}
    await json.fill(JSON.stringify({...report,sha256:'0'.repeat(64)}))
    await enter(button('Bericht prüfen',dialog))
    await dialog.getByRole('alert').filter({hasText:'SHA-256'}).waitFor()
    await json.fill('{"vulnerabilities":[],'+JSON.stringify({...report,sha256}).slice(1))
    await enter(button('Bericht prüfen',dialog))
    await dialog.getByRole('alert').filter({hasText:'Doppelte Feldnamen'}).waitFor()
    assert.equal((await current()).status,'missing')
    phase='Scannerbericht aus Datei'
    await input.setInputFiles({name:'report.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...report,sha256}))})
    await page.waitForFunction(hash=>document.querySelector('.gate-form textarea')?.value.includes(hash),sha256)
    await enter(button('Bericht prüfen',dialog))
    await dialog.getByText('Hoch · '+finding.id).waitFor()
    await visibleFocus()
    await audit('import')
    const blocked=await send('Bericht übernehmen','/checks')
    assert.equal(blocked.status,'blocked')
    await dialog.waitFor({state:'hidden'})
    await focus(open)
    await status('block')
    await gate.getByText('Hoch · '+finding.id).waitFor()
    await gate.evaluate(el=>el.scrollIntoView({block:'start'}))
    await audit('pruefung')
    await promotion()
    assert.equal(await button('Vorschau',dialog).count(),0)
    await audit('gesperrt')
    await enter(button('Prüfung öffnen',dialog))
    await dialog.waitFor({state:'hidden'})
    await focus(gate.locator('summary'))
    phase='Konkurrierende Entscheidung'
    const lock=button('Freigabe sperren',gate)
    await enter(lock)
    const reason=dialog.getByRole('textbox',{name:'Grund der Sperre'})
    await focus(reason)
    await reason.fill('Rücksprache zur Lizenz nötig')
    const scanned=await request('POST',build+'/checks',200,{sha256,revision:blocked.files[0].revision,
      report:{...report,scannedAt:new Date(Date.now()-30000).toISOString()}})
    assert.equal(scanned.status,'blocked')
    await send('Freigabe sperren','/decision',409)
    await enter(button('Prüfung neu laden',dialog))
    await dialog.waitFor({state:'hidden'})
    await gate.locator('.gate-tools button:enabled').waitFor()
    phase='Manuelle Sperre über erneuten Import hinweg'
    await enter(lock)
    await reason.fill('Lizenznachweis fehlt')
    const manual=await send('Freigabe sperren','/decision')
    assert.equal(manual.files[0].blockReason,'Lizenznachweis fehlt')
    await dialog.waitFor({state:'hidden'})
    await enter(open)
    await json.fill(JSON.stringify({...report,sha256,scannedAt:new Date().toISOString(),vulnerabilities:[]}))
    await enter(button('Bericht prüfen',dialog))
    const newer=await send('Bericht übernehmen','/checks')
    assert.equal(newer.status,'blocked')
    await dialog.waitFor({state:'hidden'})
    await gate.getByText('Lizenznachweis fehlt',{exact:true}).first().waitFor()
    await enter(button('Sperre aufheben',gate))
    const cleared=await send('Sperre aufheben','/decision')
    assert.equal(cleared.status,'passed')
    await dialog.waitFor({state:'hidden'})
    await status('pass')
    phase='Geschützte Freigabe mit Bytevergleich'
    await request('GET','/artifactory/'+target+'/'+path,404)
    await promotion()
    const plan=await send('Vorschau','/preview')
    assert.deepEqual(plan.paths,[path])
    await focus(button('Abbrechen',dialog))
    await visibleFocus()
    assert(await dialog.evaluate(el=>{
      const area=el.getBoundingClientRect(),footer=el.querySelector('footer').getBoundingClientRect()
      return footer.top>=area.top&&footer.bottom<=area.bottom
    }),'Alle Aktionen der Vorschau müssen gleichzeitig sichtbar sein.')
    await audit('freigabe')
    await page.keyboard.press('Tab')
    await focus(button('Zurück',dialog))
    await page.keyboard.press('Tab')
    await focus(button('Freigabe bestätigen',dialog))
    await visibleFocus()
    await send('Freigabe bestätigen','/promote')
    await dialog.waitFor({state:'hidden'})
    await page.locator('.build-promotions').getByText(target).waitFor()
    for(const key of [repo,target])assert.deepEqual(await request('GET','/artifactory/'+key+'/'+path,200),content)
    phase='Geschützte Quelle vor Verschieben und Löschen'
    const folder=path.slice(0,path.lastIndexOf('/'))
    await page.goto(base+'/#artifacts?'+new URLSearchParams({repo:target,path:folder}))
    const openFile=button('routenplaner-2.0.jar',page.locator('table.artifacts'))
    for(const action of ['Verschieben','Löschen']){
      await enter(openFile)
      await enter(button(action,dialog))
      await dialog.getByText(/Freigabeschutz aktiv/).waitFor()
      await enter(button('Ganze Version',dialog))
      if(action==='Verschieben')await dialog.getByLabel('Ziel-Repository').selectOption(other)
      await enter(button('Vorschau',dialog))
      await dialog.getByText(/nicht wiederhergestellt werden/).waitFor()
      await button('Zurück',dialog).waitFor()
      assert.doesNotMatch(await dialog.innerText(),/wiederherstellbar|Wiederherstellung der Quelle/)
      if(action==='Verschieben')await cancel()
    }
    phase='Papierkorb ohne gesperrte Aktion'
    await enter(button('In den Papierkorb',dialog))
    await dialog.waitFor({state:'hidden'})
    await request('GET','/artifactory/'+target+'/'+path,404)
    assert.deepEqual(await request('GET','/artifactory/'+repo+'/'+path,200),content)
    await enter(button('Papierkorb'))
    const row=page.locator('table.trash tbody tr').filter({hasText:folder})
    await row.getByText(/Wiederherstellung durch Freigabeschutz gesperrt/).waitFor()
    assert.equal(await button('Wiederherstellen',row).count(),0)
    await row.scrollIntoViewIfNeeded()
    await audit('papierkorb')
    assert.equal(errors,0)
    console.log(width+' px · Hashbindung, Befund, Zielwechsel, Revisionskonflikt, Sperre, erneute Prüfung, Freigabe, Papierkorb, Fokus und axe OK')
  }catch(error){
    console.error(width+' px · '+phase)
    await page.screenshot({path:join(out,width+'-error.png')}).catch(()=>{})
    throw error
  }finally{
    if(logged)await request('POST',api+'auth/logout',204,{})
    await context.close()
  }
}

const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
try{
  for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(browser,w,h)
}finally{await browser.close()}
