// Node 24, Chrome, playwright-core and axe-core. Run serially on an isolated local test server.
// Temporarily changes the index pause, restoring its original value. Run after qa/remote.mjs
// with DEPOT_QA_SLOW=1 to require the real slow-request drilldown and cache statistics.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { join, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const env=process.env, server=new URL(env.DEPOT_URL)
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&env.DEPOT_DATA&&isAbsolute(env.DEPOT_DATA))
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','localhost','[::1]'].includes(server.hostname)
  &&server.pathname==='/'&&!server.username&&!server.password&&!server.hash&&!server.search)
const api=server.origin+'/api/v1/', report=api+'monitoring', action=report+'/index'
const headers={Origin:server.origin,'X-Depot-UI':'1'}
const root=join(fileURLToPath(new URL('../',import.meta.url)),'tmp','performance-review')
await mkdir(root,{recursive:true})
assert.equal(await realpath(root),root)
const out=await mkdtemp(join(root,'review-'))
console.log(out)
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})

async function exercise(width,height){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await ctx.newPage()
  page.setDefaultTimeout(15000)
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const panel=page.getByRole('region',{name:'Leistung',exact:true})
  const toggle=panel.locator('.perf-index button')
  const focused=target=>target.evaluate(el=>document.activeElement===el)
  const snap=(name,area=panel)=>area.screenshot({path:join(out,width+'-'+name+'.png'),animations:'disabled',caret:'hide'})
  let phase='Anmeldung',logged=false,initial,errors=0
  page.on('pageerror',()=>errors++)
  await ctx.route('**/*',route=>{
    const req=route.request()
    const write=req.method()==='POST'&&[action,api+'auth/login',api+'auth/logout'].includes(req.url())&&req.headers()['x-depot-ui']==='1'
    if(new URL(req.url()).origin!==server.origin||req.headers().authorization||!(write||req.method()==='GET')){
      errors++
      return route.abort()
    }
    return route.continue()
  })
  async function get(url){
    const response=await ctx.request.get(url,{maxRedirects:0})
    assert.equal(response.status(),200)
    return response.json()
  }
  async function audit(){
    const result=await panel.evaluate(async el=>{
      await document.fonts.ready
      const {violations}=await window.axe.run(el)
      return {rules:violations.map(v=>v.id),overflow:[document.documentElement,el,...el.querySelectorAll('li,.perf-head,.perf-value,.perf-legend')]
        .filter(item=>item.scrollWidth>item.clientWidth+1).map(item=>item.className)}
    })
    if(result.rules.length||result.overflow.length)console.error(result)
    assert.deepEqual(result,{rules:[],overflow:[]})
  }
  async function change(paused){
    const [post]=await Promise.all([
      page.waitForResponse(r=>r.url()===action&&r.request().method()==='POST'),
      page.keyboard.press('Enter')
    ])
    assert.deepEqual(post.request().postDataJSON(),{paused})
    assert.equal(post.status(),204)
    await button(paused?'Fortsetzen':'Pausieren',panel).waitFor()
    assert(await focused(toggle))
    assert.equal((await get(report)).performance.index.paused,paused)
  }
  try{
    const [status]=await Promise.all([page.waitForResponse(r=>r.url()===api+'auth/status'),page.goto(server.href)])
    const auth=await status.json()
    assert(auth.local&&!auth.setup&&!auth.authenticated)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    logged=true
    const ops=await get(api+'operations')
    assert(ops.ready&&ops.product==='Jarbor'&&isAbsolute(ops.dataPath)
      &&relative(await realpath(env.DEPOT_DATA),await realpath(ops.dataPath))==='')
    phase='Messwerte'
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===report),page.goto(server.href+'#monitoring')
    ])
    assert.equal(response.status(),200)
    const data=await response.json(), perf=data.performance
    const {index,cache,slow,requests,slowCount}=perf
    assert(slowCount<=requests&&slow.length===Math.min(slowCount,5))
    if(env.DEPOT_QA_SLOW==='1')assert(slow.length&&cache.hits&&cache.remote)
    const jump=button('Leistung',page.getByRole('navigation',{name:'Auf dieser Seite'}))
    await jump.focus()
    await page.keyboard.press('Enter')
    assert(await focused(panel.getByRole('heading',{name:'Leistung',exact:true})))
    assert.equal(await panel.locator('.perf-slow li').count(),slow.length)
    const total=cache.hits+cache.remote
    if(total){
      const value=await panel.locator('.perf-cache strong').innerText()
      assert.equal(value,(cache.hits/total).toLocaleString('de-DE',{style:'percent',maximumFractionDigits:1}))
    }else assert(await panel.locator('.perf-cache .perf-empty').isVisible())
    if(index.total){
      const bar=panel.getByRole('progressbar')
      assert.equal(await bar.getAttribute('max'),String(index.total))
      assert.equal(await bar.getAttribute('value'),String(index.total-index.pending))
    }else assert(await panel.locator('.perf-index .perf-empty').isVisible())
    await audit()
    await snap('performance')
    phase='Pause und Fortsetzung'
    initial=index.paused
    await page.keyboard.press('Tab')
    assert(await focused(toggle))
    await page.route(action,route=>route.fulfill({status:503,json:{message:'Testausfall der Indexsteuerung'}}),{times:1})
    const [measurement]=await Promise.all([page.waitForResponse(r=>r.url()===report),page.keyboard.press('Enter')])
    await panel.getByRole('alert').getByText('Testausfall der Indexsteuerung').waitFor()
    assert.equal((await measurement.json()).performance.index.paused,initial)
    assert(await focused(toggle))
    if(initial)await change(false)
    await change(true)
    assert.equal(await panel.getByRole('alert').count(),0)
    await audit()
    if(width===1440)await snap('paused')
    await change(false)
    if(initial)await change(true)
    phase='Fehler und Wiederholung'
    await page.route(report,route=>route.fulfill({status:503,json:{message:'Testausfall der Messung'}}),{times:1})
    await button('Aktualisieren').click()
    await panel.getByText(/Veralteter Stand/).waitFor()
    assert(await toggle.isDisabled())
    await button('Erneut versuchen',page.locator('.monitor-retry')).click()
    await panel.getByText(/Veralteter Stand/).waitFor({state:'detached'})
    assert(await toggle.isEnabled())
    if(slow.length){
      phase='Langsamer Abruf und Diagnose'
      const link=panel.getByRole('link',{name:/^Abruf prüfen/}).first()
      const id=new URLSearchParams((await link.getAttribute('href')).split('?')[1]).get('requestId')
      assert(id&&slow.some(row=>row.requestId===id))
      await link.focus()
      const [lookup]=await Promise.all([
        page.waitForResponse(r=>r.url().startsWith(api+'retrievals?')&&new URL(r.url()).searchParams.get('requestId')===id),
        page.keyboard.press('Enter')
      ])
      assert.equal(lookup.status(),200)
      assert.deepEqual((await lookup.json()).items.map(item=>item.requestId),[id])
      const open=page.locator('.retrieval-list .retrieval-open').first()
      await open.focus()
      await page.keyboard.press('Enter')
      const dialog=page.getByRole('dialog',{name:'Abrufdetails',exact:true})
      await dialog.getByText(id,{exact:true}).waitFor()
      if(width===1440)await snap('diagnosis',dialog)
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      assert(await focused(open))
    }
    assert.equal(errors,0)
    console.log(width+'×'+height+' · Index, Pause, Cache, '+slow.length+' langsame Abrufe, Tastatur, 503 und axe OK')
  }catch(e){
    const line=e.stack?.match(/performance-browser\.mjs:(\d+):/)?.[1]
    throw Error(width+' · '+phase+' · '+e.name+' in Zeile '+line)
  }finally{
    try{
      if(initial!==undefined&&(await get(report)).performance.index.paused!==initial){
        const restored=await sessionRequest(ctx, 'post', action,{headers,data:{paused:initial},maxRedirects:0})
        assert.equal(restored.status(),204)
        assert.equal((await get(report)).performance.index.paused,initial)
      }
    }finally{
      if(logged)await sessionRequest(ctx, 'post', api+'auth/logout',{headers,data:{},maxRedirects:0})
      await ctx.close()
    }
  }
}
try{
  for(const [w,h] of [[1440,940],[390,844],[320,700]])await exercise(w,h)
}finally{await browser.close()}
