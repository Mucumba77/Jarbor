// Node 24, playwright-core, Chrome. Nur lokal, auf einer isolierten QS-Instanz.
// Eigene Repositories und Artefakte bleiben erhalten. Das Lesekonto wird am Ende entfernt.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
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
  const run='qa-maven-ui-'+randomUUID().slice(0,8);
  const [repo,same,other,first,alias,group]=['releases','copy','staging','main','alias','public'].map(key=>run+'-'+key);
  const coords={groupId:'com.firma.'+run,artifactId:'Depot-Client-Core',version:'1.0',classifier:'tests.api',extension:'tar.gz'};
  const dir=coords.groupId.replaceAll('.','/')+'/'+coords.artifactId+'/';
  const file=v=>dir+v+'/'+coords.artifactId+'-'+v+'-'+coords.classifier+'.'+coords.extension;
  const path=file(coords.version),name=path.split('/').at(-1);
  const pom=dir+'1.0/'+coords.artifactId+'-1.0.pom';
  const data=Buffer.from(randomUUID()), sha256=createHash('sha256').update(data).digest('hex');
  const binary=(key,file)=>'/artifactory/'+key+'/'+file;
  const detail=artifacts+'/detail?'+new URLSearchParams({repo,path});
  const reader={username:repo+'-reader',password:randomUUID(),role:'read'};
  const headers={'X-Depot-UI':'1',Origin:server.origin};
  let step='Anmeldung', errors=0,status=0,stale=false,createdUser=false;
  const direct=async(endpoint,method,data,expected)=>{
    const url=new URL(endpoint,server);
    assert.equal(url.origin,server.origin);
    const response=await sessionRequest(context, 'fetch', url.href,{method,data,headers,maxRedirects:0});
    if(response.status()!==expected) status=response.status();
    assert.equal(response.status(),expected);
    return response;
  };
  const button=(name,root)=>root.getByRole('button',{name,exact:true});
  const login=async(ctx,account)=>{
    const p=await ctx.newPage();
    p.setDefaultTimeout(15000);
    await ctx.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      let allowed=url.origin===server.origin&&!req.headers().authorization;
      if(!['GET','HEAD'].includes(req.method())){
        const auth=req.method()==='POST'&&[api+'auth/login',api+'auth/logout'].includes(url.pathname);
        allowed=allowed&&req.headers()['x-depot-ui']==='1'&&auth;
      }
      if(!allowed){errors++;return route.abort()}
      if(stale&&url.href===server.origin+detail&&req.method()==='GET'){
        // Simuliert eine zwischen Klick und Abfrage ausgetauschte Datei, ohne den Serverstand zu ändern.
        const response=await route.fetch();
        assert.equal(response.status(),200);
        const snapshot=await response.json();
        snapshot.item.sha256='f'.repeat(64);
        stale=false;
        return route.fulfill({response,json:snapshot});
      }
      return route.continue();
    });
    p.on('pageerror',()=>errors++);
    p.on('response',r=>{
      if(r.status()<400) return;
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
    const page=await login(context,{username,password});
    const dialog=page.getByRole('dialog');
    const click=label=>button(label,dialog).click();
    const search=page.getByRole('searchbox',{name:'Pfad, Koordinaten oder Prüfsumme',exact:true});
    const repository=page.getByRole('combobox',{name:'Repository',exact:true});
    const filter=page.getByRole('form',{name:'Maven-Filter'});
    const fit=async p=>{
      assert(!await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.explorer,.maven-fields,.maven-applied,.file-related,.build-files')]
        .some(el=>el.scrollWidth>el.clientWidth+1)));
    };
    const results=async(expect,action,count)=>{
      const [response]=await Promise.all([
        page.waitForResponse(r=>{
          const {pathname,searchParams:s}=new URL(r.url());
          return pathname===artifacts&&Object.entries(expect).every(([key,v])=>s.get(key)===v);
        }),action()
      ]);
      assert.equal(response.status(),200);
      assert.equal((await response.json()).total,count);
      if(!count) await page.getByText('Keine Treffer',{exact:true}).waitFor();
      else await page.locator('table.artifacts tbody tr').first().waitFor();
    };
    const labels={groupId:'groupId',artifactId:'artifactId',version:'Version',classifier:'Classifier',extension:'Dateiendung'};
    const fill=async(fields,exact=false)=>{
      await button('Maven-Filter',page).click();
      for(const [key,label] of Object.entries(labels))
        await filter.getByLabel(label,{exact:true}).fill(fields[key]||'');
      await button(exact?'Exakt':'Enthält',filter).click();
      await fit(page);
    };
    const apply=()=>button('Maven-Filter anwenden',filter).click();
    const row=page.locator('table.artifacts tbody tr').filter({has:button(name,page)}).filter({hasText:repo});
    step='Eigene Repositories, Artefakte und Build';
    for(const key of [repo,same,other])
      await direct(api+'repositories','POST',{key,type:'local',policy:'release'},201);
    for(const [key,members] of [[first,[repo,other]],[alias,[same,repo]],[group,[other,repo]]])
      await direct(api+'repositories','POST',{key,type:'virtual',policy:'mixed',members},201);
    const versions=['1.0','1.0.1',...Array.from({length:10},(_,i)=>'2.'+i)];
    for(const v of versions) await direct(binary(repo,file(v)),'PUT',data,201);
    await direct(binary(same,path),'PUT',data,201);
    await direct(binary(other,path),'PUT',Buffer.from(randomUUID()),201);
    await direct(binary(repo,pom),'PUT',Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>'+coords.groupId+
      '</groupId><artifactId>'+coords.artifactId+'</artifactId><version>1.0</version></project>'),201);
    const snapshot=await (await direct(detail,'GET',undefined,200)).json();
    assert.deepEqual(snapshot.maven,coords);
    await direct(properties,'PUT',{repo,path,revision:snapshot.propertyRevision,properties:{stage:['freigabe']}},200);
    const build={name:run,number:'42',artifacts:[{module:coords.groupId+':'+coords.artifactId+':1.0',repo,path,sha256}],dependencies:[]};
    const published=await (await direct(api+'builds','POST',build,201)).json();
    await page.reload();
    await page.locator('.workspace').waitFor();
    await navigate(page);

    step='Maven-Felder und Validierung';
    await repository.selectOption(repo);
    const parts={groupId:'FIRMA',artifactId:'liEnt-C',version:'1.0',classifier:'s.A',extension:'AR.G'};
    await fill({...parts,extension:'.gz'});
    await apply();
    await filter.getByRole('alert').filter({hasText:'führenden Punkt'}).waitFor();
    await filter.getByLabel('Dateiendung',{exact:true}).fill(parts.extension);
    await results({repo,...parts,match:'contains'},apply,2);
    await row.waitFor();
    await row.getByText(repo,{exact:true}).waitFor();
    await fit(page);
    step='Exakte Suche und Großschreibung';
    const wrong={...coords,artifactId:coords.artifactId.toLowerCase()};
    await fill(wrong,true);
    await results({...wrong,repo,match:'exact'},apply,0);
    await fill(coords,true);
    await results({...coords,repo,match:'exact'},apply,1);
    step='Kombination mit Eigenschaften, Repository und Freitext';
    const q='::1.0::tar.gz';
    await results({...coords,q,repo},()=>search.fill(q),1);
    await button('Eigenschaften',page).click();
    const prop=page.getByRole('form',{name:'Eigenschaften filtern'});
    await prop.getByLabel('Schlüssel',{exact:true}).fill('stage');
    await prop.getByLabel('Wert (optional)').fill('freigabe');
    const combined={...coords,q,property:'stage',value:'freigabe',match:'exact'};
    await results({...combined,repo},()=>button('Filter anwenden',prop).click(),1);
    await results({...combined,repo:other},()=>repository.selectOption(other),0);
    await results({...combined,repo:group},()=>repository.selectOption(group),1);
    await row.getByText(repo,{exact:true}).waitFor();
    await fit(page);
    await results({...combined,repo:group,version:null},()=>button('Version entfernen',page).click(),1);
    await results({q,repo:group,property:'stage',match:null,artifactId:null},()=>button('Maven-Filter entfernen',page).click(),1);
    await button('Suche leeren',page).click();
    assert.equal(await search.inputValue(),'');
    assert.equal(await button('Eigenschaftsfilter entfernen',page).count(),0);

    step='Seitenwechsel in der Suche';
    await repository.selectOption(repo);
    const all={...coords,version:''};
    await fill(all,true);
    await results({repo,version:null,offset:'0',match:'exact',artifactId:coords.artifactId},apply,12);
    const size=page.getByRole('combobox',{name:'Einträge pro Seite'});
    await results({repo,offset:'0',limit:'10'},()=>size.selectOption('10'),12);
    await results({repo,offset:'10',limit:'10'},()=>button('Nächste Seite',page).click(),12);
    await page.getByText('11–12 von 12',{exact:true}).waitFor();
    await fit(page);
    await fill(coords,true);
    await results({repo,...coords,offset:'0',match:'exact'},apply,1);
    await button(name,row).click();

    step='Ablage, POM und Abhängigkeiten';
    const link=label=>dialog.getByRole('link',{name:label,exact:true});
    const assertLink=async(label,expected)=>{
      const url=server.origin+expected;
      const download=link(label+' '+url);
      assert.equal(await download.getAttribute('href'),url);
      assert.equal(await download.locator('code').textContent(),url);
    };
    await assertLink('Datei aus '+repo+' herunterladen',binary(repo,path));
    await assertLink('POM herunterladen',binary(repo,pom));
    await button('POM-URL kopieren',dialog).waitFor();
    await dialog.getByText('Abhängigkeit einbinden',{exact:true}).click();
    const snippet=dialog.locator('pre code');
    const xml=await snippet.textContent();
    assert(xml.includes('<classifier>tests.api</classifier>')&&xml.includes('<type>tar.gz</type>'));
    await button('Gradle',dialog).click();
    assert((await snippet.textContent()).includes(coords.groupId+':'+coords.artifactId+':1.0:tests.api@tar.gz'));
    await fit(page);
    await dialog.getByText('Abhängigkeit einbinden',{exact:true}).click();
    step='Weitere Versionen';
    await dialog.getByText('Weitere Versionen',{exact:true}).click();
    await button('Nächste Versionen',dialog).click();
    await assertLink('Version 1.0.1 herunterladen',binary(repo,file('1.0.1')));
    await fit(page);
    await dialog.getByText('Weitere Versionen',{exact:true}).click();
    step='Physische und virtuelle Zugriffspfade';
    await dialog.getByText(/^Virtuelle Zugriffe /).click();
    await dialog.getByText(/^Weitere Ablageorte /).click();
    for(const [key,state,source] of [[first,'Ausgewählte Datei',repo],[alias,'Gleicher Inhalt',same],
      [group,'Anderer Inhalt',other],[same,'Gleicher Inhalt'],[other,'Anderer Inhalt']]){
      const location=dialog.locator('.location-group li').filter({has:page.getByText(key,{exact:true})});
      await location.getByText(state,{exact:true}).waitFor();
      if(source) await location.getByText('Physische Quelle · '+source,{exact:true}).waitFor();
      await assertLink('Datei aus '+key+' herunterladen',binary(key,path));
      await button('URL von '+key+' kopieren',dialog).waitFor();
    }
    await fit(page);

    step='Build-Verweise und Dateidetails';
    await dialog.getByText(/^Zugehörige Builds /).click();
    const related=dialog.getByRole('link',{name:run+' · #42'});
    assert.equal(await related.getAttribute('href'),'#builds?id='+published.build.id);
    await related.click();
    await page.getByRole('heading',{name:run,exact:true,level:1}).waitFor();
    await page.getByRole('link',{name:'Zum Ordner',exact:true}).waitFor();
    await button('Dateidetails',page).click();
    await dialog.getByText(sha256,{exact:true}).waitFor();
    await fit(page);
    await click('Schließen');
    if(!mobile){
      step='Simulierter SHA-Wechsel nach Anzeige des Builds';
      stale=true;
      await button('Dateidetails',page).click();
      await dialog.getByRole('alert').filter({hasText:'SHA-256'}).waitFor();
      assert.equal(stale,false);
      assert.equal(await button('Herunterladen',dialog).count(),0);
      assert.equal(await dialog.getByRole('link').count(),0);
      await click('Schließen');
      step='Reiner Lesezugriff';
      await direct(api+'users','POST',reader,201);
      createdUser=true;
      const second=await browser.newContext(options);
      try{
        const readPage=await login(second,reader);
        await navigate(readPage);
        await readPage.getByRole('combobox',{name:'Repository',exact:true}).selectOption(repo);
        await readPage.getByRole('searchbox').fill(name);
        await button(name,readPage).click();
        const readDialog=readPage.getByRole('dialog');
        await readDialog.getByText(/^Virtuelle Zugriffe /).click();
        await readDialog.getByText('Physische Quelle · '+repo,{exact:true}).waitFor();
        assert.equal(await button('Eigenschaften bearbeiten',readDialog).count(),0);
        await button('Schließen',readDialog).click();
        await logout(readPage);
      }finally{await second.close()}
      await direct(api+'users/'+reader.username,'DELETE',undefined,204);
      createdUser=false;
    }
    await logout(page);
    assert.equal(errors,0);
    console.log('Maven-Suche '+width+'×'+height+' OK');
  }catch(error){
    const line=error.stack?.match(/maven-search-browser\.mjs:(\d+):/)?.[1]||'?';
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

