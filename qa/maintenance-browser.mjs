// Dedicated, disposable loopback installation only. Creates real backups and integrity reports.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_DATA)
const require=createRequire(import.meta.url), {chromium}=require('playwright-core')
const folder=resolve('tmp/maintenance-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'run-'))
console.log(out)
const api=base+'/api/v1/', endpoint=api+'maintenance', headers={Origin:base,'X-Depot-UI':'1'}
const routes={backup:'backups/schedule',integrity:'storage/integrity/schedule',cleanup:'storage/retention'}
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})

async function exercise(width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  let errors=0,original
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>{
    const r=route.request(), url=new URL(r.url())
    const allowed=url.origin===base && !r.headers().authorization &&
      (r.method()==='GET'||['auth/login','auth/logout','backups','storage/integrity',...Object.values(routes)]
        .some(path=>r.url()===api+path && r.headers()['x-depot-ui']==='1'))
    if(!allowed){errors++;return route.abort()}
    return route.continue()
  })
  const get=async url=>{
    const res=await context.request.get(url,{maxRedirects:0})
    assert.equal(res.status(),200)
    return res.json()
  }
  const put=async(task,data)=>{
    const response=await sessionRequest(context, 'put', api+routes[task],{headers,data,maxRedirects:0})
    assert.equal(response.status(),task==='integrity'?200:204)
  }
  const plan=async task=>(await get(endpoint)).plans.find(p=>p.task===task)
  const section=page.locator('.maintenance'), agenda=page.locator('.maintenance-plans')
  const history=page.locator('.maintenance-history'), dialog=page.getByRole('dialog')
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const taskRow=task=>agenda.locator('[data-kind="'+task+'"]')
  const open=async task=>{
    const button=taskRow(task).getByRole('button',{name:/^Zeitplan bearbeiten/})
    await button.focus()
    await page.keyboard.press('Enter')
    await dialog.waitFor()
    assert(await dialog.evaluate(el=>el.contains(document.activeElement)))
  }
  const audit=async(root,label)=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    if(root===dialog)await page.screenshot({path:join(out,width+'-'+label+'.png')})
    else {
      await page.evaluate(()=>window.scrollTo(0,0))
      await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true})
    }
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.maintenance .panel')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const {violations,incomplete}=await root.evaluate(async el=>{
      const report=await window.axe.run(el,
        {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      const targets=rules=>rules.map(v=>[v.id,v.nodes.map(n=>n.target)])
      return {violations:targets(report.violations),incomplete:targets(report.incomplete)}
    })
    if(incomplete.length)console.log(width,label,'Manuell zu beurteilen',JSON.stringify(incomplete))
    assert.deepEqual(violations,[])
  }
  const submit=async(task,expected)=>{
    const result=page.waitForResponse(r=>r.url()===api+routes[task] && r.request().method()==='PUT')
    await button('Speichern',dialog).click()
    assert.equal((await result).status(),expected)
    if(expected!==409){
      await dialog.waitFor({state:'hidden'})
      await taskRow(task).locator('time').waitFor()
    }
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    const ops=await get(api+'operations')
    assert(!ops.externalDatabase && await realpath(ops.dataPath)===await realpath(env.DEPOT_DATA))
    const first=await get(endpoint)
    assert(first.plans.every(p=>!p.enabled) && (await get(api+'artifacts?limit=1')).total===0)
    original=first.plans
    const clock=hours=>new Intl.DateTimeFormat('en-GB',{timeZone:first.zone,hourCycle:'h23',hour:'2-digit',
      minute:'2-digit'}).format(Date.parse(first.time)+3600000*hours)
    await page.route(endpoint,route=>route.fulfill({status:503,json:{message:'Testfehler'}}),{times:1})
    await page.goto(base+'/#maintenance')
    await button('Erneut versuchen',section).click()
    await agenda.waitFor()
    assert.equal(await agenda.locator('.maintenance-task').count(),3)
    await open('backup')
    await button('Täglich',dialog).click()
    await dialog.locator('#maintenance-time').fill(clock(5))
    await submit('backup',204)
    await open('integrity')
    await button('Wöchentlich',dialog).click()
    await dialog.locator('#maintenance-weekday').selectOption('3')
    await dialog.locator('#maintenance-time').fill(clock(5))
    await dialog.getByText(/Gleiche Startzeit/).waitFor()
    await audit(dialog,'ueberschneidung')
    await dialog.locator('#maintenance-time').fill(clock(6))
    await submit('integrity',200)
    await open('cleanup')
    await button('Stündlich',dialog).click()
    await dialog.locator('#maintenance-days').fill('0')
    assert(await button('Speichern',dialog).isDisabled())
    await button('Wöchentlich',dialog).click()
    await dialog.locator('#maintenance-weekday').selectOption('7')
    await dialog.locator('#maintenance-time').fill(clock(7))
    await dialog.locator('#maintenance-days').fill('90')
    assert(await button('Speichern',dialog).isDisabled())
    await dialog.locator('#maintenance-confirm').fill('AKTIVIEREN')
    await dialog.locator('#maintenance-days').fill('60')
    assert.equal(await dialog.locator('#maintenance-confirm').inputValue(),'')
    await audit(dialog,'bereinigung')
    if(width===320){
      // Focusing the retention field scrolls the weekday label out of the viewport.
      await dialog.locator('#maintenance-weekday').evaluate(el=>el.scrollIntoView({block:'center'}))
      await audit(dialog,'wochentag')
    }
    await dialog.locator('#maintenance-confirm').fill('AKTIVIEREN')
    await submit('cleanup',204)
    const saved=await plan('cleanup')
    assert.deepEqual([saved.frequency,saved.days,saved.weekday],['weekly',60,7])
    await open('cleanup')
    await button('Aus',dialog).click()
    await put('cleanup',{revision:saved.revision,days:61,confirm:'AKTIVIEREN'})
    await submit('cleanup',409)
    await audit(dialog,'konflikt')
    await button('Aktuelle Werte laden',dialog).click()
    await dialog.locator('#maintenance-days').waitFor()
    assert.equal(await dialog.locator('#maintenance-days').inputValue(),'61')
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    for(const task of ['backup','integrity']){
      const start=taskRow(task).getByRole('button',{name:/^Jetzt starten/})
      await start.click()
      await audit(dialog,'start-'+task)
      const response=page.waitForResponse(r=>r.url()===api+(task==='backup'?'backups':'storage/integrity')&&r.request().method()==='POST')
      await button('Jetzt starten',dialog).click()
      const job=await (await response).json()
      await dialog.waitFor({state:'hidden'})
      for(let i=0;i<100;i++){
        const run=(await get(endpoint)).runs.find(r=>r.id===job.id)
        if(run?.finished){assert.equal(run.status,'success');break}
        assert(i<99,'Auftrag nicht abgeschlossen')
        await sleep(250)
      }
    }
    await page.reload()
    await history.locator('.maintenance-run').first().waitFor()
    await audit(section,'wartung')
    const filters=history.getByRole('combobox')
    await filters.nth(0).selectOption('integrity')
    await filters.nth(1).selectOption('success')
    await filters.nth(2).selectOption('manual')
    assert.equal(await history.locator('.maintenance-run').count(),first.runs.filter(r=>r.task==='integrity').length+1)
    await filters.nth(2).selectOption('scheduled')
    await history.getByText('Keine passenden Aufträge').waitFor()
    await button('Filter zurücksetzen',history).click()
    await taskRow('cleanup').getByRole('link',{name:'Bereinigung prüfen'}).click()
    await page.locator('#storage-cleanup').waitFor()
    await page.getByRole('link',{name:'Bereinigung planen',exact:true}).click()
    await dialog.locator('#maintenance-days').waitFor()
    assert.equal(await dialog.locator('#maintenance-days').inputValue(),'61')
    await page.keyboard.press('Escape')
    assert.equal(errors,0)
    console.log('Wartung',width,height,'OK')
  }finally{
    try{
      if(original)for(const p of original){
        const {revision}=await plan(p.task)
        await put(p.task,p.task==='cleanup'?{revision,days:0,time:p.time,frequency:p.frequency,weekday:p.weekday}:
          {revision,enabled:false,time:p.time,...(p.task==='integrity'?{weekday:p.weekday}:{})})
      }
    }finally{await context.close()}
  }
}
try{
  for(const [w,h] of [[1440,940],[768,1024],[390,844],[320,700]])await exercise(w,h)
}finally{await browser.close()}
