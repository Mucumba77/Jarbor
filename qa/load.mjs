// Node 24, nur lokal und seriell auf einer eingerichteten Wegwerfinstanz.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_USERNAME, DEPOT_PASSWORD.
// Optional DEPOT_LOAD_SECONDS=60 (10..300), DEPOT_LOAD_WORKERS=16 (2..32).
// HTTPS mit vertrauenswürdigem Serverzertifikat, ggf. NODE_EXTRA_CA_CERTS.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const { DEPOT_QA_FIXTURE, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && username && password,'Isolierte lokale Testinstanz und Zugangsdaten erforderlich.');
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0','Die TLS-Prüfung muss aktiv bleiben.');
assert(process.env.NODE_USE_ENV_PROXY !== '1' && ![...process.execArgv,process.env.NODE_OPTIONS || '']
  .some(v => v.includes('--use-env-proxy')),'Keinen Proxy für den lokalen Lasttest verwenden.');
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/',
  'DEPOT_URL muss eine lokale Basis-URL sein.');
if (server.hostname === 'localhost') {
  const resolved = await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r => ['127.0.0.1','::1'].includes(r.address)),'localhost ist kein Loopback-Ziel.');
}
function setting(name,fallback,min,max) {
  const n = Number(process.env[name] ?? fallback);
  assert(Number.isInteger(n) && n >= min && n <= max,name + ' außerhalb ' + min + '..' + max);
  return n;
}
const seconds = setting('DEPOT_LOAD_SECONDS',60,10,300), workers = setting('DEPOT_LOAD_WORKERS',16,2,32);
const maxRate = 1000, minimumFree = 512 * 1024 * 1024;
const key = 'qa-load-' + randomUUID().slice(0,12), group = key + '-group';
const prefix = 'com/firma/qa/' + key;
const user = {username:key,password:randomUUID(),role:'scoped'};
const api = '/api/v1/', monitor = api + 'monitoring', repositories = api + 'repositories';
const artifact = (repo,path) => '/artifactory/' + repo + '/' + path;
const sha = data => createHash('sha256').update(data).digest('hex');
const blob = bytes => ({bytes,hash:sha(bytes)});
const medium = blob(randomBytes(65536)), large = blob(randomBytes(524288));
const tiny = blob(Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>' + prefix.replaceAll('/','.')
  + '</groupId><artifactId>probe</artifactId><version>1.0</version></project>'));
const variants = [blob(randomBytes(8192)),blob(randomBytes(12288))];
const pathFor = (module,version,extension='jar') => prefix + '/' + module + '/' + version + '/' + module + '-' + version + '.' + extension;
const pom = pathFor('probe','1.0','pom'), jar = pathFor('probe','1.0'), big = pathFor('large','1.0');
// Auch die später ersetzten Snapshot-Bytes bleiben bis zur gezielten Bereinigung referenziert.
const releases = new Map([[pom,tiny],[jar,medium],[big,large],
  ...variants.map((v,i)=>[pathFor('seed-'+i,'1.0'),v])]);
const snapshots = Array.from({length:workers},(_,i)=>pathFor('moving-'+i,'2.0-SNAPSHOT'));
const latest = snapshots.map(()=>0);
const owned = new Set([...releases.keys(),...snapshots]);
const sensitive = [password,user.password];
let admin,ci,issued,account=false,local,virtual;

async function request(method,path,status,auth={},data,headers={}) {
  const url = new URL(path,server);
  assert.equal(url.origin,server.origin);
  const json = data != null && !Buffer.isBuffer(data);
  const response = await fetch(url,{method,signal:AbortSignal.timeout(15000),redirect:'error',
    headers:{...auth,...headers,...(!auth.Authorization && method!=='GET' && method!=='HEAD'
      ? {Origin:server.origin,'X-Depot-UI':'1'} : {}),
      ...(json ? {'Content-Type':'application/json'} : {})},body:json ? JSON.stringify(data) : data});
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,status,method + ' ' + path + ' → HTTP ' + response.status);
  return {bytes,headers:response.headers};
}
function parse(bytes) {
  assert(!sensitive.some(s=>bytes.includes(s)),'Geheimnis in einer API-Antwort.');
  try { return JSON.parse(bytes.toString()); }
  catch { throw new Error('Ungültige JSON-Antwort.'); }
}
async function json(method,path,status=200,body,auth=admin) {
  const {bytes}=await request(method,path,status,auth,body);
  return bytes.length ? parse(bytes) : null;
}
const post = (path,body,status=201)=>json('POST',path,status,body);
const del = path=>json('DELETE',path,204);
async function health() {
  const state=await json('GET',api+'health/ready',200,undefined,{});
  assert.equal(state.status,'up','Dienst nicht bereit.');
}
async function resources() {
  await health();
  const state=await json('GET',monitor);
  assert(state.ready && state.storeReady && Number.isFinite(state.databaseMs),'Dienst, Speicher oder DB nicht bereit.');
  assert(state.freeBytes >= minimumFree,'Weniger als 512 MiB verfügbar. Lasttest gestoppt.');
  return state;
}
async function setup() {
  const status=await json('GET',api+'auth/status');
  assert(status.local && !status.setup && !status.authenticated);
  const session=(await request('POST',api+'auth/login',204,{}, {username,password})).headers
    .getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s));
  assert(session,'Sitzungscookie fehlt.');
  admin={Cookie:session.split(';')[0]};
  sensitive.push(admin.Cookie.split('=')[1]);
  assert.equal((await json('GET',api+'overview')).role,'admin');
  assert(!(await json('GET',api+'backups')).busy,'Sicherungsauftrag läuft.');
  await resources();
  local=await post(repositories,{key,type:'local',policy:'mixed'});
  virtual=await post(repositories,{key:group,type:'virtual',members:[key]});
  assert(local.key===key && virtual.key===group && virtual.members.length===1 && virtual.members[0]===key);
  await post(api+'users',user);
  account=true;
  for (const [repo,level] of [[key,'overwrite'],[group,'read']]) {
    await post(api+'permissions',{subjectType:'user',subject:key,repo,prefix,level});
  }
  issued=await post(api+'tokens',{name:key,role:'deploy',owner:key,days:1,repo:key,prefix});
  assert(issued.id && issued.token);
  sensitive.push(issued.token);
  ci={Authorization:'Bearer '+issued.token};
  for (const [path,file] of releases) await upload(path,file);
  for (const path of snapshots) await upload(path,variants[0]);
}

// Pro Snapshot genau ein Schreiber. Andere Leser dürfen einen der beiden vollständigen Stände sehen.
async function upload(path,file) {
  const {bytes}=await request('PUT',artifact(key,path),201,ci,file.bytes,{'X-Checksum-Sha256':file.hash});
  const result=parse(bytes);
  assert(result.repo===key && result.path==='/'+path && result.checksums.sha256===file.hash &&
    Number(result.size)===file.bytes.length,'Upload nicht korrekt bestätigt.');
}
async function download(repo,path,allowed) {
  const {bytes,headers}=await request('GET',artifact(repo,path),200,ci);
  const hash=sha(bytes);
  assert(allowed.some(file=>file.hash===hash && file.bytes.length===bytes.length),'Abweichende Dateidaten.');
  assert(headers.get('x-depot-source')===key && headers.get('x-checksum-sha256')===hash &&
    headers.get('etag')==='"'+hash+'"' && Number(headers.get('content-length'))===bytes.length,
    'Ungültige Quell-, Größen- oder Prüfsummenangabe.');
  return bytes.length;
}
async function verifyState() {
  for (const [path,file] of releases) await download(group,path,[file]);
  for (let i=0;i<workers;i++) await download(key,snapshots[i],[variants[latest[i]]]);
  const result=await json('GET',api+'artifacts?repo='+key+'&limit=200',200,undefined,ci);
  assert.equal(result.total,owned.size);
  assert.equal(result.items.length,owned.size);
  for (const item of result.items) {
    const expected=releases.get(item.path) ?? variants[latest[snapshots.indexOf(item.path)]];
    assert(expected && item.repo===key && item.sha256===expected.hash && item.size===expected.bytes.length,
      'Katalog nach Lastphase fehlerhaft.');
  }
}

const counters = () => ({requests:0,downloads:0,uploads:0,sentBytes:0,receivedBytes:0,errors4xx:0,errors5xx:0});
const recorded = new Map([[key,counters()],[group,counters()]]);
const timings = new Map(), elapsed = [];
let inFlight=0, peak=0, completed=0, attempted=0;
const kinds=['PUT','GET-Snapshot','GET-Snapshot','GET-304','GET-SHA256','HEAD','HEAD','Detail',
  'GET-POM','GET-POM','GET-512KiB',...Array(9).fill('GET-64KiB')];
async function operation(worker,step) {
  const kind=kinds[(worker+step)%kinds.length];
  const repo=(worker+Math.floor(step/kinds.length))%2 ? group : key;
  const counts=recorded.get(kind==='PUT'?key:repo);
  if (kind==='PUT') {
    const next=1-latest[worker];
    await upload(snapshots[worker],variants[next]);
    latest[worker]=next;
    counts.uploads++;
    counts.receivedBytes+=variants[next].bytes.length;
  } else if (kind==='Detail') {
    const result=await json('GET',api+'artifacts/detail?'+new URLSearchParams({repo:key,path:jar}),200,undefined,ci);
    assert(result.item.path===jar && result.item.sha256===medium.hash && result.item.size===medium.bytes.length);
    return kind;
  } else if (kind==='GET-304') {
    const hit=await request('GET',artifact(repo,jar),304,ci,undefined,{'If-None-Match':'"'+medium.hash+'"'});
    assert.equal(hit.bytes.length,0);
  } else if (kind==='GET-SHA256') {
    const hit=await request('GET',artifact(repo,jar)+'.sha256',200,ci);
    assert.equal(hit.bytes.toString().trim(),medium.hash);
  } else if (kind==='HEAD') {
    const hit=await request('HEAD',artifact(repo,jar),200,ci);
    assert.equal(hit.bytes.length,0);
    assert.equal(Number(hit.headers.get('content-length')),medium.bytes.length);
    assert.equal(hit.headers.get('x-checksum-sha256'),medium.hash);
  } else {
    const path=kind==='GET-Snapshot' ? snapshots[(worker+1)%workers] :
      kind==='GET-POM' ? pom : kind==='GET-512KiB' ? big : jar;
    const received=await download(repo,path,releases.has(path)?[releases.get(path)]:variants);
    counts.downloads++;
    counts.sentBytes+=received;
  }
  counts.requests++;
  return kind;
}

const row=(state,repo)=>state.repositories.find(r=>r.key===repo);
async function reconcile(first) {
  // HTTP-Antwort und abschließender Serverfilter können wenige Millisekunden auseinanderliegen.
  let final;
  for (let i=0;i<15;i++) {
    final=await resources();
    assert.equal(final.started,first.started,'Serverneustart während der Messung.');
    if ([...recorded].every(([repo,r])=>row(final,repo).requests-row(first,repo).requests>=r.requests)) break;
    await sleep(100);
  }
  for (const [repo,expected] of recorded) {
    for (const [field,count] of Object.entries(expected)) {
      assert.equal(row(final,repo)[field]-row(first,repo)[field],count,'Serverzähler '+repo+' / '+field);
    }
  }
  assert.equal(final.requests-first.requests,completed,'Weitere HTTP-Zugriffe während der isolierten Messung.');
  assert.equal(final.errors5xx,first.errors5xx,'Unerwarteter Serverfehler.');
  assert.equal(final.errors4xx,first.errors4xx,'Unerwarteter Clientfehler.');
  return final;
}

const round=n=>Number(n.toFixed(2));
function distribution(values) {
  const sorted=[...values].sort((a,b)=>a-b);
  const p=f=>round(sorted[Math.ceil(sorted.length*f)-1]);
  return {n:sorted.length,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
}
async function measure() {
  // Getrennte Aufwärmrunde, keine Wiederholungen fehlgeschlagener Lastanfragen.
  const warm=await Promise.allSettled(Array.from({length:workers},(_,i)=>download(i%2?key:group,jar,[medium])));
  assert(warm.every(r=>r.status==='fulfilled'),'Aufwärmrunde fehlgeschlagen.');
  await sleep(250);
  const first=await resources(), samples=[first];
  const startedAtMs=Date.now(), start=performance.now(), end=start+seconds*1000;
  let failure,delayed=0,window=0,starts=0;
  async function run(worker) {
    for (let step=0;!failure && performance.now()<end;step++) {
      // Maximal 100 Starts pro 100-ms-Intervall. Wartedauer ist keine Antwortzeit.
      while (!failure && performance.now()<end) {
        const bucket=Math.floor((performance.now()-start)/100);
        if (bucket!==window) { window=bucket; starts=0; }
        if (starts<maxRate/10) break;
        delayed++;
        await sleep(Math.max(1,start+(bucket+1)*100-performance.now()));
      }
      if (failure || performance.now()>=end) return;
      starts++;
      attempted++;
      peak=Math.max(peak,++inFlight);
      const requestStart=performance.now();
      try {
        const kind=await operation(worker,step);
        const duration=performance.now()-requestStart;
        if (!timings.has(kind)) timings.set(kind,[]);
        timings.get(kind).push(duration);
        elapsed.push(duration);
        completed++;
      } catch (e) { failure??=e; }
      finally { inFlight--; }
    }
  }
  async function observe() {
    for (let next=start+5000;next<end && !failure;next+=5000) {
      await sleep(Math.max(1,next-performance.now()));
      if (failure || performance.now()>=end) break;
      try {
        const state=await resources();
        assert.equal(state.started,first.started,'Serverneustart während der Lastphase.');
        samples.push(state);
      } catch (e) { failure??=e; }
    }
  }
  const observer=observe();
  await Promise.all(Array.from({length:workers},(_,i)=>run(i)));
  const wall=(performance.now()-start)/1000, endedAtMs=Date.now();
  await observer;
  if (failure) {
    console.error('Abbruch nach '+completed+' erfolgreichen von '+attempted+' begonnenen Anfragen.');
    throw failure;
  }
  assert.equal(attempted,completed);
  assert.equal(peak,workers);
  assert(kinds.every(k=>timings.has(k)),'Nicht alle Operationen wurden im Messzeitraum ausgeführt.');
  const final=await reconcile(first);
  samples.push(final);
  await verifyState();
  const recovered=await resources();
  assert.equal(recovered.started,first.started);
  const io=[...recorded.values()].reduce((acc,r)=>acc+r.sentBytes+r.receivedBytes,0);
  const mib=n=>round(n/1048576);
  console.log(JSON.stringify({version:first.version,transport:server.protocol.slice(0,-1),startedAtMs,endedAtMs,seconds:round(wall),
    workers,peak,capPerSecond:maxRate,limited:delayed>0,requests:completed,errors:attempted-completed,
    requestsPerSecond:round(completed/wall),payloadMiB:mib(io),payloadMiBPerSecond:mib(io/wall),
    latencyMs:distribution(elapsed),byOperationMs:Object.fromEntries([...timings].map(([k,v])=>[k,distribution(v)])),
    local:recorded.get(key),virtual:recorded.get(group),samples:samples.length,
    heapMiB:{before:mib(first.heapBytes),maxSample:mib(Math.max(...samples.map(s=>s.heapBytes))),after:mib(recovered.heapBytes)},
    maxDbMs:round(Math.max(...samples.map(s=>s.databaseMs))),readyAfter:recovered.ready}));
}

async function cleanup() {
  if (issued) await del(api+'tokens/'+issued.id);
  if (account) await del(api+'users/'+key);
  if (virtual) await del(repositories+'/'+group+'?revision='+virtual.revision);
  if (!local) return;
  const files=await json('GET',api+'artifacts?repo='+key+'&limit=200');
  assert(files.total===files.items.length && files.items.every(f=>f.repo===key && owned.has(f.path)),
    'Unerwartete Daten im Test-Repository. Bereinigung abgebrochen.');
  for (const item of files.items) {
    const spec={action:'delete',repo:key,path:item.path,scope:'file'};
    const {revision}=await post(api+'artifacts/preview',spec,200);
    await post(api+'artifacts/apply',{...spec,revision},200);
  }
  const selection={mode:'trash',repo:key,days:0};
  const plan=await post(api+'storage/preview',selection,200);
  assert(plan.count===files.total && plan.items.length===plan.count &&
    plan.items.every(i=>i.repo===key && owned.has(i.path)),'Abweichender Papierkorb, Abbruch.');
  if (plan.count) {
    const result=await post(api+'storage/apply',{...selection,revision:plan.revision,confirm:'LÖSCHEN'},200);
    assert.equal(result.failed,0);
  }
  await del(repositories+'/'+key+'?revision='+local.revision);
}
try {
  await setup();
  await verifyState();
  await measure();
} finally {
  if (admin) {
    try { await cleanup(); }
    finally { await request('POST',api+'auth/logout',204,admin,{}); }
  }
}
console.log('Lastprüfung bestanden. Testzugang, Test-Repositories und zugehöriger Papierkorb entfernt.');
