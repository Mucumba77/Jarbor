// Node 24, playwright-core, Chrome. Benötigt die isolierten Testdaten aus qa/compare.mjs.
// Echte Such-, Vergleichs- und Exportdaten. Konflikte beim Export werden nur im Browser simuliert.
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
const id=process.env.DEPOT_COMPARE_ID;
assert(/^qa-cmp-[0-9a-f]{8}$/.test(id),'DEPOT_COMPARE_ID aus qa/compare.mjs setzen.');
const repo=id+'-releases',stage=id+'-staging';
const path='com/firma/versand/'+id+'/versand-core/1.9/versand-core-1.9.jar';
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
  const choices=dialog.locator('.version-area');
  const summary=choices.getByRole('status');
  const result=dialog.locator('.compare-result');
  const compare=button('Vergleichen · Version 1.10',choices);
  const props=dialog.locator('.compare-properties li');
  const deps=dialog.locator('.compare-dependencies li');
  const find=dialog.getByLabel('Vergleich durchsuchen',{exact:true});
  const search=dialog.getByLabel('Versionen durchsuchen',{exact:true});
  const swap=button('Richtung tauschen',dialog);
  const back=button('Zurück zur Auswahl',dialog);
  const download=button('JSON laden',dialog);
  const fit=async()=>assert(!await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('dialog[open],.comparison,.compare-key,.compare-values,.version-mode,.compare-side,.version-area li')]
    .some(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1)));
  const focused=async locator=>{
    await locator.waitFor();
    assert(await locator.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return document.activeElement===el && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
  };
  const enter=async locator=>{await locator.focus();await page.keyboard.press('Enter')};
  const expectChoices=async text=>{await summary.filter({hasText:text}).waitFor();await fit()};
  const expectResult=async text=>{await result.getByText(text,{exact:true}).waitFor();await fit()};
  let step='Anmeldung', failures=0,downloads=0, simulate='';
  page.on('pageerror',()=>failures++);
  page.on('response',response=>{if(response.status()>=400) failures++});
  page.on('download',()=>downloads++);
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    const auth=req.method()==='POST'&&['/api/v1/auth/login','/api/v1/auth/logout'].includes(url.pathname)
      &&req.headers()['x-depot-ui']==='1';
    if(url.origin!==server.origin||(!auth&&req.method()!=='GET')){
      failures++;
      return route.abort();
    }
    if(simulate&&url.pathname==='/api/v1/artifacts/compare.json'){
      const response=await route.fetch({maxRedirects:0});
      assert.equal(response.status(),200);
      const json=await response.json();
      if(simulate==='properties')json.properties.push({key:'race',before:[],after:['Test']});
      else json.base.pom.sha256='5'.repeat(64);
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
    step='Datei und Versionen';
    await page.goto(server.origin+'/#artifacts?'+new URLSearchParams({repo,q:path}));
    await button('versand-core-1.9.jar',page.locator('table.artifacts tbody tr').filter({hasText:repo})).click();
    await dialog.getByText('Weitere Versionen',{exact:true}).click();
    await expectChoices('1–10 von 13');
    assert.equal(await choices.locator('li').count(),10);
    await button('Nächste Versionen',choices).click();
    await expectChoices('11–13 von 13');
    await focused(summary);
    assert.equal(await choices.locator('li').count(),3);
    await button('Vorherige Versionen',choices).click();
    await expectChoices('1–10 von 13');
    await focused(summary);

    step='Vergleich und Filter';
    await enter(compare);
    await expectResult('Ziel höher');
    await focused(back);
    assert.equal(await dialog.locator('[data-pom=ok]').count(),2);
    assert.equal(await props.count(),3);
    assert.equal(await deps.count(),3);
    assert.equal(await props.filter({hasText:'stage'}).getAttribute('data-change'),'changed');
    assert.deepEqual(await props.filter({hasText:'stage'}).locator('code').allTextContents(),['geprüft','freigegeben']);
    assert.equal(await deps.filter({hasText:'zoll'}).getAttribute('data-change'),'added');
    assert.equal(await deps.filter({hasText:'export-alt'}).getAttribute('data-change'),'removed');
    await dialog.getByLabel('Unveränderte Abhängigkeiten zeigen').check();
    assert.equal(await deps.filter({hasText:'etikett'}).getAttribute('data-change'),'unchanged');
    await dialog.getByLabel('Änderungsart',{exact:true}).selectOption('added');
    assert.equal(await props.count(),1);
    assert.equal(await deps.count(),1);
    await button('Filter zurücksetzen',dialog).click();
    await focused(find);
    await find.fill('Adressbuch');
    assert.equal(await deps.count(),1);
    assert.equal(await props.count(),0);
    assert.deepEqual(await deps.locator('code').allTextContents(),['2.4','compile','2.5','runtime']);
    step='Tausch und Export';
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/artifacts/compare');
    await enter(swap);
    const visible=await (await response).json();
    await expectResult('Ziel niedriger');
    await focused(swap);
    assert.equal(await find.inputValue(),'Adressbuch');
    assert.deepEqual(await deps.locator('code').allTextContents(),['2.5','runtime','2.4','compile']);
    const [file]=await Promise.all([page.waitForEvent('download'),download.click()]);
    assert.equal(file.suggestedFilename(),'Jarbor-Versionsvergleich.json');
    const parts=[];
    for await(const part of await file.createReadStream())parts.push(part);
    assert.deepEqual(JSON.parse(Buffer.concat(parts).toString('utf8')),visible);
    await file.delete();
    assert.equal(visible.base.version,'1.10');
    assert.equal(visible.target.version,'1.9');
    await enter(back);
    await focused(compare);
    step='POM fehlt';
    await button('Vergleichen · Version 1.11',choices).click();
    await expectResult('Ziel höher');
    await dialog.locator('[data-pom=unavailable]').waitFor();
    await dialog.getByText(/Kein Abhängigkeitsvergleich möglich/).waitFor();
    await page.keyboard.press('Escape');
    await focused(button('Vergleichen · Version 1.11',choices));

    step='Weitere Quellen und Snapshots';
    await button('Alle Quellen und Snapshots',choices).click();
    await expectChoices('1–10 von 17');
    await button('Nächste Versionen',choices).click();
    await expectChoices('11–17 von 17');
    await search.fill('StAgInG');
    await expectChoices('1–4 von 4');
    const identical=choices.locator('li').filter({hasText:'versand-core-1.9.jar'}).getByRole('button',{name:/^Vergleichen/});
    await identical.click();
    await expectResult('Gleichrangig');
    await result.getByText('Identisch',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await focused(identical);
    assert.equal(await search.inputValue(),'StAgInG');
    await search.fill('2.0-20260120');
    await expectChoices('1–2 von 2');
    const snapshot=choices.locator('li').filter({hasText:'081500-1.jar'}).getByRole('button',{name:/^Vergleichen/});
    await enter(snapshot);
    await expectResult('Ziel höher');
    const target=dialog.locator('.compare-side').nth(1);
    assert.equal(await target.locator('h3').innerText(),'2.0-SNAPSHOT');
    assert.equal(await target.locator('strong').first().innerText(),stage);
    assert.match(await target.locator('code').first().innerText(),/081500-1\.jar$/);
    await deps.getByText('2.6',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await focused(snapshot);
    assert.equal(await search.inputValue(),'2.0-20260120');
    await search.fill('1.10');
    await expectChoices('1–2 von 2');
    await choices.locator('li').filter({hasText:stage}).getByRole('button',{name:/^Vergleichen/}).click();
    await expectResult('Ziel höher');
    assert.equal(await target.locator('strong').first().innerText(),stage);
    for(const mode of ['properties','pom']){
      step='Simulierter Exportkonflikt · '+mode;
      simulate=mode;
      await download.click();
      await dialog.getByRole('alert').filter({hasText:'Der Vergleich hat sich geändert'}).waitFor();
      assert.equal(downloads,1);
      assert.equal(await result.count(),0);
      simulate='';
      await enter(button('Erneut versuchen',dialog));
      await expectResult('Ziel höher');
      await focused(back);
    }
    step='Abmeldung';
    await page.keyboard.press('Escape');
    await choices.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    if(mobile)await button('Menü öffnen').click();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(downloads,1);
    assert.equal(failures,0);
    console.log(width+'×'+height+' – Vergleich, Filter, Fokus, Varianten, Export und simulierte Exportkonflikte bestanden.');
  }catch(error){
    const line=error.stack?.match(/compare-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+step+', Zeile '+line+', '+error.name);
  }finally{await context.close()}
}

try{
  for(const [width,height] of [[1440,900],[390,844],[320,700]])await exercise(width,height);
}finally{await browser.close()}
