// Node 24, playwright-core, Chrome and axe-core via NODE_PATH. Use an existing local QA account.
// DEPOT_UX_BASELINE=1 measures the original 1.2 UI and reports findings without expecting the new navigation.
// DEPOT_UX_BASELINE=guided retains the intermediate 12-page navigation. ux2 retains 1.3. Default: 19 / 7 pages.
// Optional DEPOT_QA_GRAPH=<test ID from qa/dependencies.mjs> also opens the fixture's seven-edge graph.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')
const env = process.env
assert(env.DEPOT_QA_FIXTURE === '1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD,
  'Isolierte lokale Testinstanz und eingerichtetes QA-Konto nötig.')
const url = new URL(env.DEPOT_URL)
assert(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  && !url.search && !url.username && !url.password && !url.hash && url.pathname === '/')
const baseline = env.DEPOT_UX_BASELINE === '1'
const expanded=!baseline && env.DEPOT_UX_BASELINE!=='guided'
const current=expanded && env.DEPOT_UX_BASELINE!=='ux2'
const graph=env.DEPOT_QA_GRAPH
if(graph) assert(/^qa-deps-[0-9a-f]{8}$/.test(graph))
const axe = require.resolve('axe-core/axe.min.js')
const views = {
  ...(expanded?{dashboard:'Übersicht',connections:'Verbindungen',dependencies:'Abhängigkeiten'}:{}),
  ...(current?{portal:'Entwicklerportal'}:{}),
  repositories:'Repositories', artifacts:'Artefakte', builds:'Builds', activities:'Aktivitäten',
  users:'Benutzer', groups:'Gruppen', permissions:'Berechtigungen', tokens:'Zugriffstokens',
  storage:'Speicher', backups:'Sicherungen', ...(current?{maintenance:'Wartung'}:{}), monitoring:'Monitoring',
  ...(current?{retrievals:'Abrufe',integrations:'Webhooks'}:{}), operations:'Serverbetrieb',
  ...(current?{settings:'Einstellungen'}:{})
}
const editors = {
  repositories:'Repository anlegen', artifacts:'Datei hochladen', builds:'CI einrichten',
  users:'Benutzer anlegen', groups:'Gruppe anlegen', permissions:'Zugriff prüfen',
  tokens:'Token erstellen', storage:'Automatik einstellen', backups:'Zeitplan bearbeiten', monitoring:'Grenzwerte'
}
const sections={maintenance:['plans','history'],storage:['cleanup','integrity','quotas'], monitoring:[
  ...(current?['history','performance']:[]),'traffic','usage','errors',...(current?['prometheus']:[])
], backups:['archives','jobs']}
const browser = await chromium.launch({
  headless:true, channel:env.DEPOT_BROWSER || 'chrome',
  env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))
})
let stage='Start', audits=0, pages=0, dialogs=0, incomplete=0
const findings = new Set()
const manual = new Set()
const note = text => findings.add(stage+' · '+text)
const check = (ok, text) => { if (!ok) note(text) }

async function exercise(width,height) {
  const narrow=width<=1050
  const context=await browser.newContext({
    viewport:{width,height}, isMobile:width<=768, hasTouch:width<=768, reducedMotion:'reduce',
    locale:'de-DE', serviceWorkers:'block', acceptDownloads:false
  })
  const page=await context.newPage()
  page.setDefaultTimeout(7500)
  const setStage = name => { stage=width+' px · '+name }
  const button = name => page.getByRole('button',{name,exact:true})
  const nav=page.getByRole('navigation',{name:'Hauptnavigation'})
  const dialog=page.getByRole('dialog')
  const active = node => node.evaluate(el=>document.activeElement===el)
  const key = name => page.keyboard.press(name)
  const capture = async (path,action) => {
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/'+path),
      action()
    ])
    assert.equal(response.status(),200)
    return response.json()
  }
  const activate = async node => {
    await node.scrollIntoViewIfNeeded()
    await node.focus()
    assert(await active(node),'Schaltfläche nicht fokussierbar')
    await key('Enter')
  }
  const settle = async () => {
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    })
  }
  let blocked=0, errors=0, auth=0, loggedIn=false
  const requested=new Set()
  await context.route('**/*', route=>{
    const request=route.request(), target=new URL(request.url()), method=request.method()
    const session=method==='POST' && ['/api/v1/auth/login','/api/v1/auth/logout'].includes(target.pathname)
      && request.headers()['x-depot-ui']==='1'
    if(target.origin!==url.origin || request.headers().authorization ||
      !(['GET','HEAD'].includes(method) || session)){
      blocked++
      return route.abort()
    }
    if(session) auth++
    if(target.pathname.startsWith('/api/v1/')) requested.add(target.pathname.slice(8))
    return route.continue()
  })
  page.on('pageerror',()=>errors++)
  page.on('response',response=>{ if(response.status()>=400) errors++ })
  await context.addInitScript({path:axe})

  async function audit() {
    await settle()
    const result=await page.evaluate(async ()=>{
      const root=document.documentElement
      const modal=document.querySelector('dialog[open]')
      const overflow=[root,...document.querySelectorAll('dialog[open]')]
        .reduce((n,el)=>Math.max(n,el.scrollWidth-el.clientWidth),0)
      const describe=el=>el.localName+(el.classList.length?'.'+[...el.classList].slice(0,2).join('.'):'')
      const clipped=new Set()
      for(const el of (modal||document).querySelectorAll('button,a[href],input,select,textarea,summary')){
        const rect=el.getBoundingClientRect()
        if(!rect.width || !rect.height || el.closest('[inert]') || getComputedStyle(el).visibility==='hidden')continue
        if(rect.width>root.clientWidth+1) clipped.add(describe(el))
        for(let parent=el.parentElement;parent;parent=parent.parentElement) {
          const x=getComputedStyle(parent).overflowX
          if(x==='auto'||x==='scroll') break
          const frame=parent.getBoundingClientRect()
          if((x==='clip'||x==='hidden')&& (rect.left<frame.left-1 || rect.right>frame.right+1))
            clipped.add(describe(el)+' in '+describe(parent))
        }
      }
      // Only rule IDs and element types/classes leave Chrome. No form values or server content.
      const report=await window.axe.run(modal||document,{
        runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
        resultTypes:['violations'], elementRef:true
      })
      return {
        overflow, clipped:[...clipped], incomplete:report.incomplete.map(rule=>rule.id),
        issues:report.violations.map(v=>v.id+' ('+v.nodes.length+') '+[...new Set(v.nodes.map(n=>describe(n.element)))].slice(0,5).join(', '))
      }
    })
    audits++
    incomplete+=result.incomplete.length
    for (const id of result.incomplete) manual.add(id)
    check(result.overflow<=1,'Überlauf um '+result.overflow+' px')
    for (const detail of result.clipped) note('Abgeschnitten · '+detail)
    for (const issue of result.issues) note('axe · '+issue)
  }

  async function openMenu() {
    if(narrow) {
      await activate(button('Menü öffnen'))
      await nav.waitFor()
      await settle()
      check(await nav.evaluate(el=>el.contains(document.activeElement)),'Fokus außerhalb des offenen Menüs')
    }
    await nav.waitFor()
  }
  async function visit(id) {
    setStage(views[id])
    await openMenu()
    const entry=nav.getByRole('link',{name:views[id],exact:true})
    const changed=await entry.getAttribute('aria-current')!=='page'
    await activate(entry)
    if(narrow) await nav.waitFor({state:'hidden'})
    if(changed) await page.waitForURL(u=>u.hash.split('?')[0]==='#'+id)
    const title=page.getByRole('heading',{level:1,name:views[id],exact:true})
    await title.waitFor()
    await settle()
    if(changed) check(await page.evaluate(()=>document.activeElement.matches('main,h1,main [tabindex="-1"]:not(input)')),
      'Fokus nach Seitenwechsel außerhalb des Inhalts')
    assert.equal(await page.getByRole('heading',{level:1}).count(),1)
    check((await page.title()).includes(views[id]),'Seitentitel')
    assert.equal(await page.locator('nav[aria-label="Hauptnavigation"] [aria-current="page"]').count(),1)
    check(await page.locator('nav[aria-label="Hauptnavigation"] [aria-current="page"]').getAttribute('href')==='#'+id,
      'Aktive Navigation')
    // Let debounced queries finish before scanning the resulting controls and tables.
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(()=>![...document.querySelectorAll('main h3,main [role="status"]')]
      .some(el=>/wird geladen|werden geladen|wird ermittelt/.test(el.textContent)))
    await audit()
    pages++
  }
  async function inspectDialog(label, opener=button(label), returnTo=opener) {
    setStage(label)
    await activate(opener)
    await dialog.waitFor()
    await settle()
    dialogs++
    if(label.startsWith('Hilfe · ')) {
      assert.equal(await dialog.getAttribute('aria-label'),label)
      assert(await dialog.getByRole('heading',{level:3}).count()===1)
    }
    const inside=()=>dialog.evaluate(el=>el.contains(document.activeElement))
    check(await inside(),'Anfangsfokus außerhalb des Dialogs')
    await key('Tab')
    check(await inside(),'Tab im Dialog')
    await key('Shift+Tab')
    check(await inside(),'Umschalt+Tab im Dialog')
    await audit()
    if(!baseline && label==='Datei hochladen'){
      const option=button('Aus Maven-Koordinaten')
      await activate(option)
      await dialog.locator('input[type="file"]').setInputFiles({
        name:'demo-1.0-sources.jar',mimeType:'application/java-archive',buffer:Buffer.from('QA')
      })
      for (const [label,value] of [['groupId','com.firma'],['artifactId','demo'],['Version','1.0'],['Classifier (optional)','sources']])
        await dialog.getByLabel(label,{exact:true}).fill(value)
      await dialog.getByText(/\/com\/firma\/demo\/1\.0\/demo-1\.0-sources\.jar/).waitFor()
      await audit()
    }
    await key('Escape')
    await dialog.waitFor({state:'hidden'})
    await settle()
    check(await active(returnTo),'Fokus nach Escape')
  }
  async function connect(info) {
    setStage('Bestand und Projekt verbinden')
    const inventory=page.locator('.inventory')
    const physical=info.repositories.filter(r=>r.type!=='virtual')
    const sum=field=>physical.reduce((total,row)=>total+row[field],0)
    const count=n=>n.toLocaleString('de-DE')
    const amounts=await inventory.locator('strong').allTextContents()
    assert.equal(amounts[0],count(info.repositories.length))
    assert.equal(amounts[1],count(sum('count')))
    const bytes=sum('bytes')
    const unit=['B','KiB','MiB','GiB','TiB','PiB'].findLastIndex((_,i)=>bytes>=1024**i)
    const scale=Math.max(0,unit)
    assert.equal(amounts[2],(bytes/1024**scale).toLocaleString('de-DE',{maximumFractionDigits:1})+
      ' '+['B','KiB','MiB','GiB','TiB','PiB'][scale])
    assert.equal(await inventory.locator('a[href="#storage"]').count(),info.role==='admin'?1:0)
    assert.equal(await inventory.locator('a[href="#artifacts"]').count(),1)
    const sources=info.repositories.filter(r=>r.enabled)
    if(!sources.length)return
    const opener=page.getByRole('button',{name:/^Projekt verbinden/})
    await activate(opener)
    await dialog.waitFor()
    dialogs++
    const repo=dialog.getByRole('combobox',{name:'Repository',exact:true})
    const mode=dialog.getByRole('combobox',{name:'Zugang',exact:true})
    const task=dialog.getByRole('combobox',{name:'Aufgabe',exact:true})
    const expected=sources.find(r=>r.key==='maven-public'&&r.type==='virtual')??sources.find(r=>r.type==='virtual')??sources[0]
    assert.equal(await repo.inputValue(),expected.key)
    assert.deepEqual((await repo.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value))).sort(),
      sources.map(r=>r.key).sort())
    const samples=async()=>{
      const code=(await dialog.locator('pre').allTextContents()).join('\n')
      assert(!code.includes(env.DEPOT_PASSWORD))
      assert(code.includes(url.origin+'/artifactory/'+await repo.inputValue()))
      return code
    }
    const account=await samples()
    assert(account.includes('<username>'+info.name+'</username>') && account.includes('env.DEPOT_PASSWORD'))
    assert(!account.includes('env.DEPOT_TOKEN'))
    await audit()
    await mode.selectOption('ci')
    const token=await samples()
    assert(token.includes('<username>depot</username>')&&token.includes('env.DEPOT_TOKEN')&&!token.includes('env.DEPOT_PASSWORD'))
    assert.equal(await dialog.locator('a[href="#tokens"]').count(),info.role==='admin'?1:0)
    await activate(button('Gradle Kotlin'))
    assert((await samples()).includes('System.getenv("DEPOT_TOKEN")'))
    await audit()
    await mode.selectOption('account')
    assert((await samples()).includes('System.getenv("DEPOT_PASSWORD")'))
    const target=sources.find(r=>r.type==='local'&&info.writable.includes(r.key))
    if(target){
      await repo.selectOption(target.key)
      await activate(button('Maven'))
      await task.selectOption('publish')
      assert((await samples()).includes(target.policy==='snapshot'?'<snapshotRepository>':'<repository>'))
      assert((await dialog.innerText()).includes('distributionManagement'))
    } else assert.equal(await task.count(),0)
    await key('Escape')
    await dialog.waitFor({state:'hidden'})
    check(await active(opener),'Fokus nach Projekt verbinden')
  }
  async function dashboard(info) {
    setStage('Übersicht · Ziele und Berechtigungen')
    const workspace=page.getByRole('main')
    const links=dest=>workspace.locator('a[href="'+dest+'"]')
    const admin=info.role==='admin'
    assert(await workspace.getByRole('searchbox',{name:'Artefakt suchen'}).isVisible())
    for (const hash of ['#connections','#dependencies','#artifacts?filter=maven']) assert.equal(await links(hash).count(),1)
    const active=info.repositories.filter(r=>r.enabled)
    assert.equal(await links('#repositories?action=connect').count(),active.length?1:0)
    assert.equal(await links('#artifacts?upload=1').count(),
      active.some(r=>r.type==='local'&&info.writable.includes(r.key))?1:0)
    assert.equal((await links('#repositories?action=create').count())>0,admin)
    assert.equal(await links('#backups?action=schedule').count(),admin?1:0)
    for(const name of ['artifacts','builds']) assert(requested.has(name))
    if(admin) {
      assert(requested.has('monitoring/summary'))
      assert(!requested.has('monitoring'),'Die Übersicht soll nur die Zusammenfassung der Glocke laden.')
    }else{
      for (const hash of ['#users','#monitoring','#backups','#storage']) assert.equal(await links(hash).count(),0)
      assert(![...requested].some(path=>path.startsWith('monitoring')))
    }
    const names=info.repositories.map(r=>r.key)
    const latest=await page.locator('.dash-feed button.dash-line span small').allTextContents()
    assert(latest.length<=5 && latest.every(key=>names.includes(key)))
  }
  async function connections(info) {
    setStage('Verbindungen · Sichtbare Reihenfolge und Gegenrichtung')
    const selector=page.locator('#map-repo')
    const keys=info.repositories.map(r=>r.key)
    if(!keys.length){
      assert.equal(await selector.count(),0)
      return
    }
    assert.deepEqual((await selector.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value))).sort(),[...keys].sort())
    const chosen=page.locator('.map-selected')
    const targets=page.locator('.map-links a')
    const members=r=>r.members.filter(k=>keys.includes(k))
    const verify=async repo=>{
      await chosen.getByRole('heading',{name:repo.key,exact:true}).waitFor()
      assert.equal(await selector.inputValue(),repo.key)
      assert.equal(await chosen.locator('a[href="#repositories?setup='+repo.key+'"]').count(),1)
      assert.equal(await chosen.locator('a[href="#artifacts?repo='+repo.key+'"]').count(),repo.enabled?1:0)
      if(!repo.enabled) assert((await chosen.innerText()).includes('Deaktiviert'))
      else if(repo.type==='remote'&&repo.offline)assert((await chosen.innerText()).includes('Nur Cache'))
      const forward=repo.type==='virtual'
      const expected=forward?members(repo):info.repositories.filter(r=>r.type==='virtual'&&members(r).includes(repo.key)).map(r=>r.key)
      let actual=[]
      do {
        if(actual.length)await activate(button('Weitere Verbindungen'))
        const batch=await targets.locator('strong').allTextContents()
        assert.deepEqual(batch,expected.slice(actual.length,actual.length+6))
        const positions=await targets.locator('.map-position').allTextContents()
        batch.forEach((key,i)=>{
          const pos=forward?i+1+actual.length:members(info.repositories.find(r=>r.key===key)).indexOf(repo.key)+1
          assert.equal(positions[i],(forward?'Quelle ':'Position ')+pos)
        })
        actual.push(...batch)
      }while(actual.length<expected.length)
      assert.deepEqual(actual,expected)
      if(expected.length>6) {
        assert(await button('Weitere Verbindungen').isDisabled())
        for(let i=1;i<Math.ceil(expected.length/6);i++)await activate(button('Vorherige Verbindungen'))
        assert(await button('Vorherige Verbindungen').isDisabled())
        assert.deepEqual(await targets.locator('strong').allTextContents(),expected.slice(0,6))
      }
      return expected
    }
    const preferred=info.repositories.find(r=>r.key==='maven-public'&&r.enabled&&r.type==='virtual') ??
      info.repositories.find(r=>r.type==='virtual'&&r.enabled) ?? info.repositories.find(r=>r.enabled) ?? info.repositories[0]
    const expected=await verify(preferred)
    if(expected.length){
      await activate(targets.first())
      await verify(info.repositories.find(r=>r.key===expected[0]))
      await audit()
    }
    for(const variant of [info.repositories.find(r=>!r.enabled),info.repositories.find(r=>r.enabled&&r.type==='remote'&&r.offline)]) {
      if(variant && variant.key!==await selector.inputValue()){
        await selector.selectOption(variant.key)
        await verify(variant)
      }
    }
  }
  async function dependencies(info) {
    setStage('Abhängigkeiten · POM-Auswahl')
    const finder=page.locator('.dep-finder')
    const selector=finder.getByRole('combobox',{name:'Repository',exact:true})
    const filter=finder.getByRole('searchbox',{name:'POM suchen',exact:true})
    const sources=info.repositories.filter(r=>r.enabled&&r.type!=='virtual').map(r=>r.key)
    assert.deepEqual((await selector.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value))).sort(),['',...sources].sort())
    await filter.fill('qa-ux-no-match-171e93')
    await finder.getByRole('heading',{name:'Keine passende POM im sichtbaren Bestand'}).waitFor()
    await activate(button('Suche zurücksetzen'))
    assert.equal(await filter.inputValue(),'')
    if(!graph)return
    setStage('Abhängigkeiten · Sichtbare POM aus Testbestand')
    const repo=graph+'-root'
    assert(sources.includes(repo))
    const path='org/depot/qa/'+graph+'/app/1.0/app-1.0.pom'
    await selector.selectOption(repo)
    await filter.fill(path)
    const entry=finder.getByRole('link',{name:'POM öffnen · '+repo+'/'+path,exact:true})
    await entry.waitFor()
    const result=await capture('artifacts/dependencies',()=>activate(entry))
    assert.equal(result.repo,repo)
    assert.equal(result.path,path)
    assert.equal(result.dependencies.length,7)
    const graphPanel=page.locator('.dep-graph')
    await graphPanel.waitFor()
    assert(await page.getByRole('link',{name:'POM wechseln',exact:true}).isVisible())
    const edges=graphPanel.locator('.dep-target')
    assert.equal(await edges.count(),7)
    const showFilters=graphPanel.getByRole('button',{name:'Filter',exact:true})
    const filterBox=graphPanel.locator('#dep-filters')
    const collapsed=width<=620
    const toggle=async open=>{
      await activate(showFilters)
      assert.equal(await showFilters.getAttribute('aria-expanded'),String(open))
      assert.equal(await filterBox.isVisible(),open)
    }
    assert.equal(await showFilters.isVisible(),collapsed)
    if(collapsed){
      assert.equal(await showFilters.getAttribute('aria-controls'),'dep-filters')
      assert.equal(await showFilters.getAttribute('aria-expanded'),'false')
      assert(!await filterBox.isVisible())
      await toggle(true)
    }
    const directFilter=graphPanel.getByRole('searchbox',{name:'Direkte Abhängigkeiten filtern'})
    await graphPanel.getByRole('combobox',{name:'Scope'}).selectOption('test')
    assert.deepEqual(await edges.locator('h3').allTextContents(),['tools'])
    assert((await edges.innerText()).includes('Optional'))
    if(collapsed){
      await toggle(false)
      assert.equal(await edges.count(),1)
    }
    await activate(button('Filter zurücksetzen'))
    assert.equal(await edges.count(),7)
    check(await active(collapsed?showFilters:directFilter),'Fokus nach Zurücksetzen des Scope')
    if(collapsed)await toggle(true)
    const without=graphPanel.getByRole('checkbox',{name:'Ohne POM-Fundort'})
    await without.check()
    assert.equal(await edges.count(),5)
    await activate(button('Filter zurücksetzen'))
    assert(!await without.isChecked())
    check(await active(directFilter),'Fokus nach Zurücksetzen der offenen Filter')
    const core=edges.filter({has:page.getByRole('heading',{name:'core',exact:true})})
    await activate(core.locator('details.dep-locations > summary'))
    assert((await core.innerText()).includes('8+ POM-Fundorte'))
    assert((await core.innerText()).includes('Version aus dependencyManagement'))
    await audit()
    await activate(core.getByRole('link',{name:'POM öffnen · core aus '+graph+'-library',exact:true}))
    await graphPanel.locator('.dep-root').getByRole('heading',{name:'core',exact:true}).waitFor()
    const back=graphPanel.getByRole('link',{name:'Zurück zu Ebene 1',exact:true})
    await back.waitFor()
    await activate(back)
    await graphPanel.locator('.dep-root').getByRole('heading',{name:'app',exact:true}).waitFor()
    assert.equal(await edges.count(),7)
    await activate(page.getByRole('link',{name:'POM wechseln',exact:true}))
    await filter.waitFor()
    assert.equal(await filter.inputValue(),path)
  }
  try{
    setStage('Anmeldung')
    const status=await capture('auth/status',()=>page.goto(url.href))
    assert(status.local && !status.setup && !status.authenticated)
    const user=page.getByLabel('Benutzername',{exact:true})
    const password=page.getByLabel('Passwort',{exact:true})
    await user.waitFor()
    await audit()
    check(await active(user),'Anfangsfokus')
    await user.fill(env.DEPOT_USERNAME)
    await key('Tab')
    assert(await active(password))
    await password.fill(env.DEPOT_PASSWORD)
    const info=await capture('overview',()=>key('Enter'))
    loggedIn=true
    const admin=info.role==='admin'
    assert(['admin','deploy','scoped','read'].includes(info.role))
    await page.getByRole('heading',{name:expanded?views.dashboard:views.repositories,level:1,exact:true}).waitFor()
    console.log(width+' px · '+info.role+' · axe-core '+await page.evaluate(()=>window.axe.version))
    setStage('Hauptnavigation')
    await openMenu()
    const ids=Object.keys(views).slice(0,admin?undefined:current?8:expanded?7:4)
    assert.deepEqual((await nav.locator('a').evaluateAll(nodes=>nodes.map(el=>el.hash.slice(1)))).sort(),[...ids].sort())
    if(admin) check(await nav.locator('.nav-heading').count()===(baseline?2:3),'Navigationsbereiche')
    // The compact rail and its home link were introduced together. Classic Depot starts with Close.
    const rail=await page.locator('#navigation .home-link, .topline .rail-control').count()>0
    const home=page.getByRole('link',{name:'Jarbor – Übersicht',exact:true})
    if(rail){
      assert.equal(await home.getAttribute('href'),'#dashboard')
      assert.equal(await button('Navigation verkleinern').isVisible(),!narrow)
    }
    await audit()
    if(narrow) {
      const state=await page.locator('[aria-label="Menü öffnen"]').getAttribute('aria-expanded')
      check(state==='true','Fehlendes aria-expanded am Menü')
      if(!baseline){
        const close=button('Menü schließen')
          const first=rail?home:close
          await first.focus()
        await key('Shift+Tab')
        assert(await active(button('Abmelden')))
        await key('Tab')
          assert(await active(first))
          if(rail)await key('Tab')
        assert(await active(close))
      }
      await key('Escape')
      await nav.waitFor({state:'hidden'})
      await settle()
      check(await active(button('Menü öffnen')),'Fokus nach Escape im Menü')
    }
    if(rail){
      setStage('Kompakte Navigation und Startseite')
      if(!narrow){
        await activate(button('Navigation verkleinern'))
        await button('Navigation erweitern').waitFor()
        for(const id of ids){
          const link=nav.getByRole('link',{name:views[id],exact:true})
          assert(await link.isVisible())
          assert.equal(await link.getAttribute('href'),'#'+id)
          assert.equal(await link.getAttribute('title'),views[id])
        }
        assert(await button('Passwort ändern').isVisible())
        await audit()
      }
      await openMenu()
      await activate(nav.getByRole('link',{name:views.repositories,exact:true}))
      await page.getByRole('heading',{name:views.repositories,level:1,exact:true}).waitFor()
      await openMenu()
      await activate(home)
      await page.waitForURL(u=>u.hash==='#dashboard')
      await page.getByRole('heading',{name:views.dashboard,level:1,exact:true}).waitFor()
      if(narrow)await nav.waitFor({state:'hidden'})
      else{
        await activate(button('Navigation erweitern'))
        await button('Navigation verkleinern').waitFor()
      }
    }
    await openMenu()
    await inspectDialog('Passwort ändern',button('Passwort ändern'),narrow?button('Menü öffnen'):button('Passwort ändern'))
    if(!baseline){
      setStage('Zum Inhalt springen')
      const skip=page.getByRole('link',{name:/Zum .*inhalt|Zum Inhalt/i})
      await skip.focus()
      await settle()
      check(await skip.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth}),'Sprunglink unsichtbar')
      await key('Enter')
      await settle()
      check(await page.evaluate(()=>document.activeElement.matches('main,h1,main [tabindex="-1"]')),'Sprung zum Inhalt')
    }
    for(const id of ids){
      await visit(id)
      if(id==='dashboard')await dashboard(info)
      if(id==='retrievals'){
        assert(admin)
        assert(requested.has('retrievals'))
        assert.equal(await page.getByRole('main').getByRole('alert').count(),0)
      }
      if(id==='connections')await connections(info)
      if(id==='dependencies')await dependencies(info)
      if(!baseline && id==='repositories') await connect(info)
      if(!baseline && sections[id]){
        setStage(views[id]+' · Abschnittsziele')
        const jumps=page.getByRole('navigation',{name:'Auf dieser Seite'}).getByRole('button')
        await jumps.first().waitFor()
        assert.equal(await jumps.count(),sections[id].length)
        for(const [index,name] of sections[id].entries()){
          await activate(jumps.nth(index))
          await settle()
          const target=page.locator('#'+id+'-'+name)
          assert(await active(target))
          check(await target.evaluate(el=>{
            const r=el.getBoundingClientRect()
            return r.top>=-1 && r.bottom<=innerHeight+1 && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
          }),'Sprungziel verdeckt · '+name)
        }
      }
      if(!baseline) await inspectDialog('Hilfe · '+views[id],button('Hilfe'))
      const editor=editors[id]
      if(editor && (admin || id==='builds')){
        if(id==='artifacts' && !info.writable.length)continue
        if(id==='permissions' && !info.repositories.length)continue
        await page.waitForFunction(text=>[...document.querySelectorAll('main button')].some(b=>b.textContent.trim()===text&&!b.disabled),editor)
        await inspectDialog(editor)
      }
      if(id==='repositories' && !admin) assert.equal(await button('Repository anlegen').count(),0)
      if(id==='artifacts'){
        if(info.role==='read') assert.equal(await button('Datei hochladen').count(),0)
        for(const label of ['Maven-Filter','Eigenschaften']){
          setStage(label)
          const toggle=button(label)
          await activate(toggle)
          assert.equal(await toggle.getAttribute('aria-expanded'),'true')
          await audit()
          await activate(toggle)
          assert.equal(await toggle.getAttribute('aria-expanded'),'false')
        }
      }
    }
    if(!baseline){
      setStage('Suchen und öffnen')
      const trigger=button('Suchen und öffnen')
      await trigger.focus()
      await key('Control+k')
      await dialog.waitFor()
      await settle()
      check(await dialog.evaluate(el=>el.contains(document.activeElement)&&document.activeElement.matches('input')),'Suchfokus')
      const combo=dialog.getByRole('combobox',{name:'Suchen und öffnen'})
      const options=dialog.getByRole('option')
      const visibleNames=await options.locator('strong').allTextContents()
      assert.deepEqual(Object.keys(views).filter(id=>visibleNames.includes(views[id])),ids)
      const selected=async()=>assert.equal(await combo.getAttribute('aria-activedescendant'),
        await dialog.getByRole('option',{selected:true}).getAttribute('id'))
      await selected()
      const first=await combo.getAttribute('aria-activedescendant')
      await key('ArrowDown')
      await selected()
      assert.notEqual(await combo.getAttribute('aria-activedescendant'),first)
      await key('ArrowUp')
      await selected()
      assert.equal(await combo.getAttribute('aria-activedescendant'),first)
      if(!admin){
        for(const term of ['Repository anlegen','Benutzer anlegen','Token erstellen','Jarbor aktualisieren']){
          await combo.fill(term)
          assert.equal(await dialog.getByText(term,{exact:true}).and(dialog.locator('strong')).count(),0)
        }
        await combo.fill('')
      }
      await audit()
      await key('Escape')
      await dialog.waitFor({state:'hidden'})
      check(await active(trigger),'Fokus nach Schnellsuche')
      await activate(trigger)
      await dialog.waitFor()
      await combo.fill('Artefakte')
      await key('Enter')
      await dialog.waitFor({state:'hidden'})
      await page.waitForURL(u=>u.hash==='#artifacts')
      await page.getByRole('heading',{name:'Artefakte',level:1,exact:true}).waitFor()
      await page.goBack()
      await page.getByRole('heading',{name:views[ids.at(-1)],level:1,exact:true}).waitFor()
      setStage('Direkte Artefaktsuche')
      const term='qa-ux-no-match-171e93'
      await key('Control+k')
      await combo.fill(term)
      const [result]=await Promise.all([page.waitForResponse(r=>{
        const target=new URL(r.url())
        return target.pathname==='/api/v1/artifacts' && target.searchParams.get('q')===term
      }),key('Enter')])
      assert.equal(result.status(),200)
      await page.getByRole('heading',{name:'Keine Treffer',exact:true}).waitFor()
      assert.equal(await page.getByRole('searchbox').inputValue(),term)
      await audit()
      if(admin){
        setStage('Formular aus Schnellzugriff')
        await key('Control+k')
        await combo.fill('Benutzer anlegen')
        await key('Enter')
        await page.getByRole('dialog',{name:'Benutzer anlegen'}).waitFor()
        assert.equal(new URL(page.url()).hash,'#users')
        await key('Escape')
        await dialog.waitFor({state:'hidden'})
        await page.reload()
        await page.getByRole('heading',{name:'Benutzer',level:1,exact:true}).waitFor()
        assert.equal(await dialog.count(),0)
      }
      if(!admin){
        assert(!requested.has('retrievals'))
        setStage('Geschützte Route')
        await page.goto(url.href+'#users')
        await page.waitForURL(u=>u.hash==='#repositories')
        await page.getByRole('heading',{name:'Repositories',level:1,exact:true}).waitFor()
        await page.getByRole('status').filter({hasText:'nicht verfügbar'}).waitFor()
        assert.equal(await button('Benutzer anlegen').count(),0)
      }
    }
    setStage('Abmelden')
    await openMenu()
    await activate(button('Abmelden'))
    await button('Anmelden').waitFor()
    loggedIn=false
    assert.equal(auth,2)
    assert.equal(errors,0)
  } finally{
    if(loggedIn) {
      const response=await sessionRequest(context, 'post', url.origin+'/api/v1/auth/logout',{
        headers:{Origin:url.origin,'X-Depot-UI':'1'},data:{},maxRedirects:0
      })
      assert([204,401].includes(response.status()))
    }
    await context.close()
    assert.equal(blocked,0,'Unerwartete Netzwerkanfragen wurden blockiert.')
  }
}
try{
  await exercise(1366,820)
  await exercise(320,720)
  if(env.DEPOT_UX_BREAKPOINTS==='1'){
    await exercise(768,1024)
    await exercise(1050,675)
    await exercise(1051,675)
  }
}catch(error){
  const at=[...error.stack?.matchAll(/experience-browser\.mjs:(\d+):/g)??[]].slice(0,3).map(m=>m[1]).join('/')
  console.error(stage+' · Abbruch · '+error.name+(at?' · Zeile '+at:'')+(error.code==='ERR_ASSERTION'?' · '+error.operator:''))
  process.exitCode=1
}finally{
  await browser.close()
  for(const finding of findings)console.log(finding)
  console.log(pages+' Seitenaufrufe, '+dialogs+' Dialoge, '+audits+' axe-Läufe, '+findings.size+
    ' Befunde, '+incomplete+' maschinell unentschiedene Regelprüfungen.')
  if (manual.size) console.log('Manuell zu beurteilen · '+[...manual].sort().join(', '))
  if(!baseline && findings.size) process.exitCode=1
}
