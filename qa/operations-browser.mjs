// Node 24, playwright-core, Chrome. Nur auf einer isolierten lokalen QS-Instanz ausführen.
// Außer Login und Logout sind im Browser ausschließlich lesende Aufrufe erlaubt.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:','https:'].includes(server.protocol)
  && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname==='/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('DEPOT_')))
});

async function exercise(width,height) {
  const mobile = width<600;
  const context = await browser.newContext({
    viewport:{width,height}, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block', acceptDownloads:true
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  const api='/api/v1/', endpoint=server.origin+api+'operations';
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const menu=async()=>{if(await button('Menü öffnen').isVisible()) await button('Menü öffnen').click()};
  const fit=async()=>{
    assert(!await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.operations .panel,.sidebar,.topline')]
      .some(el=>el.scrollWidth>el.clientWidth+1)));
  };
  let step='Anmeldung', errors=0, status=0, simulate=0;
  try {
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      const read=['GET','HEAD'].includes(req.method());
      const session=req.method()==='POST'&&[api+'auth/login',api+'auth/logout'].includes(url.pathname)
        &&req.headers()['x-depot-ui']==='1';
      if(url.origin!==server.origin||req.headers().authorization||(!read&&!session)){
        errors++;
        return route.abort();
      }
      if(simulate&&req.url()===endpoint&&req.method()==='GET')
        return route.fulfill({status:simulate,headers:{'X-Depot-QA':'read-test'},json:{message:'Simulierter Abruffehler'}});
      return route.continue();
    });
    page.on('pageerror',()=>errors++);
    page.on('response',r=>{
      if(r.status()<400) return;
      if(r.url()===endpoint&&r.headers()['x-depot-qa']==='read-test'&&r.status()===simulate) return;
      errors++;status=r.status();
    });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    await menu();
    step='Serverwerte';
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='GET'&&r.url()===endpoint),
      page.getByRole('link',{name:'Serverbetrieb',exact:true}).click()
    ]);
    assert.equal(response.status(),200);
    const report=await response.json();
    await page.getByRole('heading',{name:'Serverbetrieb',level:1,exact:true}).waitFor();
    const current=page.getByRole('region',{name:'Aktueller Serverstand'});
    const guide=page.getByRole('region',{name:'Anleitungen'});
    const mode={console:'Konsole','windows-service':'Windows-Dienst',systemd:'systemd'};
    const platform={windows:'Windows',linux:'Linux',other:'Sonstiges System'};
    await current.waitFor();
    const values=await current.locator('dt').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.textContent,el.nextElementSibling.textContent])));
    for(const [key,value] of Object.entries({
      Jarbor:report.version,System:platform[report.platform],Startart:mode[report.mode],Java:report.javaVersion,
      Bindung:report.bind,Port:String(report.port),Protokoll:report.https?'HTTPS':'HTTP',
      PostgreSQL:report.externalDatabase?'Extern':'Eingebettet',Programmordner:report.programPath,Datenordner:report.dataPath
    })) assert.equal(values[key],value);
    assert.equal(await current.locator('time').getAttribute('datetime'),report.time);
    await current.getByText(report.ready?'Bereit':'Nicht bereit',{exact:true}).waitFor();
    if(report.backupAt) assert.equal(values['Prüfung'],report.backupVerified?'Verifiziert':'Nicht verifiziert');
    else assert.equal(values['Letzte Sicherung'],'Keine Sicherung');
    if(!report.https) assert.equal(values.Zertifikat,'HTTPS aus');
    else if(report.certificateExpires) assert(values.Zertifikat.includes('UTC'));
    else assert.equal(values.Zertifikat,'Ablauf unbekannt');
    const before=await current.textContent();
    await fit();
    const platforms=guide.getByRole('group',{name:'Beispielplattform'});
    const pressed=async name=>assert.equal(await button(name,platforms).getAttribute('aria-pressed'),'true');
    if(report.platform==='other') assert.equal(await platforms.locator('[aria-pressed=true]').count(),0);
    else await pressed(platform[report.platform]);
    const commands=guide.locator('pre code');
    const signed=button('Signiertes Paket',guide);
    const test=button('Unsignierter Test',guide);
    const packageMode=async isSigned=>{
      assert.equal(await signed.getAttribute('aria-pressed'),String(isSigned));
      assert.equal(await test.getAttribute('aria-pressed'),String(!isSigned));
      if(isSigned){
        const first=guide.locator('ol li').first();
        await first.getByRole('heading',{name:'Paketsignatur prüfen'}).waitFor();
        for(const token of ['SHA256SUMS.txt.sig','Ed25519','außerhalb','Prüfsumme'])
          assert((await first.textContent()).includes(token));
      }else{
        await guide.getByText(/Nur für isolierte Tests/).waitFor();
        assert(!(await commands.allTextContents()).some(s=>s.includes('-signed')||s.includes('verify-release')));
      }
    };
    const active=async name=>{
      await button(name,guide).click();
      assert.equal(await button(name,guide).getAttribute('aria-pressed'),'true');
    };
    for(const windows of [true,false]){
      const system=windows?'Windows':'Linux';
      const platformId=windows?'windows':'linux';
      const setup=windows?'.\\Setup.cmd':'./setup';
      const signedArgs=windows?"'C:\\Jarbor\\Pakete' 4.0.1 'C:\\Jarbor\\Schluessel\\release.pem'":
        '/srv/jarbor/packages 4.0.1 /etc/jarbor/release.pem';
      const verify=setup+' verify-release '+signedArgs;
      const installCommand=windows?".\\Setup.cmd install-signed "+signedArgs+" 'C:\\Program Files\\Depot'":
        'sudo ./setup install-signed '+signedArgs+' /opt/depot';
      const updateCommand=windows?".\\Setup.cmd update-signed "+signedArgs+" 'C:\\Program Files\\Depot' 'C:\\ProgramData\\Depot\\data'":
        'sudo ./setup update-signed '+signedArgs+' /opt/depot /var/lib/depot';
      step=system+' · Dienstinstallation';
      await button(system,platforms).click();
      await pressed(system);
      await active('Dienst installieren');
      await packageMode(true);
      assert((await guide.textContent()).includes('Jarbor-4.0.1-'+(windows?'windows-x64.zip':'linux-x64.tar.gz')));
      const service=windows?"Set-Location -LiteralPath 'C:\\Program Files\\Depot'\n.\\DepotService.ps1 -Action Install":
        'cd /opt/depot\nsudo ./service install';
      assert.deepEqual(await commands.allTextContents(),[verify,installCommand,service]);
      await fit();
      await test.click();
      await packageMode(false);
      assert.deepEqual(await commands.allTextContents(),[setup+' verify',
        windows?".\\Setup.cmd install 'C:\\Program Files\\Depot'":'sudo ./setup install /opt/depot',service]);
      assert((await guide.textContent()).includes('nicht automatisch'));
      assert((await guide.textContent()).includes('/api/v1/health/ready'));
      await fit();
      step=system+' · HTTPS-Konfiguration';
      await active('HTTPS einrichten');
      assert.equal(await signed.count(),0);
      assert.deepEqual(await commands.allTextContents(),[
        'bind=127.0.0.1\nport=8443\ntls=true',
        windows?".\\Setup.cmd check 'C:\\ProgramData\\Depot\\data'":'sudo -u depot ./setup check /var/lib/depot',
        windows?'Restart-Service Depot':'sudo systemctl restart depot'
      ]);
      for(const token of ['tls/server.p12','tls/password.txt','server.properties','UTF-8','Vertrauenskette'])
        assert((await guide.textContent()).includes(token));
      await fit();
      step=system+' · Update und Rückweg';
      await active('Jarbor aktualisieren');
      await packageMode(true);
      assert.deepEqual(await commands.allTextContents(),report.externalDatabase?[verify]:
        windows?[verify,'Stop-Service Depot',updateCommand,'Start-Service Depot']:
          [verify,'sudo systemctl stop depot',updateCommand,'sudo /opt/depot/service refresh','sudo systemctl start depot']);
      if(!report.externalDatabase){
        const other=platformId!==report.platform;
        assert.equal(await guide.getByText('auf dem '+system+'-Zielserver').count(),other?1:0);
        assert.equal(await guide.getByText(/Für diesen Server ist keine verifizierte/).count(),
          !other&&(!report.backupAt||!report.backupVerified)?1:0);
        if(!windows){
          await button('Befehl zur Aktualisierung der Unit kopieren',guide).waitFor();
          for(const token of ['Optional','regulären Java-Stopp','startet keinen Dienst','angepasste Units'])
            assert((await guide.textContent()).includes(token));
        }
      }
      await fit();
      await test.click();
      await packageMode(false);
      if(!report.externalDatabase){
        assert.deepEqual(await commands.allTextContents(),windows?[
          '.\\Setup.cmd verify','Stop-Service Depot',".\\Setup.cmd update 'C:\\Program Files\\Depot' 'C:\\ProgramData\\Depot\\data'",'Start-Service Depot'
        ]:['./setup verify','sudo systemctl stop depot','sudo ./setup update /opt/depot /var/lib/depot','sudo /opt/depot/service refresh','sudo systemctl start depot']);
        assert.equal(await guide.getByRole('link',{name:'Sicherungen'}).getAttribute('href'),'#backups');
        for(const token of ['Rückweg','gesicherten Datenstand','Sicherung','vor dem Update','Standardordner'])
          assert((await guide.textContent()).includes(token));
      }else{
        assert.deepEqual(await commands.allTextContents(),[setup+' verify']);
        await guide.getByText(/externes PostgreSQL/).waitFor();
      }
      assert.equal(await current.textContent(),before);
      await fit();
      step=system+' · Betriebsabnahme und Vorlage';
      await active('Betriebsabnahme');
      assert.equal(await commands.count(),0);
      assert.equal(await signed.count(),0);
      const checks=guide.getByRole('region',{name:'Prüfschritte'});
      assert.equal(await checks.getByRole('listitem').count(),5);
      if(platformId===report.platform){
        await checks.getByText('Gemeldete Startart · '+mode[report.mode],{exact:true}).waitFor();
        await checks.getByText(report.https?'HTTPS am Jarbor-Listener aktiv':'HTTP am Jarbor-Listener',{exact:true}).waitFor();
        await checks.getByText(!report.backupAt?'Keine Sicherung':report.backupVerified?'Letzte Sicherung verifiziert':'Letzte Sicherung nicht verifiziert',{exact:true}).waitFor();
        await checks.getByText('Datenbank und Speicher · '+(report.ready?'bereit':'nicht bereit'),{exact:true}).waitFor();
      }else{
        assert.equal(await checks.getByText('Am Zielsystem prüfen',{exact:true}).count(),5);
        assert.equal(await checks.getByText(/Gemeldete Startart/).count(),0);
      }
      const [file]=await Promise.all([page.waitForEvent('download'),button('Vorlage herunterladen',checks).click()]);
      assert.equal(file.suggestedFilename(),'Jarbor-Betriebsabnahme-'+platformId+'.txt');
      const chunks=[];
      for await(const chunk of await file.createReadStream())chunks.push(chunk);
      const template=Buffer.concat(chunks).toString('utf8');
      for(const token of [system,'Signiertes Update','RTO','RPO','Spitzen- und Dauerlast','Nachweis:',windows?'LocalService':'depot.service'])
        assert(template.includes(token));
      for(const sensitive of [report.programPath,report.dataPath,report.time])
        assert(!template.includes(sensitive));
      await fit();
      await checks.getByRole('link',{name:'Update vorbereiten'}).click();
      await button('Jarbor aktualisieren',guide).and(guide.locator('[aria-pressed=true]')).waitFor();
      await packageMode(true);
      await pressed(system);
      await test.click();
      await button(windows?'Linux':'Windows',platforms).click();
      await packageMode(true);
    }
    step='Aktualisieren und Zugriffsausfall';
    const refresh=async(action,expected)=>{
      const [updated]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&r.url()===endpoint),action()]);
      assert.equal(updated.status(),expected);
      if(expected===200){
        const {time}=await updated.json();
        await current.locator('time[datetime="'+time+'"]').waitFor();
      }else{
        await page.getByRole('alert').getByText('Simulierter Abruffehler',{exact:true}).waitFor();
        assert.equal(await current.count(),0);
        assert.equal(await guide.count(),0);
      }
    };
    const check=()=>button('Serverstand prüfen').click();
    await refresh(check,200);
    if(!mobile){
      for(const code of [503,403]){
        simulate=code;
        await refresh(check,code);
        simulate=0;
        await refresh(()=>button('Erneut versuchen').click(),200);
      }
    }
    step='Abmelden';
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(await current.count(),0);
    assert.equal(await guide.count(),0);
    assert.equal(errors,0);
    console.log('Serverbetrieb '+width+'×'+height+' OK');
  }catch(error){
    const line=error.stack?.match(/operations-browser\.mjs:(\d+):/)?.[1]||'?';
    throw new Error(width+'×'+height+' – '+step+', Zeile '+line+', '+error.name+(status?', HTTP '+status:''));
  }finally{await context.close()}
}

try {
  await exercise(1440,900);
  await exercise(768,1024);
  await exercise(390,844);
  await exercise(320,680);
} finally {await browser.close()}

