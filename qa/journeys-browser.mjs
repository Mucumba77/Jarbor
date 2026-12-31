// End-to-end journey and optional screenshots on an EMPTY, disposable local QA instance.
import { sessionRequest } from './session-request.mjs'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const env=process.env
assert(env.DEPOT_QA_FIXTURE==='1' && env.DEPOT_USERNAME && env.DEPOT_PASSWORD)
const base=env.DEPOT_URL
assert(/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(base))
const {chromium}=createRequire(import.meta.url)('playwright-core')
const browser=await chromium.launch({channel:'chrome',headless:true,
  env:Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('DEPOT_')))})
try {
  const ctx=await browser.newContext({locale:'de-DE',viewport:{width:1440,height:960},reducedMotion:'reduce'})
  const request=async (method,path,data,status=201)=>{
    const response=await sessionRequest(ctx, 'fetch', base+path,{method,data,maxRedirects:0,headers:{'X-Depot-UI':'1',Origin:base}})
    assert.equal(response.status(),status,method+' '+path+' returned '+response.status())
    return response
  }
  const state=await (await request('GET','/api/v1/auth/status',undefined,200)).json()
  assert.equal(state.setup,true,'Requires fresh, empty QA instance')
  await request('POST','/api/v1/auth/setup',{username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD},204)
  const p=await ctx.newPage()
  p.setDefaultTimeout(5000)
  const issues=[]
  p.on('pageerror',err=>issues.push(err.message))
  p.on('response',r=>{if(r.status()>=400)issues.push(r.status()+' '+new URL(r.url()).pathname)})
  const snap=async file=>{
    await p.evaluate(()=>document.fonts.ready)
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if(env.DEPOT_QA_SHOTS)await p.screenshot({path:env.DEPOT_QA_SHOTS+'/'+file+'.png',animations:'disabled'})
  }
  await p.goto(base)
  await p.getByRole('heading',{name:'Übersicht',exact:true}).waitFor()
  await p.locator('.dash-feed .panel p').filter({hasText:'Keine sichtbaren Build-Berichte'}).waitFor()
  await p.locator('a[href="#backups?action=schedule"]').click()
  await p.getByRole('dialog').waitFor()
  await p.keyboard.press('Escape')
  const repo='portal-releases'
  await request('POST','/api/v1/repositories',{key:repo,type:'local',policy:'release'})
  await request('POST','/api/v1/repositories',{key:'portal-public',type:'virtual',members:[repo,'libs-release-local','libs-snapshot-local','central-proxy']})
  const gav=(name,ver,group='de.beispiel.portal')=>'<groupId>'+group+'</groupId><artifactId>'+name+'</artifactId><version>'+ver+'</version>'
  const dep=(name,ver,extra='',group)=>'<dependency>'+gav(name,ver,group)+extra+'</dependency>'
  async function publish(name,ver,number,dependencies='',target=repo){
    const body=Buffer.from('<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>'+gav(name,ver)+'<dependencies>'+dependencies+'</dependencies></project>')
    const path='de/beispiel/portal/'+name+'/'+ver+'/'+name+'-'+ver+'.pom'
    await request('PUT','/artifactory/'+target+'/'+path,body)
    const sha256=createHash('sha256').update(body).digest('hex')
    const module='de.beispiel.portal:'+name+':'+ver
    await request('POST','/api/v1/builds',{name,number:String(number),artifacts:[{module,repo:target,path,sha256}],dependencies:[]})
  }
  await publish('basis-core','1.6.0',61,'','libs-release-local')
  await publish('portal-api','2.3.0',114,dep('basis-core','1.6.0'))
  await publish('portal-storage','3.1.1',82,dep('basis-core','1.6.0'))
  await publish('portal-service','2.4.0',128,dep('portal-api','2.3.0')+dep('portal-storage','3.1.1','<scope>runtime</scope>')
    +dep('junit-jupiter','5.11.0','<scope>test</scope>','org.junit.jupiter'))
  await p.goto(base)
  await p.reload()
  const main=p.getByRole('main')
  const start=async()=>{
    await p.goto(base+'/#dashboard')
    await main.locator('.dash-feed button').first().waitFor()
  }
  await start()
  await main.locator('a.dash-line').first().waitFor()
  await snap('uebersicht')
  await main.locator('a[href="#connections"]').click()
  await p.locator('#map-repo').selectOption('portal-public')
  await p.locator('.map-selected h2').getByText('portal-public').waitFor()
  await snap('verbindungen')
  await main.locator('a[href="#connections?repo=libs-release-local"]').click()
  await main.locator('a[href="#connections?repo=portal-public"]').waitFor()
  await snap('gruppen')
  await main.locator('.map-actions a[href^="#repositories"]').click()
  await p.getByRole('dialog').getByText('Verbindungen ansehen').click()
  await p.locator('.map-selected h2').getByText('libs-release-local').waitFor()
  await start()
  await main.locator('a[href="#artifacts?filter=maven"]').click()
  await p.locator('#maven-filter').waitFor()
  await start()
  const search=main.getByRole('searchbox',{name:'Artefakt suchen'})
  await search.fill('de.beispiel.portal:portal-service:2.4.0')
  await search.press('Enter')
  await p.locator('.name-btn').filter({hasText:'portal-service-2.4.0.pom'}).click()
  await p.getByRole('dialog').getByText('Abhängigkeiten anzeigen').click()
  const module=async name=>p.locator('.dep-root h3').getByText(name,{exact:true}).waitFor()
  const open=async name=>{
    await p.getByRole('link',{name:'POM öffnen · '+name+' aus',exact:false}).click()
    await module(name)
  }
  await module('portal-service')
  await snap('abhaengigkeiten')
  await p.getByLabel('Ohne POM-Fundort').check()
  assert.equal(await p.locator('.dep-edges li').count(),1)
  await p.getByRole('button',{name:'Filter zurücksetzen'}).click()
  await open('portal-api')
  await open('basis-core')
  await p.goBack()
  await module('portal-api')
  await p.goBack()
  await module('portal-service')
  await p.setViewportSize({width:390,height:844})
  await snap('mobil-module')
  await start()
  await snap('mobil-start')
  await main.locator('.dash-feed button').first().click()
  await p.getByRole('dialog').getByText('Abhängigkeiten anzeigen').click()
  await module('portal-service')
  assert.deepEqual(issues,[])
  console.log('Übersicht, Zeitplan, beide Kartenrichtungen, Maven-Filter, GAV, Dateidialog, drei Module und Mobilansicht OK')
} finally { await browser.close() }
