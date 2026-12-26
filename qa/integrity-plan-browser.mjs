// Node 24, playwright-core, Chrome. Nur gegen lokale isolierte Testdaten.
// Die Oberfläche liest Zeitplan und Verlauf zuerst vom Server. Danach simuliert
// sie Änderungen, Berichtsexport und Konflikte in diesem Browserkontext.
// Nur An- und Abmeldung werden als Schreibzugriffe an den Server geschickt.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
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
  const api = '/api/v1/storage/integrity';
  const panel = page.getByRole('region',{name:'Integritätsprüfung',exact:true});
  const button = (name,root=page) => root.getByRole('button',{name,exact:true});
  const schedule=api+'/schedule',history=api+'/history';
  const dialog=page.getByRole('dialog',{name:'Prüfplan bearbeiten'});
  const action=name=>button(name,dialog);
  const field=name=>dialog.getByLabel(name,{exact:true});
  const runs=panel.locator('.integrity-runs article');
  const plan=panel.locator('.integrity-schedule');
  const toggle=button('Prüfverlauf',panel);
  const open=button('Zeitplan bearbeiten',plan);
  const fit=async()=>assert(!await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('dialog[open],.integrity-plan,.plan-fields,.integrity-schedule,.integrity-runs article,.history-actions')]
    .some(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1)));
  const visibleFocus=async locator=>{
    await page.waitForFunction(()=>document.activeElement?.matches('.integrity-plan [tabindex="-1"],.integrity-runs article,.schedule-actions button'));
    assert(await locator.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el===document.activeElement && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
  };
  const makePlan=(time='03:30',weekday=0,next=null)=>({
    enabled:!!next,revision:randomUUID(),zone:'Europe/Berlin',time,weekday,next
  });
  const entries=Array.from({length:30},(_,i)=>({
    id:randomUUID(),status:i===1?'failed':i===2?'cancelled':'completed',scheduled:i%2===0,
    started:new Date(Date.UTC(2025,9,30-i,7)).toISOString(),finished:new Date(Date.UTC(2025,9,30-i,7,1)).toISOString(),
    total:100,checked:i===1||i===2?27:100,bytesRead:102400,errors:i===3?1:0,message:i===1?'Prüfung fehlgeschlagen.':''
  }));
  let current=makePlan(),rows=entries,mode='real',stage='Anmeldung',failures=0;
  let expected=null,writeCount=0,plans=0,histories=0,checks=0,denied=false;
  const save=async (enabled,time,weekday,result,conflict=false)=>{
    await fit();
    const before=writeCount;
    expected={body:{revision:current.revision,enabled,time,weekday},result,conflict};
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===server.origin+schedule&&r.request().method()==='PUT'),
      action('Speichern').click()
    ]);
    assert.equal(response.status(),conflict?409:200);
    assert.equal(writeCount,before+1);
    assert.equal(expected,null);
    if(conflict){
      await dialog.getByRole('alert').getByText(/inzwischen geändert/).waitFor();
      await visibleFocus(dialog.locator('[tabindex="-1"]'));
    }else{
      await dialog.waitFor({state:'hidden'});
      await plan.getByText('Prüfplan gespeichert.',{exact:true}).waitFor();
      await visibleFocus(open);
    }
  };
  try{
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      const reject=()=>{failures++;return route.abort();};
      if(url.origin!==server.origin||req.headers().authorization)return reject();
      if(['GET','HEAD'].includes(req.method())){
        if(path===api)checks++;
        if(path===schedule)plans++;
        if(path===history)histories++;
        if(mode==='real')return route.continue();
        if(path===api)return route.fulfill({json:{job:null}});
        if(path==='/api/v1/monitoring'){
          const response=await route.fetch({maxRedirects:0});
          if(!response.ok())return reject();
          const dashboard=await response.json();
          const alerts=['integrity','integrity_job'].map((code,index)=>({
            id:randomUUID(),code,repo:'',severity:index?'warning':'critical',message:'Testmeldung '+code,
            opened:dashboard.time,acknowledged:null,acknowledgedBy:'',resolved:null
          }));
          return route.fulfill({json:{...dashboard,status:'critical',unread:2,alerts}});
        }
        if(path===schedule)return route.fulfill({json:current});
        if(path===history){
          if(denied)return route.fulfill({status:403,json:{message:'Administratorrechte fehlen.'}});
          return route.fulfill({json:{items:rows}});
        }
        if(path===history+'/'+entries[3].id+'/export.json'){
          const {scheduled,...run}=entries[3];
          return route.fulfill({json:{...run,issues:[{reason:'checksum',path:'org/fixture/example.jar'}]}});
        }
        if(path.startsWith(api+'/'))return reject();
        return route.continue();
      }
      if(req.headers()['x-depot-ui']!=='1')return reject();
      if(req.method()==='POST'&&['/api/v1/auth/login','/api/v1/auth/logout'].includes(path))return route.continue();
      if(mode==='real'||!expected||req.method()!=='PUT'||path!==schedule||url.search)return reject();
      const request=expected;
      expected=null;
      try{assert.deepEqual(req.postDataJSON(),request.body);}catch{return reject();}
      writeCount++;
      current=request.result;
      if(request.conflict)return route.fulfill({status:409,json:{message:'Der Zeitplan wurde geändert.'}});
      return route.fulfill({json:current});
    });
    page.on('pageerror',()=>failures++);
    page.on('response',r=>{
      if(r.status()<400)return;
      if(mode==='sim'&&r.status()===409&&r.request().method()==='PUT'&&r.url()===server.origin+schedule)return;
      if(denied&&r.status()===403&&r.request().method()==='GET'&&r.url()===server.origin+history)return;
      failures++;
    });
    if(!mobile)await page.clock.install();
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    stage='Echte Zeitplan- und Verlaufsdaten';
    if(mobile)await button('Menü öffnen').click();
    const [realPlan]=await Promise.all([
      page.waitForResponse(r=>r.url()===server.origin+schedule),
      page.getByRole('link',{name:'Speicher',exact:true}).click()
    ]);
    assert.equal(realPlan.status(),200);
    const stored=await realPlan.json();
    await plan.getByText(new RegExp('Serverzeit')).waitFor();
    assert((await plan.innerText()).includes(stored.zone));
    assert.equal(histories,0);
    const [realHistory]=await Promise.all([
      page.waitForResponse(r=>r.url()===server.origin+history), toggle.press('Enter')
    ]);
    assert.equal(realHistory.status(),200);
    const real=(await realHistory.json()).items;
    assert(real.length<=30);
    if(real.length)await runs.first().waitFor();
    else await panel.getByText('Noch keine beendeten Prüfungen.').waitFor();
    assert.equal(await runs.count(),Math.min(5,real.length));
    await fit();
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    stage='Plan aus und tägliche Serverzeit';
    mode='sim';
    await page.reload();
    await plan.getByText('Prüfplan aus',{exact:true}).waitFor();
    assert.equal(histories,1);
    await open.press('Enter');
    assert.equal(await action('Aus').getAttribute('aria-pressed'),'true');
    assert(await action('Speichern').isDisabled());
    await action('Täglich').click();
    await field('Uhrzeit').fill('');
    assert(await action('Speichern').isDisabled());
    await field('Uhrzeit').fill('06:15');
    await dialog.getByText(/beim Speichern/).waitFor();
    await save(true,'06:15',0,makePlan('06:15',0,'2035-01-08T05:15:00Z'));
    assert.match(await plan.locator('.hint').first().innerText(),/08\.01\.2035, 06:15.*Europe\/Berlin/);
    stage='Konflikt und Wiederaufnahme';
    await open.click();
    await action('Wöchentlich').click();
    await field('Wochentag').selectOption('5');
    await field('Uhrzeit').fill('20:25');
    await save(true,'20:25',5,makePlan('04:00',0,'2035-01-08T03:00:00Z'),true);
    assert.equal(await field('Wochentag').inputValue(),'5');
    assert(await field('Uhrzeit').isDisabled());
    assert.equal(await action('Speichern').count(),0);
    await fit();
    await action('Aktuelle Werte laden').click();
    await dialog.getByText(/Aktuelle Einstellungen geladen/).waitFor();
    assert.equal(await field('Uhrzeit').inputValue(),'04:00');
    assert(await action('Speichern').isDisabled());
    assert(await action('Täglich').evaluate(el=>el===document.activeElement));
    await action('Wöchentlich').click();
    await field('Wochentag').selectOption('5');
    await field('Uhrzeit').fill('20:25');
    await save(true,'20:25',5,makePlan('20:25',5,'2035-01-12T19:25:00Z'));
    await plan.getByText(/Freitag um 20:25/).waitFor();
    await fit();
    stage='Deaktivierung ohne Abbruch';
    await open.click();
    await action('Aus').click();
    await dialog.getByText(/beendet keine laufende Prüfung/).waitFor();
    await save(false,'20:25',5,makePlan('20:25',5));
    assert.equal(writeCount,4);
    await plan.getByText('Prüfplan aus',{exact:true}).waitFor();
    await open.click();
    await action('Täglich').click();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await visibleFocus(open);
    assert.equal(writeCount,4);
    stage='Nur lesender Verlauf, Tastatur und Download';
    await toggle.press('Enter');
    await runs.first().waitFor();
    assert.equal(histories,2);
    assert.equal(await runs.count(),5);
    assert.equal(await panel.locator('.integrity-history .repair-entry').count(),0);
    assert.match(await runs.nth(1).innerText(),/Fehlgeschlagen.*Manuell/);
    assert.match(await runs.nth(2).innerText(),/Abgebrochen.*Geplant/);
    assert.match(await runs.nth(3).innerText(),/Mit Fehlern.*Manuell/);
    const [download]=await Promise.all([
      page.waitForEvent('download'),runs.nth(3).getByRole('button',{name:/JSON laden/}).click()
    ]);
    assert.equal(download.suggestedFilename(),'Jarbor-Integritaet-'+entries[3].id+'.json');
    const parts=[];
    for await(const part of await download.createReadStream())parts.push(part);
    assert.equal(JSON.parse(Buffer.concat(parts).toString('utf8')).id,entries[3].id);
    await download.delete();
    for(let n=5;n<30;n+=5){
      await button('Weitere Berichte anzeigen',panel).press('Enter');
      await visibleFocus(runs.nth(n));
      assert.equal(await runs.count(),n+5);
    }
    assert.equal(await button('Weitere Berichte anzeigen',panel).count(),0);
    await fit();
    rows=[];
    await button('Verlauf aktualisieren',panel).click();
    await panel.getByText('Noch keine beendeten Prüfungen.').waitFor();
    await toggle.click();
    if(!mobile){
      stage='Einmaliger Terminabruf und manuelle Aktualisierung';
      const next=new Date(Math.ceil(await page.evaluate(()=>Date.now())/60000)*60000+60000);
      const time=next.toISOString().slice(11,16);
      current={...makePlan(time,0,next.toISOString()),zone:'UTC'};
      const observed=callback=>Promise.all([
        page.waitForResponse(r=>r.url()===server.origin+api),
        page.waitForResponse(r=>r.url()===server.origin+schedule),
        callback()
      ]);
      await observed(()=>button('Prüfstatus aktualisieren',plan).click());
      await plan.getByText('Prüfplan · Täglich um '+time,{exact:true}).waitFor();
      const before=[checks,plans,histories];
      await observed(()=>page.clock.fastForward(3*60*1000));
      await plan.getByText(/Termin ist verstrichen/).waitFor();
      await page.clock.fastForward(2*60*1000);
      assert.deepEqual([checks,plans,histories],[before[0]+1,before[1]+1,before[2]]);
      current=makePlan();
      await button('Prüfstatus aktualisieren',plan).click();
      await plan.getByText('Prüfplan aus',{exact:true}).waitFor();
      assert.equal(await plan.locator('.schedule-due').count(),0);
    }
    stage='Vom Monitoring zum Prüfstatus';
    if(mobile)await button('Menü öffnen').click();
    await page.getByRole('link',{name:'Monitoring',exact:true}).click();
    const links=page.locator('.monitor-alerts').getByRole('link',{name:'Integritätsprüfung ansehen'});
    await links.first().waitFor();
    assert.equal(await links.count(),2);
    for(const link of await links.all())assert.equal(await link.getAttribute('href'),'#storage?action=integrity');
    await links.last().click();
    await page.waitForFunction(()=>document.activeElement?.id==='storage-integrity');
    await plan.getByText('Prüfplan aus',{exact:true}).waitFor();
    stage='Rechteverlust';
    denied=true;
    await toggle.click();
    await page.getByText('Administratorrechte fehlen.',{exact:true}).waitFor();
    assert.equal(await panel.count(),0);
    assert.equal(writeCount,4);
    stage='Abmeldung';
    if(mobile)await button('Menü öffnen').click();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(failures,0);
    console.log('Prüfplan '+width+'×'+height+' – echte Lesezugriffe und simulierte Änderung, Konflikt, Verlauf und Rechteverlust OK');
  }catch(error){
    const line=error.stack?.match(/integrity-plan-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+stage+', Zeile '+line+', '+error.name);
  }finally{await context.close();}
}

try{
  await exercise(1440,900);
  await exercise(390,844);
  await exercise(320,700);
}finally{await browser.close();}
