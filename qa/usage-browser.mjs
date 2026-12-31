// Node 24, playwright-core, Chrome and axe-core. Supply DEPOT_USAGE_ID from qa/usage.mjs
// or DEPOT_TRANSITIVE_ID from qa/transitive.mjs to test the respective local fixture.
// All writes except login/logout and preview are blocked, including accidental confirmation.
import { sessionRequest } from './session-request.mjs'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const env=process.env, server=new URL(env.DEPOT_URL), indirect=!!env.DEPOT_TRANSITIVE_ID
const id=indirect?env.DEPOT_TRANSITIVE_ID:env.DEPOT_USAGE_ID
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD)
assert((indirect?/^qa-tr-[a-f0-9]{8}$/:/^qa-use-[a-f0-9]{8}$/).test(id))
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.search&&!server.hash&&server.pathname==='/')
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
const api='/api/v1/', endpoint=api+'artifacts/usage'
const repo=id+'-release', name=indirect?'gezeiten-1.2.0.jar':'seekarten-1.8.2.jar'
const path='com/firma/'+id+(indirect?'/gezeiten/1.2.0/':'/seekarten/1.8.2/')+name
const url=server.origin+'/#artifacts?'+new URLSearchParams({repo,q:path})
const focus=async locator=>{
  await locator.waitFor()
  await locator.page().waitForFunction(element=>element===document.activeElement,await locator.elementHandle(),{timeout:3000})
}
async function run(width,height){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,locale:'de-DE',
    reducedMotion:'reduce',serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  const modal=page.locator('dialog[open]'),view=modal.locator('.usage')
  const button=(name,root=modal)=>root.getByRole('button',{name,exact:true})
  const trigger=button('Verwendung prüfen'),input=view.getByRole('searchbox')
  const tab=label=>view.getByRole('button',{name:new RegExp('^'+label+'\\s+13$')})
  const rows=view.locator('li')
  const advice=modal.locator('.usage-advice [role=status]')
  const confirm=button('In den Papierkorb'),preview=button('Vorschau')
  const file=page.locator('table.artifacts tbody tr').filter({hasText:repo}).getByRole('button',{name,exact:true})
  const back=button('Zurück',view)
  const snap=async label=>{
    if(!env.DEPOT_USAGE_SCREENSHOTS)return
    await mkdir(env.DEPOT_USAGE_SCREENSHOTS,{recursive:true})
    await page.screenshot({path:join(env.DEPOT_USAGE_SCREENSHOTS,width+'-'+label+'.png')})
  }
  const fit=async()=>{
    assert.equal(await modal.count(),1)
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.usage,.usage-advice,.usage-tabs,.usage li')]
       .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[])
  }
  const audit=async selector=>{
    const violations=await page.evaluate(async selector=>(await window.axe.run(selector,
      {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>v.id),selector)
    assert.deepEqual(violations,[])
  }
  const result=async count=>{
    await page.waitForFunction(count=>document.querySelectorAll('dialog[open] .usage li').length===count,count)
    await fit()
  }
  const enter=async target=>{await target.focus();await page.keyboard.press('Enter')}
  const escape=()=>page.keyboard.press('Escape')
  let phase='Anmelden', simulate=0,errors=0,previews=0,hold,truncate=false
  page.on('pageerror',()=>errors++)
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url())
    const preview=u.pathname===api+'artifacts/preview'
    if(u.origin!==server.origin||req.headers().authorization||
      (req.method()!=='GET'&&!(req.method()==='POST'&&(preview||[api+'auth/login',api+'auth/logout'].includes(u.pathname))
        &&req.headers()['x-depot-ui']==='1'))){
      errors++
      return route.abort()
    }
    if(preview)previews++
    if(u.pathname===endpoint){
      if(u.searchParams.get('path')!==path||u.searchParams.get('repo')!==repo||
        !/^[a-f0-9]{64}$/.test(u.searchParams.get('sha256'))){errors++;return route.abort()}
      if(hold&&u.searchParams.get('limit')==='1')await hold
      if(truncate){
        const response=await route.fetch()
        return route.fulfill({response,json:{...await response.json(),truncated:true}})
      }
      if(simulate){
        const status=simulate
        simulate=0
        return route.fulfill({status,json:{message:'Simulierter Prüfzustand'}})
      }
    }
    return route.continue()
  })
  try{
    await page.goto(server.href)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden',page).click()
    await page.locator('.workspace').waitFor()
    await page.goto(url)
    await file.click()
    phase='Buildberichte'
    await enter(trigger)
    await focus(back)
    if(indirect){
      phase='Transitive Verwendung'
      const tab=view.getByRole('button',{name:/^Transitiv\s+14$/})
      await tab.waitFor()
      await enter(tab)
      const entries=view.locator('.usage-transitive > ul > li')
      await entries.nth(9).waitFor()
      await fit()
      await snap('liste')
      await audit('.usage')
      await button('Nächste Seite',view).click()
      await focus(view.locator('section [role=status]'))
      assert.equal(await entries.count(),4)
      await input.fill('HAFEN-12')
      await view.getByText('1 POM mit indirektem Verweis',{exact:true}).waitFor()
      assert.equal(await entries.count(),1)
      phase='Pfad und Zwischen-POM'
      const summary=entries.locator('summary')
      await enter(summary)
      const steps=entries.locator('ol > li')
      assert.equal(await steps.count(),4)
      for(const [i,part] of ['hafen-12','wasserstand','pegel',name].entries())
        assert((await steps.nth(i).innerText()).includes(part))
      assert.match(await steps.first().innerText(),/Optional/)
      assert.match(await steps.nth(2).innerText(),/runtime/)
      await entries.evaluate(el=>el.scrollIntoView({block:'start'}))
      await fit()
      await snap('pfad')
      await audit('.usage')
      const source=steps.nth(1).locator('.pom-open')
      await enter(source)
      await modal.locator('.pom-code').filter({hasText:'pegel'}).waitFor()
      await escape()
      await focus(source)
      assert.equal(await input.inputValue(),'HAFEN-12')
      await enter(summary)
      await input.fill('kein-treffer')
      await view.getByText('Keine Treffer für diese Suche.').waitFor()
      truncate=true
      await button('Suche leeren',view).click()
      await view.locator('.usage-coverage').filter({hasText:'Untergrenze'}).waitFor()
      await fit()
      await escape()
      await focus(trigger)
      phase='Löschvorschau mit begrenzter Analyse'
      await button('Löschen').click()
      await preview.click()
      await advice.filter({hasText:'mindestens 14 POMs mit indirektem Verweis'}).waitFor()
      await fit()
      await snap('grenze')
      await audit('.file-action')
      await button('Abbrechen').click()
      await modal.waitFor({state:'hidden'})
      assert.equal(errors,0)
      console.log(width+'×'+height+' · Indirekte Treffer, Pfad, Zwischen-POM, Fokus, Untergrenze und axe OK')
      return
    }
    await result(10)
    await view.locator('.usage-coverage').filter({hasText:'nicht auswertbar'}).waitFor()
    for(const label of ['Buildberichte','POM-Deklarationen'])assert.match(await tab(label).innerText(),/13/)
    await snap('builds')
    await audit('.usage')
    const link=view.locator('.usage-builds a').first()
    assert.match(await link.getAttribute('href'),/^#builds\?id=[a-f0-9-]{36}$/)
    assert.equal(await link.getAttribute('target'),'_blank')
    const [details]=await Promise.all([page.waitForEvent('popup'),link.click()])
    await details.locator('.build-detail h1').filter({hasText:id+'-werft'}).waitFor()
    await details.close()
    await button('Nächste Seite',view).click()
    await result(3)
    await focus(view.locator('section [role=status]'))
    await input.fill('112')
    await result(1)
    assert.match(await rows.innerText(),/#112/)
    await button('Suche leeren',view).click()
    await result(10)
    phase='POM-Deklarationen und Quelltext'
    await tab('POM-Deklarationen').click()
    await view.locator('.usage-poms li').first().waitFor()
    await result(10)
    await snap('poms')
    await audit('.usage')
    await button('Nächste Seite',view).click()
    await result(3)
    const source=rows.last().locator('.pom-open')
    const previous=await rows.last().innerText()
    await enter(source)
    await modal.locator('.pom-code').filter({hasText:'seekarten'}).waitFor()
    await escape()
    await focus(source)
    assert.equal(await rows.last().innerText(),previous)
    await input.fill('KOMPASS-12')
    await result(1)
    assert.match(await rows.innerText(),/kompass-12/)
    await input.fill('kein-treffer')
    await view.getByText('Keine Treffer für diese Suche.').waitFor()
    await button('Suche leeren',view).click()
    await result(10)
    simulate=503
    await button('Aktualisieren',view).click()
    await view.getByRole('alert').waitFor()
    assert.equal(await rows.count(),0)
    await button('Aktualisieren',view).click()
    await result(10)
    await escape()
    await focus(trigger)
    phase='Verschieben ohne Ausführung'
    await button('Verschieben').click()
    await page.locator('#target-repo').selectOption(id+'-stage')
    await page.locator('input[required]').fill('neu/'+name)
    await trigger.click()
    await result(10)
    await back.click()
    await focus(trigger)
    assert.equal(await page.locator('input[required]').inputValue(),'neu/'+name)
    await preview.click()
    await advice.filter({hasText:'13 Buildberichte'}).waitFor()
    assert(await button('Verschieben').isEnabled())
    await fit()
    await button('Abbrechen').click()
    await file.click()
    phase='Löschvorschau und verzögerte Antwort'
    await button('Löschen').click()
    await button('Ganze Version').click()
    assert.equal(await trigger.count(),0)
    await button('Einzeldatei').click()
    let release
    hold=new Promise(resolve=>{release=resolve})
    const pending=page.waitForRequest(r=>new URL(r.url()).pathname===endpoint)
    await preview.click()
    await pending
    await confirm.waitFor()
    assert(await confirm.isDisabled())
    await modal.locator('form').evaluate(form=>form.requestSubmit())
    assert(await confirm.isDisabled())
    release()
    hold=undefined
    await advice.filter({hasText:'13 Buildberichte'}).waitFor()
    assert.match(await advice.innerText(),/13 POMs mit direktem Verweis/)
    assert(await confirm.isEnabled())
    await fit()
    await snap('vorschau')
    await audit('.file-action')
    await enter(trigger)
    await result(10)
    await escape()
    await focus(trigger)
    await advice.filter({hasText:'13 Buildberichte'}).waitFor()
    assert(await confirm.isEnabled())
    assert.equal(previews,2)
    if(width===1440){
      phase='Zeitüberschreitung'
      await button('Zurück').click()
      hold=new Promise(resolve=>{release=resolve})
      await preview.click()
      await advice.filter({hasText:'Zeitüberschreitung'}).waitFor()
      assert(await confirm.isEnabled())
      hold=undefined
      release()
    }
    phase='Geänderte Prüfsumme'
    await button('Zurück').click()
    simulate=409
    await preview.click()
    await modal.getByRole('alert').waitFor()
    assert.equal(simulate,0)
    assert.equal(await confirm.count(),0)
    assert(await preview.isDisabled())
    await button('Abbrechen').click()
    await modal.waitFor({state:'hidden'})
    assert.equal(errors,0)
    console.log(width+'×'+height+' · Build, POM, Filter, Seiten, Fokus, Vorschau, Fehler und axe OK')
  }catch(e){
    console.error(width+' · '+phase)
    await snap('fehler')
    throw e
  }finally{
    await sessionRequest(context, 'post', server.origin+api+'auth/logout',{headers:{Origin:server.origin,'X-Depot-UI':'1'},data:{},maxRedirects:0})
    await context.close()
  }
}
try{
  for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(w,h)
}finally{await browser.close()}
