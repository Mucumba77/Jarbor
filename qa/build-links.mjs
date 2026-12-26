// Node 24, lokale Depot-QS-Instanz. Eigene Repositories bleiben mit Testdaten erhalten.
// Zwei Ausgaben und eine Abhängigkeit. Kein Zugriff auf externe Quellen.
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
const run='qa-links-'+randomUUID().slice(0,8);
const source=run+'-build', target=run+'-release', libs=run+'-libs';
const prefix='com/firma/qa/'+run;
const account={username:run,role:'scoped',password:randomUUID()};
const sensitive=[password,account.password];
const api='/api/v1/', builds=api+'builds', permissions=api+'permissions';
const query=params=>'?'+new URLSearchParams(params);
let checks=0, created=false, member, ci, tokenId, id;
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
const grant=(repo,path=prefix)=>post(permissions,{subjectType:'user',subject:run,repo,level:'read',prefix:path});
const revoke=rule=>request('DELETE',permissions+'/'+rule.id,204,admin);
function file(module,repo=source) {
  const path=prefix+'/'+module+'/1.0/'+module+'-1.0.jar';
  const bytes=Buffer.from(run+'-'+module);
  return {bytes,ref:{repo,path,module:prefix.replaceAll('/','.')+':'+module+':1.0',
    sha256:createHash('sha256').update(bytes).digest('hex')}};
}
const a=file('core'), b=file('core2'), dependency=file('shared',libs);
const name=run+'-build', number='001';
const detail=(repo,item,auth,code=200)=>get(api+'artifacts/detail'+query({repo,path:item.ref.path}),auth,code);

async function expectLink(auth,repo,item,role) {
  const result=await detail(repo,item,auth);
  assert.equal(result.item.sha256,item.ref.sha256);
  assert.deepEqual(result.buildLinks,role?[{id,name,number,role}]:[],repo+' / '+item.ref.path);
}
async function expectBuild(auth,count) {
  const page=await get(builds+query({name}),auth);
  assert.equal(page.total,1);
  assert.equal(page.items.length,1);
  assert.equal(page.items[0].id,id);
  assert.equal(page.items[0].promotions,count);
  const info=await get(builds+'/'+id,auth);
  assert.equal(info.build.promotions,count);
  assert.deepEqual(info.promotions.map(p=>p.targetRepo),count?[target]:[]);
  assert.equal(info.artifacts.length,2);
  assert.equal(info.dependencies.length,1);
  await expectLink(auth,source,a,'output');
  await expectLink(auth,source,b,'output');
  await expectLink(auth,libs,dependency,'dependency');
}
async function setup() {
  assert.equal((await get(api+'overview')).role,'admin');
  for (const key of [source,target,libs]) await post(api+'repositories',{key,type:'local',policy:'release'});
  for (const {ref,bytes} of [a,b,dependency]) {
    await request('PUT','/artifactory/'+ref.repo+'/'+ref.path,201,admin,bytes);
  }
  const createdBuild=await post(builds,{name,number,artifacts:[a.ref,b.ref],dependencies:[dependency.ref]});
  id=createdBuild.build.id;
  const destination={targetRepo:target};
  const plan=await post(builds+'/'+id+'/preview',destination,200);
  assert.deepEqual(plan.paths.toSorted(),[a.ref.path,b.ref.path].sort());
  const promotion=await post(builds+'/'+id+'/promote',{...destination,revision:plan.revision},200);
  assert.equal(promotion.count,2);
  await post(api+'users',account);
  created=true;
  member=await login(account);
  const token=await post(api+'tokens',{owner:run,name:run+'-read',role:'read',days:1,repo:'',prefix:''});
  assert(token.id && token.token);
  sensitive.push(token.token);
  tokenId=token.id;
  ci={Authorization:'Bearer '+token.token};
}
async function visibility() {
  await grant(source);
  const inputRule=await grant(libs);
  await grant(target,prefix+'/core');
  for (const auth of [member,ci]) {
    await expectBuild(auth,0);
    await expectLink(auth,target,a,null);
    await detail(target,b,auth,404);
    const output=await detail(source,b,auth);
    assert(!output.locations.some(l=>l.repo===target),'Verborgener Zielpfad in den Fundorten.');
  }
  const second=await grant(target,prefix+'/core2');
  for (const auth of [member,ci]) {
    await expectBuild(auth,1);
    await expectLink(auth,target,a,'promotion');
    await expectLink(auth,target,b,'promotion');
  }
  console.log('Teilweise und vollständige Leserechte am Freigabeziel geprüft.');

  await revoke(inputRule);
  for (const auth of [member,ci]) {
    const page=await get(builds+query({name}),auth);
    assert.equal(page.total,0);
    assert.deepEqual(page.items,[]);
    await get(builds+'/'+id,auth,404);
    await detail(libs,dependency,auth,404);
    for (const repo of [source,target]) {
      await expectLink(auth,repo,a,null);
      await expectLink(auth,repo,b,null);
    }
  }
  await grant(libs);
  await expectLink(ci,target,a,'promotion');
  await revoke(second);
  await expectBuild(ci,0);
  await expectLink(ci,target,a,null);
  await detail(target,b,ci,404);
  await expectBuild(admin,1);
  await expectLink(admin,target,a,'promotion');
  console.log('Widerruf der Abhängigkeit und einer Zielfreigabe bei fortbestehendem Build geprüft.');
}
try {
  await setup();
  await visibility();
} finally {
  if (tokenId) await request('DELETE',api+'tokens/'+tokenId,204,admin);
  if (created) await request('DELETE',api+'users/'+run,204,admin);
  await request('POST',api+'auth/logout',204,admin,{});
}
console.log('Depot-Build-Verweise: '+checks+' HTTP-Prüfungen bestanden. Prüfdaten: '+run);
