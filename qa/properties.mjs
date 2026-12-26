// Node 24, lokale Depot-QS-Instanz. Eigene Artefakte bleiben für die Sicherungsprobe erhalten.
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
const run='qa-prop-'+randomUUID().slice(0,8);
const source=run+'-source', target=run+'-target';
const root='com/firma/qa/'+run, folder=root+'/team', sibling=folder+'2';
const group=folder.replaceAll('/','.'), artifact='core';
const file=(version,extra='',prefix=folder)=>prefix+'/'+artifact+'/'+version+'/'+artifact+'-'+version+extra+'.jar';
const release=file('1.0'), sources=file('1.0','-sources'), later=file('1.0.1'), hidden=file('1.0','',sibling);
const snapshot=file('2.0-SNAPSHOT'), index=folder+'/'+artifact+'/maven-metadata.xml';
const timestamped=folder+'/'+artifact+'/2.0-SNAPSHOT/'+artifact+'-2.0-20260101.120000-8-sources.jar';
const bytes=Buffer.from('Identische Nutzdaten '+run);
const hash=createHash('sha256').update(bytes).digest('hex');
const account={username:run,role:'scoped',password:randomUUID()};
const sensitive=[password,account.password], tokens=[];
const api='/api/v1/', artifacts=api+'artifacts', properties=artifacts+'/properties';
const storage=(repo,path)=>'/artifactory/api/storage/'+repo+'/'+path;
const uri=(repo,path)=>server.origin+storage(repo,path);
const query=params=>'?'+new URLSearchParams(params);
let checks=0, created=false, member, ci;

async function request(method,path,expected,auth={},body,ui=true) {
  const url=new URL(path,server);
  assert.equal(url.origin,server.origin);
  const json=body!=null && !Buffer.isBuffer(body);
  const write=!['GET','HEAD'].includes(method) && !auth.Authorization;
  const response=await fetch(url,{method,signal:AbortSignal.timeout(20000),redirect:'error',
    headers:{...auth,...(write?{Origin:server.origin}:{}),...(write && ui?{'X-Depot-UI':'1'}:{}),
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
const payload=(repo,path,revision,properties)=>({repo,path,revision,properties});
const update=(repo,path,revision,values,auth=admin,code=200)=>
  json('PUT',properties,code,auth,payload(repo,path,revision,values));
const upload=(path,body=bytes)=>request('PUT','/artifactory/'+source+'/'+path,201,admin,body);
const grant=(level,prefix)=>post(api+'permissions',{subjectType:'user',subject:run,repo:source,level,prefix});
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204,admin);
async function issue(role) {
  const token=await post(api+'tokens',{owner:run,name:run+'-'+role,role,days:1,
    repo:role==='deploy'?source:'',prefix:role==='deploy'?folder:''});
  assert(token.id && token.token);
  sensitive.push(token.token);
  tokens.push(token.id);
  return {Authorization:'Bearer '+token.token};
}
function same(actual,expected) {
  assert(actual && typeof actual==='object' && !Array.isArray(actual));
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort());
  for (const [k,v] of Object.entries(expected)) assert.deepEqual(actual[k].toSorted(),v.toSorted(),k);
}
async function verify(repo,path,values,auth=admin) {
  const info=await detail(repo,path,auth);
  same(info.properties,values);
  assert(typeof info.propertyRevision==='string' && info.propertyRevision.length);
  return info;
}
async function set(repo,path,values,auth=admin) {
  const before=await detail(repo,path,auth);
  assert.equal(before.canAnnotate,true);
  const result=await update(repo,path,before.propertyRevision,values,auth);
  same(result.properties,values);
  const after=await verify(repo,path,values,auth);
  assert.equal(result.revision,after.propertyRevision);
  assert.equal(after.item.sha256,before.item.sha256);
  return after;
}
const listing=(options,auth=admin,code=200)=>get(artifacts+query({repo:source,...options}),auth,code);
async function matches(options,paths,auth=admin) {
  const result=await listing(options,auth);
  assert.equal(result.total,paths.length);
  assert(result.items.every(hit=>hit.repo===source));
  assert.deepEqual(result.items.map(hit=>hit.path).sort(),paths.toSorted());
}
async function search(route,options,paths,auth=admin) {
  const {results}=await get('/artifactory/api/search/'+route+query({repos:source,...options}),auth);
  assert.deepEqual(results.map(item=>item.uri).sort(),paths.map(path=>uri(source,path)).sort());
  for (const hit of results) {
    const item=await get(hit.uri,auth);
    assert.equal(item.repo,source);
    assert.equal(item.uri,hit.uri);
    assert.equal(item.checksums.sha256,hash);
  }
}

async function setup() {
  assert.equal((await get(api+'overview')).role,'admin');
  for (const key of [source,target]) await post(api+'repositories',{key,type:'local',policy:'mixed'});
  for (const path of [release,sources,later,hidden,snapshot,timestamped]) await upload(path);
  await post(api+'users',account);
  created=true;
  member=await login(account);
}

async function revisions() {
  const original=await verify(source,release,{});
  assert.equal(original.canAnnotate,true);
  assert.equal(original.item.sha256,hash);
  const revision=original.propertyRevision;
  const values=[{stage:['alpha']},{stage:['beta']}];
  await request('PUT',properties,403,admin,payload(source,release,revision,values[0]),false);
  await update(source,release,revision,values[0],{},401);
  const attempts=await Promise.all(values.map(v=>request('PUT',properties,[200,409],admin,
    payload(source,release,revision,v))));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
  const winner=attempts.findIndex(r=>r.status===200);
  const saved=await verify(source,release,values[winner]);
  assert.notEqual(saved.propertyRevision,revision);
  await update(source,release,revision,{},admin,409);
  await verify(source,sources,{});
  await verify(source,hidden,{});
  const many=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['k'+i,['v']]));
  const list=n=>Array.from({length:n},(_,i)=>'v'+i);
  const boundary={...many(30),['k'.repeat(64)]:['v'.repeat(256)],'Q.a-b_1':list(16)};
  const current=await set(source,release,boundary);
  for (const bad of [null,[],{key:'text'},{key:[7]},{key:[null]},many(33),{'k invalid':['a']},
    {'':['a']},{'-key':['ok']},{['x'.repeat(65)]:['v']},
    {key:[]},{key:list(17)},{key:['x'.repeat(257)]},{key:['dupe','dupe']},{key:[' first']},
    {key:['last ']},{key:['newline\nvalue']},{key:['tab\tvalue']},{key:['ok'],second:[]}]) {
    await update(source,release,current.propertyRevision,bad,admin,400);
  }
  const raw=JSON.stringify(payload(source,release,current.propertyRevision,{k:['first']}));
  const duplicate=raw.replace('"k":["first"]','"k":["first"],"k":["second"]');
  assert.notEqual(raw,duplicate);
  for (const body of [duplicate,raw+' {}']) {
    await request('PUT',properties,400,{...admin,'Content-Type':'application/json'},Buffer.from(body));
  }
  assert.equal((await verify(source,release,boundary)).propertyRevision,current.propertyRevision);
  await update(source,file('9.9'),current.propertyRevision,{},admin,404);
  await set(source,release,{});
  console.log('Parallele Änderungen, vollständiges Ersetzen, Grenzen und atomare Ablehnung geprüft.');
}

async function rights() {
  await detail(source,release,member,404);
  const view=await grant('read',folder);
  const reader=await issue('read');
  for (const auth of [member,reader]) {
    const info=await verify(source,release,{},auth);
    assert.equal(info.canAnnotate,false);
    await update(source,release,info.propertyRevision,{stage:['read']},auth,403);
  }
  await revoke(view);
  const writer=await grant('deploy',root);
  ci=await issue('deploy');
  await set(source,release,{stage:['ci']},ci);
  const siblingInfo=await verify(source,hidden,{},ci);
  assert.equal(siblingInfo.canAnnotate,false);
  assert.equal((await detail(source,hidden,member)).canAnnotate,true);
  await update(source,hidden,siblingInfo.propertyRevision,{stage:['ci']},ci,403);
  await request('PUT',storage(source,hidden)+query({properties:'stage=ci'}),403,ci);
  await verify(source,hidden,{});
  await revoke(writer);
  await detail(source,release,ci,404);
  await get(storage(source,release)+'?properties',ci,404);
  await grant('deploy',folder);
  const info=await verify(source,release,{stage:['ci']},reader);
  assert.equal(info.canAnnotate,false);
  await update(source,release,info.propertyRevision,{},reader,403);
  await request('DELETE',storage(source,release)+'?properties=stage',403,reader);
  await verify(source,release,{stage:['ci']});
  console.log('Leserecht, Widerruf, Eigentümerbindung und Schreibpräfix für Tokens geprüft.');
}

async function facade() {
  const endpoint=storage(source,release);
  const rootPath='/artifactory/api/storage/'+source;
  await get(rootPath+'?properties',admin,400);
  await request('PUT',rootPath+query({properties:'stage=unexpected'}),400,admin);
  await get(storage(source,sources)+'?properties',admin,404);
  await request('PUT',endpoint+query({properties:'stage=qa|team=a,b',recursive:0}),204,ci);
  const values={stage:['qa'],team:['a','b']};
  const tagged=await verify(source,release,values);
  const body=await get(endpoint+'?properties',member);
  same(body.properties,values);
  assert.equal(body.uri,uri(source,release));
  same((await get(endpoint+'?properties=team',member)).properties,{team:['a','b']});
  await get(endpoint+'?properties=unknown',member,404);
  const escaped='extra=a\\,b,c\\|d,e\\=f,g\\;h,i\\\\j';
  await request('PUT',endpoint+query({properties:escaped}),204,ci);
  await verify(source,release,{...values,extra:['a,b','c|d','e=f','g;h','i\\j']});
  await request('DELETE',endpoint+'?properties=extra',204,ci);
  await request('PUT',endpoint+query({properties:'stage=prod'}),204,ci);
  await verify(source,release,{stage:['prod'],team:['a','b']});
  await update(source,release,tagged.propertyRevision,{},admin,409);
  await request('PUT',endpoint+query({properties:'stage=invalid|broken'}),400,ci);
  await request('PUT',endpoint+query({properties:'stage=qa|stage=prod'}),400,ci);
  await request('PUT',endpoint+query({properties:'stage=bad\\'}),400,ci);
  await request('DELETE',endpoint+'?properties=stage&properties=team',400,ci);
  await request('PUT',endpoint+query({properties:'stage=invalid',recursive:1}),400,ci);
  await request('DELETE',endpoint+query({properties:'stage',recursive:1}),400,ci);
  await verify(source,release,{stage:['prod'],team:['a','b']});
  await request('DELETE',endpoint+query({properties:'stage,team',recursive:0}),204,ci);
  await get(endpoint+'?properties',ci,404);
  await verify(source,release,{});
  const original=await get(endpoint,ci);
  const download=await request('GET',original.downloadUri,200,ci);
  assert(download.raw.equals(bytes));
  assert.equal(original.checksums.sha256,hash);
  console.log('Storage-Kompatibilität mit Mehrfachwerten, Teiländerung und Löschung geprüft.');
}

const tags={stage:['qa'],team:['a','b'],'Build.Label':['Prüfung + 1,2']};
async function searches() {
  await set(source,release,tags,ci);
  await set(source,sources,{stage:['qa'],team:['b']});
  await set(source,later,{stage:['QA'],team:['a']});
  await set(source,hidden,tags);
  await matches({property:'stage'},[release,sources,later,hidden]);
  await matches({property:'stage',value:'qa'},[release,sources,hidden]);
  await matches({property:'stage',value:'qa'},[release,sources],member);
  await matches({property:'team',value:'a',q:hash},[release,later],member);
  await matches({property:'team',value:'a',q:'sources'},[]);
  await matches({property:'stage',value:'q'},[]);
  await matches({property:'Build.Label',value:'Prüfung + 1,2'},[release],ci);
  await matches({property:'unknown'},[]);
  await listing({value:'qa'},admin,400);
  await listing({property:'bad key'},admin,400);
  const hits=[];
  for (const offset of [0,1,2]) {
    const page=await listing({property:'stage',value:'qa',offset,limit:1},member);
    assert.equal(page.total,2);
    assert.equal(page.items.length,offset===2?0:1);
    hits.push(...page.items.map(row=>row.path));
  }
  assert.deepEqual(hits.sort(),[release,sources].sort());
  await search('prop',{stage:'qa',team:'a'},[release,hidden]);
  await search('prop',{stage:'qa',team:'a'},[release],ci);
  await search('prop',{stage:'qa',team:'b'},[release,sources],member);
  for (const stage of ['','*']) await search('prop',{stage},[release,sources,later],member);
  await search('prop',{stage:'q*'},[]);
  await search('prop',{stage:'missing'},[]);
  await search('prop',{stage:'qa',repos:target},[]);
  const gav={g:group,a:artifact,v:'1.0'};
  await search('gavc',gav,[release,sources]);
  await search('gavc',{...gav,c:'sources'},[sources],member);
  await search('gavc',{...gav,c:'source'},[]);
  await search('gavc',{...gav,v:'1.0.1'},[later]);
  await search('gavc',{...gav,v:'2.0-SNAPSHOT',c:'sources'},[timestamped],member);
  await search('gavc',{...gav,v:'2.0-SNAPSHOT'},[snapshot,timestamped]);
  await search('gavc',{...gav,repos:source+','+target},[release,sources]);
  await search('gavc',{...gav,repos:target},[]);
  await search('gavc',{...gav,g:group+'2'},[],member);
  for (const invalid of [{a:'co*'},{g:'bad group'},{c:'sources*'},{v:'1.*'}]) {
    await get('/artifactory/api/search/gavc'+query({...gav,repos:source,...invalid}),admin,400);
  }
  for (const route of ['prop','gavc']) {
    await get('/artifactory/api/search/'+route+query({repos:source}),admin,400);
    await get('/artifactory/api/search/'+route+query({repos:source})+'&a=core&a=other',admin,400);
  }
  await get(storage(source,hidden)+'?properties',member,404);
  console.log('Gefilterte Seiten, exakte GAVC-Suche, kombinierte Eigenschaften und Ergebnis-URIs geprüft.');
}

const plan=spec=>post(artifacts+'/preview',spec,200);
const apply=(spec,preview,code=200)=>post(artifacts+'/apply',{...spec,revision:preview.revision},code);
async function restore(result) {
  assert.equal(result.count,1);
  assert(result.trashId);
  const restored=await post(api+'trash/'+result.trashId+'/restore',{},200);
  assert.equal(restored.count,1);
}
async function lifecycle() {
  await upload(release);
  await verify(source,release,tags);
  const spec={repo:source,path:release,scope:'file',action:'copy',targetRepo:target,targetPath:release};
  const initial=await plan(spec);
  const changed={...tags,stage:['approved']};
  await set(source,release,changed);
  await apply(spec,initial,409);
  await detail(target,release,admin,404);
  await apply(spec,await plan(spec));
  const copied=await verify(target,release,changed);
  const original=await detail(source,release);
  assert.notEqual(copied.propertyRevision,original.propertyRevision);
  await set(target,release,{stage:['separate']});
  const current=await verify(source,release,changed);
  assert.equal(current.propertyRevision,original.propertyRevision);
  const move={...spec,action:'move',path:sources,targetPath:sources};
  const moved=await apply(move,await plan(move));
  await detail(source,sources,admin,404);
  await verify(target,sources,{stage:['qa'],team:['b']});
  await set(target,sources,{stage:['moved']});
  await restore(moved);
  await verify(source,sources,{stage:['qa'],team:['b']});
  await verify(target,sources,{stage:['moved']});
  const remove={repo:source,path:release,scope:'file',action:'delete'};
  const deleted=await apply(remove,await plan(remove));
  await detail(source,release,admin,404);
  await matches({property:'stage',value:'approved'},[]);
  await restore(deleted);
  const restored=await verify(source,release,changed);
  assert.notEqual(restored.propertyRevision,original.propertyRevision);
  await update(source,release,original.propertyRevision,{},admin,409);
  await matches({property:'stage',value:'approved'},[release]);
  const old=await set(source,snapshot,tags);
  await upload(snapshot);
  await verify(source,snapshot,tags);
  await upload(snapshot,Buffer.from(run+' neue Snapshot-Bytes'));
  const next=await verify(source,snapshot,{});
  assert.notEqual(next.item.sha256,hash);
  assert.notEqual(next.propertyRevision,old.propertyRevision);
  await update(source,snapshot,old.propertyRevision,tags,admin,409);
  const xml='<metadata><groupId>'+group+'</groupId><artifactId>'+artifact+'</artifactId>'
    +'<versioning><versions><version>1.0</version></versions></versioning></metadata>';
  await upload(index,Buffer.from(xml));
  const meta=await detail(source,index);
  assert.equal(meta.canAnnotate,false);
  await update(source,index,meta.propertyRevision,tags,admin,[400,403]);
  console.log('Kopie, Verschieben, Papierkorb, Wiederherstellung, Snapshot-Ersetzung und Metadaten geprüft.');
}

try {
  await setup();
  await revisions();
  await rights();
  await facade();
  await searches();
  await lifecycle();
} finally {
  for (const id of tokens) await request('DELETE',api+'tokens/'+id,204,admin);
  if (created) await request('DELETE',api+'users/'+run,204,admin);
  await request('POST',api+'auth/logout',204,admin,{});
}
console.log('Depot-Eigenschaften: '+checks+' HTTP-Prüfungen bestanden. Prüfdaten: '+run);
