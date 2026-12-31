// Node 24, Chrome, NODE_PATH with playwright-core and axe-core. Isolated local QA admin only.
// Optional DEPOT_DESIGN_WIDTHS=1440,390,320 and DEPOT_DESIGN_VIEWS=dashboard,storage for follow-up checks.
// DEPOT_DESIGN_BASELINE=1 records a light reference without requiring the dark palette.
import { sessionRequest } from './session-request.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require=createRequire(import.meta.url)
const {chromium}=require('playwright-core')
const axe=require.resolve('axe-core/axe.min.js')
const env=process.env
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD && env.DEPOT_URL,
  'Isolierte QA-Instanz mit bestehendem Administratorkonto erforderlich.')
const url=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(url.protocol)&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  &&url.pathname==='/'&&!url.search&&!url.hash&&!url.username&&!url.password)
const views={
  dashboard:'Übersicht', repositories:'Repositories', connections:'Verbindungen', artifacts:'Artefakte',
  dependencies:'Abhängigkeiten', builds:'Builds', activities:'Aktivitäten', users:'Benutzer',
  groups:'Gruppen', permissions:'Berechtigungen', tokens:'Zugriffstokens', storage:'Speicher',
  backups:'Sicherungen', monitoring:'Monitoring', retrievals:'Abrufe', operations:'Serverbetrieb'
}
const editors={
  repositories:'Repository anlegen', artifacts:'Datei hochladen', builds:'CI einrichten',
  users:'Benutzer anlegen', groups:'Gruppe anlegen', permissions:'Zugriff prüfen',
  tokens:'Token erstellen', storage:'Automatik einstellen', backups:'Zeitplan bearbeiten', monitoring:'Grenzwerte'
}
const widths=[...new Set((env.DEPOT_DESIGN_WIDTHS||'1440,390,320').split(',').map(Number))]
const ids=env.DEPOT_DESIGN_VIEWS==='login'?[]:[...new Set(env.DEPOT_DESIGN_VIEWS?.split(',')||Object.keys(views))]
assert(widths.every(w=>Number.isInteger(w)&&w>=320&&w<=2560)&&ids.every(id=>Object.hasOwn(views,id)))
const root=resolve(fileURLToPath(new URL('../',import.meta.url)),'tmp','design-review')
await mkdir(root,{recursive:true})
assert.equal(await realpath(root),root)
const baseline=env.DEPOT_DESIGN_BASELINE==='1'
const out=await mkdtemp(join(root,(baseline?'baseline-':'review-')+Date.now()+'-'))
console.log(out)
const records=[],findings=new Set()
const browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([k])=>!k.startsWith('DEPOT_')))})

// Keep DOM text, field values, URLs and exception messages out of diagnostics.
async function inspect(){
  const modal=document.querySelector('dialog[open]')
  const root=document.documentElement
  const describe=el=>el.localName+[...el.classList].filter(c=>/^[a-z-]+$/.test(c)).slice(0,2).map(c=>'.'+c).join('')
  const overflow=Math.max(...[root,...document.querySelectorAll('dialog[open],main:not([inert]),.sidebar.open')]
    .map(el=>el.scrollWidth-el.clientWidth))
  const clipped=new Set(), pale=new Set(), scrollers=new Set()
  for(const el of (modal||document.body).querySelectorAll('*')){
    if(el.closest('[inert]')||el instanceof SVGElement)continue
    const r=el.getBoundingClientRect()
    if(!r.width||!r.height)continue
    const style=getComputedStyle(el)
    if(style.visibility==='hidden')continue
    if(el.scrollWidth>el.clientWidth+1&&['auto','scroll'].includes(style.overflowX))scrollers.add(describe(el))
    const rgb=style.backgroundColor.match(/[\d.]+/g)?.map(Number)
    if(rgb&&Math.min(...rgb.slice(0,3))>180&&(rgb[3]??1)>.8&&r.width*r.height>1000)pale.add(describe(el))
    if(!el.matches('button,a[href],input,select,textarea,summary'))continue
    for(let parent=el.parentElement;parent;parent=parent.parentElement){
      const x=getComputedStyle(parent).overflowX
      if(x==='auto'||x==='scroll')break
      const frame=parent.getBoundingClientRect()
      if((x==='clip'||x==='hidden')&&(r.left<frame.left-1||r.right>frame.right+1))
        clipped.add(describe(el)+' in '+describe(parent))
    }
  }
  const report=await window.axe.run(modal||document,{
    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
    resultTypes:['violations','incomplete'],elementRef:true
  })
  // axe leaves some text over gradients undecided. Keep its manual flag even if spot checks pass.
  const points=[]
  const contrast=report.incomplete.find(r=>r.id==='color-contrast')?.nodes||[]
  for(const node of contrast){
    const el=node.element, style=getComputedStyle(el)
    if(!/^rgb\(/.test(style.color))continue
    const fg=style.color.match(/\d+/g).map(Number)
    const large=parseFloat(style.fontSize)>=(Number(style.fontWeight)>=700?18.67:24)
    for(const text of el.childNodes){
      if(text.nodeType!==Node.TEXT_NODE||!text.nodeValue.trim())continue
      const range=document.createRange()
      range.selectNodeContents(text)
      for(const rect of range.getClientRects())for(const f of [.1,.5,.9]){
        const x=Math.floor(rect.left+rect.width*f),y=Math.floor(rect.top+rect.height/2)
        if(document.elementFromPoint(x,y)===el)points.push({x,y,fg,large})
      }
    }
  }
  return {overflow,clipped:[...clipped],pale:[...pale],scrollers:[...scrollers],axe:window.axe.version,
    manual:report.incomplete.map(r=>r.id),
    points,contrastReview:[...new Set(contrast
      .map(n=>describe(n.element)+' · '+getComputedStyle(n.element).color))],
    violations:report.violations.map(r=>({id:r.id,count:r.nodes.length,
      targets:[...new Set(r.nodes.map(n=>{
        const c=n.any.find(a=>a.id==='color-contrast')?.data
        return describe(n.element)+(c?' '+c.fgColor+'/'+c.bgColor+' ('+c.contrastRatio+':1)':'')
      }))].slice(0,12)}))}
}

// Sample rendered pixels as well as CSS backgrounds. Large pale blocks are distinct from light glyphs.
async function colors({png,points}){
  const bytes=Uint8Array.fromBase64(png)
  const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
  const {width,height}=image
  const canvas=new OffscreenCanvas(width,height), ctx=canvas.getContext('2d')
  ctx.drawImage(image,0,0)
  image.close()
  const pixels=ctx.getImageData(0,0,width,height).data
  if(points){
    const luminance=rgb=>rgb.reduce((sum,c,i)=>{
      const f=c/255
      return sum+[.2126,.7152,.0722][i]*(f<=.04045?f/12.92:((f+.055)/1.055)**2.4)
    },0)
    const ratios=points.map(({x,y,fg,large})=>{
      const n=(y*width+x)*4, bg=pixels.subarray(n,n+3)
      const a=luminance(fg),b=luminance(bg)
      return {value:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),required:large?3:4.5}
    })
    return {samples:ratios.length,minimum:+Math.min(...ratios.map(r=>r.value)).toFixed(2),
      low:ratios.filter(r=>r.value<r.required).length}
  }
  let dark=0,light=0,blocks=0,total=0
  for(let y=0;y<height;y+=32)for(let x=0;x<width;x+=32){
    let pale=0
    for(let j=y;j<Math.min(y+32,height);j+=2)for(let i=x;i<Math.min(x+32,width);i+=2){
      const n=(j*width+i)*4,r=pixels[n],g=pixels[n+1],b=pixels[n+2]
      if(.2126*r+.7152*g+.0722*b<105)dark++
      if(Math.min(r,g,b)>185){light++;pale++}
      total++
    }
    if(pale>224)blocks++
  }
  return {height,darkPercent:+(100*dark/total).toFixed(2),lightPercent:+(100*light/total).toFixed(2),paleBlocks:blocks}
}

async function review(width){
  const mobile=width<=768
  const context=await browser.newContext({viewport:{width,height:width===320?720:mobile?844:900},
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,locale:'de-DE',reducedMotion:'reduce',
    serviceWorkers:'block',acceptDownloads:false,colorScheme:'light'})
  let stage='login',session=false
  const note=text=>findings.add(width+' · '+stage+' · '+text)
  await context.addInitScript({path:axe})
  const page=await context.newPage()
  page.setDefaultTimeout(10000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const nav=page.getByRole('navigation',{name:'Hauptnavigation'})
  const dialog=page.getByRole('dialog')
  const pending=new Set()
  page.on('request',req=>{if(['fetch','xhr'].includes(req.resourceType()))pending.add(req)})
  page.on('requestfinished',req=>pending.delete(req))
  page.on('requestfailed',req=>{pending.delete(req);if(req.failure()?.errorText!=='net::ERR_ABORTED')note('Netzwerkfehler')})
  page.on('pageerror',()=>note('JavaScript-Ausnahme'))
  page.on('console',m=>{if(m.type()==='error')note('Konsolenfehler')})
  page.on('response',r=>{if(r.status()>=400)note('HTTP '+r.status())})
  await context.route('**/*',route=>{
    const req=route.request(),target=new URL(req.url())
    const auth=req.method()==='POST'&&['/api/v1/auth/login','/api/v1/auth/logout'].includes(target.pathname)
      &&req.headers()['x-depot-ui']==='1'
    if(target.origin!==url.origin||req.headers().authorization||!(auth||['GET','HEAD'].includes(req.method()))){
      note('Unerwartete Anfrage blockiert')
      return route.abort()
    }
    return route.continue()
  })
  async function audit(id,fullPage=true){
    stage=id
    await page.waitForFunction(()=>![...document.querySelectorAll('main h3,main [role=status]')]
      .some(el=>/wird geladen|werden geladen|wird ermittelt/.test(el.textContent)))
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
    for(let i=0;i<100&&pending.size;i++)await page.waitForTimeout(50)
    assert(!pending.size)
    assert(await page.evaluate(secret=>!document.body.innerText.includes(secret)
      && ![...document.querySelectorAll('input,textarea')].some(el=>el.value.includes(secret)
        ||(el.type==='password'&&el.value)),env.DEPOT_PASSWORD))
    const {points,...data}=await page.evaluate(inspect)
    const png=await page.screenshot({fullPage,animations:'disabled',caret:'hide',
      mask:[page.locator('.ops-paths code, .backup-path code'),
        page.locator('code').filter({hasText:/[a-z]:\\Users\\|\/(?:home|Users)\//i})],maskColor:'#42526b'})
    const pixels=await page.evaluate(colors,{png:png.toString('base64')})
    if(points.length){
      const back=await page.screenshot({animations:'disabled',caret:'hide',
        style:'* { -webkit-text-fill-color:transparent!important; text-shadow:none!important }'})
      data.contrastSample=await page.evaluate(colors,{png:back.toString('base64'),points})
      if(data.contrastSample.low)note('Kontrast-Stichprobe prüfen · '+data.contrastSample.minimum+':1')
    }
    await writeFile(join(out,width+'-'+id+'.png'),png,{flag:'wx'})
    if(data.overflow>1)note('Horizontaler Überlauf '+data.overflow+' px')
    for(const c of data.clipped)note('Beschnitten · '+c)
    for(const v of data.violations)note(v.id+' × '+v.count+' · '+v.targets.join(', '))
    if(!baseline&&(pixels.darkPercent<65||pixels.paleBlocks>=3||data.pale.length))
      note('Helle Flächen prüfen · '+pixels.darkPercent+' % dunkel, '+pixels.paleBlocks+' helle Blöcke · '+data.pale.join(', '))
    records.push({width,id,...pixels,...data})
  }
  async function modal(id,opener){
    stage=id
    await opener()
    await dialog.waitFor()
    await audit(id,false)
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
  }
  try{
    const [status]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/status'),
      page.goto(url.href)])
    const state=await status.json()
    assert(state.local&&!state.setup&&!state.authenticated)
    await button('Anmelden').waitFor()
    await audit('login')
    if(!ids.length)return
    await page.getByLabel('Benutzername',{exact:true}).fill(env.DEPOT_USERNAME)
    await page.getByLabel('Passwort',{exact:true}).fill(env.DEPOT_PASSWORD)
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/overview'),
      button('Anmelden').click()])
    session=true
    assert.equal((await response.json()).role,'admin')
    await page.getByRole('heading',{name:views.dashboard,exact:true,level:1}).waitFor()
    const collapsed=!await nav.isVisible()
    if(collapsed){
      await button('Menü öffnen').click()
      await nav.waitFor()
    }
    assert.deepEqual((await nav.locator('a').evaluateAll(nodes=>nodes.map(el=>el.hash.slice(1)))).sort(),Object.keys(views).sort())
    if(collapsed){
      await audit('menu',false)
      const first=page.locator('#navigation').locator('button:visible:enabled,a[href]:visible').first()
      await first.focus()
      await page.keyboard.press('Shift+Tab')
      if(!await button('Abmelden').evaluate(el=>document.activeElement===el))note('Rückwärtstab aus dem Menü')
      await page.keyboard.press('Tab')
      if(!await first.evaluate(el=>document.activeElement===el))note('Vorwärtstab aus dem Menü')
      await page.keyboard.press('Escape')
      await nav.waitFor({state:'hidden'})
    }else if(!baseline){
      stage='compact'
      await button('Navigation verkleinern').click()
      await button('Navigation erweitern').waitFor()
      for(const label of Object.values(views)){
        if(!await nav.getByRole('link',{name:label,exact:true}).isVisible())note('Kompakter Link fehlt · '+label)
      }
      await audit('compact')
      await button('Navigation erweitern').click()
      await button('Navigation verkleinern').waitFor()
    }
    for(const id of ids){
      stage=id
      if(id!=='dashboard'||!(await page.getByRole('heading',{level:1,name:views.dashboard,exact:true}).isVisible()))
        await page.goto(url.href+'#'+id)
      await page.getByRole('heading',{level:1,name:views[id],exact:true}).waitFor()
      await page.evaluate(()=>window.scrollTo(0,0))
      await audit(id)
      if(id==='dashboard')await modal('search',()=>page.keyboard.press('Control+k'))
      if(editors[id])await modal(id+'-dialog',()=>button(editors[id]).click())
    }
  }catch(error){
    const line=error.stack?.match(/design-review\.mjs:(\d+):/)?.[1]
    note('Abbruch '+error.name+' · Zeile '+line)
  }finally{
    if(session){
      const response=await sessionRequest(context, 'post', url.origin+'/api/v1/auth/logout',{
        headers:{Origin:url.origin,'X-Depot-UI':'1'},data:{},maxRedirects:0})
      if(response.status()!==204)note('Abmeldung fehlgeschlagen')
    }
    await context.close()
  }
}
try{
  const runs=await Promise.allSettled(widths.map(review))
  for(const [i,result] of runs.entries())if(result.status==='rejected')findings.add(widths[i]+' · Kontextfehler')
}finally{
  await browser.close()
  records.sort((a,b)=>a.width-b.width||a.id.localeCompare(b.id))
  await writeFile(join(out,'report.json'),JSON.stringify({baseline,widths,ids,records,findings:[...findings]},null,2))
  for(const finding of findings)console.log(finding)
  console.log(records.length+' Ansichten mit Screenshot und axe, '+findings.size+' Befunde. Manuell prüfen · '+
    [...new Set(records.flatMap(r=>r.manual))].join(', '))
  if(findings.size)process.exitCode=1
}
