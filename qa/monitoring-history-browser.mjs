// Isolated local fixture only. Changes the request warning and restores it using the revision from this run.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_DATA)
const require=createRequire(import.meta.url), {chromium}=require('playwright-core')
const folder=resolve('tmp/monitoring-review')
await mkdir(folder,{recursive:true})
assert.equal(await realpath(folder),folder)
const out=await mkdtemp(join(folder,'run-'))
console.log(out)
const monitor=base+'/api/v1/monitoring', headers={Origin:base,'X-Depot-UI':'1'}
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})

async function exercise(width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  // Verify the exact text without changing the workstation clipboard.
  await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.qaCopy=text}}}))
  const page=await context.newPage()
  page.setDefaultTimeout(12000)
  let errors=0, original, saved
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
  const get=async url=>{
    const res=await context.request.get(url,{maxRedirects:0})
    assert.equal(res.status(),200)
    return res.json()
  }
  const history=page.locator('.monitor-history'), prom=page.locator('.monitor-prometheus')
  const slider=history.getByRole('slider'),metric=history.getByRole('combobox')
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const audit=async(root,label)=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await root.screenshot({path:join(out,width+'-'+label+'.png')})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.monitor .panel')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
    assert.deepEqual(overflow,[])
    const violations=await root.evaluate(async el=>(await window.axe.run(el,
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations
      .map(v=>[v.id,v.nodes.map(n=>n.target)]))
    assert.deepEqual(violations,[])
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    const ops=await get(base+'/api/v1/operations')
    assert(!ops.externalDatabase && await realpath(ops.dataPath)===await realpath(env.DEPOT_DATA))
    original=(await get(monitor)).settings
    assert.equal(original.requests5m,0)
    await page.goto(base+'/#monitoring?action=history')
    await slider.waitFor()
    assert.equal(await slider.getAttribute('max'),'143')
    await page.route(monitor+'/history?range=7d',route=>route.fulfill({status:503,json:{message:'Testfehler'}}),{times:1})
    await button('7 T',history).click()
    await button('Verlauf erneut laden',history).click()
    await history.locator('input[max="167"]').waitFor()
    for(const [label,max] of [['30 T',119],['24 h',143],['1 h',59]]){
      await button(label,history).click()
      await history.locator('input[max="'+max+'"]').waitFor()
      assert.equal(await button(label,history).getAttribute('aria-pressed'),'true')
    }
    await slider.press('Home')
    assert.equal(await slider.inputValue(),'0')
    assert.match(await slider.getAttribute('aria-valuetext'),/UTC/)
    await slider.press('ArrowRight')
    assert.equal(await slider.inputValue(),'1')
    await slider.press('End')
    assert.equal(await slider.inputValue(),'59')
    await audit(history,'verlauf')
    for(const key of ['diskPercent','cpuPercent','databaseMs','requests5m','errors5xx5m','alerts']){
      await metric.selectOption(key)
      assert.equal(await metric.inputValue(),key)
    }
    await history.locator('summary').click()
    assert.equal(await history.locator('tbody tr').count(),60)
    await audit(history,'tabelle')
    await history.locator('summary').click()
    await button('Grenzwerte bearbeiten',history).click()
    const dialog=page.getByRole('dialog')
    for(const [id,bad] of [['cpuPercent',101],['databaseMs',60001],['requests5m',1000000001]]){
      const field=dialog.locator('#'+id)
      await field.fill(String(bad))
      assert(!await field.evaluate(el=>el.validity.valid))
      await field.fill(id==='requests5m'?'1':String(original[id]))
    }
    await audit(dialog,'grenzwerte')
    const response=page.waitForResponse(r=>r.url()===monitor+'/settings' && r.request().method()==='PUT')
    await button('Speichern',dialog).click()
    assert.equal((await response).status(),204)
    const report=await get(monitor)
    assert.deepEqual(report.settings,{...original,revision:report.settings.revision,requests5m:1})
    saved=report.settings.revision
    const alert=report.alerts.find(a=>!a.resolved&&a.code==='requests')
    await button('Im Verlauf ansehen',page.locator('[data-alert="'+alert.id+'"]')).click()
    assert.equal(await metric.inputValue(),'requests5m')
    assert.equal(await page.evaluate(()=>document.activeElement.id),'monitoring-history')
    await prom.locator('summary').click()
    await button('URL kopieren',prom).click()
    assert.equal(await page.evaluate(()=>window.qaCopy),monitor+'/metrics')
    await button('Vorlage kopieren',prom).click()
    const yaml=await page.evaluate(()=>window.qaCopy)
    assert(yaml.includes('password_file:') && yaml.includes('scheme: https') && !yaml.includes(env.DEPOT_PASSWORD))
    // A tall viewport keeps Chromium's off-screen skip link out of the documentation capture.
    if(width<600){
      await audit(prom,'prometheus-mobil')
      await page.setViewportSize({width,height:1100})
      await prom.evaluate(el=>el.scrollIntoView({block:'center'}))
    }
    await audit(prom,'prometheus')
    assert.equal(errors,0)
    console.log('Monitoring-Verlauf',width,height,'OK')
  }finally{
    try{
      if(saved){
        const res=await sessionRequest(context, 'put', monitor+'/settings',{headers,data:{...original,revision:saved},maxRedirects:0})
        assert.equal(res.status(),204)
        assert.equal((await get(monitor)).settings.requests5m,original.requests5m)
      }
    }finally{await context.close()}
  }
}
try{
  for(const [w,h] of [[1440,940],[768,1024],[390,844],[320,700]])await exercise(w,h)
}finally{await browser.close()}
