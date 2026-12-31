// Run on a local test instance with DEPOT_RESOLUTION_ID emitted by qa/resolution.mjs.
import { sessionRequest } from './session-request.mjs'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const env=process.env, server=new URL(env.DEPOT_URL), id=env.DEPOT_RESOLUTION_ID
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&/^qa-res-[a-f0-9]{8}$/.test(id))
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.search&&!server.hash&&server.pathname==='/')
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
const api='/api/v1/', endpoint=api+'artifacts/resolution'
const repo=id+'-local',name='kern-1.0.jar',path='com/firma/'+id+'/kern/1.0/'+name
const url=server.origin+'/#artifacts?'+new URLSearchParams({repo,q:path})
async function run(width,height){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,
    locale:'de-DE',reducedMotion:'reduce',serviceWorkers:'block'})
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  const page=await context.newPage()
  const modal=page.locator('dialog[open]'),view=modal.locator('.usage'),panel=view.locator('.usage-maven')
  const button=(name,root=modal)=>root.getByRole('button',{name,exact:true})
  const enter=async item=>{await item.focus();await page.keyboard.press('Enter')}
  const focus=async item=>{
    await item.waitFor()
    await page.waitForFunction(el=>document.activeElement===el,await item.elementHandle(),{timeout:3000})
  }
  const snap=async label=>{
    if(!env.DEPOT_RESOLUTION_SCREENSHOTS)return
    await mkdir(env.DEPOT_RESOLUTION_SCREENSHOTS,{recursive:true})
    await page.screenshot({path:join(env.DEPOT_RESOLUTION_SCREENSHOTS,width+'-'+label+'.png')})
  }
  const audit=async label=>{
    await snap(label)
    const result=await page.evaluate(async()=>{
      const wide=[...document.querySelectorAll('dialog[open],.usage,.usage-tabs,.usage-maven,.usage-maven li,.resolver-result')]
        .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className)
      const problems=(await window.axe.run('.usage',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}))
        .violations.map(v=>[v.id,v.nodes.map(n=>n.target)])
      return {wide,problems}
    })
    assert.deepEqual(result,{wide:[],problems:[]})
  }
  const search=panel.getByRole('searchbox',{name:'Ausgangs-POM suchen'})
  const result=panel.locator('.resolver-result')
  let phase='Anmelden',requests=0,unexpected=0,stale=false
  page.on('pageerror',()=>unexpected++)
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url())
    if(u.origin!==server.origin||req.headers().authorization||
        (req.method()!=='GET'&&!(req.method()==='POST'&&[endpoint,api+'auth/login',api+'auth/logout'].includes(u.pathname)
            &&req.headers()['x-depot-ui']==='1'))){
      unexpected++
      return route.abort()
    }
    if(u.pathname===endpoint){
      requests++
      const data=req.postDataJSON()
      assert.equal(data.target.repo,repo)
      assert.equal(data.target.path,path)
      assert.equal(data.project.repo,repo)
      assert.match(data.project.sha256,/^[a-f0-9]{64}$/)
      if(stale)return route.fulfill({status:409,json:{message:'Datei ersetzt'}})
    }
    return route.continue()
  })
  const select=async app=>{
    phase='Projekt '+app
    if(await panel.locator('.resolver-project').count())await button('Projekt wechseln').click()
    await search.fill('com.firma.'+id+':'+app+':1.0')
    const row=panel.locator('.resolver-projects > li').filter({hasText:app+'-1.0.pom'})
    await row.getByRole('button',{name:/^Auswählen/}).click()
    await panel.locator('.resolver-project').filter({hasText:app+'-1.0.pom'}).waitFor()
    assert.equal(await result.count(),0)
  }
  const check=async status=>{
    phase='Befund '+status
    const before=requests
    await enter(button('Auflösung prüfen'))
    await focus(panel.locator('.resolver-result[data-status='+status+'] h3'))
    assert.equal(requests,before+1)
  }
  try{
    await page.goto(server.href)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden',page).click()
    await page.locator('.workspace').waitFor()
    await page.goto(url)
    await page.locator('table.artifacts').getByRole('button',{name,exact:true}).click()
    await button('Verwendung prüfen').click()
    phase='Direkteinstieg und Rückkehr'
    await view.getByRole('button',{name:/^Transitiv/}).click()
    await view.getByRole('searchbox',{name:'Verwendung durchsuchen'}).fill('gleichstand')
    const row=view.locator('.usage-transitive > ul > li').filter({hasText:'gleichstand'})
    const trigger=row.locator('.resolve-open')
    await enter(trigger)
    await panel.locator('.resolver-project').filter({hasText:'gleichstand'}).waitFor()
    assert.equal(requests,0)
    await check('selected')
    assert.match(await result.innerText(),/Verworfene Versionen.*2\.0/)
    await panel.locator('.usage-path summary').click()
    await audit('pfad')
    const source=panel.locator('.usage-path .pom-open')
    await enter(source)
    await modal.locator('.pom-code').filter({hasText:'kern'}).waitFor()
    await page.keyboard.press('Escape')
    await focus(source)
    await page.keyboard.press('Escape')
    await focus(trigger)
    phase='Projektfinder'
    await button('Maven',view).click()
    await focus(search)
    await search.fill(id)
    await panel.locator('.resolver-projects > li').nth(9).waitFor()
    await button('Nächste Seite',panel).click()
    await focus(panel.locator('[role=status]'))
    await audit('suche')
    await select('profil')
    const profile=panel.getByLabel('Profile',{exact:true})
    await profile.fill('betrieb,!betrieb')
    assert(await button('Auflösung prüfen').isDisabled())
    await profile.fill('betrieb')
    await check('different')
    assert.match(await result.innerText(),/2\.0 statt 1\.0/)
    await panel.locator('.resolver-dependencies summary').click()
    await audit('konflikt')
    await profile.fill('!grundlage')
    assert.equal(await result.count(),0)
    await check('absent')
    await audit('fehlt')
    await select('offen')
    await check('incomplete')
    await audit('luecke')
    await select('vorgabe')
    await check('different')
    await panel.locator('.resolver-sources summary').click()
    await panel.locator('.resolver-sources li').filter({hasText:'stueckliste'}).waitFor()
    assert.match(await result.innerText(),/3\.0 statt 1\.0/)
    if(width===1440){
      await select('steuerung')
      await panel.locator('.resolver-properties summary').click()
      await panel.getByLabel('Properties',{exact:true}).fill('ziel.version=2.0')
      await check('different')
      await select('testfall')
      await panel.getByRole('combobox',{name:'Scope',exact:true}).selectOption('runtime')
      await check('absent')
      stale=true
      await button('Auflösung prüfen').click()
      await panel.getByRole('alert').waitFor()
      assert.equal(await result.count(),0)
    }
    assert.equal(unexpected,0)
    console.log(width+'×'+height+' · Maven, Auswahl, vier Befunde, Scope/Profile, Quelldialog, Fokus und axe OK')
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
