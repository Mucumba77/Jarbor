// Node 24, playwright-core, Chrome. Nur lokal, auf einer isolierten QS-Instanz.
// Eigene Repositories und Artefakte bleiben erhalten. Das Lesekonto wird am Ende entfernt.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE,'1','Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium }=createRequire(import.meta.url)('playwright-core');
const server=new URL(process.env.DEPOT_URL);
assert(['http:','https:'].includes(server.protocol)
  && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname==='/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const {DEPOT_USERNAME:username,DEPOT_PASSWORD:password}=process.env;
assert(username&&password,'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser=await chromium.launch({
  channel:process.env.DEPOT_BROWSER||'chrome',headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('DEPOT_')))
});

async function exercise(width,height){
  const mobile=width<600;
  const options={viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'de-DE',
    reducedMotion:'reduce',serviceWorkers:'block'};
  const context=await browser.newContext(options);
  const api='/api/v1/', properties=api+'artifacts/properties', artifacts=api+'artifacts';
  const repo='qa-prop-ui-'+randomUUID().slice(0,10), name=repo+'-1.0.jar';
  const path='com/firma/qa/'+repo+'/1.0/'+name;
  const uploadPath='/artifactory/'+repo+'/'+path;
  const detail=artifacts+'/detail?'+new URLSearchParams({repo,path});
  const reader={username:repo+'-reader',password:randomUUID(),role:'read'};
  const headers={'X-Depot-UI':'1',Origin:server.origin};
  let step='Anmeldung', errors=0,status=0,conflict=false,createdUser=false;
  const direct=async(endpoint,method,data,expected)=>{
    const url=new URL(endpoint,server);
    assert.equal(url.origin,server.origin);
    const response=await sessionRequest(context, 'fetch', url.href,{method,data,headers,maxRedirects:0});
    if(response.status()!==expected) status=response.status();
    assert.equal(response.status(),expected);
    return response;
  };
  const button=(name,root)=>root.getByRole('button',{name,exact:true});
  const login=async(ctx,account,admin)=>{
    const p=await ctx.newPage();
    p.setDefaultTimeout(15000);
    await ctx.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      let allowed=url.origin===server.origin&&!req.headers().authorization;
      if(!['GET','HEAD'].includes(req.method())){
        const auth=req.method()==='POST'&&[api+'auth/login',api+'auth/logout'].includes(url.pathname);
        const upload=req.method()==='PUT'&&url.pathname===uploadPath;
        const change=req.method()==='PUT'&&url.pathname===properties&&req.postDataJSON().repo===repo&&req.postDataJSON().path===path;
        allowed=allowed&&req.headers()['x-depot-ui']==='1'&&(auth||(admin&&(upload||change)));
      }
      if(!allowed){errors++;return route.abort()}
      return route.continue();
    });
    p.on('pageerror',()=>errors++);
    p.on('response',r=>{
      if(r.status()<400) return;
      if(conflict&&r.status()===409&&r.request().method()==='PUT'&&r.url()===server.origin+properties) return;
      errors++;status=r.status();
    });
    await p.goto(server.href);
    await p.locator('#username').fill(account.username);
    await p.locator('#password').fill(account.password);
    await button('Anmelden',p).click();
    await p.locator('.workspace').waitFor();
    return p;
  };
  const navigate=async p=>{
    if(mobile) await button('Menü öffnen',p).click();
    await p.getByRole('link',{name:'Artefakte',exact:true}).click();
    await p.getByRole('heading',{name:'Artefakte',level:1,exact:true}).waitFor();
  };
  const logout=async p=>{
    if(mobile) await button('Menü öffnen',p).click();
    await button('Abmelden',p).click();
    await button('Anmelden',p).waitFor();
  };
  try{
    const page=await login(context,{username,password},true);
    const dialog=page.getByRole('dialog');
    const click=label=>button(label,dialog).click();
    const list=dialog.getByRole('region',{name:'Eigenschaften'});
    const search=page.getByRole('searchbox',{name:'Pfad, Koordinaten oder Prüfsumme',exact:true});
    const fit=async()=>{
      assert(!await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.explorer,.property-filter,.property-list,.property-edit')]
        .some(el=>el.scrollWidth>el.clientWidth+1)));
    };
    const field=(label,idx=0)=>dialog.getByRole('textbox',{name:label,exact:true}).nth(idx);
    const edit=()=>click('Eigenschaften bearbeiten');
    const save=async(expected=200)=>{
      conflict=expected===409;
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.request().method()==='PUT'&&r.url()===server.origin+properties),
        click('Eigenschaften speichern')
      ]);
      conflict=false;
      assert.equal(response.status(),expected);
      if(expected===200) await list.waitFor();
      return response.json();
    };
    const filter=async(key,value='',q='')=>{
      await button('Eigenschaften',page).click();
      const form=page.getByRole('form',{name:'Eigenschaften filtern'});
      await form.getByLabel('Schlüssel',{exact:true}).fill(key);
      await form.getByLabel('Wert (optional)').fill(value);
      await fit();
      const [result]=await Promise.all([
        page.waitForResponse(r=>{
          const {pathname,searchParams:s}=new URL(r.url());
          return pathname===artifacts&&s.get('property')===key&&s.get('value')===(value||null)&&
            s.get('q')===q&&s.get('offset')==='0'&&s.get('repo')===repo;
        }),
        button('Filter anwenden',form).click()
      ]);
      assert.equal(result.status(),200);
      await form.waitFor({state:'hidden'});
      await button('Eigenschaftsfilter entfernen',page).waitFor();
      return (await result.json()).total;
    };
    step='Eigenes Test-Repository und Upload';
    await direct(api+'repositories','POST',{key:repo,type:'local',policy:'release'},201);
    await page.reload();
    await page.locator('.workspace').waitFor();
    await navigate(page);
    await button('Datei hochladen',page).click();
    await dialog.getByLabel('Lokales Repository').selectOption(repo);
    await dialog.locator('input[type=file]').setInputFiles({name,mimeType:'application/java-archive',buffer:Buffer.from(randomUUID())});
    await dialog.getByLabel('Zielpfad mit Dateiname').fill(path);
    await click('Hochladen');
    await dialog.waitFor({state:'hidden'});
    await button(name,page).click();
    await list.getByText('Keine Eigenschaften hinterlegt.').waitFor();
    await fit();
    step='Mehrfachwerte und doppelte Eingaben';
    await edit();
    const first='Prüfung + München, Zürich & 1=2';
    const long='a'.repeat(256);
    await field('Schlüssel').fill('constructor');
    await field('Wert 1').fill(first);
    await click('Wert hinzufügen');
    await field('Wert 2').fill(first);
    await click('Eigenschaften speichern');
    await dialog.getByRole('alert').filter({hasText:'Wert ist für'}).waitFor();
    await click('Wert 2 entfernen');
    assert.equal(await field('Wert 2').count(),0);
    await click('Wert hinzufügen');
    await field('Wert 2').fill(' '+first);
    await click('Eigenschaften speichern');
    await dialog.getByRole('alert').filter({hasText:'Leerzeichen'}).waitFor();
    await field('Wert 2').fill(long+'a');
    await click('Eigenschaften speichern');
    await dialog.getByRole('alert').filter({hasText:'256 Zeichen'}).waitFor();
    assert.equal(await field('Wert 2').evaluate(input=>document.activeElement===input),true);
    await field('Wert 2').fill(long);
    await click('Eigenschaft hinzufügen');
    await field('Schlüssel',1).fill('constructor');
    await field('Wert 1',1).fill('freigegeben');
    assert.equal(await field('Wert 1',1).evaluate(async input=>{
      await new Promise(requestAnimationFrame);
      return document.activeElement===input;
    }),true);
    assert.deepEqual(await dialog.locator('.property-edit input').evaluateAll(fields=>fields.map(f=>f.value)),
      ['constructor',first,long,'constructor','freigegeben']);
    await click('Eigenschaften speichern');
    await dialog.getByRole('alert').filter({hasText:'Schlüssel ist bereits vorhanden'}).waitFor();
    assert.equal(await field('Schlüssel',1).evaluate(input=>document.activeElement===input),true);
    await field('Schlüssel',1).fill('toString');
    await fit();
    const initial={constructor:[first,long],toString:['freigegeben']};
    const saved=await save();
    assert.deepEqual(saved.properties,initial);
    for(const text of ['constructor','toString',first,long,'freigegeben']) await list.getByText(text,{exact:true}).waitFor();
    await fit();
    await click('Schließen');

    step='Schlüsselfilter und exakte Suche';
    await button('Eigenschaften',page).click();
    const filterForm=page.getByRole('form',{name:'Eigenschaften filtern'});
    await filterForm.getByLabel('Wert (optional)').fill(first);
    await button('Filter anwenden',filterForm).click();
    await filterForm.getByText('Gib einen Schlüssel ein.',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await filterForm.waitFor({state:'hidden'});
    assert.equal(await filter('constructor'),1);
    await button(name,page).waitFor();
    assert.equal(await filter('constructor',first.toLowerCase()),0);
    await page.getByText('Keine Treffer',{exact:true}).waitFor();
    assert.equal(await filter('constructor',first),1);
    await button(name,page).waitFor();
    await search.fill(name);
    assert.equal(await filter('toString','freigegeben',name),1);
    await fit();

    step='Gleichzeitige Änderung und Neuladen';
    await button(name,page).click();
    await edit();
    const draft='mein Entwurf';
    const target=dialog.locator('section').filter({has:button('Eigenschaft toString entfernen',page)});
    const input=target.getByLabel('Wert 1',{exact:true});
    await input.fill(draft);
    const changed={constructor:[first],toString:['gesperrt']};
    const updated=await direct(properties,'PUT',{repo,path,revision:saved.revision,properties:changed},200);
    assert.deepEqual((await updated.json()).properties,changed);
    await save(409);
    await dialog.getByRole('alert').filter({hasText:'zwischenzeitlich'}).waitFor();
    assert.equal(await input.inputValue(),draft);
    assert.deepEqual((await (await direct(detail,'GET',undefined,200)).json()).properties,changed);
    await fit();
    await click('Entwurf verwerfen und neu laden');
    await list.getByText('gesperrt',{exact:true}).waitFor();
    await click('Schließen');
    await page.getByText('Keine Treffer',{exact:true}).waitFor();
    await button('Filter zurücksetzen',page).click();
    assert.equal(await search.inputValue(),'');
    assert.equal(await button('Eigenschaftsfilter entfernen',page).count(),0);

    if(!mobile){
      step='Lesekonto sieht Eigenschaften ohne Bearbeitung';
      await direct(api+'users','POST',reader,201);
      createdUser=true;
      const readContext=await browser.newContext(options);
      try{
        const readPage=await login(readContext,reader,false);
        await navigate(readPage);
        await readPage.getByRole('searchbox').fill(name);
        await button(name,readPage).click();
        const readDialog=readPage.getByRole('dialog');
        await readDialog.getByText('gesperrt',{exact:true}).waitFor();
        assert.equal(await button('Eigenschaften bearbeiten',readDialog).count(),0);
        await button('Schließen',readDialog).click();
        await logout(readPage);
      }finally{await readContext.close()}
      await direct(api+'users/'+reader.username,'DELETE',undefined,204);
      createdUser=false;
    }

    step='Eigenschaften bearbeiten und Filter aktualisieren';
    assert.equal(await filter('toString','gesperrt'),1);
    await button(name,page).click();
    await edit();
    await input.fill('ersetzt');
    await save();
    await list.getByText('ersetzt',{exact:true}).waitFor();
    await click('Schließen');
    await page.getByText('Keine Treffer',{exact:true}).waitFor();
    await button('Eigenschaftsfilter entfernen',page).click();
    await button(name,page).click();
    await edit();
    await click('Eigenschaft toString entfernen');
    await click('Eigenschaft constructor entfernen');
    assert.equal(await button('Eigenschaft hinzufügen',dialog).evaluate(b=>document.activeElement===b),true);
    await fit();
    const cleared=await save();
    assert.deepEqual(cleared.properties,{});
    await list.getByText('Keine Eigenschaften hinterlegt.').waitFor();
    await click('Schließen');
    assert.equal(await filter('constructor'),0);
    await page.getByText('Keine Treffer',{exact:true}).waitFor();
    await fit();
    await logout(page);
    assert.equal(errors,0);
    console.log('Eigenschaften '+width+'×'+height+' OK');
  }catch(error){
    const line=error.stack?.match(/properties-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+step+', Zeile '+line+', '+error.name+(status?', HTTP '+status:''));
  }finally{
    try{if(createdUser) await direct(api+'users/'+reader.username,'DELETE',undefined,204)}
    finally{await context.close()}
  }
}

try{
  await exercise(1440,900);
  await exercise(390,844);
  await exercise(320,680);
}finally{await browser.close()}

