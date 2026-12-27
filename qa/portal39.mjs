// Standalone browser checks on a disposable loopback installation. Repositories remain.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'

const require=createRequire(import.meta.url), {chromium,request}=require('playwright-core')
const env=process.env, base=env.DEPOT_URL
assert(env.DEPOT_QA_FIXTURE==='1'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
assert(env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&env.NODE_USE_ENV_PROXY!=='1')
const id=randomUUID().slice(0,8), repo='versand-'+id, team='public-'+id, target='releases-'+id
const protectedRepo=env.DEPOT_RELEASE_REPOS?.split(',').includes('qa-cli-freigabe')?'qa-cli-freigabe':null
const reader={username:'reader-'+id,password:randomUUID(),role:'scoped'}
const group='com.firma.versand', artifact='paket-client', file=artifact+'-4.1.0.jar'
const path=group.replaceAll('.','/')+'/'+artifact+'/4.1.0/'+file
const bytes=Buffer.from('504b0506'+'00'.repeat(18),'hex')
const sha256=createHash('sha256').update(bytes).digest('hex')
const admin=await request.newContext({baseURL:base}), grants=[]
let browser, out, created=false, audits=0, incomplete=0

async function call(path,method,status,data){
  const res=await admin.fetch(path,{method,data,maxRedirects:0,headers:{Origin:base,'X-Depot-UI':'1'}})
  try{
    assert.equal(res.status(),status,method+' '+path+' HTTP '+res.status())
    if(path==='/api/v1/permissions')return (await res.json()).id
  }finally{await res.dispose()}
}
const post=(path,data,status=201)=>call('/api/v1/'+path,'POST',status,data)
async function seed(){
  await post('auth/login',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  await post('repositories',{key:repo,type:'local',policy:'mixed'})
  await post('repositories',{key:team,type:'virtual',members:[repo]})
  for(const key of [target,protectedRepo].filter(Boolean))
    await post('repositories',{key,type:'local',policy:'release'})
  await call('/artifactory/'+repo+'/'+path,'PUT',201,bytes)
  await post('users',reader)
  created=true
  for(const key of [repo,team,target,protectedRepo].filter(Boolean)){
    const rule=await post('permissions',{subjectType:'user',subject:reader.username,repo:key,
      prefix:'',level:key===team?'read':'deploy'})
    assert(rule)
    grants.push(rule)
  }
}

async function exercise(width,height){
  const ctx=await browser.newContext({viewport:{width,height},locale:'de-DE',reducedMotion:'reduce',
    isMobile:width<=768,hasTouch:width<=768,serviceWorkers:'block'})
  await ctx.addInitScript({path:require.resolve('axe-core/axe.min.js')})
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async text=>{if(window.deny)throw Error('test');window.copied=text}
  }}))
  const page=await ctx.newPage()
  page.setDefaultTimeout(12000)
  let errors=0, oidc=false, step='Anmeldung'
  page.on('pageerror',()=>errors++)
  page.on('response',response=>{if(response.status()>=400)errors++})
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url())
    const login=req.method()==='POST'&&url.pathname==='/api/v1/auth/login'&&req.headers()['x-depot-ui']==='1'
    if(url.origin!==base||req.headers().authorization||!login&&req.method()!=='GET'||url.pathname.startsWith('/artifactory/')){
      errors++
      return route.abort()
    }
    if(oidc&&url.pathname==='/api/v1/overview'){
      const response=await route.fetch()
      return route.fulfill({response,json:{...await response.json(),name:'oidc:qa-cli',federated:true}})
    }
    return route.continue()
  })
  const panel=page.locator('.portal38'), cli=panel.getByRole('region',{name:'Terminalbefehle'})
  const button=name=>panel.getByRole('button',{name,exact:true})
  const select=name=>panel.getByRole('combobox',{name,exact:true})
  const source=select('Repository'), mode=select('Zugang'), task=select('Aufgabe')
  const commands=cli.locator('li > div > code')
  const press=async el=>{await el.focus();await page.keyboard.press('Enter')}
  const choose=async()=>{
    await press(panel.locator('.portal38-result').filter({hasText:file}))
    await panel.locator('.portal38-chosen[data-state="selected"]').waitFor()
  }
  const read=async(linux,ci,...steps)=>{
    await cli.getByRole('group',{name:'Plattform'}).waitFor()
    const expected=steps.map(s=>(linux?'./jarbor-cli ':'.\\Jarbor-CLI.cmd ')+s+' --url '+base+
      (ci?' --token':' --user '+reader.username))
    assert.deepEqual(await commands.allTextContents(),expected)
    // Keep --option on one line even when a command wraps at narrow viewports.
    const options=await commands.locator('span').evaluateAll(nodes=>
      nodes.filter(el=>el.getClientRects().length===1).map(el=>el.textContent))
    assert.deepEqual(options,expected.flatMap(s=>s.split(' ').filter(v=>v.startsWith('--'))))
    const text=await cli.innerText()
    assert(text.includes(ci?'DEPOT_TOKEN':'DEPOT_PASSWORD')&&!text.includes(ci?'DEPOT_PASSWORD':'DEPOT_TOKEN'))
    for(const secret of [env.DEPOT_PASSWORD,reader.password])assert(!text.includes(secret))
    const copies=cli.locator('li > div > button')
    assert.equal(await copies.count(),expected.length)
    for(let i=0;i<expected.length;i++){
      await page.evaluate(()=>{window.copied=null})
      await press(copies.nth(i))
      await page.waitForFunction(()=>window.copied!==null)
      assert.equal(await page.evaluate(()=>window.copied),expected[i])
    }
  }
  const audit=async label=>{
    await cli.locator('button.copied').first().waitFor({state:'hidden'})
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true})
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '.portal38, .portal38 button, .portal38 .segments, .portal39-steps, .portal39-steps li, .portal39-steps code')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className)),[])
    const report=await page.evaluate(async()=>{
      const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      const summary=items=>items.map(v=>[v.id,v.nodes.length,v.nodes[0]?.target])
      return {violations:summary(result.violations),incomplete:summary(result.incomplete)}
    })
    audits++
    incomplete+=report.incomplete.length
    if(report.incomplete.length)console.log(width,label,JSON.stringify(report.incomplete))
    assert.deepEqual(report.violations,[])
  }
  try{
    await page.goto(base)
    await page.locator('#username').fill(reader.username)
    await page.locator('#password').fill(reader.password)
    await page.getByRole('button',{name:'Anmelden',exact:true}).click()
    await page.locator('.workspace').waitFor()
    await page.goto(base+'/#portal?repo='+repo)
    await press(button('Jarbor CLI'))
    step='Einstieg und Wechsel zwischen Vorlage und CLI'
    await read(false,false,'ping','repos')
    await press(button('Maven'))
    await choose()
    await press(button('Jarbor CLI'))
    if(width<=390){
      await press(button('Zu den Befehlen'))
      assert(await cli.getByRole('heading',{name:'Terminalbefehle'}).evaluate(el=>el===document.activeElement))
    }
    const download=(key,sep)=>'download '+key+'/'+path+' "$HOME'+sep+file+'" --sha256 '+sha256
    const search='search --group '+group+' --artifact '+artifact+' --repos '+repo
    await audit('powershell')
    await read(false,false,'info '+repo+'/'+path,download(repo,'\\'),search)
    step='Linux und CI'
    await press(button('Linux'))
    await mode.selectOption('ci')
    await read(true,true,'info '+repo+'/'+path,download(repo,'/'),search)
    await press(button('Gradle Kotlin'))
    assert((await panel.locator('pre code').textContent()).includes('implementation("'+group+':'+artifact+':4.1.0")'))
    await press(button('Jarbor CLI'))
    step='Virtuelle Gruppe'
    await source.selectOption(team)
    assert.equal(await task.count(),0)
    assert.equal(await panel.locator('.portal38-chosen').count(),0)
    await choose()
    await audit('linux')
    await read(true,true,'info '+team+'/'+path,download(team,'/'))
    assert((await cli.innerText()).includes(repo))
    step='Freigaben und Upload'
    if(protectedRepo){
      await source.selectOption(protectedRepo)
      assert.equal(await task.count(),0)
      assert.equal(await panel.getByRole('link',{name:'Builds'}).getAttribute('href'),'#builds')
      assert(!(await cli.innerText()).includes('upload'))
    }
    const upload=(key,v)=>'upload "$HOME/jarbor-demo-'+v+'.jar" '+key+'/com/example/jarbor-demo/'+v+'/jarbor-demo-'+v+'.jar'
    for(const [key,v] of [[repo,'1.0.0-SNAPSHOT'],[target,'1.0.0']]){
      await source.selectOption(key)
      await task.selectOption('publish')
      assert((await cli.innerText()).includes('Ersetze beide Beispielpfade'))
      if(key===target)await audit('upload')
      await read(true,true,'ping',upload(key,v))
    }
    if(width===1440){
      step='Ungültiger Verweis und geänderte Prüfsumme'
      for(const params of [{repo,path:'x/$(test).jar',sha256},{repo,path,sha256:'0'.repeat(64)}]){
        const previous=await panel.elementHandle()
        await page.goto(base+'/#portal?'+new URLSearchParams(params))
        await page.waitForFunction(old=>!old.isConnected,previous)
        await panel.getByRole('alert').waitFor()
        await press(button('Jarbor CLI'))
        assert.equal(await commands.count(),0)
      }
      step='Simulierte Firmenanmeldung und manuelles Kopieren'
      oidc=true
      await page.goto(base+'/#portal?'+new URLSearchParams({repo,path,sha256}))
      await page.reload()
      await panel.locator('.portal38-chosen[data-state="selected"]').waitFor()
      assert.equal(await mode.locator('option').count(),1)
      await press(button('Jarbor CLI'))
      await page.evaluate(()=>{window.deny=true})
      await press(button('JAR herunterladen · Befehl kopieren'))
      const dialog=page.getByRole('dialog',{name:'Manuell kopieren'})
      assert.equal(await dialog.getByLabel('Inhalt').inputValue(),'.\\Jarbor-CLI.cmd '+download(repo,'\\')+' --url '+base+' --token')
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
    }
    assert.equal(errors,0)
    console.log('CLI im Entwicklerportal '+width+'×'+height+' OK')
  }catch(error){
    console.log('Letzter Testschritt',width,step)
    throw error
  }finally{await ctx.close()}
}

try{
  await seed()
  const folder=resolve('tmp/portal39-review')
  await mkdir(folder,{recursive:true})
  assert.equal(await realpath(folder),folder)
  out=await mkdtemp(join(folder,'run-'))
  console.log(out)
  browser=await chromium.launch({channel:env.DEPOT_BROWSER||'chrome',headless:true,
    env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})
  for(const [w,h] of [[1440,900],[768,1024],[390,844],[320,680]])await exercise(w,h)
  console.log(audits+' axe-Läufe, 0 Verstöße, '+incomplete+' maschinell unentschiedene Regelprüfungen.')
}finally{
  await browser?.close()
  try{
    for(const rule of grants)await call('/api/v1/permissions/'+encodeURIComponent(rule),'DELETE',204)
    if(created)await call('/api/v1/users/'+reader.username,'DELETE',204)
  }finally{await admin.dispose()}
}
