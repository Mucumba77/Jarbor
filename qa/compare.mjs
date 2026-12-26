// Node 24, nur isolierte lokale Depot-QS-Instanz mit DEPOT_QA_FIXTURE=1.
// Eigenes Datenverzeichnis DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME und DEPOT_PASSWORD.
// Erstellt eine wiederverwendbare UI-Fixture. Keine externe Quelle oder fremde Datei ändern.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { lstat, realpath, rename, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const { DEPOT_QA_FIXTURE, DEPOT_DATA, DEPOT_URL, DEPOT_USERNAME:username, DEPOT_PASSWORD:password } = process.env;
assert(DEPOT_QA_FIXTURE === '1' && DEPOT_DATA && isAbsolute(DEPOT_DATA) && username && password,
  'Vollständig eingerichtete lokale QS-Instanz erforderlich.');
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && process.env.NODE_USE_ENV_PROXY !== '1' &&
  ![...process.execArgv, process.env.NODE_OPTIONS || ''].some(arg => arg.includes('--use-env-proxy')));
const server = new URL(DEPOT_URL);
assert(['http:','https:'].includes(server.protocol) && ['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash && server.pathname === '/');
if (server.hostname === 'localhost') {
  const resolved = await lookup('localhost',{all:true});
  assert(resolved.length && resolved.every(r => ['127.0.0.1','::1'].includes(r.address)));
}
const run = 'qa-cmp-' + randomUUID().slice(0,8), group = 'com.firma.versand.' + run;
const data = resolve(DEPOT_DATA), objects = join(data,'objects'), moduleId = 'versand-core';
const [source,stage,hidden,virtual] = ['releases','staging','hidden','virtual'].map(s => run + '-' + s);
const api = '/api/v1/artifacts/', users = '/api/v1/users', repos = '/api/v1/repositories';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const reader = { username:run, password:randomUUID(), role:'scoped' };
const basic = ({ username,password }) => ({ Authorization:'Basic ' + Buffer.from(username + ':' + password).toString('base64') });
const credentials = basic({ username,password });
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
let checks = 0, admin, scoped, created = false;

async function request(method, url, code, body, auth = admin) {
  const endpoint = new URL(url,server);
  assert.equal(endpoint.origin,server.origin);
  const json = body != null && !Buffer.isBuffer(body);
  const response = await fetch(endpoint,{ method, redirect:'error', signal:AbortSignal.timeout(60000),
    headers:{ ...auth, ...(method !== 'GET' ? { Origin:server.origin } : {}),
      ...(method !== 'GET' ? { 'X-Depot-UI':'1' } : {}),
      ...(json ? { 'Content-Type':'application/json' } : {}) },
    body:json ? JSON.stringify(body) : body });
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,code,method + ' ' + url + ' → HTTP ' + response.status + ', erwartet ' + code);
  checks++;
  assert(![password,reader.password,credentials.Authorization,admin?.Cookie,scoped?.Cookie].some(s => s && buffer.includes(s)),
    'Vertrauliche Daten in einer HTTP-Antwort.');
  if (response.status >= 400) return;
  if (url.startsWith(api + 'compare.json?')) {
    assert.match(response.headers.get('content-disposition') || '',/^attachment\b/i);
    assert.match(response.headers.get('content-type') || '',/^application\/json\b/i);
  }
  if (url.startsWith(api)) {
    assert(!buffer.includes(data) && !buffer.includes(JSON.stringify(data).slice(1,-1)), 'Absoluter Datenpfad im Prüfbericht.');
  }
  if (url === '/api/v1/auth/login') {
    const cookie = response.headers.getSetCookie().find(s => /^DEPOT_SESSION_\d+=/.test(s));
    assert(cookie);
    return { Cookie:cookie.split(';')[0] };
  }
  if (!buffer.length || !url.startsWith('/api/')) return;
  try { return JSON.parse(buffer.toString()); }
  catch { throw new Error('Ungültiges JSON bei ' + method + ' ' + url); }
}
const get = (url,code = 200,auth) => request('GET',url,code,undefined,auth);
const post = (url,body,code = 200,auth) => request('POST',url,code,body,auth);

const route = (name,params) => api + name + '?' + new URLSearchParams(params);
const address = ({repo,path}) => ({repo,path});
const pair = (base,target) => ({...address(base),sha256:base.sha256,
  otherRepo:target.repo,otherPath:target.path,otherSha256:target.sha256});
const variants = (item,params = {},code = 200,auth) => get(route('variants',{...address(item),...params}),code,auth);
const compare = (a,b,code = 200,auth) => get(route('compare',pair(a,b)),code,auth);
const download = (a,b,code = 200,auth) => get(route('compare.json',pair(a,b)),code,auth);
const login = account => post('/api/v1/auth/login',account,204,{});
const write = (repo,path,bytes) => request('PUT','/artifactory/' + repo + '/' + path,201,bytes);
const edit = (repo,properties) => request('PUT',repos + '/' + repo.key,200,{...repo,...properties});
const directory = async path => {
  assert((await lstat(path)).isDirectory() && relative(path,await realpath(path)) === '','Unerwartetes Verzeichnis.');
};
const grant = item => post('/api/v1/permissions',{subjectType:'user',subject:run,level:'read',
  repo:item.repo,prefix:item.path.slice(0,item.path.lastIndexOf('/'))},201);
const absent = async file => assert.rejects(lstat(file),{code:'ENOENT'});
async function setup() {
  const status = await get('/api/v1/auth/status');
  assert(status.local && !status.setup && !status.authenticated);
  admin = await login({username,password});
  assert.equal((await get('/api/v1/overview')).role,'admin');
  const ops = await get('/api/v1/operations');
  assert(ops.ready && isAbsolute(ops.dataPath) && relative(data,await realpath(ops.dataPath)) === '');
  await directory(data);
  await directory(objects);
  const marker = await lstat(join(objects,'.depot-store'));
  assert(marker.isFile() && marker.nlink === 1);
  const backup = await get('/api/v1/backups');
  assert(!backup.busy && !backup.enabled && (await get('/api/v1/storage')).days === 0);
  assert(!['running','cancelling'].includes((await get('/api/v1/storage/integrity')).job?.status));
  await post(users,reader,201);
  created = true;
  scoped = await login({username:reader.username,password:reader.password});
  for (const key of [source,stage]) await post(repos,{key,type:'local',policy:'mixed'},201);
  await post(repos,{key:virtual,type:'virtual',members:[source,stage]},201);
  return post(repos,{key:hidden,type:'local',policy:'mixed'},201);
}
const tag = (name,value) => '<'+name+'>'+value+'</'+name+'>';
const gav = (artifact,version,groupId = 'com.firma') => tag('groupId',groupId)+tag('artifactId',artifact)
  +(version ? tag('version',version) : '');
const dep = (name,version,extra = '') => tag('dependency',gav(name,version)+extra);
const pom = (v,edges,extra = '',artifact = moduleId) => '<project xmlns="http://maven.apache.org/POM/4.0.0">'
  +tag('modelVersion','4.0.0')+gav(artifact,v,group)+extra+tag('dependencies',edges)+'</project>';
const excluded = (...names) => tag('exclusions',names.map(n=>tag('exclusion',gav(n,''))).join(''));
const dataset = [];
async function put(repo,version,value,{artifactId=moduleId,classifier='',extension='jar',stamp=version,groupId=group} = {}) {
  const path = [groupId.replaceAll('.','/'),artifactId,version,artifactId + '-' + stamp
    + (classifier ? '-' + classifier : '') + '.' + extension].join('/');
  assert([source,stage,hidden].includes(repo) && groupId.includes(run));
  const content = Buffer.from(value);
  await write(repo,path,content);
  const item = {repo,path,version,artifactId,groupId,classifier,extension,sha256:hash(content),size:content.length};
  if (artifactId === moduleId && !classifier && extension === 'jar' && groupId === group && repo !== hidden)
    dataset.push(item);
  return item;
}
const descriptor = (repo,version,xml,options = {}) => put(repo,version,xml,{...options,extension:'pom'});
async function properties(item,properties) {
  const {propertyRevision} = await get(route('detail',address(item)));
  await request('PUT',api+'properties',200,{...address(item),revision:propertyRevision,properties});
}
async function fixture() {
  const versions = {};
  for (const v of ['1.0','1.0.0','1.1','1.2','1.3','1.4','1.5','1.6','1.7','1.8','1.11-rc1','1.11'])
    versions[v] = await put(source,v,run + '-' + v);
  const baseBytes = Buffer.alloc(24768,run + '-Basis'), newBytes = Buffer.alloc(31328,run + '-Ziel');
  const base = await put(source,'1.9',baseBytes);
  const other = await put(source,'1.10',newBytes);
  const same = await put(stage,'1.9',baseBytes);
  const target = await put(stage,'1.10',newBytes);
  const first = pom('1.9',dep('adressbuch','2.4')+dep('etikett','3.0')+dep('export-alt','1.8'));
  const second = pom('1.10',dep('etikett','3.0')+dep('adressbuch','2.5',tag('scope','runtime'))+dep('zoll','1.0'));
  const left = await descriptor(source,'1.9',first);
  await descriptor(source,'1.10',second);
  const right = await descriptor(stage,'1.10',second);
  await properties(base,{stage:['geprüft'],team:['Versand'],region:['Nord','Süd'],ticket:['LOG-701']});
  for (const item of [other,target]) await properties(item,{stage:['freigegeben'],team:['Versand'],
    region:['Süd','Nord'],kanal:['Pilot','Intern']});
  const snapshots = [];
  for (const [i,stamp] of ['2.0-20260120.081500-1','2.0-20260120.101500-2'].entries()) {
    const version = '2.0-SNAPSHOT';
    const item = await put(stage,version,run+'-'+stamp,{stamp});
    const xml = await descriptor(stage,version,pom(version,dep('adressbuch',i?'2.7':'2.6')),{stamp});
    snapshots.push({item,xml});
  }
  const sources = await put(source,'1.9','Quellen',{classifier:'sources'});
  const mismatch = await put(source,'1.9','Paket',{artifactId:'versand-api'});
  const wrongGroup = await put(source,'1.9','Andere Gruppe',{groupId:group+'.test'});
  const blocked = await put(hidden,'9.0',run+'-blocked');
  return {versions,base,target,same,other,left,right,snapshots,sources,mismatch,wrongGroup,blocked};
}

function side(view,item,pom,status) {
  const {created,pom:info,...fields} = view;
  assert(stamp(created) && created.endsWith('Z'));
  assert.deepEqual(fields,item);
  assert.equal(info.status,status);
  assert.equal(info.path,pom?.path ?? null);
  assert.equal(info.sha256,pom?.sha256 ?? null);
  assert(Array.isArray(info.notes) && info.notes.every(note => typeof note === 'string'));
  if (status === 'unavailable') assert.deepEqual(info.notes,[]);
}
function row(diff,name,change) {
  const rows = diff.dependencies.filter(d => (d.before || d.after).artifactId === name && d.change === change);
  assert.equal(rows.length,1,name+' '+change);
  return rows[0];
}
function fields(diff,expected) {
  assert.deepEqual([...diff.fields].sort(),expected.sort());
}
async function basics({base,target,other,same,left,right,versions,snapshots}) {
  const result = await compare(base,target);
  side(result.base,base,left,'ok');
  side(result.target,target,right,'ok');
  assert.equal(result.sizeDelta,target.size-base.size);
  assert.equal(result.order,'higher');
  assert.equal(result.sameContent,false);
  const props = result.properties.map(p => ({key:p.key,before:[...p.before].sort(),after:[...p.after].sort()}))
    .sort((a,b) => a.key.localeCompare(b.key));
  assert.deepEqual(props,[{key:'kanal',before:[],after:['Intern','Pilot']},
    {key:'stage',before:['geprüft'],after:['freigegeben']},{key:'ticket',before:['LOG-701'],after:[]}]);
  assert.equal(result.dependencies.length,4);
  const change = row(result,'adressbuch','changed');
  fields(change,['version','scope']);
  assert.deepEqual([change.before.version,change.after.version,change.before.scope,change.after.scope],
    ['2.4','2.5','compile','runtime']);
  assert.equal(row(result,'export-alt','removed').after,null);
  assert.equal(row(result,'zoll','added').before,null);
  fields(row(result,'etikett','unchanged'),[]);
  assert.deepEqual(await download(base,target),result);
  assert.deepEqual(await compare(base,target,200,credentials),result);
  const reverse = await compare(target,base);
  assert.equal(reverse.order,'lower');
  assert.equal(reverse.sizeDelta,-result.sizeDelta);
  assert.equal(row(reverse,'zoll','removed').after,null);
  const identical = await compare(other,target);
  assert.equal(identical.order,'equal');
  assert.equal(identical.sameContent,true);
  assert.equal(identical.sizeDelta,0);
  assert.deepEqual(identical.properties,[]);
  assert(identical.dependencies.every(d=>d.change==='unchanged'));
  const missing = await compare(base,same);
  side(missing.target,same,null,'unavailable');
  assert.equal(missing.sameContent,true);
  assert.equal(missing.dependencies,null);
  const equivalent = await compare(versions['1.0'],versions['1.0.0']);
  assert.equal(equivalent.order,'equal');
  assert.equal(equivalent.sameContent,false);
  assert.equal((await compare(versions['1.11-rc1'],versions['1.11'])).order,'higher');
  const [a,b] = snapshots, snapshotsDiff = await compare(a.item,b.item);
  assert.equal(snapshotsDiff.order,'equal');
  assert.equal(snapshotsDiff.sameContent,false);
  side(snapshotsDiff.base,a.item,a.xml,'ok');
  side(snapshotsDiff.target,b.item,b.xml,'ok');
  const snapRow = row(snapshotsDiff,'adressbuch','changed');
  assert.deepEqual([snapRow.before.version,snapRow.after.version],['2.6','2.7']);
  console.log('Maven-Reihenfolge, gleicher Pfad über zwei Repositories, Zeitstempel, SHA-256, Eigenschaften und JSON geprüft.');
}
async function invalid({base,target,left,sources,mismatch,wrongGroup}) {
  const params = pair(base,target);
  await compare(base,target,401,{});
  await download(base,target,401,{});
  await variants(base,{},401,{});
  for (const field of Object.keys(params)) {
    const copy = {...params};
    delete copy[field];
    await get(route('compare',copy),400);
  }
  for (const key of ['sha256','otherSha256']) {
    await get(route('compare',{...params,[key]:'0'.repeat(64)}),409);
    await get(route('compare.json',{...params,[key]:'0'.repeat(64)}),409);
    for (const value of ['abc',params[key].toUpperCase()]) await get(route('compare',{...params,[key]:value}),400);
  }
  await get(route('compare',params)+'&repo='+source,400);
  await get(route('compare.json',{...params,q:'x'}),400);
  await compare(base,base,400);
  for (const item of [left,sources,mismatch,wrongGroup,{...base,repo:virtual}]) await compare(base,item,400);
  await variants({...base,repo:virtual},{},400);
  for (const bad of [{limit:0},{limit:101},{offset:-1},{limit:'1.2'},{q:'a'.repeat(512)},{otherRepo:stage}])
    await variants(base,bad,400);
  await get(route('variants',address(base))+'&path='+base.path,400);
  assert.equal((await variants(base,{q:'a'.repeat(511)})).total,0);
}
function verifyItems(page,expected) {
  assert.equal(page.total,expected.length);
  assert.equal(page.items.length,expected.length);
  for (const [index,item] of page.items.entries()) {
    const {created,...fields} = item;
    assert(stamp(created) && created.endsWith('Z'));
    if (index) assert(Date.parse(page.items[index-1].created) >= Date.parse(created));
    const known = expected.find(f => f.repo === item.repo && f.path === item.path);
    assert(known,'Unerwartete Variante.');
    assert.deepEqual(fields,{repo:known.repo,path:known.path,version:known.version,sha256:known.sha256});
  }
  assert.equal(new Set(page.items.map(v=>v.repo+'/'+v.path)).size,expected.length);
}
async function lists({base,target,versions,snapshots,blocked},configuration) {
  const visible = dataset.filter(f => f !== base);
  const excluded = await edit(configuration,{excludes:[group]});
  await compare(base,blocked,404);
  await variants(blocked,{},404);
  verifyItems(await variants(base,{limit:100}),visible);
  const off = await edit(excluded,{excludes:[],enabled:false});
  await compare(base,blocked,503);
  await variants(blocked,{},503);
  const all = await variants(base,{limit:100});
  verifyItems(all,visible);
  assert.deepEqual(await variants(base),{total:visible.length,items:all.items.slice(0,10)});
  for (const offset of [1,10,visible.length]) {
    assert.deepEqual(await variants(base,{limit:7,offset}),{total:visible.length,items:all.items.slice(offset,offset+7)});
  }
  verifyItems(await variants(base,{q:'StAgInG'}),visible.filter(f=>f.repo===stage));
  verifyItems(await variants(base,{q:'1.11-RC'}),[versions['1.11-rc1']]);
  verifyItems(await variants(base,{q:'CORE-2.0-20260120.081500'}),[snapshots[0].item]);
  verifyItems(await variants(base,{q:'%'}),[]);
  assert.equal((await get(route('versions',{...address(base),limit:100}))).total,visible.filter(f=>f.repo===source).length);
  await edit(off,{includes:[group+'.unrelated'],enabled:true});
  verifyItems(await variants(base,{limit:100}),visible);
  await compare(base,blocked,404);
  await variants(base,{},404,scoped);
  await compare(base,target,404,scoped);
  await grant(base);
  await grant(versions['1.1']);
  verifyItems(await variants(base,{},200,scoped),[versions['1.1']]);
  await compare(base,target,404,scoped);
  await compare(target,base,404,scoped);
  await download(base,target,404,scoped);
  await compare(base,{...target,sha256:'0'.repeat(64)},404,scoped);
  await grant(snapshots[0].item);
  const rule = await grant(target);
  const allowed = [versions['1.1'],target,...snapshots.map(s=>s.item)];
  const page = await variants(base,{},200,scoped);
  verifyItems(page,allowed);
  assert.deepEqual(await variants(base,{offset:1,limit:2},200,scoped),{total:4,items:page.items.slice(1,3)});
  assert.deepEqual(await download(base,target,200,scoped),await compare(base,target));
  await request('DELETE','/api/v1/permissions/'+rule.id,204);
  await compare(base,target,404,scoped);
  verifyItems(await variants(base,{q:'1.10'},200,scoped),[]);
  console.log('Filter, Berechtigungen vor der Seitenauswahl, Präfixgrenzen und Widerruf geprüft.');
}

async function duplicateEdges() {
  const name = 'kanten', managed = tag('dependencyManagement',tag('dependencies',dep('kern','3.0')));
  const a = dep('doppelt','1')+dep('doppelt','2')+dep('doppelt','3')+dep('doppelt','2')
    + dep('kern','',excluded('alt'))+dep('ordnung','1',excluded('a','b'))
    + dep('archiv','1',tag('type','zip'))+dep('test','1',tag('classifier','qa'));
  const b = dep('doppelt','4')+dep('doppelt','2')+dep('doppelt','5')
    + dep('kern','3.0',tag('optional','true')+excluded('neu'))+dep('ordnung','1',excluded('b','a'))
    + dep('archiv','1')+dep('test','1',tag('classifier','tests'));
  const before = await descriptor(source,'1',pom('1',a,managed,name),{artifactId:name});
  const after = await descriptor(source,'2',pom('2',b,'',name),{artifactId:name});
  const diff = await compare(before,after);
  side(diff.base,before,before,'ok');
  side(diff.target,after,after,'ok');
  assert.equal(diff.dependencies.length,10);
  const versions = diff.dependencies.filter(d => (d.before || d.after).artifactId === 'doppelt')
    .map(d => [d.change,d.before?.version,d.after?.version].join('/')).sort();
  assert.deepEqual(versions,['changed/1/4','changed/3/5','removed/2/','unchanged/2/2']);
  const core = row(diff,'kern','changed');
  fields(core,['managed','optional','exclusions']);
  assert.deepEqual([core.before.managed,core.after.managed,core.after.optional],[true,false,true]);
  assert.deepEqual(core.before.exclusions,['com.firma:alt']);
  assert.deepEqual(core.after.exclusions,['com.firma:neu']);
  fields(row(diff,'ordnung','unchanged'),[]);
  for (const artifact of ['archiv','test']) {
    fields(row(diff,artifact,'removed'),[]);
    fields(row(diff,artifact,'added'),[]);
  }
  assert.deepEqual(await download(before,after),diff);
  console.log('Doppelte Kanten, Typ, Classifier, lokale Verwaltung, Optionalität und Ausschlüsse geprüft.');
}

async function brokenPoms() {
  const artifactId = 'deskriptor', putJar = v => put(source,v,run+'-'+v,{artifactId});
  const putPom = (v,xml) => descriptor(source,v,xml,{artifactId});
  const xml = (version,content='') => pom(version,content,'',artifactId);
  const left = await putJar('1'), right = await putJar('2');
  const bytes = Buffer.from(xml('1',dep('a','1')));
  const sha256 = hash(bytes), file = join(objects,sha256.slice(0,2),sha256);
  try { await directory(dirname(file)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await absent(file);
  const a = await putPom('1',bytes), b = await putPom('2',xml('2'));
  assert.equal(a.sha256,sha256);
  const normal = await compare(left,right);
  assert.equal(row(normal,'a','removed').after,null);
  const graph = route('dependencies',address(left));
  await directory(dirname(file));
  const stat = await lstat(file,{bigint:true});
  assert(stat.isFile() && stat.nlink === 1n && relative(file,await realpath(file)) === '');
  assert.equal(hash(await readFile(file)),sha256);
  const saved = file + '.' + run;
  await absent(saved);
  await rename(file,saved);
  try {
    const unreadable = await compare(left,right);
    side(unreadable.base,left,a,'unreadable');
    side(unreadable.target,right,b,'ok');
    assert.equal(unreadable.dependencies,null);
    await get(graph,503);
    await absent(file);
  } finally {
    await directory(objects);
    await directory(dirname(file));
    const backup = await lstat(saved,{bigint:true});
    assert(backup.isFile() && backup.ino === stat.ino && backup.nlink === 1n);
    assert.equal(hash(await readFile(saved)),sha256);
    await absent(file);
    await rename(saved,file);
  }
  assert.deepEqual(await compare(left,right),normal);
  const restored = await get(graph,200);
  assert.deepEqual([restored.repo,restored.path,restored.sha256],[a.repo,a.path,a.sha256]);
  assert.deepEqual(restored.dependencies.map(edge => [edge.groupId,edge.artifactId,edge.version]),[['com.firma','a','1']]);
  for (const [v,text,status] of [
    ['3','<project><broken>','invalid'],
    ['4',xml('4').padEnd(2*1024*1024+1),'tooLarge'],
    ['5',xml('5',dep('d','1').repeat(251)),'tooLarge'],
    ['6',xml('6',dep('d','1').repeat(250)),'ok']
  ]) {
    const jar = await putJar(v), pom = await putPom(v,text);
    const diff = await compare(left,jar);
    side(diff.target,jar,pom,status);
    if (status === 'ok') assert.equal(diff.dependencies.length,251);
    else assert.equal(diff.dependencies,null);
  }
  const outdated = await putJar('7-SNAPSHOT');
  await putPom('7-SNAPSHOT',xml('7-SNAPSHOT'));
  const fresh = await put(source,'7-SNAPSHOT',run+'-ersetzt',{artifactId});
  await compare(left,outdated,409);
  await download(outdated,left,409);
  side((await compare(left,fresh)).base,left,a,'ok');
  console.log('Nicht lesbare, ungültige und zu große POMs, 250/251 Kanten und echter Snapshot-Wechsel geprüft.');
}
try {
  const configuration = await setup();
  const files = await fixture();
  await basics(files);
  await invalid(files);
  await lists(files,configuration);
  await duplicateEdges();
  await brokenPoms();
  console.log('DEPOT_COMPARE_ID=' + run);
  console.log('Basis: ' + files.base.repo + '/' + files.base.path);
  console.log('Ziel: ' + files.target.repo + '/' + files.target.path);
} finally {
  try {
    if (scoped) await post('/api/v1/auth/logout',{},204,scoped);
  } finally {
    try {
      if (created) await request('DELETE',users + '/' + reader.username,204);
    } finally { if (admin) await post('/api/v1/auth/logout',{},204); }
  }
}
console.log('Depot-Vergleich: ' + checks + ' HTTP-Prüfungen bestanden.');
