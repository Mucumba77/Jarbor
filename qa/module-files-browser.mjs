// Node 24, playwright-core, Chrome. Benötigt die isolierten Testdaten aus qa/module-files.mjs.
// Echte Dateien. 404, 409, 503 und ein Austausch vor dem Öffnen werden nur im Browser simuliert.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:','https:'].includes(server.protocol)
  && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const id=process.env.DEPOT_MODULE_ID;
assert(/^qa-mod-[0-9a-f]{8}$/.test(id),'DEPOT_MODULE_ID aus qa/module-files.mjs setzen.');
const repo=id+'-release',stage=id+'-stage',snap=id+'-snap';
const root='com/firma/'+id+'/lieferung/';
const pom=root+'1.2/lieferung-1.2.pom';
const snapshot=root+'2.0-SNAPSHOT/lieferung-2.0-20260120.081500-1.pom';
const graph=(repo,path)=>server.origin+'/#dependencies?'+new URLSearchParams({repo,path});
const modulePath='/api/v1/artifacts/module-files';
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width,height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{width,height}, isMobile:mobile, hasTouch:mobile, locale:'de-DE', timezoneId:'UTC',
    reducedMotion:'reduce', serviceWorkers:'block', acceptDownloads:true
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const dialog=page.locator('dialog[open]');
  const list=dialog.locator('.module-list');
  const filter=dialog.getByRole('searchbox',{name:'Moduldateien durchsuchen'});
  const rootFiles=page.locator('.dep-root .dep-module-files');
  const childFiles=page.locator('.dep-source .dep-module-files');
  const graphSearch=page.getByRole('searchbox',{name:'Direkte Abhängigkeiten filtern'});
  const summary=dialog.locator('.module-tools [role=status]');
  const back=button('Zurück zu Moduldateien',dialog);
  const jar='lieferung-1.2.jar';
  const fit=async()=>{
    assert.equal(await dialog.count(),1);
    assert(await page.evaluate(()=>[document.documentElement,
      ...document.querySelectorAll('dialog[open],.module-files,.module-list li,.module-identity,.module-tools,.dep-source')]
      .every(el=>!el.clientWidth||el.scrollWidth<=el.clientWidth+1)));
  };
  const focus=async locator=>{
    await locator.waitFor();
    await page.waitForFunction(()=>document.activeElement?.matches('.dep-module-files,.module-files [role=status],.module-files .name-btn,.module-open,.module-files .primary,.file-details .name-btn,.version-choice button'));
    assert(await locator.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return document.activeElement===el && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
  };
  const enter=async locator=>{await locator.focus();await page.keyboard.press('Enter')};
  const expectTotal=async count=>{
    await dialog.getByText(count+(count===1?' Datei':' Dateien'),{exact:true}).waitFor();
    await fit();
  };
  const escape=async()=>page.keyboard.press('Escape');
  const open=async (locator,count,source,path)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===modulePath),enter(locator)]);
    const params=new URL(response.url()).searchParams;
    assert.equal(params.get('scope'),'build');
    assert.equal(params.get('repo'),source);
    assert.equal(params.get('path'),path);
    assert.match(params.get('sha256'),/^[0-9a-f]{64}$/);
    await expectTotal(count);
    assert.equal(await button('Dieser Build',dialog).getAttribute('aria-pressed'),'true');
  };
  let step='Anmeldung', failures=0, simulation=0, changed=false;
  const simulated=new Set();
  page.on('pageerror',()=>failures++);
  page.on('response',r=>{
    if(r.status()>=400 && !simulated.delete(r.request()))failures++;
  });
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    const auth=req.method()==='POST'&&['/api/v1/auth/login','/api/v1/auth/logout'].includes(url.pathname)
      &&req.headers()['x-depot-ui']==='1';
    if(url.origin!==server.origin||(!auth&&req.method()!=='GET')){
      failures++;
      return route.abort();
    }
    if(simulation && url.pathname===modulePath){
      const status=simulation;
      simulation=0;
      simulated.add(req);
      return route.fulfill({status,json:{message:'Simulierter Prüfzustand'}});
    }
    if(changed && url.pathname==='/api/v1/artifacts/detail'){
      changed=false;
      const response=await route.fetch({maxRedirects:0});
      assert.equal(response.status(),200);
      const json=await response.json();
      json.item.sha256='f'.repeat(64);
      return route.fulfill({json});
    }
    return route.continue();
  });
  try{
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    step='Modul und Beziehung';
    await page.goto(graph(repo,pom));
    await rootFiles.waitFor();
    if(await button('Filter').isVisible())await button('Filter').click();
    await graphSearch.fill('paket');
    await open(childFiles,2,repo,'com/firma/'+id+'/paket/2.0/paket-2.0.pom');
    await button('paket-2.0.jar',list).waitFor();
    await escape();
    await focus(childFiles);
    assert.equal(await graphSearch.inputValue(),'paket');
    step='Seitenwahl';
    await open(rootFiles,14,repo,pom);
    assert.equal(await list.locator('li').count(),10);
    await button('Nächste Seite',dialog).click();
    await dialog.getByText('11–14 von 14',{exact:true}).waitFor();
    await focus(summary);
    assert.equal(await list.locator('li').count(),4);
    await filter.fill('x86_64');
    await expectTotal(1);
    assert.match(await list.innerText(),/native-linux-x86_64\.tar\.gz/);
    await filter.fill('-StAgE');
    await expectTotal(0);
    await button('Alle Quellen',dialog).click();
    await expectTotal(2);
    assert.deepEqual(await list.locator('li code').allTextContents(),[stage,stage]);
    await filter.fill('');
    await expectTotal(16);
    await button('Dieser Build',dialog).click();
    await expectTotal(14);
    await filter.fill('nicht-vorhanden');
    await expectTotal(0);
    await button('Suche zurücksetzen',dialog).click();
    await expectTotal(14);
    step='Detail, Vergleich und Rückweg';
    await filter.fill(jar);
    await expectTotal(1);
    const file=button(jar,list);
    await enter(file);
    await back.waitFor();
    await dialog.getByText('Weitere Versionen',{exact:true}).click();
    const compare=button('Vergleichen · Version 1.1',dialog);
    await enter(compare);
    await dialog.locator('.compare-result').getByText('Ziel niedriger',{exact:true}).waitFor();
    await fit();
    await escape();
    await focus(compare);
    await enter(back);
    await expectTotal(1);
    await focus(file);
    assert.equal(await filter.inputValue(),jar);
    step='Simulierter SHA-Wechsel';
    changed=true;
    await enter(file);
    await dialog.getByRole('alert').filter({hasText:'seit der Auswahl geändert'}).waitFor();
    assert.equal(await button('Herunterladen',dialog).count(),0);
    await enter(back);
    await focus(file);
    step='Gleiches Modul im Graph';
    await enter(file);
    await dialog.getByRole('link',{name:'Abhängigkeiten anzeigen',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await focus(rootFiles);
    assert.equal(await graphSearch.inputValue(),'paket');
    assert.equal(page.url(),graph(repo,pom));

    for(const [status,note] of [[404,'nicht mehr verfügbar'],[409,'seit der Auswahl geändert'],[503,'derzeit nicht verfügbar']]){
      step='Simulierter Fehler '+status;
      simulation=status;
      await enter(rootFiles);
      await dialog.getByRole('alert').filter({hasText:note}).waitFor();
      assert.equal(await list.count(),0);
      await fit();
      if(status===503){
        await button('Erneut versuchen',dialog).click();
        await expectTotal(14);
        await focus(summary);
      }else await focus(button('Ansicht aktualisieren',dialog));
      await escape();
      await focus(rootFiles);
    }
    step='Snapshot-Zeitstempel';
    await page.goto(graph(snap,snapshot));
    await page.locator('.dep-root').getByText('2.0-SNAPSHOT',{exact:true}).waitFor();
    await open(rootFiles,3,snap,snapshot);
    assert.equal(await list.locator('li[aria-current=true]').count(),1);
    assert((await list.locator('.name-btn').allInnerTexts()).every(name=>name.includes('081500-1')));
    await button('Alle Quellen',dialog).click();
    await expectTotal(8);
    await filter.fill('101500-2');
    await expectTotal(3);
    assert((await list.locator('.name-btn').allInnerTexts()).every(name=>name.includes('101500-2')));
    // Chrome gives Escape to the populated search input before closing the dialog.
    await escape();
    assert.equal(await filter.inputValue(),'');
    await expectTotal(8);
    await escape();
    await focus(rootFiles);
    step='Einstieg über Datei';
    const path=pom.replace(/\.pom$/,'.jar');
    await page.goto(server.origin+'/#artifacts?'+new URLSearchParams({repo,q:path}));
    const row=page.locator('table.artifacts tbody tr').filter({hasText:'com/firma/'+id+'/lieferung/1.2/'}).filter({hasText:repo});
    await button(jar,row).click();
    const trigger=button('Moduldateien',dialog);
    await open(trigger,14,repo,path);
    await filter.fill('.pom');
    await expectTotal(1);
    await enter(button('lieferung-1.2.pom',list));
    await dialog.locator('.file-details').waitFor();
    assert.equal(await trigger.count(),0);
    await enter(back);
    await expectTotal(1);
    await escape();
    await focus(trigger);
    await escape();
    await dialog.waitFor({state:'hidden'});
    step='Abmeldung';
    if(mobile)await button('Menü öffnen').click();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(failures,0);
    assert.equal(simulated.size,0);
    console.log(width+'×'+height+' – Moduldateien, Fundort, Filter, Seiten, Snapshots, Vergleich, Fokus und simulierte Fehler bestanden.');
  }catch(error){
    const lines=Array.from(error.stack?.matchAll(/module-files-browser\.mjs:(\d+):/g)??[],m=>m[1]).slice(0,2);
    throw new Error(width+'×'+height+' – '+step+', Zeile '+lines.join('/')+', '+error.name);
  }finally{await context.close()}
}

try{
  for(const [width,height] of [[1440,900],[390,844],[320,700]])await exercise(width,height);
}finally{await browser.close()}
