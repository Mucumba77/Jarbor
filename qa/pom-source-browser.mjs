// Node 24, playwright-core, axe-core. Adds unique demo repositories to an isolated local instance.
import { sessionRequest } from './session-request.mjs'
import {createRequire} from 'node:module'
import {randomUUID,createHash} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const env=process.env, server=new URL(env.DEPOT_URL)
assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD)
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.search&&!server.hash&&server.pathname==='/')
const require=createRequire(import.meta.url),{chromium}=require('playwright-core')
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})
const api='/api/v1/', endpoint=api+'artifacts/pom-source'
const repo='werft-'+randomUUID().slice(0,8)
const base='de/werft/routenplaner/2.4.0/routenplaner-2.4.0'
const dep='de/werft/seekarten/1.8.2/seekarten-1.8.2.pom'
const longPath='de/werft/handbuch/3.1/handbuch-3.1.pom'
const demo=[
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<project xmlns="http://maven.apache.org/POM/4.0.0">',
  '  <modelVersion>4.0.0</modelVersion>',
  '',
  '  <groupId>de.werft</groupId>',
  '  <artifactId>routenplaner</artifactId>',
  '  <version>2.4.0</version>',
  '  <name>Routenplaner für Küstenfahrten</name>',
  '',
  '  <properties>',
  '    <seekarten.version>1.8.2</seekarten.version>',
  '    <maven.compiler.release>21</maven.compiler.release>',
  '  </properties>',
  '',
  '  <dependencies>',
  '    <dependency>',
  '      <groupId>de.werft</groupId>',
  '      <artifactId>seekarten</artifactId>',
  '      <version>$'+'{seekarten.version}</version>',
  '    </dependency>',
  '  </dependencies>',
  '</project>'
].join('\r\n')
const child='<project><groupId>de.werft</groupId><artifactId>seekarten</artifactId><version>1.8.2</version></project>'
const longText=['<project>','<!-- <img src="/never-load"> Treffer-Anfang -->',
  ...Array.from({length:430},(_,i)=>'<!-- Zeile '+i+' '+(i===190?'ü'.repeat(26000)+'Langzeilenende':'')+' -->'),
  '<name>Treffer-Ende</name>','</project>'].join('\n')
const headers={Origin:server.origin,'X-Depot-UI':'1'}
const graph=server.origin+'/#dependencies?'+new URLSearchParams({repo,path:base+'.pom'})
const hash=s=>createHash('sha256').update(s).digest('hex')
const focus=async locator=>{
  await locator.waitFor()
  await locator.page().waitForFunction(element=>element===document.activeElement,await locator.elementHandle(),{timeout:3000})
}
async function run(width,height,first){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,locale:'de-DE',
    reducedMotion:'reduce',serviceWorkers:'block'})
  const page=await context.newPage()
  await context.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.qaText=text}}}))
  page.setDefaultTimeout(12000)
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const view=page.locator('.pom-source'),code=view.locator('.pom-code'),search=view.getByRole('searchbox')
  const active=view.locator('mark[aria-current=true]').first()
  const modal=page.locator('dialog[open]')
  const root=page.locator('.dep-root .pom-open'),finder=page.getByRole('searchbox',{name:'POM suchen'})
  const snapshot=async name=>{
    if(!env.DEPOT_POM_SCREENSHOTS)return
    await mkdir(env.DEPOT_POM_SCREENSHOTS,{recursive:true})
    await page.screenshot({path:join(env.DEPOT_POM_SCREENSHOTS,width+'-'+name+'.png')})
  }
  const fit=async()=>{
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.pom-source,.pom-tools,.dep-source,.dep-finder')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[])
    assert.equal(await modal.count(),1)
  }
  const open=async (target,path,text)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint),target.click()])
    assert.equal(response.status(),200)
    assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),{repo,path,sha256:hash(text)})
    assert.equal((await response.json()).text,text)
    await code.waitFor()
    await focus(button('Zurück',view))
    await fit()
  }
  let phase='Anmelden', simulate=0,errors=0
  page.on('pageerror',()=>errors++)
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url())
    if(u.origin!==server.origin||u.pathname==='/never-load'||req.headers().authorization||
      (req.method()!=='GET'&&!(req.method()==='POST'&&[api+'auth/login',api+'auth/logout'].includes(u.pathname)&&req.headers()['x-depot-ui']==='1'))){
      errors++
      return route.abort()
    }
    if(simulate&&u.pathname===endpoint){
      const status=simulate
      simulate=0
      return route.fulfill({status,json:{message:'Simulierter Prüfzustand'}})
    }
    return route.continue()
  })
  try{
    await page.goto(server.href)
    await page.locator('#username').fill(env.DEPOT_USERNAME)
    await page.locator('#password').fill(env.DEPOT_PASSWORD)
    await button('Anmelden').click()
    await page.locator('.workspace').waitFor()
    if(first){
      const res=await sessionRequest(context, 'post', server.origin+api+'repositories',{headers,data:{key:repo,type:'local',policy:'release'},maxRedirects:0})
      assert.equal(res.status(),201)
      for(const [path,text] of [[base+'.pom',demo],[base+'.jar','routenplaner'],[dep,child],[longPath,longText]]){
        const put=await sessionRequest(context, 'put', server.origin+'/artifactory/'+repo+'/'+path,{headers,data:Buffer.from(text),maxRedirects:0})
        assert.equal(put.status(),201)
      }
      await page.reload()
      await page.locator('.workspace').waitFor()
    }
    phase='POM-Suche'
    await page.goto(server.origin+'/#dependencies')
    await page.getByRole('combobox',{name:'Repository',exact:true}).selectOption(repo)
    await finder.fill('handbuch-3.1.pom')
    const entry=button('POM-Quelltext · handbuch-3.1.pom aus '+repo)
    await open(entry,longPath,longText)
    assert.equal(await view.locator('img').count(),0)
    assert((await code.innerText()).includes('<img src="/never-load">'))
    await button('Nächste Seite',view).click()
    await button('Vorherige Seite',view).click()
    await page.keyboard.press('Control+f')
    await focus(search)
    phase='Seitenübergreifende Suche'
    await search.fill('tReFfEr-')
    await active.waitFor()
    const hit=()=>active.evaluate(el=>el.closest('.pom-line').textContent)
    assert.match(await hit(),/Treffer-Anfang/)
    await search.press('Enter')
    assert.match(await hit(),/Treffer-Ende/)
    await search.press('Shift+Enter')
    assert.match(await hit(),/Treffer-Anfang/)
    await search.fill('Langzeilenende')
    await active.filter({hasText:'Langzeilenende'}).waitFor()
    await button('Zeilenumbruch',view).click()
    await page.waitForFunction(()=>{
      const box=document.querySelector('.pom-code')
      const hit=box.querySelector('mark').getBoundingClientRect()
      const numbers=box.querySelector('.pom-line > span').getBoundingClientRect()
      const bounds=box.getBoundingClientRect()
      return hit.left>=numbers.right&&hit.right<=bounds.left+box.clientWidth+1&&
        hit.top>=bounds.top&&hit.bottom<=bounds.top+box.clientHeight+1
    },null,{timeout:3000})
    await fit()
    await button('Quelltext kopieren',view).click()
    assert.equal(await page.evaluate(()=>window.qaText),longText)
    await page.keyboard.press('Escape')
    await focus(entry)
    assert.equal(await finder.inputValue(),'handbuch-3.1.pom')
    phase='Graph und Fundort'
    await page.goto(graph)
    await root.waitFor()
    await snapshot('graph')
    if(await button('Filter').isVisible())await button('Filter').click()
    const filter=page.getByRole('searchbox',{name:'Direkte Abhängigkeiten filtern'})
    await filter.fill('seekarten')
    const sources=page.locator('.dep-locations:not([open]) > summary')
    if(await sources.isVisible())await sources.click()
    const location=page.locator('.dep-source').filter({hasText:repo}).locator('.pom-open')
    await open(location,dep,child)
    await button('Zurück',view).click()
    await focus(location)
    assert.equal(await filter.inputValue(),'seekarten')
    phase='Quelltext und Tastatur'
    await open(root,base+'.pom',demo)
    await search.fill('<artifactId>routenplaner')
    await active.filter({hasText:'<artifactId>routenplaner'}).waitFor()
    assert.equal(await button('Nächste Seite',view).count(),0)
    await search.fill('seekarten')
    await active.filter({hasText:'seekarten'}).waitFor()
    await snapshot('quelle')
    const violations=await page.evaluate(async()=> (await window.axe.run('.pom-source',
        {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))
    assert.deepEqual(violations,[])
    await button('Nächster Treffer',view).click()
    await button('Vorheriger Treffer',view).click()
    await button('Quelltext kopieren',view).click()
    assert.equal(await page.evaluate(()=>window.qaText),demo)
    await button('Zurück',view).click()
    await focus(root)
    phase='Moduldateien und JAR'
    await page.locator('.dep-root .dep-module-files').click()
    await button('routenplaner-2.4.0.jar',modal).click()
    const file=button('POM-Quelltext',modal)
    await open(file,base+'.pom',demo)
    await page.keyboard.press('Escape')
    await focus(file)
    await button('Zurück zu Moduldateien',modal).click()
    await button('routenplaner-2.4.0.jar',modal).waitFor()
    await page.keyboard.press('Escape')
    for(const status of [404,409,413,415,503]){
      phase='Simulierter Fehler '+status
      simulate=status
      await root.click()
      await modal.getByRole('alert').waitFor()
      await focus(button('Zurück',view))
      assert.equal(simulate,0)
      assert.equal(await code.count(),0)
      assert.equal(await button('Quelltext kopieren',view).count(),0)
      await fit()
      await page.keyboard.press('Escape')
      await focus(root)
    }
    assert.equal(errors,0)
    console.log(width+'×'+height+' · POM-Quelltext, Suche, Kopie, Rückwege, WCAG-Automatik und Fehlerfälle OK')
  }catch(e){
    console.error(width+' · '+phase)
    if(env.DEPOT_POM_SCREENSHOTS)await snapshot('fehler')
    throw e
  }finally{
    await sessionRequest(context, 'post', server.origin+api+'auth/logout',{headers,data:{},maxRedirects:0})
    await context.close()
  }
}
try{
  for(const [w,h] of [[1440,940],[390,844],[320,700]])await run(w,h,w===1440)
}finally{await browser.close()}
