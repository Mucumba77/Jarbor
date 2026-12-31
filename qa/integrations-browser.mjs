// Isolated Windows/Linux fixture with embedded database, Chrome, Node 24, keytool, playwright-core and axe-core.
// Enable localhost:18445 in DEPOT_WEBHOOK_HOSTS and DEPOT_PRIVATE_HOSTS. Run serially.
// Uses only a fresh local repository per width. The repositories are left for fixture disposal.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {lstat,mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {withReceiver} from './fixtures/receiver.mjs'

const env=process.env,base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&isAbsolute(env.DEPOT_DATA))
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&new URL(base).origin===base)
const data=await realpath(env.DEPOT_DATA)
assert((await lstat(join(data,'objects','.depot-store'))).isFile())
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const folder=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','webhook-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'review-'))
console.log(out)
const id=randomUUID().slice(0,8),certificate='ui-'+id+'.pem',port=18445
const url='https://localhost:'+port+'/ci/'+id,secret=randomUUID()
const api='/api/v1/',hooks=api+'webhooks'
const deliveries=[]
let receivingError=false
async function receive(req,res){
  try{
    assert.equal(req.method,'POST')
    assert.equal(req.url,new URL(url).pathname)
    const body=[]
    for await(const chunk of req)body.push(chunk)
    const event=JSON.parse(Buffer.concat(body))
    const {headers}=req
    assert.equal(headers['x-jarbor-event-id'],event.id)
    const mac=createHmac('sha256',secret).update(headers['x-jarbor-timestamp']+'.'+event.id+'.').update(Buffer.concat(body))
    assert(headers['x-jarbor-signature']==='sha256='+mac.digest('hex'))
    const first=deliveries.every(d=>d.id!==event.id)
    deliveries.push(event)
    res.writeHead(first&&event.type==='artifact.deployed'?422:204).end()
  }catch{receivingError=true;res.writeHead(400).end()}
}

async function run(browser,width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  let errors=0,phase='Anmeldung',logged=false,ownRepo=false
  const repo='qa-web-'+width+'-'+id,name='Release-Pipeline',other='Paketprüfung'
  const file='seekarten-1.0.jar',path='org/qa/seekarten/1.0/'+file
  const view=page.locator('.integrations'),dialog=page.locator('dialog[open]')
  const button=(name,root=view)=>root.getByRole('button',{name,exact:true})
  const enter=async item=>{await item.focus();await page.keyboard.press('Enter')}
  const focus=async item=>page.waitForFunction(el=>document.activeElement===el,await item.elementHandle(),{timeout:3000})
  const audit=async label=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.screenshot({path:join(out,width+'-'+label+'.png')})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.integrations,.integrations .panel,.hook-detail,.hook-event,.hook-info,.hook-form')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const violations=await page.evaluate(async()=>(await window.axe.run(document.querySelector('dialog[open]')||document.querySelector('.integrations'),
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations
      .map(v=>[v.id,v.nodes.map(n=>n.target)]))
    assert.deepEqual(violations,[])
  }
  const request=async(method,path,status,body)=>{
    const headers={Origin:base,'X-Depot-UI':'1'}
    const response=await sessionRequest(context, 'fetch', base+path,{method,headers,data:body,maxRedirects:0})
    assert.equal(response.status(),status,method+' '+path+' → HTTP '+response.status())
    const text=await response.text()
    assert(!text.includes(secret))
    return text?JSON.parse(text):null
  }
  const list=()=>request('GET',hooks,200)
  const apply=async(action,status)=>{
    const result=page.waitForResponse(r=>r.request().method()!=='GET'&&new URL(r.url()).pathname.startsWith(hooks))
    await enter(button(action,dialog))
    assert.equal((await result).status(),status)
    await dialog.waitFor({state:'hidden'})
    await page.locator('.hook-history > header button:enabled').waitFor()
  }
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method()
    const block=()=>{errors++;return route.abort()}
    if(u.origin!==base||req.headers().authorization)return block()
    if(method==='GET')return route.continue()
    if(req.headers()['x-depot-ui']!=='1')return block()
    if(method==='POST'&&u.pathname===api+'auth/login')return route.continue()
    if(u.pathname===hooks&&method==='POST'){
      const body=req.postDataJSON()
      if(body.repo===repo&&body.url===url&&body.secret===secret&&body.certificate===certificate)return route.continue()
    }
    if(u.pathname.startsWith(hooks+'/')&&u.pathname.split('/')[4]===ownHook)return route.continue()
    return block()
  })
  let ownHook=''
  try{
    await page.goto(base)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden',page).click()
    await page.locator('.workspace').waitFor()
    logged=true
    const ops=await request('GET',api+'operations',200)
    assert(ops.ready&&!ops.externalDatabase&&isAbsolute(ops.dataPath)&&await realpath(ops.dataPath)===data)
    const initial=await list()
    assert(initial.hosts.includes('localhost:'+port)&&initial.certificates.includes(certificate))
    assert.equal(initial.hooks.length,0,'Nur mit leerer Webhook-Liste starten.')
    await request('POST',api+'repositories',201,{key:repo,type:'local',policy:'mixed'})
    ownRepo=true
    await page.goto(base+'/#integrations')
    await page.reload()
    phase='Einrichten'
    const create=button('Webhook einrichten')
    await view.getByText('Noch keine Webhooks').waitFor()
    await enter(create)
    await focus(dialog.getByLabel('Name',{exact:true}))
    await page.keyboard.press('Escape')
    await focus(create)
    await enter(create)
    await dialog.getByLabel('Name',{exact:true}).fill(name)
    await dialog.getByRole('combobox',{name:'Repository',exact:true}).selectOption(repo)
    const target=dialog.getByLabel('Empfänger-URL',{exact:true})
    await target.fill(url)
    await dialog.getByRole('combobox',{name:'Zertifikatsprofil',exact:true}).selectOption(certificate)
    const key=dialog.getByLabel('Signaturschlüssel',{exact:true})
    await key.fill('zu-kurz')
    assert.equal(await key.getAttribute('type'),'password')
    assert(!await key.evaluate(el=>el.checkValidity()))
    await key.fill(secret)
    await audit('einrichtung')
    assert(await key.evaluate(el=>{
      const box=el.getBoundingClientRect(),dialog=el.closest('dialog').getBoundingClientRect()
      return box.top>=dialog.top&&box.bottom<=dialog.bottom
    }),'Fokussiertes Schlüsselfeld muss vollständig sichtbar sein.')
    await target.fill(url+'?token=forbidden')
    await enter(button('Webhook einrichten',dialog))
    await dialog.getByRole('alert').waitFor()
    assert.equal((await list()).hooks.length,0)
    await target.fill(url)
    await apply('Webhook einrichten',201)
    ownHook=(await list()).hooks.find(h=>h.repo===repo&&h.name===name).id
    assert(!(await view.innerText()).includes(secret))
    phase='Test und Empfängerauswahl'
    await enter(button('Test senden'))
    await apply('Test senden',202)
    const test=view.locator('.hook-event').filter({hasText:'Testnachricht'})
    await test.getByText('Zugestellt').waitFor()
    const spare=await request('POST',hooks,201,{repo,name:other,url:url+'-spare',certificate,secret})
    await request('PUT',hooks+'/'+spare.id,204,{enabled:false})
    await enter(button('Zustellungen aktualisieren'))
    const choose=async(hook,hookName)=>{
      if(width>600)await enter(view.locator('.hook-pick').filter({hasText:hookName}))
      else await view.locator('.hook-switch select').selectOption(hook)
      await view.locator('.hook-head').getByRole('heading',{name:hookName,exact:true}).waitFor()
    }
    await view.locator('.hook-pick').filter({hasText:other}).waitFor({state:'attached'})
    await choose(spare.id,other)
    assert(await button('Test senden').isDisabled())
    await choose(ownHook,name)
    phase='Fehler und Wiederholung'
    await request('PUT','/artifactory/'+repo+'/'+path,201,Buffer.from('fixture-'+width))
    await enter(button('Zustellungen aktualisieren'))
    const event=view.locator('.hook-event').filter({hasText:file})
    await event.getByText('Fehlgeschlagen').waitFor()
    await enter(event.locator('summary'))
    await event.getByText(path).waitFor()
    const eventId=await event.locator('dd code').first().innerText()
    await audit('zustellung')
    await enter(button('Erneut senden',event))
    await apply('Erneut senden',202)
    await event.getByText('Zugestellt').waitFor()
    const attempts=deliveries.filter(d=>d.id===eventId)
    assert.equal(attempts.length,2)
    assert.deepEqual(attempts[0],attempts[1])
    assert.equal(attempts[0].repo,repo)
    assert.equal(receivingError,false)
    await enter(event.locator('summary'))
    phase='CI-Hilfe und Pause'
    await enter(view.locator('.hook-help summary'))
    await view.getByText('X-Jarbor-Signature').waitFor()
    await audit('hilfe')
    await enter(view.locator('.hook-help summary'))
    await enter(button('Pausieren'))
    await apply('Pausieren',204)
    await button('Aktivieren').waitFor()
    assert(await button('Test senden').isDisabled())
    await enter(button('Aktivieren'))
    await apply('Aktivieren',204)
    await button('Pausieren').waitFor()
    phase='Löschen'
    await enter(button('Webhook löschen'))
    await page.keyboard.press('Escape')
    await focus(button('Webhook löschen'))
    assert.equal((await list()).hooks.length,2)
    await enter(button('Webhook löschen'))
    await apply('Webhook löschen',204)
    assert.deepEqual((await list()).hooks.map(h=>h.id),[spare.id])
    assert.equal(errors,0)
    console.log(width+' px · Eingaben, HTTPS-Test, Empfängerwechsel, HTTP 422, erneute Zustellung, CI-Hilfe, Pause, Löschen, Tastatur und axe OK')
  }catch(err){
    console.error(width+' px · '+phase)
    await page.screenshot({path:join(out,width+'-error.png')}).catch(()=>{})
    throw err
  }finally{
    if(ownRepo)for(const h of (await list()).hooks){
      if(h.repo===repo&&h.certificate===certificate&&[url,url+'-spare'].includes(h.url))await request('DELETE',hooks+'/'+h.id,204)
    }
    if(logged)await request('POST',api+'auth/logout',204,{})
    await context.close()
  }
}
await withReceiver({data,certificate,port,receive},async()=>{
  const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
    env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
  try{
    for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(browser,w,h)
  }finally{await browser.close()}
})
