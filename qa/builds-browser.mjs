// Node 24, playwright-core, Chrome. Nur auf einer isolierten lokalen QS-Instanz ausführen.
// Die eigenen Repositories, Dateien und unveränderlichen Build-Einträge bleiben für die Prüfung erhalten.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{ width, height }, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  const api='/api/v1/', builds=api+'builds', run='qa-build-ui-'+randomUUID().slice(0,8);
  const source=run+'-stage', target=run+'-release', other=run+'-second', snapshots=run+'-snapshots';
  const name=run+'+distribution-'+'longname'.repeat(10), number='2026.1-'+randomUUID();
  const headers={ 'X-Depot-UI':'1', Origin:server.origin };
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog');
  const focused=async locator=>{
    await locator.waitFor();
    await page.waitForFunction(el=>el===document.activeElement,await locator.elementHandle(),{timeout:3000});
  };
  const listHeading=page.getByRole('heading',{name:'Builds',level:1,exact:true});
  const menu=async()=>{if(mobile) await button('Menü öffnen').click()};
  const fit=async()=>{
    assert(!await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.build-history,.build-detail .panel,.sidebar,.topline')]
      .some(el=>el.scrollWidth>el.clientWidth+1)));
  };
  let step='Anmeldung', errors=0, status=0, preview, promote, conflict=false;
  let unavailable='';
  const direct=async(endpoint,method,data,expected)=>{
    const url=new URL(endpoint,server);
    assert.equal(url.origin,server.origin);
    const response=await sessionRequest(context, 'fetch', url.href,{method,data,headers,maxRedirects:0});
    if(response.status()!==expected) status=response.status();
    assert.equal(response.status(),expected);
    return response;
  };
  const file=(repo,path)=>'/artifactory/'+repo+'/'+path;
  const post=async(path,action,expected)=>{
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===server.origin+path),action()
    ]);
    assert.equal(response.status(),expected);
    return response;
  };

  try {
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      let allowed=url.origin===server.origin&&!req.headers().authorization;
      if(!['GET','HEAD'].includes(req.method())){
        const auth=[api+'auth/login',api+'auth/logout'].includes(url.pathname);
        const change=[preview,promote].includes(url.pathname)&&[target,other].includes(req.postDataJSON().targetRepo);
        allowed=allowed&&req.method()==='POST'&&req.headers()['x-depot-ui']==='1'&&(auth||change);
      }
      if(!allowed){errors++;return route.abort()}
      if(req.method()==='GET'&&unavailable===url.href){
        return route.fulfill({status:503,json:{message:'Build vorübergehend nicht verfügbar'}});
      }
      return route.continue();
    });
    page.on('pageerror',()=>errors++);
    page.on('response',r=>{
      if(r.status()<400) return;
      if(r.status()===503&&r.url()===unavailable&&r.request().method()==='GET') return;
      if(conflict&&r.status()===409&&r.request().method()==='POST'&&r.url()===server.origin+preview) return;
      errors++;status=r.status();
    });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();

    step='Eigene Repositories und Build-Bericht';
    for(const key of [source,target,other,snapshots])
      await direct(api+'repositories','POST',{key,type:'local',policy:key===snapshots?'snapshot':'release'},201);
    const contents=new Map();
    const publish=async artifact=>{
      const module='com.firma.qa:'+artifact+':1.0';
      const path='com/firma/qa/'+artifact+'/1.0/'+artifact+'-1.0.jar';
      const data=Buffer.from(randomUUID());
      contents.set(path,data);
      await direct(file(source,path),'PUT',data,201);
      return {module,repo:source,path,sha256:createHash('sha256').update(data).digest('hex')};
    };
    const artifacts=[await publish(run+'-client-'+'component'.repeat(7)),await publish(run+'-server')];
    const dependency=await publish(run+'-lib');
    const report={name,number,artifacts,dependencies:[dependency]};
    const {build}=await (await direct(builds,'POST',report,201)).json();
    assert.match(build.id,/^[a-f0-9-]{36}$/);
    preview=builds+'/'+build.id+'/preview';
    promote=builds+'/'+build.id+'/promote';
    await page.reload();
    await page.locator('.workspace').waitFor();
    await menu();
    await page.getByRole('link',{name:'Builds',exact:true}).click();
    await focused(listHeading);

    step='CI-Beispiele';
    await button('CI einrichten').click();
    for(const os of ['Linux · Bash','Windows · PowerShell']){
      await button(os,dialog).click();
      const code=await dialog.locator('pre code').textContent();
      assert(code.includes('DEPOT_TOKEN')&&code.includes(server.origin+builds));
      assert(code.includes(os.startsWith('Linux')?'sha256sum':'Get-FileHash'));
      await fit();
    }
    if(mobile) await button('Fertig',dialog).click();
    else {
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert(await button('CI einrichten').evaluate(el=>document.activeElement===el));
    }

    step='Suche und Build-Historie';
    const search=page.getByRole('searchbox',{name:'Builds durchsuchen'});
    const series=run+'-pages';
    for(let i=1;i<=51;i++){
      await direct(builds,'POST',{name:series,number:String(i),artifacts,dependencies:[]},201);
    }
    await search.fill(series);
    const results=page.getByRole('status').filter({hasText:'von 51 Builds'});
    await results.waitFor();
    await focused(search);
    await button('Nächste Seite').click();
    await focused(results.filter({hasText:'51–51'}));
    await fit();
    await button('Vorherige Seite').click();
    await focused(results.filter({hasText:'1–50'}));
    await search.fill(randomUUID());
    await page.getByText('Keine Treffer',{exact:true}).waitFor();
    await search.fill(dependency.sha256);
    const row=page.locator('.build-list tbody tr').filter({has:page.getByText(name,{exact:true})});
    await row.getByText('#'+number,{exact:true}).waitFor();
    await focused(search);
    await fit();
    await row.locator('.build-name').click();
    await focused(page.getByRole('heading',{name,exact:true,level:1}));
    const files=page.locator('.build-files tbody tr');
    assert.equal(await files.count(),2);
    for(const artifact of artifacts){
      const item=files.filter({hasText:artifact.sha256});
      await item.getByText(artifact.path,{exact:true}).waitFor();
      await item.getByText('Verfügbar',{exact:true}).waitFor();
    }
    await fit();
    await page.getByRole('combobox',{name:'Modul'}).selectOption(artifacts[1].module);
    assert.equal(await files.count(),1);
    await files.getByText(artifacts[1].path,{exact:true}).waitFor();
    await button('Abhängigkeiten').click();
    await files.getByText(dependency.sha256,{exact:true}).waitFor();
    assert.equal(await files.count(),1);
    await fit();
    await page.getByRole('link',{name:'Alle Builds',exact:true}).click();
    await focused(listHeading);
    assert.equal(await search.inputValue(),dependency.sha256);
    step='Fokus nach unterbrochenem Abruf der Build-Details';
    unavailable=server.origin+builds+'/'+build.id;
    await row.locator('.build-name').click();
    await focused(page.getByRole('link',{name:'Alle Builds',exact:true}));
    unavailable='';
    await button('Erneut versuchen').click();
    await focused(page.getByRole('heading',{name,exact:true,level:1}));
    await button('Verlauf dieses Namens').click();
    await button('Namensfilter entfernen').waitFor();
    await row.waitFor();
    await fit();
    await row.locator('.build-name').click();

    step='Ziel, Vorschau und Verwerfen';
    const destination=dialog.getByRole('combobox',{name:'Ziel-Repository'});
    const confirm=button('Freigabe bestätigen',dialog);
    await button('Build freigeben').click();
    const choices=await destination.locator('option').evaluateAll(options=>options.map(o=>o.value));
    assert(!choices.includes(source)&&!choices.includes(snapshots)&&choices.includes(target)&&choices.includes(other));
    assert(await button('Vorschau',dialog).isDisabled());
    await destination.selectOption(other);
    await post(preview,()=>button('Vorschau',dialog).click(),200);
    await confirm.waitFor();
    await button('Zurück',dialog).click();
    if(!mobile) await page.waitForFunction(()=>document.activeElement?.id==='promotion-target');
    await destination.selectOption(target);
    assert.equal(await confirm.count(),0);
    await fit();
    const proposal=await (await post(preview,()=>button('Vorschau',dialog).click(),200)).json();
    const list=dialog.getByRole('list',{name:'Betroffene Artefakte'});
    await list.waitFor();
    assert.deepEqual((await list.locator('li').allTextContents()).sort(),artifacts.map(a=>a.path).sort());
    await dialog.getByText(target,{exact:true}).waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent==='Abbrechen');
    await fit();

    step='Freigabe und Bytevergleich';
    const applied=await post(promote,()=>confirm.click(),200);
    assert.deepEqual(applied.request().postDataJSON(),{targetRepo:target,revision:proposal.revision});
    await dialog.waitFor({state:'hidden'});
    const log=page.locator('.build-promotions tbody tr');
    await log.getByText(target,{exact:true}).waitFor();
    await log.getByText(username,{exact:true}).waitFor();
    assert.equal(await log.count(),1);
    await fit();
    for(const artifact of artifacts){
      for(const repo of [source,target])
        assert.deepEqual(await (await direct(file(repo,artifact.path),'GET',undefined,200)).body(),contents.get(artifact.path));
      await direct(file(other,artifact.path),'GET',undefined,404);
    }
    await direct(file(target,dependency.path),'GET',undefined,404);
    await direct(file(source,dependency.path),'GET',undefined,200);

    step='Wiederholungsversuch und belegtes Ziel';
    await button('Build freigeben').click();
    await destination.selectOption(target);
    conflict=true;
    await post(preview,()=>button('Vorschau',dialog).click(),409);
    conflict=false;
    await dialog.getByRole('alert').waitFor();
    assert.equal(await confirm.count(),0);
    await fit();
    if(mobile) await button('Abbrechen',dialog).click();
    else {
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert(await button('Build freigeben').evaluate(el=>document.activeElement===el));
    }
    await page.reload();
    await button('Freigaben').click();
    await log.getByText(target,{exact:true}).waitFor();
    assert.equal(await log.count(),1);
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors,0);
    console.log('Builds '+width+'×'+height+' OK');
  } catch(error) {
    const line=error.stack?.match(/builds-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+step+', Zeile '+line+', '+error.name+(status?', HTTP '+status:''));
  } finally {await context.close()}
}

try {
  await exercise(1440,900);
  await exercise(390,844);
  await exercise(320,680);
} finally {await browser.close()}

