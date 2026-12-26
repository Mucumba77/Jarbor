// Node 24, playwright-core, Chrome. Nur auf isolierten lokalen QS-Instanzen.
// Pro Breite wird der letzte Prüfbericht durch einen echten neuen Lauf ersetzt.
// Für Schaden, Konflikt und Abbruch werden ausschließlich lokale HTTP-Antworten
// dieser Browserseite simuliert. Keine Änderung von Repositorys oder Binärdaten.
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
    viewport:{width,height}, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block', acceptDownloads:true
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const api = '/api/v1/storage/integrity';
  const panel = page.getByRole('region',{name:'Integritätsprüfung',exact:true});
  const button = (name,root=page) => root.getByRole('button',{name,exact:true});
  const headline = page.locator('#storage-integrity');
  const current = async () => {
    const response = await context.request.get(server.origin+api,{maxRedirects:0});
    assert.equal(response.status(),200);
    return (await response.json()).job;
  };
  const fit = async () => assert(!await page.evaluate(() => [
    document.documentElement,...document.querySelectorAll('.integrity,.integrity details,.integrity summary,.integrity-actions')
  ].some(el=>el.scrollWidth>el.clientWidth+1)));
  const locked = async value => {
    for(const action of ['Papierkorb leeren','Verwaiste Objekte'])
      assert.equal(await button(action).isDisabled(),value);
    assert(await button('Automatik einstellen').isEnabled());
  };
  const focusHeading = async () => {
    await page.waitForFunction(()=>document.activeElement?.id==='storage-integrity');
    assert(await headline.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
  };
  const id = randomUUID();
  const fake = {id,status:'running',started:new Date().toISOString(),finished:null,total:0,
    checked:0,bytesRead:0,errors:0,issues:[],message:''};
  let step = 'Anmeldung', errors = 0, status = 0, requestCount = 0, usageCount = 0;
  let realStart = false, simulated = false, state = null, cancel = false, conflict = false, unavailable = false, usageError = 0;
  try {
    await context.route('**/*',route=>{
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      const deny = () => {errors++;return route.abort();};
      if(url.origin!==server.origin || req.headers().authorization)return deny();
      if(req.method()==='GET'||req.method()==='HEAD'){
        if(simulated && path===api+'/schedule')return route.fulfill({json:{
          revision:id,enabled:false,time:'03:00',weekday:0,zone:'Europe/Berlin',next:null
        }});
        if(path==='/api/v1/storage'){
          usageCount++;
          if(simulated && usageError)return route.fulfill({status:usageError,json:{
            message:usageError===403?'Administratorrechte fehlen.':'Objektverzeichnis nicht verfügbar.'
          }});
        }
        if(path===api){
          requestCount++;
          if(simulated){
            if(unavailable)return route.fulfill({status:503,json:{message:'Prüfdaten vorübergehend nicht verfügbar.'}});
            return route.fulfill({json:{job:state}});
          }
        }
        return route.continue();
      }
      if(req.method()!=='POST'||req.headers()['x-depot-ui']!=='1')return deny();
      if(['/api/v1/auth/login','/api/v1/auth/logout'].includes(path))return route.continue();
      if(req.postData()!=='{}'||url.search)return deny();
      if(path===api && realStart && !simulated){
        realStart=false;
        return route.continue();
      }
      if(path===api && simulated && conflict){
        state={...fake};
        return route.fulfill({status:409,json:{message:'Es läuft bereits eine Prüfung.'}});
      }
      if(path===api+'/'+id+'/cancel' && simulated && cancel && state?.status==='running'){
        cancel=false;
        state={...state,status:'cancelling'};
        return route.fulfill({status:202,json:state});
      }
      return deny();
    });
    page.on('pageerror',()=>errors++);
    page.on('response',r=>{
      if(r.status()<400)return;
      if(simulated && usageError && r.url()===server.origin+'/api/v1/storage'
        && r.request().method()==='GET' && r.status()===usageError)return;
      if(simulated && r.url()===server.origin+api &&
        ((conflict && r.status()===409 && r.request().method()==='POST') ||
         (unavailable && r.status()===503 && r.request().method()==='GET')))return;
      errors++;
      status=r.status();
    });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    const previous=await current();
    assert(!['running','cancelling'].includes(previous?.status),'Bereits laufende Prüfung.');
    step='Abschnitte und Hilfe';
    if(mobile)await button('Menü öffnen').click();
    await page.getByRole('link',{name:'Speicher',exact:true}).click();
    await panel.waitFor();
    await button('Integritätsprüfung').press('Enter');
    await focusHeading();
    await button('Hilfe').click();
    await page.getByRole('dialog',{name:'Hilfe · Speicher'}).getByRole('button',{name:/Integritätsprüfung/}).click();
    await focusHeading();
    await fit();
    step='Echter Prüfstart';
    realStart=true;
    const [started]=await Promise.all([
      page.waitForResponse(r=>r.url()===server.origin+api && r.request().method()==='POST'),
      button('Prüfung starten',panel).press('Enter')
    ]);
    assert.equal(started.status(),202);
    const accepted=await started.json();
    assert.match(accepted.id,/^[a-f0-9-]{36}$/i);
    assert.notEqual(accepted.id,previous?.id);
    assert(!realStart);
    step='Echter Abschluss';
    const currentPanel=page.locator('.integrity[data-job="'+accepted.id+'"]');
    await button('JSON-Bericht',currentPanel).waitFor({timeout:240000});
    const result=await current();
    assert.equal(result.id,accepted.id);
    assert.equal(result.status,'completed');
    assert.equal(result.checked,result.total);
    assert.equal(result.issues.length,Math.min(result.errors,100));
    await locked(false);
    await fit();
    step='Echter JSON-Bericht';
    const [file]=await Promise.all([page.waitForEvent('download'),button('JSON-Bericht',panel).click()]);
    assert.equal(file.suggestedFilename(),'Jarbor-Integritaet-'+result.id+'.json');
    const parts=[];
    for await(const part of await file.createReadStream())parts.push(part);
    assert.deepEqual(JSON.parse(Buffer.concat(parts).toString('utf8')),result);
    await file.delete();
    console.log('Integritätsprüfung '+width+'×'+height+' – echter Start und JSON-Bericht OK');

    step='Simulation des Leerlaufs';
    simulated=true;
    await page.reload();
    await panel.getByText('Noch keine Prüfung',{exact:true}).waitFor();
    await locked(false);
    const usageBaseline=usageCount;
    const idleRequests=requestCount;
    if(!mobile){
      await page.waitForTimeout(2100);
      assert.equal(requestCount,idleRequests,'Polling im Leerlauf.');
    }
    step='Simulation eines konkurrierenden Prüfstarts';
    conflict=true;
    await button('Prüfung starten',panel).click();
    await panel.getByText('Prüfung läuft',{exact:true}).waitFor();
    conflict=false;
    await panel.getByText('Bestand wird erfasst …',{exact:true}).waitFor();
    assert.equal(await panel.locator('progress').getAttribute('value'),null);
    await locked(true);
    assert.equal(await button('JSON-Bericht',panel).count(),0);
    state={...state,total:300,checked:120,bytesRead:102400};
    await panel.locator('progress[value="120"][max="300"]').waitFor();
    await fit();
    step='Simulation des Abbruchs';
    cancel=true;
    await button('Prüfung abbrechen',panel).press('Enter');
    await panel.getByText('Abbruch angefordert',{exact:true}).waitFor();
    assert(!cancel);
    await locked(true);
    assert(await button('Prüfung abbrechen',panel).isDisabled());
    state={...state,status:'cancelled',finished:new Date().toISOString()};
    await panel.getByText('Prüfung abgebrochen · Teilergebnis',{exact:true}).waitFor();
    await locked(false);
    assert.equal(usageCount,usageBaseline,'Während der Prüfung wurde der gesamte Speicher neu geladen.');
    await fit();

    step='Simulation eines Ausfalls und von Fehlerdetails';
    unavailable=true;
    await page.reload();
    await panel.getByText('Prüfstatus nicht aktuell',{exact:true}).waitFor();
    await locked(true);
    assert.equal(await button('Prüfung starten',panel).count(),0);
    const reasons=['missing','checksum','size','unreadable','metadata'];
    const issues=Array.from({length:100},(_,i)=>({
      repo:'qa-integrity', path:'org/depot/'+('lang-'.repeat(26))+i+'/demo.jar',
      sha256:i.toString(16).padStart(64,'a'), reason:reasons[i%reasons.length], references:i+1,trash:i%2===0
    }));
    state={...state,status:'failed',errors:103,issues,message:'Prüfung vorzeitig beendet.'};
    unavailable=false;
    await button('Erneut versuchen',panel).click();
    await panel.getByText('Prüfung fehlgeschlagen · Teilergebnis',{exact:true}).waitFor();
    await panel.getByText(/5 von 103 Fehlern angezeigt/).waitFor();
    await panel.getByText(/höchstens 100 Fehlerdetails/).waitFor();
    assert.equal(await panel.locator('details').count(),5);
    const first=panel.locator('details').first();
    await first.locator('summary').press('Enter');
    await first.getByText(issues[0].sha256,{exact:true}).waitFor();
    assert.match(await first.locator('summary').innerText(),/Papierkorb/);
    await fit();
    await button('Weitere Fehler anzeigen',panel).press('Enter');
    assert.equal(await panel.locator('details').count(),15);
    assert(await panel.locator('summary').nth(5).evaluate(el=>el===document.activeElement));
    await fit();
    step='Simulation eines Ausfalls der Speicherbelegung';
    usageError=503;
    await page.reload();
    await page.getByText(/Speicherbelegung ist nicht verfügbar/).waitFor();
    await button('JSON-Bericht',panel).waitFor();
    await panel.getByText('Prüfung fehlgeschlagen · Teilergebnis',{exact:true}).waitFor();
    assert.equal(await button('Papierkorb leeren').count(),0);
    state={...fake};
    await page.reload();
    await page.getByText(/Speicherbelegung ist nicht verfügbar/).waitFor();
    await button('Prüfung abbrechen',panel).waitFor();
    await fit();
    step='Simulation eines Rechteverlusts';
    usageError=403;
    await button('Erneut versuchen').click();
    await page.getByText('Administratorrechte fehlen.',{exact:true}).waitFor();
    assert.equal(await panel.count(),0);
    assert.equal(await page.locator('.storage').count(),0);
    step='Abmeldung';
    if(mobile)await button('Menü öffnen').click();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors,0);
    console.log('Integritätsprüfung '+width+'×'+height+' – simulierte Zustände, Abbruch, Konflikt, Fehler und Tastatur OK');
  }catch(error){
    const line=error.stack?.match(/integrity-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+step+', Zeile '+line+', '+error.name+(status?', HTTP '+status:''));
  }finally{await context.close();}
}

try{
  await exercise(1440,900);
  await exercise(390,844);
  await exercise(320,700);
}finally{await browser.close();}
