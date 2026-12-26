// Node 24, lokale Depot-QS-Instanz. Eigene Repositories bleiben mit Testdaten erhalten.
// Eine feste POM wird über eine eigene Remote-Quelle angefordert. Das Standard-Repository bleibt unverändert.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';

const { DEPOT_QA_FIXTURE, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password }=process.env;
assert(DEPOT_QA_FIXTURE==='1' && username && password,'Lokale Testinstanz und Zugangsdaten erforderlich.');
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0','TLS-Prüfung erforderlich.');
assert(process.env.NODE_USE_ENV_PROXY!=='1' && ![...process.execArgv,process.env.NODE_OPTIONS || '']
  .some(v=>v.includes('--use-env-proxy')),'Keinen Proxy für die lokale QS verwenden.');
const server=new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname==='/',
  'DEPOT_URL muss eine lokale Basis-URL sein.');
if (server.hostname==='localhost') {
  const resolved=await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r=>['127.0.0.1','::1'].includes(r.address)));
}
const run='qa-search-'+randomUUID().slice(0,8);
const [source,copy,other,first,alias,group,blocked,off,empty,remote,proxy]=
  ['main','copy','other','first','alias','group','blocked','off','empty','remote','proxy'].map(s=>run+'-'+s);
const prefix='com/firma/qa/'+run, folder=prefix+'/Team', sibling=folder+'2';
const groupId=folder.replaceAll('/','.'), artifactId='demo-Api';
const gav={groupId,artifactId,version:'1.0'};
const modulePath=folder+'/'+artifactId;
const file=(version,suffix='.jar',dir=folder,build=version)=>
  dir+'/'+artifactId+'/'+version+'/'+artifactId+'-'+build+suffix;
const release=file('1.0'), later=file('1.0.1'), sources=file('1.0','-sources.jar');
const hidden=file('1.0','.jar',sibling), dotted=file('1.0','-tests.api.jar'), archive=file('1.0','-bin.tar.gz');
const snapshot='2.0-SNAPSHOT', timestamped=file(snapshot,'-sources.jar',folder,'2.0-20260101.120000-8');
const metadata=modulePath+'/maven-metadata.xml', snapshotMeta=modulePath+'/'+snapshot+'/maven-metadata.xml';
const loose=modulePath+'/1.0/notes.txt';
const bytes=Buffer.from('Identisch '+run), alternate=Buffer.from('Abweichend '+run);
const digest=content=>createHash('sha256').update(content).digest('hex');
const account={username:run,role:'scoped',password:randomUUID()};
const sensitive=[password,account.password];
const api='/api/v1/', artifacts=api+'artifacts', repos=api+'repositories';
const query=params=>'?'+new URLSearchParams(params);
let checks=0, created=false, member, ci, tokenId;

async function request(method,path,expected,auth={},body) {
  const url=new URL(path,server);
  assert.equal(url.origin,server.origin);
  const json=body!=null && !Buffer.isBuffer(body);
  const write=!['GET','HEAD'].includes(method) && !auth.Authorization;
  const response=await fetch(url,{method,signal:AbortSignal.timeout(60000),redirect:'error',
    headers:{...auth,...(write?{Origin:server.origin,'X-Depot-UI':'1'}:{}),
      ...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(body):body});
  const raw=Buffer.from(await response.arrayBuffer());
  assert(!sensitive.some(v=>raw.includes(v)),'Vertrauliche Daten in einer HTTP-Antwort.');
  const codes=[expected].flat();
  assert(codes.includes(response.status),method+' '+path+' → HTTP '+response.status+', erwartet '+codes);
  checks++;
  return {status:response.status,headers:response.headers,raw};
}
async function json(method,path,code,auth,body) {
  const {status,raw}=await request(method,path,code,auth,body);
  if (!raw.length || status>=400) return;
  try { return JSON.parse(raw.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort für '+method+' '+path); }
}
async function login({username,password}) {
  const {headers}=await request('POST',api+'auth/login',204,{}, {username,password});
  const session=headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s));
  assert(session,'Sitzungscookie fehlt.');
  const Cookie=session.split(';')[0];
  sensitive.push(Cookie.split('=')[1]);
  return {Cookie};
}
const status=await json('GET',api+'auth/status',200);
assert(status.local && !status.setup && !status.authenticated);
const admin=await login({username,password});
const get=(path,auth=admin,code=200)=>json('GET',path,code,auth);
const post=(path,body,code=201)=>json('POST',path,code,admin,body);
const detail=(repo,path,auth=admin,code=200)=>get(artifacts+'/detail'+query({repo,path}),auth,code);
const listing=(options,auth=admin,code=200)=>get(artifacts+query({repo:source,...options}),auth,code);
const grant=(repo,path=folder)=>post(api+'permissions',{subjectType:'user',subject:run,repo,level:'read',prefix:path});
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204,admin);
const url=(repo,path)=>'/artifactory/'+repo+'/'+path;
const put=(repo,path,content=bytes,status=201,auth=admin)=>request('PUT',url(repo,path),status,auth,Buffer.from(content));
const virtual=(key,members,options={})=>post(repos,{key,type:'virtual',members,...options});
const edit=(definition,change)=>json('PUT',repos+'/'+definition.key,200,admin,{...definition,...change});
const exact={...gav,match:'exact'};
const maps=new Map();
let virtualRepo;

async function download(repo,path,origin,expected,auth=admin) {
  const {headers,raw}=await request('GET',url(repo,path),200,auth);
  assert.equal(headers.get('x-depot-source'),origin);
  assert.equal(headers.get('x-checksum-sha256'),digest(raw));
  if (expected) assert(raw.equals(expected));
  return raw;
}
async function matches(options,paths,auth=admin) {
  const result=await listing(options,auth);
  const label=JSON.stringify(options);
  assert.equal(result.total,paths.length,label);
  assert.deepEqual(result.items.map(hit=>hit.path).sort(),paths.toSorted(),label);
  assert(result.items.every(hit=>hit.repo===(options.repo||source)),label);
}
function locations(info) {
  assert(Array.isArray(info.locations));
  const map=new Map(info.locations.map(hit=>[hit.repo,hit]));
  assert.equal(map.size,info.locations.length,'Doppelter Fundort');
  return map;
}
function location(map,repo,type,state,origin,content) {
  const item=map.get(repo);
  assert(item,'Fundort fehlt für '+repo);
  assert.equal(item.type,type,repo);
  assert.equal(item.state,state,repo);
  assert.equal(item.source,origin,repo);
  assert.equal(item.sha256,content?digest(content):null,repo);
}
const only=(map,...keys)=>assert.deepEqual([...map.keys()].sort(),keys.sort());
const coords='<groupId>'+groupId+'</groupId><artifactId>'+artifactId+'</artifactId>';
const xml=version=>'<metadata>'+coords+'<versioning><latest>'+version+'</latest><versions><version>'
  +version+'</version></versions></versioning></metadata>';
const stamp='<metadata modelVersion="1.1.0">'+coords+'<version>'+snapshot+'</version>'
  +'<versioning><snapshot><timestamp>20260101.120000</timestamp><buildNumber>8</buildNumber></snapshot>'
  +'<lastUpdated>20260101120000</lastUpdated></versioning></metadata>';

async function setup() {
  const overview=await get(api+'overview');
  assert.equal(overview.role,'admin');
  assert(overview.privateGroups.includes('com.firma'));
  for (const key of [source,copy,other,empty]) maps.set(key,await post(repos,{key,type:'local',policy:'mixed'}));
  await virtual(first,[source,other]);
  await virtual(alias,[copy,source]);
  virtualRepo=await virtual(group,[other,source]);
  await virtual(blocked,[source],{excludes:[groupId]});
  await virtual(off,[source],{enabled:false});
  for (const path of [release,later,sources,dotted,archive,hidden,loose,timestamped]) await put(source,path);
  await put(copy,release);
  await put(other,release,alternate);
  await put(empty,later); // Identische Bytes unter einem anderen Pfad.
  await put(source,metadata,xml('1.0'));
  await put(other,metadata,xml('1.0.1'));
  await put(source,snapshotMeta,stamp);
  await put(other,snapshotMeta,stamp); // Die erste Quelle der Gruppe hat kein Sources-JAR.
  const info=await detail(source,sources);
  await json('PUT',artifacts+'/properties',200,admin,{repo:source,path:sources,revision:info.propertyRevision,
    properties:{stage:['qa','test']}});
  await post(api+'users',account);
  created=true;
  member=await login(account);
  const token=await post(api+'tokens',{owner:run,name:run+'-read',role:'read',days:1,repo:'',prefix:''});
  assert(token.id && token.token);
  tokenId=token.id;
  sensitive.push(token.token);
  ci={Authorization:'Bearer '+token.token};
}

async function coordinates() {
  const one=[release,sources,dotted,archive];
  const jars=[release,sources,dotted];
  await matches(exact,one);
  await matches({...exact,artifactId:artifactId.toLowerCase()},[]);
  await matches({...exact,groupId:groupId.toLowerCase()},[]);
  await matches({...exact,extension:'jar'},jars);
  await matches({...exact,classifier:'tests.api'},[dotted]);
  await matches({...exact,classifier:'tests'},[]);
  await matches({...exact,extension:'tar.gz',classifier:'bin'},[archive]);
  await matches({...gav,match:'contains'},[...one,later,hidden]);
  await matches({groupId:'FIRMA',artifactId:'MO-a',version:'1.',classifier:'OuR',extension:'AR'},[sources]);
  await matches({groupId:'FIRMA',classifier:'souRces',match:'contains'},[sources,timestamped]);
  await matches({q:'firma:mo-a:1.0:OUR'},[sources]);
  await matches({q:':demo::tests'},[dotted]);
  await matches({q:'::2.0:sources'},[timestamped]);
  await matches({q:groupId+':'+artifactId+':1.0:bin:tar.gz',match:'exact'},[archive]);
  await matches({q:'COM.FIRMA.QA.'+run,extension:'tar.gz'},[archive]);
  await matches({q:'-sources.jar',classifier:'source',property:'stage',value:'qa'},[sources]);
  await matches({q:digest(bytes),...exact,property:'stage'},[sources]);
  await matches({q:createHash('sha512').update(bytes).digest('hex'),...exact,property:'stage'},[sources]);
  await matches({q:digest(alternate),...exact,property:'stage'},[]);
  await matches({...exact,classifier:'sources',property:'stage',value:'QA'},[]);
  await matches({q:loose},[loose]);
  await matches({...exact,version:snapshot,classifier:'sources'},[timestamped]);
  await matches({repo:other,...exact},[release]);
  await matches({repo:empty,...exact},[]);
  await matches({repo:blocked,...exact},[]);
  for (const [path,version,classifier,extension] of [
    [release,'1.0','','jar'],[sources,'1.0','sources','jar'],[dotted,'1.0','tests.api','jar'],
    [archive,'1.0','bin','tar.gz'],[timestamped,snapshot,'sources','jar']
  ]) assert.deepEqual((await detail(source,path)).maven,{groupId,artifactId,version,classifier,extension});
  for (const path of [loose,metadata,snapshotMeta]) assert.equal((await detail(source,path)).maven,null);
  for (const bad of [{match:'wildcard'},{extension:'.jar'},{groupId:'bad group'},{artifactId:'*'},
    {classifier:'a/b'},{version:'1:2'},{artifactId:'x'.repeat(513)},{q:':::'},{q:'a:b:c:d:e:f'},{unknown:'x'}]) {
    await listing({...gav,...bad},admin,400);
  }
  await get(artifacts+query({repo:source})+'&version=1.0&version=2.0',admin,400);
  await matches({artifactId:'y'.repeat(512)},[]);
  console.log('Teilwerte, exakte Maven-Felder, GAV-Kurzsyntax, Eigenschaften und Fehlerfälle geprüft.');
}

async function paths() {
  const map=locations(await detail(source,release));
  only(map,source,other,copy,first,alias,group);
  location(map,source,'local','selected',source,bytes);
  location(map,other,'local','different',other,alternate);
  location(map,copy,'local','identical',copy,bytes);
  location(map,first,'virtual','selected',source,bytes);
  location(map,alias,'virtual','identical',copy,bytes);
  location(map,group,'virtual','different',other,alternate);
  await download(first,release,source,bytes);
  await download(alias,release,copy,bytes);
  await download(group,release,other,alternate);
  await put(group,release,bytes,405);
  await download(other,release,other,alternate);
  const reverse=locations(await detail(other,release));
  location(reverse,group,'virtual','selected',other,alternate);
  location(reverse,source,'local','different',source,bytes);
  const merged=locations(await detail(source,metadata));
  location(merged,group,'virtual','merged',null,null);
  const xml=(await download(group,metadata,'merged')).toString();
  for (const v of ['1.0','1.0.1']) assert(xml.includes('<version>'+v+'</version>'));
  const incomplete=locations(await detail(source,timestamped));
  location(incomplete,group,'virtual','unavailable',null,null);
  location(incomplete,first,'virtual','selected',source,bytes);
  await request('GET',url(group,timestamped),404,admin);
  await download(first,timestamped,source,bytes);
  console.log('Gleiche Pfade, unterschiedliche Bytes, virtuelle Auflösung und Snapshot-Bindung geprüft.');
}

async function permissions() {
  await detail(source,release,member,404);
  await detail(source,release,{},401);
  const sourceRule=await grant(source);
  only(locations(await detail(source,release,member)),source);
  await detail(source,hidden,ci,404);
  const groupRule=await grant(group);
  let map=locations(await detail(source,release,ci));
  only(map,source,group);
  location(map,group,'virtual','selected',source,bytes);
  await download(group,release,source,bytes,ci);
  await matches({groupId:'firma',artifactId:'Demo',version:'1.0',extension:'jar'},[release,sources,dotted,later],ci);
  const pageQuery={groupId:'firma',artifactId:'Demo',version:'1.0',extension:'jar',limit:2};
  const seen=[];
  for (const offset of [0,2,4]) {
    const page=await listing({...pageQuery,offset},member);
    assert.equal(page.total,4);
    assert.equal(page.items.length,offset===4?0:2);
    seen.push(...page.items.map(row=>row.path));
  }
  assert.deepEqual(seen.sort(),[release,sources,dotted,later].sort());
  await put(source,release,bytes,403,ci);
  await put(group,release,bytes,403,ci);
  const otherRule=await grant(other);
  map=locations(await detail(source,release,member));
  only(map,source,other,group);
  location(map,group,'virtual','different',other,alternate);
  await download(group,release,other,alternate,member);
  const repo=maps.get(other);
  const excluded=await edit(repo,{excludes:[groupId]});
  map=locations(await detail(source,release,ci));
  only(map,source,group);
  location(map,group,'virtual','selected',source,bytes);
  await matches({repo:other,...exact},[],ci);
  const disabled=await edit(excluded,{excludes:[],enabled:false});
  only(locations(await detail(source,release,ci)),source,group);
  await edit(disabled,{enabled:true});
  await revoke(otherRule);
  only(locations(await detail(source,release,ci)),source,group);
  await revoke(groupRule);
  only(locations(await detail(source,release,ci)),source);
  await download(source,release,source,bytes,member);
  await request('GET',url(group,release),404,ci);
  virtualRepo=await edit(virtualRepo,{members:[source,other]});
  const changed=locations(await detail(source,release));
  location(changed,group,'virtual','selected',source,bytes);
  await download(group,release,source,bytes);
  await download(group,timestamped,source,bytes);
  const versions=(path,options={},auth=member,code=200)=>
    get(artifacts+'/versions'+query({repo:source,path,...options}),auth,code);
  const plain=await versions(release,{limit:1});
  assert.equal(plain.total,1);
  assert.deepEqual(plain.items.map(item=>[item.version,item.path,item.sha256]),[['1.0.1',later,digest(bytes)]]);
  assert.deepEqual((await versions(release,{limit:1,offset:1})).items,[]);
  assert.deepEqual((await versions(sources)).items.map(item=>item.path),[timestamped]);
  assert.equal((await versions(dotted)).total,0);
  await versions(release,{limit:101},member,400);
  await versions(loose,{},member,400);
  await versions(hidden,{},member,404);
  await revoke(sourceRule);
  await grant(source,modulePath+'/1.0');
  assert.equal((await versions(release,{},ci)).total,0);
  await detail(source,later,ci,404);
  console.log('Rechte, Widerruf, Präfixgrenzen, Seiten, Filter und geänderte Priorität geprüft.');
}

async function lifecycle() {
  const pom=file('1.0','.pom');
  const stampedPom=file(snapshot,'.pom',folder,'2.0-20260101.120000-8');
  const publishPom=(path,version)=>put(source,path,'<project><modelVersion>4.0.0</modelVersion>'+coords
    +'<version>'+version+'</version></project>');
  assert.equal((await detail(source,release)).pomPath,null);
  await publishPom(pom,'1.0');
  await publishPom(stampedPom,snapshot);
  assert.equal((await detail(source,archive,ci)).pomPath,pom);
  assert.equal((await detail(source,dotted)).pomPath,pom);
  assert.equal((await detail(source,timestamped)).pomPath,stampedPom);
  assert.equal((await detail(copy,release)).pomPath,null);
  const renamed=file('3.1','-shaded.jar');
  const filter={repo:empty,...exact,version:'3.1',classifier:'shaded'};
  async function apply(spec) {
    const plan=await post(artifacts+'/preview',spec,200);
    return post(artifacts+'/apply',{...spec,revision:plan.revision},200);
  }
  await apply({action:'copy',repo:source,path:sources,targetRepo:empty,targetPath:renamed,scope:'file'});
  await matches({...filter,property:'stage',value:'qa'},[renamed]);
  await matches({repo:empty,...exact,classifier:'sources'},[]);
  await download(empty,renamed,empty,bytes);
  const removed=await apply({action:'delete',repo:empty,path:renamed,scope:'file'});
  assert(removed.trashId);
  await matches(filter,[]);
  await post(api+'trash/'+removed.trashId+'/restore',{},200);
  await matches(filter,[renamed]);
  assert.deepEqual((await detail(empty,renamed)).maven,{groupId,artifactId,version:'3.1',classifier:'shaded',extension:'jar'});
  console.log('POM-Zuordnung und Koordinaten nach Umbenennen, Löschung und Rückholung geprüft.');
}

async function cache() {
  const path='org/apiguardian/apiguardian-api/1.1.2/apiguardian-api-1.1.2.pom';
  const filter={repo:remote,match:'exact',groupId:'org.apiguardian',artifactId:'apiguardian-api',
    version:'1.1.2',extension:'pom'};
  const localPom=Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>org.apiguardian</groupId>'
    +'<artifactId>apiguardian-api</artifactId><version>1.1.2</version></project>');
  const repo=await post(repos,{key:remote,type:'remote',url:'https://repo.maven.apache.org/maven2/'});
  let cached;
  try {
    await put(empty,path,localPom);
    await virtual(proxy,[remote,empty]);
    await matches(filter,[]);
    const cold=locations(await detail(empty,path));
    assert(!cold.has(remote));
    location(cold,proxy,'virtual','selected',empty,localPom);
    await matches(filter,[]);
    await put(remote,path,localPom,405);
    cached=await download(remote,path,remote);
    assert(cached.toString().includes('<artifactId>apiguardian-api</artifactId>'));
    assert.notEqual(digest(cached),digest(localPom));
  } finally {
    const offline=await json('PATCH',repos+'/'+remote,200,admin,{revision:repo.revision,offline:true});
    assert.equal(offline.offline,true);
  }
  await matches(filter,[path]);
  const warm=locations(await detail(empty,path));
  location(warm,remote,'remote','different',remote,cached);
  location(warm,proxy,'virtual','different',remote,cached);
  const selected=locations(await detail(remote,path));
  location(selected,remote,'remote','selected',remote,cached);
  location(selected,proxy,'virtual','selected',remote,cached);
  await download(proxy,path,remote,cached);
  console.log('Kalte Suche ohne Cache-Eintrag, eigene Maven-Central-POM und Offline-Vorrang geprüft.');
}

try {
  await setup();
  await coordinates();
  await paths();
  await permissions();
  await lifecycle();
  await cache();
} finally {
  if (tokenId) await request('DELETE',api+'tokens/'+tokenId,204,admin);
  if (created) await request('DELETE',api+'users/'+run,204,admin);
  await request('POST',api+'auth/logout',204,admin,{});
}
console.log('Depot-Maven-Suche: '+checks+' HTTP-Prüfungen bestanden. Prüfdaten: '+run);
