// Node 24, playwright-core, Chrome. Nur gegen isolierte lokale Depot-QS.
// Echte Anmeldung und Oberfläche. Prüfbericht, Sicherungen und Reparatur werden
// im Browser simuliert. Kein Schreibzugriff auf Prüfberichte, Archive oder Speicher.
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
  const dialog=page.getByRole('dialog',{name:'Binärobjekt reparieren'});
  const field=name=>dialog.getByLabel(name,{exact:true});
  const action=name=>button(name,dialog);
  const items=page.locator('.integrity-issues > details');
  const fit=async()=>assert(!await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll('dialog[open],.repair,.repair-summary,.repair-target,.repair-entry')]
    .some(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1)));
  const phase=async n=>{
    await dialog.getByRole('heading',{name:new RegExp('^Schritt '+n+' von 3')}).waitFor();
    await page.waitForFunction(()=>document.activeElement?.matches('dialog .repair-step'));
    assert(await dialog.locator('.repair-step').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
    await fit();
  };
  const id=randomUUID();
  const stamp='2026-03-10T07:25:00Z';
  const issues=['checksum','size','missing','unreadable','metadata'].map((reason,i)=>({
    repo:'qa-tests',path:'de/test/'+('segment-'.repeat(18))+i+'/test-1.0.jar',
    sha256:String(i+1).repeat(64),reason,trash:i===2,references:12
  }));
  const job={id,status:'completed',started:stamp,finished:stamp,total:27,checked:27,bytesRead:100000,
    errors:issues.length,issues,message:''};
  const archive={id:randomUUID(),created:stamp,verified:stamp,available:true,valid:true,sha256:'f'.repeat(64)};
  const older={...archive,id:randomUUID(),created:'2026-03-01T07:25:00Z',sha256:'e'.repeat(64)};
  const rejected=[{available:false},{valid:null},{valid:false},{verified:null}].map(s=>({...archive,...s,id:randomUUID()}));
  let backups=rejected,report={...job,status:'cancelled'},stage='Anmeldung',failures=0;
  let plan,applies=0,scans=0,previews=0,conflict=false,stale=false;
  const routeBase=api+'/'+id+'/repair/';
  try{
    await context.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url()), path=url.pathname;
      const reject=()=>{failures++;return route.abort();};
      if(url.origin!==server.origin||req.headers().authorization)return reject();
      if(['GET','HEAD'].includes(req.method())){
        if(path===api)return route.fulfill({json:{job:report}});
        if(path===api+'/schedule')return route.fulfill({json:{
          revision:id,enabled:false,time:'03:00',weekday:0,zone:'Europe/Berlin',next:null
        }});
        if(path==='/api/v1/backups')return route.fulfill({json:{items:backups}});
        if(path.startsWith(api+'/')||path.startsWith('/api/v1/backups/'))return reject();
        return route.continue();
      }
      if(req.method()!=='POST'||req.headers()['x-depot-ui']!=='1'||url.search)return reject();
      if(['/api/v1/auth/login','/api/v1/auth/logout'].includes(path))return route.continue();
      const body=req.postDataJSON();
      if(path===api&&req.postData()==='{}'&&scans===0){
        scans++;
        report={...job,id:randomUUID(),errors:0,issues:[]};
        return route.fulfill({status:202,json:report});
      }
      const issue=issues.slice(0,3).find(value=>value.sha256===body.sha256);
      const backup=[archive,older].find(value=>value.id===body.backupId);
      if(!issue||!backup||!backups.includes(backup)||report.status!=='completed')return reject();
      if(path===routeBase+'preview'&&Object.keys(body).length===2){
        previews++;
        if(stale){
          report={...job,id:randomUUID(),errors:0,issues:[]};
          return route.fulfill({status:404,json:{message:'Prüfbericht nicht mehr vorhanden.'}});
        }
        plan={...body,revision:randomUUID(),backupSha256:backup.sha256,bytes:1024,
          active:issue.trash?0:8,trash:issue.trash?12:4,reason:issue.reason,
          paths:Array.from({length:10},(_,i)=>({repo:issue.repo,path:issue.path+'-'+i,trash:issue.trash||i>7}))};
        return route.fulfill({json:plan});
      }
      if(path===routeBase+'apply'&&plan&&Object.keys(body).length===4&&body.confirm==='REPARIEREN'&&
        body.revision===plan.revision&&body.sha256===plan.sha256&&body.backupId===plan.backupId){
        applies++;
        const {sha256,bytes,active,trash}=plan;
        plan=undefined;
        await new Promise(resolve=>setTimeout(resolve,200));
        if(conflict)return route.fulfill({status:409,json:{message:'Der Bestand hat sich geändert. Bitte erneut prüfen.'}});
        return route.fulfill({json:{sha256,bytes,active,trash}});
      }
      return reject();
    });
    page.on('pageerror',()=>failures++);
    page.on('response',r=>{
      if(r.status()<400)return;
      if(r.request().method()==='POST'&&(
        (r.status()===409&&conflict&&r.url()===server.origin+routeBase+'apply')||
        (r.status()===404&&stale&&r.url()===server.origin+routeBase+'preview')))return;
      failures++;
    });
    if(!mobile)await page.clock.install();
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    stage='Unvollständiger Bericht und ungeeignete Befunde';
    if(mobile)await button('Menü öffnen').click();
    await page.getByRole('link',{name:'Speicher',exact:true}).click();
    await panel.getByText('Prüfung abgebrochen · Teilergebnis').waitFor();
    assert.equal(await panel.locator('.repair-entry').count(),0);
    report=job;
    await page.reload();
    await panel.getByText('Prüfung mit Fehlern abgeschlossen').waitFor();
    assert.equal(await panel.locator('.repair-entry').count(),3);
    for(const i of [3,4])assert.equal(await items.nth(i).locator('.repair-entry').count(),0);
    const open=async index=>{
      const item=items.nth(index);
      if(!await item.evaluate(el=>el.open))await item.locator('summary').press('Enter');
      await button('Reparatur prüfen',item).press('Enter');
      await phase(1);
      await dialog.getByText(issues[index].repo+'/'+issues[index].path,{exact:true}).waitFor();
    };
    const choose=async item=>{
      const select=field('Sicherung');
      await select.locator('option').nth(2).waitFor({state:'attached'});
      assert.deepEqual(await select.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['',archive.id,older.id]);
      await select.selectOption(item.id);
      await action('Vorschau').press('Enter');
      await phase(2);
      assert.equal(plan.backupId,item.id);
      await dialog.getByText(item.sha256,{exact:true}).waitFor();
      assert.equal(await field('Bestätigung').inputValue(),'');
      assert(await action('Reparieren').isDisabled());
    };
    stage='Keine geeignete Sicherung';
    await open(0);
    await dialog.getByText(/Keine geprüfte Sicherung verfügbar/).waitFor();
    assert.equal(await action('Vorschau').count(),0);
    assert.equal(await dialog.getByRole('link',{name:'Zu den Sicherungen'}).getAttribute('href'),'#backups?action=archives');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert(await button('Reparatur prüfen',items.first()).evaluate(el=>el===document.activeElement));
    stage='Auswahl, Rückweg und Ablauf der Vorschau';
    backups=[older,...rejected,archive];
    await open(0);
    await action('Vorschau').waitFor();
    assert(await action('Vorschau').isDisabled());
    await choose(older);
    if(!mobile){
      await field('Bestätigung').fill('REPARIEREN');
      await page.clock.fastForward(16*60*1000);
      await dialog.getByRole('alert').getByText(/Vorschau ist abgelaufen/).waitFor();
      assert.equal(await action('Reparieren').count(),0);
      await choose(older);
    }
    await field('Bestätigung').fill('REPARIEREN');
    const oldRevision=plan.revision;
    await action('Zurück').click();
    await phase(1);
    await choose(archive);
    assert.notEqual(plan.revision,oldRevision);
    stage='Zehn Beispielpfade, alle Verweise und Bestätigung';
    await dialog.getByText(/ohne separate Kopie/).first().waitFor();
    await dialog.locator('.repair-paths summary').press('Enter');
    assert.equal(await dialog.locator('.repair-paths li').count(),10);
    await dialog.getByText(/10 von 12/).waitFor();
    await dialog.getByText(/für alle 12 Verweise\. Die Liste zeigt nur die ersten 10\./).waitFor();
    await fit();
    await field('Bestätigung').fill('reparieren');
    assert(await action('Reparieren').isDisabled());
    await field('Bestätigung').fill('REPARIEREN');
    await field('Bestätigung').press('Enter');
    assert(await action('Reparieren').isEnabled());
    assert.equal(applies,0);
    stage='Konflikt und erneute Freigabe';
    conflict=true;
    await action('Reparieren').click();
    await dialog.getByRole('alert').getByText(/Bestand hat sich geändert/).waitFor();
    assert(await dialog.getByRole('alert').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),'Konflikt muss im sichtbaren Bereich des Dialogs erscheinen.');
    conflict=false;
    assert.equal(applies,1);
    assert.equal(await action('Reparieren').count(),0);
    await choose(archive);
    await field('Bestätigung').fill('REPARIEREN');
    stage='Schutz bei doppelter Aktivierung';
    await action('Reparieren').evaluate(el=>{el.click();el.click();});
    await phase(3);
    assert.equal(applies,2);
    assert.equal(scans,0);
    await action('Fertig').click();
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.matches('.integrity-issues summary'));
    await items.first().getByText(/Repariert/).waitFor();
    assert.equal(await button('Reparatur prüfen',items.first()).count(),0);
    await panel.getByText('Prüfung mit Fehlern abgeschlossen').waitFor();
    stage='Fehlendes Objekt aus dem Papierkorb und expliziter Kontrolllauf';
    await open(2);
    await choose(older);
    await dialog.getByText(/stellt das fehlende Objekt wieder her/).first().waitFor();
    await field('Bestätigung').fill('REPARIEREN');
    await action('Reparieren').click();
    await phase(3);
    assert.equal(applies,3);
    assert.equal(scans,0);
    await action('Prüfung starten').click();
    await panel.getByText('Prüfung ohne Fehler abgeschlossen').waitFor();
    assert.equal(scans,1);
    stage='Nicht mehr aktueller Prüfbericht';
    report=job;
    await page.reload();
    await open(1);
    stale=true;
    await field('Sicherung').selectOption(archive.id);
    await action('Vorschau').click();
    await dialog.getByText('Prüfbericht nicht mehr vorhanden.').waitFor();
    await dialog.getByText(/Der Prüfbericht ist nicht mehr aktuell/).waitFor();
    assert.equal(await action('Reparieren').count(),0);
    assert.equal(applies,3);
    assert.equal(previews,mobile?5:6);
    await action('Abbrechen').click();
    await fit();
    stage='Abmeldung';
    if(mobile)await button('Menü öffnen').click();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(failures,0);
    console.log('Reparatur '+width+'×'+height+' – simulierte Vorschau, Konflikt, Bestätigung und Kontrolllauf OK');
  }catch(error){
    const line=error.stack?.match(/repair-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+stage+', Zeile '+line+', '+error.name);
  }finally{await context.close();}
}

try{
  await exercise(1440,900);
  await exercise(390,844);
  await exercise(320,700);
}finally{await browser.close();}
