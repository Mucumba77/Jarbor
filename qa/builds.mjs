// Node 24, ausschließlich für eine lokale, isolierte Depot-QS-Instanz.
// Eigene Builds und Repositories bleiben für die anschließende Sicherungsprobe erhalten.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

const { DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/',
  'DEPOT_URL muss eine lokale Basis-URL sein.');
assert(username && password,'Lokale Zugangsdaten erforderlich.');
const run='qa-build-' + randomUUID().slice(0,8), name=run + '+ci';
const source=run + '-stage', target=run + '-release', libs=run + '-libs';
const prefix='com/firma/qa/' + run, group=prefix.replaceAll('/','.');
const scoped={ username:run,password:randomUUID(),role:'scoped' };
const environmentMarker=randomUUID();
const hidden=[password,scoped.password,environmentMarker];
const builds='/api/v1/builds', repositories='/api/v1/repositories', grants='/api/v1/permissions';
const buildInfo='/artifactory/api/build/' + encodeURIComponent(name);
const tokens='/api/v1/tokens', users='/api/v1/users', storage='/api/v1/storage';
const digest=data => createHash('sha256').update(data).digest('hex');
const iso=time => typeof time === 'string' && Number.isFinite(Date.parse(time));
const pendingTokens=new Set();
let checks=0, createdUser=false;
async function request(method,url,expected,auth={},body,ui=true) {
  const endpoint=new URL(url,server);
  assert.equal(endpoint.origin,server.origin);
  const json=body!=null && !Buffer.isBuffer(body);
  const write=!['GET','HEAD'].includes(method);
  const response=await fetch(endpoint,{ method,redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{ ...auth,...(write && !auth.Authorization ? { Origin:server.origin } : {}),
      ...(write && ui && !auth.Authorization ? { 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(body) : body });
  const buffer=Buffer.from(await response.arrayBuffer());
  const codes=Array.isArray(expected)?expected:[expected];
  assert(codes.includes(response.status),method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + codes);
  assert(!hidden.some(value=>buffer.includes(value)),'Vertrauliche Daten in einer HTTP-Antwort.');
  checks++;
  return { headers:response.headers,buffer,status:response.status };
}
async function api(method,url,expected,auth,body) {
  const {buffer,status}=await request(method,url,expected,auth,body);
  if (!buffer.length || status>=400) return;
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort für ' + method + ' ' + url); }
}
async function login({username,password}) {
  const {headers}=await request('POST','/api/v1/auth/login',204,{}, {username,password});
  const session=headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s));
  assert(session,'Sitzungscookie fehlt.');
  const Cookie=session.split(';')[0];
  hidden.push(Cookie.split('=')[1]);
  return { Cookie };
}
const status=await api('GET','/api/v1/auth/status',200);
assert(status.local && !status.setup && !status.authenticated);
const admin=await login({username,password});
const read=(url,auth=admin,expected=200)=>api('GET',url,expected,auth);
const post=(url,body,expected=201,auth=admin)=>api('POST',url,expected,auth,body);
const grant=(repo,level,path=prefix)=>post(grants,{ subjectType:'user',subject:scoped.username,repo,level,prefix:path });
const revoke=rule=>request('DELETE',grants + '/' + rule.id,204,admin);
async function token(label,repo,role='deploy',path=prefix) {
  const value=await post(tokens,{ name:run + '-' + label,role,days:1,repo,prefix:path,owner:scoped.username });
  assert(value.id && value.token);
  hidden.push(value.token);
  pendingTokens.add(value.id);
  return { Authorization:'Bearer ' + value.token };
}
function fixture(repo,artifact,version,extension,content) {
  const path=prefix + '/' + artifact + '/' + version + '/' + artifact + '-' + version + '.' + extension;
  const bytes=Buffer.from(content);
  return { ref:{module:group + ':' + artifact + ':' + version,repo,path,sha256:digest(bytes)},bytes };
}
const jar=fixture(source,'core','1.0','jar',run + ' release');
const pom=fixture(source,'core','1.0','pom','<project><modelVersion>4.0.0</modelVersion><groupId>' + group
  + '</groupId><artifactId>core</artifactId><version>1.0</version></project>');
const extra=fixture(source,'core','1.0','zip',run + ' outside');
const dependency=fixture(libs,'shared','2.1','jar',run + ' dependency');
const snapshot=fixture(source,'preview','3.0-SNAPSHOT','jar',run + ' snapshot');
const index=prefix + '/core/maven-metadata.xml';
const size=jar.bytes.length + pom.bytes.length;
const input={ name,number:'001+blue',artifacts:[jar.ref,pom.ref],dependencies:[dependency.ref] };
const file=(repo,path)=>'/artifactory/' + repo + '/' + path;
const upload=(item,repo=item.ref.repo,bytes=item.bytes)=>request('PUT',file(repo,item.ref.path),201,admin,bytes);
const missing=(repo,path)=>request('GET',file(repo,path),404,admin);
async function checkFile(repo,item) {
  const response=await request('GET',file(repo,item.ref.path),200,admin);
  assert(response.buffer.equals(item.bytes),'Inhalt nach Freigabe abweichend.');
  assert.equal(response.headers.get('x-checksum-sha256'),item.ref.sha256);
}
const list=(options={},auth=admin,code=200)=>read(builds + '?' + new URLSearchParams({ name,...options }),auth,code);
const detail=(id,auth=admin,code=200)=>read(builds + '/' + id,auth,code);
const preview=(id,dest=target,auth=admin,code=200)=>post(builds + '/' + id + '/preview',{targetRepo:dest},code,auth);
const promote=(id,plan,dest=target,auth=admin,code=200)=>
  post(builds + '/' + id + '/promote',{ targetRepo:dest,revision:plan.revision },code,auth);
async function quota(limit) {
  const row=(await read(storage)).repositories.find(r=>r.key===target);
  assert(row);
  await api('PUT',storage + '/quota',204,admin,{repo:target,quotaBytes:limit,revision:row.revision});
}
let ci,reader,writer,member,depRule,targetRule,targetRepo;
async function setup() {
  assert.equal((await read('/api/v1/overview')).role,'admin');
  await read(builds,{},401);
  await request('POST',builds,403,admin,input,false);
  for (const key of [source,libs]) await post(repositories,{key,type:'local',policy:'mixed'});
  targetRepo=await post(repositories,{key:target,type:'local',policy:'release'});
  for (const entry of [jar,pom,extra,dependency,snapshot]) await upload(entry);
  await post(users,scoped);
  createdUser=true;
  member=await login(scoped);
  await grant(source,'deploy');
  depRule=await grant(libs,'read');
  ci=await token('ci',source);
  reader=await token('read','','read','');
  writer=await token('publish',target);
}

async function register() {
  await post(builds,input,403,reader);
  await post(builds,input,403,writer);
  await post(builds,input,403,await token('peer',source,'deploy',prefix+'x'));
  const stale={ ...jar.ref,sha256:digest('abweichend') };
  await post(builds,{ ...input,artifacts:[stale,pom.ref] },409,ci);
  await post(builds,{ ...input,dependencies:[{ ...dependency.ref,sha256:stale.sha256 }] },409,ci);
  for (const invalid of [
    {name:'kein gültiger Name'},{name:'a'.repeat(129)},{number:123},{number:''},
    {artifacts:[]},{artifacts:[{...jar.ref,sha256:''}]},{artifacts:[{...jar.ref,module:'a'.repeat(257)}]},
    {artifacts:[{...jar.ref,path:index}]},{artifacts:[{...jar.ref,path:jar.ref.path + '.sha256'}]},
    {artifacts:[jar.ref,jar.ref]},{dependencies:[dependency.ref,dependency.ref]},
    {artifacts:[jar.ref],dependencies:Array.from({length:1000},(_,i)=>({...dependency.ref,module:'org.qa:app:' + i}))}
  ]) await post(builds,{ ...input,...invalid },400,ci);
  assert.equal((await list()).total,0);
  const created=await post(builds,{...input,artifacts:[{...jar.ref,sha256:jar.ref.sha256.toUpperCase()},pom.ref],
    properties:{ 'buildInfo.env.QA':environmentMarker },actor:'übermittelt'},201,ci);
  const row=created.build;
  assert(row.id && iso(row.created) && row.name===name && row.number===input.number && row.actor===run+'-ci');
  assert.equal(row.bytes,size);
  assert.deepEqual([row.artifacts,row.dependencies,row.promotions],[2,1,0]);
  assert.equal(created.artifacts.length,2);
  assert.equal(created.dependencies.length,1);
  assert.deepEqual(created.artifacts.map(f=>f.path),[jar.ref.path,pom.ref.path]);
  for (const item of [jar,pom,dependency]) {
    const ref=[...created.artifacts,...created.dependencies].find(f=>f.path===item.ref.path);
    assert(ref && ref.state==='available' && ref.repo===item.ref.repo && ref.module===item.ref.module);
    assert.deepEqual(Object.keys(ref).sort(),['module','path','repo','sha256','size','state']);
    assert.equal(ref.sha256,item.ref.sha256);
    assert.equal(ref.size,item.bytes.length);
  }
  await post(builds,input,409,ci);
  await post(builds,{ ...input,artifacts:[extra.ref] },409,ci);
  const second={...input,number:'002',artifacts:[{...pom.ref,module:undefined}],dependencies:[]};
  const race=await Promise.all([1,2].map(()=>request('POST',builds,[201,409],ci,second)));
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
  const page=await list({offset:0,limit:1});
  assert.equal(page.total,2);
  assert.equal(page.items.length,1);
  assert.equal(page.items[0].number,'002');
  assert.equal((await detail(page.items[0].id)).artifacts[0].module,'');
  assert.equal((await list({offset:1,limit:1})).items[0].id,row.id);
  assert.equal((await list({offset:2,limit:1})).items.length,0);
  assert.equal((await list({name:run})).total,0);
  for (const q of ['%','_','001_blue','001%blue']) assert.deepEqual(await list({q},reader),{total:0,items:[]});
  assert.deepEqual((await list({q:'  '+name.toUpperCase()+' 001+BLUE  '},reader)).items,[row]);
  for (const q of [name,input.number,jar.ref.module,jar.ref.path,dependency.ref.sha256]) {
    const hit=await list({q},reader);
    assert(hit.items.some(r=>r.id===row.id),'Ein Suchfeld berücksichtigt den Build nicht.');
  }
  for (const filter of [{limit:0},{limit:201},{offset:-1},{q:'a'.repeat(513)},{name:'a'.repeat(129)}]) await list(filter,admin,400);
  await detail(randomUUID(),admin,404);
  console.log('Registrierung, CI-Scope, Eingabegrenzen, Suchfelder, Seiten und konkurrierende Anfragen geprüft.');
  return row.id;
}

const fileDetail=(ref,auth,repo=ref.repo)=>read('/api/v1/artifacts/detail?'+new URLSearchParams({repo,path:ref.path}),auth);
async function visibility(id) {
  for(const [ref,role] of [[jar.ref,'output'],[dependency.ref,'dependency']]){
    const data=await fileDetail(ref,member);
    assert(data.buildLinks.some(link=>link.id===id && link.role===role && link.number===input.number && link.name===name));
  }
  const before=await detail(id,member);
  assert.equal(before.build.promotions,0);
  const legacy=await read(buildInfo + '/' + encodeURIComponent(input.number),reader);
  assert.equal(legacy.buildInfo.name,name);
  assert.equal(legacy.buildInfo.number,input.number);
  assert.equal(legacy.buildInfo.modules.flatMap(m=>m.artifacts).length,2);
  assert.equal(legacy.buildInfo.modules.flatMap(m=>m.dependencies).length,1);
  await read(buildInfo + '?project=qa',reader,400);
  await revoke(depRule);
  for (const auth of [member,ci,reader]) {
    const artifact=await fileDetail(jar.ref,auth);
    assert(!artifact.buildLinks.some(link=>link.id===id),'Verborgener Build in den Dateidetails');
    const visible=await list({limit:1},auth);
    assert.equal(visible.total,1);
    assert.equal(visible.items[0].number,'002');
    assert.equal((await list({q:dependency.ref.sha256},auth)).total,0);
    await detail(id,auth,404);
  }
  await read(buildInfo + '/' + encodeURIComponent(input.number),reader,404);
  const remaining=await read(buildInfo,reader);
  assert.deepEqual(remaining.buildsNumbers.map(r=>r.uri),['/002']);
  depRule=await grant(libs,'read');
  assert.equal((await detail(id,member)).dependencies.length,1);
  await preview(id,target,reader,403);
  await preview(id,target,member,403);
  await preview(id,source,admin,409);
  await post(builds + '/' + id + '/promote',{targetRepo:target},400);
  await preview(randomUUID(),target,admin,404);
  const versionOnly=prefix + '/core/1.0';
  const narrow=await grant(target,'deploy',versionOnly);
  await preview(id,target,member,403);
  await revoke(narrow);
  targetRule=await grant(target,'deploy');
  await preview(id,target,await token('version-only',target,'deploy',versionOnly),403);
  await preview(id,target,ci,403);
  const plan=await preview(id,target,writer);
  await revoke(targetRule);
  await promote(id,plan,target,writer,403);
  targetRule=await grant(target,'deploy');
  const refreshed=await preview(id,target,member);
  await revoke(depRule);
  await promote(id,refreshed,target,member,404);
  depRule=await grant(libs,'read');
  await missing(target,jar.ref.path);
  assert.equal((await detail(id)).promotions.length,0);
  console.log('Sichtbarkeit vor Seitenbildung, Rollen, Tokenbindung und Widerruf zwischen Vorschau und Freigabe geprüft.');
}

async function emptyTarget(id) {
  for (const path of [jar.ref.path,pom.ref.path,index]) await missing(target,path);
  const row=(await read(storage)).repositories.find(r=>r.key===target);
  assert.equal(row.activeBytes,0);
  assert.equal((await detail(id)).promotions.length,0);
}
async function conflicts(id) {
  // Ein anderes Dateiformat derselben Version im Ziel genügt als Konflikt.
  await upload(extra,libs);
  await preview(id,libs,admin,409);
  await checkFile(libs,extra);
  await missing(libs,jar.ref.path);
  const beforeChange=await preview(id);
  for (const enabled of [false,true]) {
    targetRepo=await api('PATCH',repositories + '/' + target,200,admin,{enabled,revision:targetRepo.revision});
  }
  await promote(id,beforeChange,target,admin,409);
  const prior=await preview(id);
  try {
    // Die beiden Ausgaben passen exakt in das Limit, die generierte Versionsliste nicht.
    await quota(size);
    await promote(id,prior,target,admin,409);
    const limited=await preview(id);
    await promote(id,limited,target,admin,507);
    await emptyTarget(id);
  } finally { await quota(0); }
  const plan=await preview(id);
  await promote(id,plan,target,writer,409);
  await emptyTarget(id);
  console.log('Belegte Version, überholte Revisionen und atomarer Abbruch inklusive abgeleiteter Maven-Metadaten geprüft.');
}

async function remove(item) {
  const spec={action:'delete',repo:item.ref.repo,path:item.ref.path,scope:'file'};
  const {revision}=await post('/api/v1/artifacts/preview',spec,200);
  const result=await post('/api/v1/artifacts/apply',{...spec,revision},200);
  assert(result.trashId && result.count===1);
  return result.trashId;
}
async function historical(id) {
  const gone=await remove(jar);
  try {
    const report=await detail(id);
    const old=report.artifacts.find(r=>r.path===jar.ref.path);
    assert(!report.promotable && old.state==='missing' && old.sha256===jar.ref.sha256);
    await preview(id,target,admin,409);
  } finally { await post('/api/v1/trash/' + gone + '/restore',{},200); }
  assert((await detail(id)).promotable);
  const state=await post(builds,{name,number:'003',artifacts:[snapshot.ref]},201,ci);
  assert(!state.promotable && state.artifacts[0].state==='available');
  await preview(state.build.id,target,admin,409);
  await upload(snapshot,source,Buffer.from(run + ' changed!'));
  const current=await detail(state.build.id);
  assert.equal(current.artifacts[0].state,'changed');
  assert.equal(current.artifacts[0].sha256,snapshot.ref.sha256);
  assert.equal(current.artifacts[0].size,snapshot.bytes.length);
  await preview(state.build.id,target,admin,409);
  const deleted=await remove(dependency);
  try {
    const prior=await detail(id);
    assert.equal(prior.dependencies[0].state,'missing');
    assert.equal(prior.dependencies[0].sha256,dependency.ref.sha256);
    assert(prior.promotable,'Nur Ausgaben dürfen für die Übertragbarkeit maßgeblich sein.');
  } finally { await post('/api/v1/trash/' + deleted + '/restore',{},200); }
  await checkFile(libs,dependency);
  console.log('Historische Prüfsummen, fehlende Dateien, Wiederherstellung und veränderte Snapshots geprüft.');
}

async function success(id) {
  const prior=await preview(id,target,writer);
  const current=await read('/api/v1/artifacts/detail?'+new URLSearchParams({repo:source,path:jar.ref.path}));
  const labels={channel:['internal','tested']};
  const tagged=await api('PUT','/api/v1/artifacts/properties',200,admin,
    {repo:source,path:jar.ref.path,revision:current.propertyRevision,properties:labels});
  await promote(id,prior,target,writer,409);
  await missing(target,jar.ref.path);
  const plan=await preview(id,target,writer);
  assert(plan.revision && plan.count===2 && plan.bytes===size && Array.isArray(plan.warnings));
  assert.deepEqual([...plan.paths].sort(),[jar.ref.path,pom.ref.path].sort());
  const approved=await promote(id,plan,target,writer);
  assert(approved.targetRepo===target && approved.actor===run+'-publish' && iso(approved.created));
  assert.equal(approved.count,2);
  assert.equal(approved.bytes,size);
  for (const item of [jar,pom]) {
    await checkFile(source,item);
    await checkFile(target,item);
    const info=await read('/api/v1/artifacts/detail?' + new URLSearchParams({repo:target,path:item.ref.path}),member);
    assert.deepEqual(info.properties,item===jar?labels:{});
    assert.notEqual(info.propertyRevision,tagged.revision);
    assert(info.buildLinks.some(link=>link.id===id && link.role==='promotion'));
    assert(info.locations.some(l=>l.repo===source && l.state==='identical'));
    assert.equal(info.action,'COPY');
    assert.equal(info.actor,approved.actor);
    assert.equal(info.item.sha256,item.ref.sha256);
  }
  const xml=(await request('GET',file(target,index),200,admin)).buffer.toString();
  assert(xml.includes('<version>1.0</version>'),'Versionsliste fehlt nach der Freigabe.');
  await checkFile(source,extra);
  await missing(target,extra.ref.path);
  await missing(target,dependency.ref.path);
  await missing(target,snapshot.ref.path);
  await preview(id,target,writer,409);
  await promote(id,plan,target,writer,409);
  const report=await detail(id,member);
  assert.equal(report.build.promotions,1);
  assert.equal(report.promotions.length,1);
  assert.equal(report.promotions[0].targetRepo,target);
  assert.equal(report.promotions[0].bytes,size);
  assert.equal((await list({q:input.number},reader)).items[0].promotions,1);
  await revoke(targetRule);
  for (const auth of [reader,member]) {
    const artifact=await fileDetail(jar.ref,auth);
    assert(!artifact.locations.some(l=>l.repo===target));
    const filtered=await detail(id,auth);
    assert.equal(filtered.promotions.length,0);
    assert.equal(filtered.build.promotions,0);
    assert.equal((await list({q:input.number},auth)).items[0].promotions,0);
  }
  assert.equal((await detail(id)).promotions.length,1);
  console.log('Freigabe der Ausgaben, unveränderte Quelle, Historie und verborgene Ziele geprüft.');
}

async function buildInfoImport() {
  const route='/artifactory/api/build', key=run+'-adapter';
  const body={name:key,number:'01',properties:{'buildInfo.env.QA':environmentMarker},
    modules:[{id:jar.ref.module,artifacts:[{sha256:jar.ref.sha256}],dependencies:[{sha256:dependency.ref.sha256}]}]};
  // The target contains the same bytes. Only the source is visible to the scoped token.
  await request('PUT',route,409,admin,body);
  await request('PUT',route,403,reader,body);
  await read(route+'/'+key,admin,404);
  await request('PUT',route,204,ci,body);
  await request('PUT',route,409,ci,body);
  const runs=await read(route+'/'+key,reader);
  const result=await read(route+'/'+key+'/01',reader);
  const {started,modules}=result.buildInfo;
  assert(iso(started));
  assert.deepEqual(runs.buildsNumbers,[{uri:'/01',started}]);
  assert.deepEqual((await read(route,reader)).builds.filter(b=>b.uri==='/'+key),[{uri:'/'+key,lastStarted:started}]);
  assert.equal(modules.length,1);
  assert.equal(modules[0].id,jar.ref.module);
  for (const [entries,{ref}] of [[modules[0].artifacts,jar],[modules[0].dependencies,dependency]]) {
    assert.deepEqual(entries.map(({repo,path,sha256})=>({repo,path,sha256})),[{repo:ref.repo,path:ref.path,sha256:ref.sha256}]);
  }
  console.log('Build Info per PUT, SHA-256-Auflösung nach Leserechten und Build-Verzeichnisse geprüft.');
}

try {
  await setup();
  const id=await register();
  await visibility(id);
  await conflicts(id);
  await historical(id);
  await success(id);
  await buildInfoImport();
} finally {
  try {
    for (const id of pendingTokens) await request('DELETE',tokens + '/' + id,204,admin);
    if (createdUser) await request('DELETE',users + '/' + scoped.username,204,admin);
  } finally { await request('POST','/api/v1/auth/logout',204,admin,{}); }
}
console.log('Build-QS bestanden (' + checks + ' HTTP-Antworten).');
