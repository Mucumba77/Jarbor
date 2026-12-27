// Node 24, JDK 21, Maven 3.9.9 and locally cached Maven Dependency Plugin 3.8.1.
// DEPOT_QA_FIXTURE=1, MAVEN_HOME, JAVA_HOME, optional DEPOT_QA_M2 (local tool cache).
// --offline-reference only runs Maven. The full suite also needs DEPOT_URL/DATA/USERNAME/PASSWORD.
// Leaves repository data on the isolated test instance for browser QA. Removes its scoped reader.
import {createHash,randomUUID} from 'node:crypto'
import {lookup} from 'node:dns/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join,dirname,basename,isAbsolute,relative} from 'node:path'
import {tmpdir,homedir} from 'node:os'
import {lstat,readdir,realpath,mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
const env=process.env

// Use Maven's launcher directly so shell expansion cannot alter profile names or paths.
// Only cached plugin dependencies can come from the fallback repository. The test GAVs
// are unique to this run and live in a separate, temporary local repository.
async function maven(folder,args=[]){
  const home=await realpath(env.MAVEN_HOME||env.M2_HOME)
  const boot=(await readdir(join(home,'boot'))).find(file=>/^plexus-classworlds-[0-9.]+\.jar$/.test(file))
  assert(boot)
  const jvm=join(env.JAVA_HOME,'bin',process.platform==='win32'?'java.exe':'java')
  const settings=join(folder,'settings.xml')
  const cached=await realpath(env.DEPOT_QA_M2||join(homedir(),'.m2','repository'))
  const local=join(folder,'m2')
  const clean=Object.fromEntries(Object.entries(env).filter(([key])=>
    /^(Path|Temp|Tmp|SystemRoot|WINDIR|LANG|HOME|USERPROFILE|JAVA_HOME)$/i.test(key)))
  const cli=['-Dmaven.home='+home,'-Dclassworlds.conf='+join(home,'bin','m2.conf'),
    '-Dmaven.multiModuleProjectDirectory='+folder,'-cp',join(home,'boot',boot),
    'org.codehaus.plexus.classworlds.launcher.Launcher','-B','-o','-ntp','-s',settings,'-gs',settings,
    '-Dmaven.repo.local='+local,'-Dmaven.repo.local.tail='+cached,
    '-DoutputType=json','-DoutputFile=target/tree.json',...args,
    'org.apache.maven.plugins:maven-dependency-plugin:3.8.1:tree']
  try{
    await promisify(execFile)(jvm,cli,{cwd:folder,env:clean,windowsHide:true,timeout:60000,maxBuffer:2**21})
  }catch(e){
    throw new Error('Lokaler Maven-Vergleich fehlgeschlagen: '+(e.stdout||'').split('\n')
      .filter(s=>s.includes('[ERROR]')).slice(0,6).join('\n').replaceAll(folder,'<tmp>').replaceAll(homedir(),'<home>'))
  }
}

assert.equal(env.DEPOT_QA_FIXTURE,'1')
assert(env.JAVA_HOME&&(env.MAVEN_HOME||env.M2_HOME))
assert(process.argv.length===2||process.argv.length===3&&process.argv[2]==='--offline-reference')
const id='qa-res-'+randomUUID().slice(0,8),group='com.firma.'+id,root=group.replaceAll('.','/')
const repo=id+'-local',alt=id+'-other',hidden=id+'-private',virtual=id+'-group'
const digest=content=>createHash('sha256').update(content).digest('hex')
const tag=(name,value)=>'<'+name+'>'+value+'</'+name+'>'
const ga=name=>tag('groupId',group)+tag('artifactId',name)
const gav=(name,version)=>ga(name)+(version?tag('version',version):'')
const dep=(name,version='1.0',options='')=>tag('dependency',gav(name,version)+options)
const deps=(...entries)=>tag('dependencies',entries.join(''))
const management=(...entries)=>tag('dependencyManagement',deps(...entries))
const parent=name=>tag('parent',gav(name,'1.0')+'<relativePath/>')
const scope=name=>tag('scope',name)
const profile=(name,activation,body)=>tag('profile',tag('id',name)+activation+body)
const properties=(name,value)=>tag('properties',tag(name,value))
const pomType=tag('packaging','pom')
const imported=name=>dep(name,'1.0',tag('type','pom')+scope('import'))
const optional=tag('optional','true')
const exclude=name=>tag('exclusions',tag('exclusion',ga(name)))
const testJar=tag('type','test-jar')
function project(name,version,body='',base=''){
  return '<project xmlns="http://maven.apache.org/POM/4.0.0">'+tag('modelVersion','4.0.0')+
    (base?parent(base)+tag('artifactId',name):gav(name,version))+body+'</project>'
}
const pathOf=(name,version='1.0',ending='.pom',stamp=version)=>[root,name,version,name+'-'+stamp+ending].join('/')
const ref=(path,content,key=repo)=>({repo:key,path,sha256:digest(content)})
const data=new Map(),apps=[]
const emptyJar=Buffer.concat([Buffer.from('PK\u0005\u0006'),Buffer.alloc(18)])
function model(name,body='',version='1.0',base=''){
  const path=pathOf(name,version)
  assert(!data.has(path))
  data.set(path,project(name,version,body,base))
}
function app(name,body,base=''){
  model(name,body,'1.0',base)
  apps.push(name)
}
const pom=(name,v='1.0')=>ref(pathOf(name,v),data.get(pathOf(name,v)))
const jar=(version='1.0',suffix='.jar')=>ref(pathOf('kern',version,suffix),emptyJar)
for(const v of ['1.0','2.0','3.0']){
  model('kern','',v)
  data.set(pathOf('kern',v,'.jar'),emptyJar)
}
data.set(pathOf('kern','1.0','-tests.jar'),emptyJar)
model('links',deps(dep('kern')))
model('rechts',deps(dep('kern','2.0')))
model('innen',deps(dep('links')))
model('option',deps(dep('kern','1.0',optional)))
model('laufzeit',deps(dep('kern','1.0',scope('runtime'))))
model('basis',pomType+properties('kern.version','2.0')+management(dep('kern','${kern.version}')))
model('stueckliste',pomType+properties('kern.version','3.0')+management(dep('kern','${kern.version}')))
app('gleichstand',deps(dep('links'),dep('rechts')))
app('tausch',deps(dep('rechts'),dep('links')))
app('naehe',deps(dep('innen'),dep('rechts')))
app('vorgabe',management(imported('stueckliste'))+deps(dep('links')))
app('lokal',management(imported('stueckliste'),dep('kern','2.0'))+deps(dep('kern','')))
app('erbfall',deps(dep('kern','')),'basis')
app('profil',tag('profiles',
  profile('grundlage',tag('activation',tag('activeByDefault','true')),deps(dep('links')))+
  profile('betrieb','',deps(dep('rechts')))))
app('schalter',tag('profiles',profile('testbetrieb',tag('activation',tag('property',
  tag('name','region')+tag('value','ost'))),deps(dep('kern','3.0')))))
app('steuerung',properties('ziel.version','1.0')+deps(dep('kern','${ziel.version}')))
app('alternativ',deps(dep('links','1.0',exclude('kern')),dep('rechts')))
app('ausschluss',deps(dep('links','1.0',exclude('kern'))))
app('optional',deps(dep('option')))
app('testfall',deps(dep('links','1.0',scope('test'))))
app('bereitgestellt',deps(dep('links','1.0',scope('provided'))))
app('lauf',deps(dep('laufzeit')))
app('testarchiv',deps(dep('kern','1.0',testJar)))
app('bereich',deps(dep('kern','[1.0,3.0)')))

const matches=[
  ['gleichstand','1.0','compile',['links']],['tausch','2.0','compile',['rechts']],
  ['naehe','2.0','compile',['rechts']],['vorgabe','3.0','compile',['links']],
  ['lokal','2.0'],['erbfall','2.0'],['profil','1.0','compile',['links']],
  ['schalter',null],['steuerung','1.0'],['alternativ','2.0','compile',['rechts']],
  ['ausschluss',null],['optional',null],['testfall','1.0','test',['links']],
  ['bereitgestellt','1.0','provided',['links']],['lauf','1.0','runtime',['laufzeit']],
  ['testarchiv','1.0','compile',[],'tests'],['bereich','2.0']
]
const switched=[
  ['profil','2.0','compile',['rechts']],['schalter','3.0'],['steuerung','2.0']
]

async function reference(){
  const temp=await realpath(tmpdir())
  const folder=await mkdtemp(join(temp,'depot-offline-'))
  const save=async(path,content)=>{
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,content)
  }
  try{
    await save(join(folder,'settings.xml'),'<settings><offline>true</offline></settings>')
    const projectPom=project('vergleich','1.0',pomType+tag('modules',apps.map(name=>tag('module',name)).join('')))
    await save(join(folder,'pom.xml'),projectPom)
    for(const name of apps)await save(join(folder,name,'pom.xml'),data.get(pathOf(name)))
    for(const [path,content] of data)await save(join(folder,'m2',path),content)
    const versions=tag('versions',['1.0','2.0','3.0'].map(v=>tag('version',v)).join(''))
    await save(join(folder,'m2',root,'kern','maven-metadata-local.xml'),tag('metadata',ga('kern')+
      tag('versioning',tag('release','3.0')+versions+tag('lastUpdated','20260101000000'))))
    const result=new Map()
    async function compare(cases,profile,args){
      // Never accept a tree left over from a previous run.
      for(const [name] of cases){
        await save(join(folder,name,'target','tree.json'),'')
      }
      await maven(folder,args)
      for(const [name,version,scope='compile',route=[],classifier=''] of cases){
        const tree=JSON.parse(await readFile(join(folder,name,'target','tree.json'),'utf8'))
        assert.equal(tree.artifactId,name)
        const paths=[],dependencies=[]
        function visit(node,via){
          assert.equal(node.groupId,group)
          if(via.length)dependencies.push({groupId:node.groupId,artifactId:node.artifactId,version:node.version,
            scope:node.scope,extension:node.type==='test-jar'?'jar':node.type,classifier:node.classifier})
          if(node.artifactId==='kern')paths.push({version:node.version,scope:node.scope,route:via.slice(1),classifier:node.classifier})
          for(const child of node.children||[])visit(child,[...via,node.artifactId])
        }
        visit(tree,[])
        assert.deepEqual(paths,version?[{version,scope,route,classifier}]:[],name+' · Maven-Referenz')
        result.set(name+profile,{selected:paths[0]??null,dependencies})
      }
    }
    await compare(matches,'',[])
    await compare(switched,'-aktiv',['-Pbetrieb','-Dregion=ost','-Dziel.version=2.0'])
    await compare([['profil',null]],'-aus',['-P!grundlage'])
    console.log(result.size+' Offline-Vergleiche mit Maven dependency:tree vorbereitet.')
    return result
  }finally{
    if(dirname(folder)===temp&&basename(folder).startsWith('depot-offline-')&&await realpath(folder)===folder)
      await rm(folder,{recursive:true,maxRetries:4,retryDelay:300})
  }
}
const evidence=await reference()
if(process.argv[2]==='--offline-reference')process.exit(0)

assert(env.DEPOT_QA_FIXTURE==='1'&&env.DEPOT_USERNAME&&env.DEPOT_PASSWORD&&env.DEPOT_DATA&&isAbsolute(env.DEPOT_DATA))
assert(env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'&&env.NODE_USE_ENV_PROXY!=='1'&&
  ![...process.execArgv,env.NODE_OPTIONS||''].some(arg=>arg.includes('--use-env-proxy')))
const server=new URL(env.DEPOT_URL)
assert(['http:','https:'].includes(server.protocol)&&['127.0.0.1','[::1]','localhost'].includes(server.hostname)
  &&!server.username&&!server.password&&!server.search&&!server.hash&&server.pathname==='/')
if(server.hostname==='localhost'){
  const resolved=await lookup('localhost',{all:true})
  assert(resolved.length&&resolved.every(r=>['127.0.0.1','::1'].includes(r.address)))
}
const auth={username:env.DEPOT_USERNAME,password:env.DEPOT_PASSWORD}
const user={username:id,password:randomUUID(),role:'scoped'}
const api='/api/v1/',endpoint=api+'artifacts/resolution',repos=api+'repositories'
const login=({username,password})=>request('POST',api+'auth/login',204,{username,password},'')
const get=(url,code=200,cookie)=>request('GET',url,code,undefined,cookie)
let admin,reader,created=false,checks=0

async function request(method,path,status,body,cookie=admin){
  const url=new URL(path,server)
  assert.equal(url.origin,server.origin)
  const json=body!==undefined&&!Buffer.isBuffer(body)
  const model=path===endpoint||path===api+'artifacts/graph'
  const response=await fetch(url,{method,signal:AbortSignal.timeout(model?45000:20000),redirect:'error',
    headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:server.origin,'X-Depot-UI':'1'}),
      ...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(body):body})
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.equal(response.status,status,method+' '+path+' → HTTP '+response.status+', erwartet '+status)
  checks++
  assert(![auth.password,user.password,admin,reader].some(s=>s&&bytes.includes(s)),'Geheimnis in einer HTTP-Antwort.')
  if(model||path.startsWith(endpoint)){
    assert(!bytes.includes(env.DEPOT_DATA)&&!bytes.includes(JSON.stringify(env.DEPOT_DATA).slice(1,-1)))
    if(status===200)assert.match(response.headers.get('content-type')||'',/^application\/json\b/i)
  }
  if(status>=400||!path.startsWith(api))return
  if(path===api+'auth/login'){
    const cookie=response.headers.getSetCookie().find(s=>/^DEPOT_SESSION_\d+=/.test(s))
    assert(cookie)
    return cookie.split(';')[0]
  }
  if(bytes.length)return JSON.parse(bytes.toString())
}

async function setup(){
  const status=await get(api+'auth/status')
  assert(status.local&&!status.setup&&!status.authenticated)
  admin=await login(auth)
  assert.equal((await get(api+'overview')).role,'admin')
  const ops=await get(api+'operations')
  assert(ops.ready&&isAbsolute(ops.dataPath)&&relative(env.DEPOT_DATA,await realpath(ops.dataPath))==='')
  const marker=await lstat(join(env.DEPOT_DATA,'objects','.depot-store'))
  assert(marker.isFile()&&marker.nlink===1)
  await request('POST',api+'users',201,user)
  created=true
  reader=await login(user)
  for(const key of [repo,alt,hidden])await request('POST',repos,201,{key,type:'local',policy:'mixed'})
  await request('POST',repos,201,{key:virtual,type:'virtual',members:[repo,alt]})
}


async function upload(key,path,content){
  assert([repo,alt,hidden].includes(key)&&path.startsWith(root+'/'))
  await request('PUT','/artifactory/'+key+'/'+path,201,Buffer.from(content))
  return ref(path,content,key)
}
const extra=(name,body,options={})=>{
  const {key=repo,v='1.0',base='',stamp=v}=options
  return upload(key,pathOf(name,v,'.pom',stamp),project(name,v,body,base))
}
const grant=(key,prefix=root)=>request('POST',api+'permissions',201,
  {subjectType:'user',subject:id,repo:key,prefix,level:'read'})
const revoke=rule=>request('DELETE',api+'permissions/'+rule.id,204)
const resolve=(project,target=jar(),settings={},status=200,cookie)=>
  request('POST',endpoint,status,{project,target,...settings},cookie)
const same=(a,b)=>a.repo===b.repo&&a.path===b.path&&a.sha256===b.sha256
function sources(report,...files){
  for(const file of files)assert(report.sources.some(row=>same(row,file)),'Fehlende Quell-POM '+file.path)
}
function inspect(report,status,version,scope,route){
  assert.equal(report.status,status)
  assert.equal(report.selectedVersion,version)
  assert.equal(report.scope,scope)
  assert(Number.isSafeInteger(report.dependencyCount)&&report.dependencyCount>=0)
  assert(Array.isArray(report.activeProfiles)&&Array.isArray(report.omittedVersions)&&Array.isArray(report.issues))
  assert.deepEqual(report.steps.map(step=>step.artifactId),route)
  for(const step of report.steps){
    assert.equal(step.groupId,group)
    assert.equal(typeof step.optional,'boolean')
    assert.equal(typeof step.scope,'string')
    assert.equal(typeof step.extension,'string')
    assert.equal(typeof step.classifier,'string')
    sources(report,step)
  }
}
function incomplete(report){
  assert.equal(report.status,'incomplete')
  assert(report.issues.length>0)
}
async function matchReference(){
  const normalized=items=>items.map(({groupId,artifactId,version,scope,extension,classifier})=>
    [groupId,artifactId,version,scope,extension,classifier].join(':')).sort()
  for(const [name,{selected:expected,dependencies}] of evidence){
    const application=name.replace(/-(aktiv|aus)$/,'')
    const project=pom(application)
    const flags={
      'profil-aktiv':{profiles:['betrieb']},
      'profil-aus':{profiles:['!grundlage']},
      'steuerung-aktiv':{properties:{'ziel.version':'2.0'}},
      'schalter-aktiv':{properties:{region:'ost'}}
    }[name]||{}
    const target=application==='testarchiv'?jar('1.0','-tests.jar'):jar()
    const report=await resolve(project,target,flags)
    try{
      sources(report,project)
      assert.equal(report.dependencyCount,dependencies.length)
      assert.deepEqual(normalized(report.dependencies),normalized(dependencies))
      const graph=await request('POST',api+'artifacts/graph',200,{project,...flags})
      assert.equal(graph.status,'complete')
      assert.equal(graph.dependencyCount,dependencies.length)
      assert.deepEqual(normalized(graph.nodes.filter(node=>node.state==='selected')),normalized(dependencies))
      assert.deepEqual(graph.activeProfiles,report.activeProfiles)
      if(name==='profil-aus')assert(!report.activeProfiles.includes('grundlage'))
      if(!expected){
        inspect(report,'absent',null,null,[])
        continue
      }
      const {version,scope,route,classifier}=expected
      inspect(report,version==='1.0'?'selected':'different',version,scope,[application,...route])
      assert.equal(report.steps.at(-1).classifier,classifier)
      assert.equal(report.steps.at(-1).extension,'jar')
      assert(report.dependencyCount>=report.steps.length)
      sources(report,pom('kern',version))
      if(application==='erbfall')sources(report,pom('basis'))
      if(application==='vorgabe')sources(report,pom('stueckliste'))
      if(application==='profil')assert(report.activeProfiles.includes(name==='profil'?'grundlage':'betrieb'))
      if(application==='schalter')assert(report.activeProfiles.includes('testbetrieb'))
      if(application==='gleichstand')assert(report.omittedVersions.includes('2.0'))
      if(application==='tausch')assert(report.omittedVersions.includes('1.0'))
    }catch(error){
      console.error('Abweichung zur Maven-Referenz bei '+name+' · '+report.status)
      throw error
    }
  }
  console.log(evidence.size+' Maven-Referenzfälle mit Depot abgeglichen.')
  inspect(await resolve(pom('testarchiv')),'absent',null,null,[])
  inspect(await resolve(pom('tausch'),jar('2.0')),'selected','2.0','compile',['tausch','rechts'])
  inspect(await resolve(pom('gleichstand'),jar('2.0')),'different','1.0','compile',['gleichstand','links'])
  for(const filter of ['all','compile','runtime','test']){
    const accepts=scope=>['test','all'].includes(filter)||scope==='compile'||
      (filter==='runtime'&&scope==='runtime')||(filter==='compile'&&scope==='provided')
    for(const [name,scope,via] of [['testfall','test','links'],['lauf','runtime','laufzeit'],
      ['bereitgestellt','provided','links'],['gleichstand','compile','links']]){
      const report=await resolve(pom(name),jar(),{scope:filter})
      const expected=evidence.get(name).dependencies.filter(row=>accepts(row.scope))
      assert.deepEqual(normalized(report.dependencies),normalized(expected),name+' · Klassenpfad '+filter)
      assert.equal(report.dependencyCount,expected.length)
      if(accepts(scope))inspect(report,'selected','1.0',scope,[name,via])
      else inspect(report,'absent',null,null,[])
    }
  }
  const disabled=await resolve(pom('schalter'),jar(),{properties:{region:'ost'},profiles:['!testbetrieb']})
  inspect(disabled,'absent',null,null,[])
  assert(!disabled.activeProfiles.includes('testbetrieb'))
}

async function rights(){
  await resolve(pom('gleichstand'),jar(),{},401,'')
  await resolve(pom('gleichstand'),jar(),{},404,reader)
  const base=await grant(repo,root+'/kern/1.0')
  await resolve(pom('gleichstand'),jar(),{},404,reader)
  const rootAccess=await grant(repo,root+'/gleichstand')
  await revoke(base)
  await resolve(pom('gleichstand'),jar(),{},404,reader)
  await revoke(rootAccess)
  await grant(repo)

  const secretParent=await extra('eltern',pomType+management(dep('kern','2.0')),{key:hidden})
  const secretBom=await extra('privat-bom',pomType+management(dep('kern','2.0')),{key:hidden})
  const secretLib=await extra('privat-lib',deps(dep('kern','2.0')),{key:hidden})
  const tests=[
    [await extra('nutzer-parent',deps(dep('kern','')),{base:'eltern'}),secretParent,['nutzer-parent']],
    [await extra('nutzer-bom',management(imported('privat-bom'))+deps(dep('kern',''))),secretBom,['nutzer-bom']],
    [await extra('nutzer-lib',deps(dep('privat-lib'))),secretLib,['nutzer-lib','privat-lib']]
  ]
  async function invisible(){
    for(const [app,source] of tests){
      const report=await resolve(app,jar(),{},200,reader)
      incomplete(report)
      const json=JSON.stringify(report)
      assert(!json.includes(hidden)&&!json.includes(source.sha256),'Pfadrecht gab private Quelle preis.')
    }
    await resolve(secretLib,jar(),{},404,reader)
  }
  await invisible()
  const access=await grant(hidden)
  for(const [app,source,route] of tests){
    const report=await resolve(app,jar(),{},200,reader)
    inspect(report,'different','2.0','compile',route)
    sources(report,source)
  }
  await revoke(access)
  await invisible()

  // Different visible copies of one release GAV. A project-local descriptor has priority.
  const consumer=await extra('zwei-quellen',deps(dep('konflikt')))
  const other=await extra('konflikt',deps(dep('kern')),{key:alt})
  const restricted=await extra('konflikt',deps(dep('kern','3.0')),{key:hidden})
  await grant(alt)
  const limited=await resolve(consumer,jar(),{},200,reader)
  inspect(limited,'selected','1.0','compile',['zwei-quellen','konflikt'])
  sources(limited,other)
  assert(!JSON.stringify(limited).includes(restricted.sha256))
  incomplete(await resolve(consumer))
  const preferred=await extra('konflikt',deps(dep('kern','2.0')))
  const report=await resolve(consumer)
  inspect(report,'different','2.0','compile',['zwei-quellen','konflikt'])
  sources(report,preferred)
}

async function gaps(){
  const target=await upload(repo,pathOf('fehlend','1.0','.jar'),emptyJar)
  const root=await extra('luecke',deps(dep('fehlend')))
  incomplete(await resolve(root,target))
  await extra('fehlend','')
  inspect(await resolve(root,target),'selected','1.0','compile',['luecke'])
  const app=await extra('offen',deps(dep('ohne-modell')))
  incomplete(await resolve(app))
  await upload(repo,pathOf('unlesbar'),'<project><broken>')
  const bad=await extra('defekt',deps(dep('unlesbar')))
  incomplete(await resolve(bad))
  const misplaced=await upload(repo,pathOf('falsche-version'),project('falsche-version','1.1',deps(dep('kern'))))
  incomplete(await resolve(misplaced))
  incomplete(await resolve(pom('profil'),jar(),{profiles:['unbekannt']}))
}

async function snapshots(){
  const snapshot='1.0-SNAPSHOT',a='1.0-20260120.081500-1',b='1.0-20260121.081500-2'
  const consumer=await extra('wellen',deps(dep('welle',snapshot)))
  const earlier=await extra('welle',deps(dep('kern')),{v:snapshot,stamp:a})
  sources(await resolve(consumer),earlier)
  const later=await extra('welle',deps(dep('kern','2.0')),{v:snapshot,stamp:b})
  const result=await resolve(consumer)
  inspect(result,'different','2.0','compile',['wellen','welle'])
  sources(result,later)
  const first=await upload(repo,pathOf('welle',snapshot,'.jar',a),emptyJar)
  const second=await upload(repo,pathOf('welle',snapshot,'.jar',b),emptyJar)
  const pinned=await extra('fixiert',deps(dep('welle',a)))
  const selected=await resolve(pinned)
  inspect(selected,'selected','1.0','compile',['fixiert','welle'])
  sources(selected,earlier)
  assert(!selected.sources.some(row=>same(row,later)))
  inspect(await resolve(pinned,first),'selected',a,'compile',['fixiert'])
  inspect(await resolve(pinned,second),'different',a,'compile',['fixiert'])
  inspect(await resolve(consumer,first),'selected',snapshot,'compile',['wellen'])
  const absent=await extra('unbekannter-stand',deps(dep('welle','1.0-20260119.081500-8')))
  incomplete(await resolve(absent))
  await upload(repo,pathOf('abweichend',snapshot,'.pom',a),project('abweichend','2.0-SNAPSHOT',deps(dep('kern'))))
  const wrong=await extra('falscher-stand',deps(dep('abweichend',snapshot)))
  incomplete(await resolve(wrong))
}

async function invalidModels(){
  const managed=pomType+management(dep('kern','2.0'))
  await upload(repo,pathOf('altes-bom'),project('altes-bom','1.1',managed))
  await upload(repo,pathOf('alter-parent'),project('alter-parent','1.1',managed))
  const bom=await extra('import-fehler',management(imported('altes-bom'))+deps(dep('kern','')))
  const parent=await extra('eltern-fehler',deps(dep('kern','')),{base:'alter-parent'})
  incomplete(await resolve(bom))
  incomplete(await resolve(parent))
  // The actual version of this BOM is inherited from its own valid parent.
  await extra('vererbung',pomType,{v:'1.1'})
  const inherited=project('erbt-version','1.1',managed,'vererbung').replace('<version>1.0</version>','<version>1.1</version>')
  await upload(repo,pathOf('erbt-version'),inherited)
  const importedWrong=await extra('import-erbt',management(imported('erbt-version'))+deps(dep('kern','')))
  incomplete(await resolve(importedWrong))
}

async function localInputs(){
  // These POMs go only to Depot. No actual file, machine-specific path or local Maven build is used.
  const file=tag('activation',tag('file',tag('exists','qa-fixture.flag')))
  const byFile=await extra('lokales-profil',tag('profiles',profile('mit-datei',file,deps(dep('kern')))))
  const path=tag('systemPath','${project.basedir}/qa-library.jar')
  const byPath=await extra('lokaler-pfad',deps(dep('kern','1.0',scope('system')+path)))
  for(const [model,reason] of [[byFile,/Datei/i],[byPath,/Systempfad/i]]){
    const report=await resolve(model)
    incomplete(report)
    assert.match(report.issues.join(' '),reason)
    assert.deepEqual(report.dependencies,[])
    assert.deepEqual(report.steps,[])
  }
  const child=await extra('profil-import',deps(dep('lokales-profil')))
  incomplete(await resolve(child))
}
async function findMainPoms(){
  const classified=await upload(repo,pathOf('kern','1.0','-tests.pom'),project('kern','1.0'))
  await resolve(classified,jar(),{},400)
  const list=(more={},user=reader)=>get(api+'artifacts?'+new URLSearchParams({
    repo,groupId:group,artifactId:'kern',match:'exact',mainPom:true,...more
  }),200,user)
  const filtered=await list()
  assert.equal(filtered.total,3)
  for(const version of ['1.0','2.0','3.0'])assert(filtered.items.some(row=>same(row,pom('kern',version))))
  assert.equal((await list({mainPom:false})).total,8)
  assert.equal((await list({extension:'jar'})).total,0)
  const second=await list({offset:1,limit:1})
  assert.equal(second.total,3)
  assert.deepEqual(second.items,filtered.items.slice(1,2))
  const privateSearch=api+'artifacts?'+new URLSearchParams({groupId:group,artifactId:'privat-bom',match:'exact',mainPom:true})
  assert.equal((await get(privateSearch)).total,1)
  assert.equal((await get(privateSearch,200,reader)).total,0)
  await get(api+'artifacts?mainPom=yes',400)
  await get(api+'artifacts?mainPom=true&mainPom=true',400)
}
async function invalid(){
  const target=jar(),project=pom('gleichstand')
  const call=(fields,status=400)=>request('POST',endpoint,status,{project,target,...fields})
  for(const name of ['project','target']){
    const ref=name==='project'?project:target
    for(const field of ['repo','path','sha256']){
      const missing={...ref}
      delete missing[field]
      await call({[name]:missing})
    }
    await call({[name]:null})
    await call({[name]:{...ref,repo:virtual}})
    await call({[name]:{...ref,path:'/'+ref.path}})
    await call({[name]:{...ref,sha256:'A'.repeat(64)}})
    await call({[name]:{...ref,sha256:'0'.repeat(64)}},409)
    await call({[name]:{...ref,path:ref.path.replaceAll(name==='project'?'gleichstand':'kern','fremd')}},404)
    await call({[name]:{...ref,extra:'x'}})
  }
  for(const fields of [{project:target},{scope:'provided'},{scope:'ALL'},{extra:'none'},
    {profiles:['!']},{profiles:'betrieb'},{profiles:['x'.repeat(101)]},{profiles:['x y']},
    {profiles:['betrieb','betrieb']},{profiles:['betrieb','!betrieb']},{properties:{region:2}},
    {profiles:Array.from({length:21},(_,i)=>'p'+i)},
    {properties:Object.fromEntries(Array.from({length:21},(_,i)=>['k'+i,'v']))},
    {properties:{'x y':'a'}},{properties:{['k'.repeat(101)]:'v'}},
    {properties:{foo:'x'.repeat(257)}},{properties:{foo:'v\n'}}])
    await call(fields)
  const valid=await resolve(project,target,{properties:{['k'.repeat(100)]:'v'.repeat(256)}})
  assert.equal(valid.status,'selected')
}
try{
  await setup()
  for(const [path,content] of data)await upload(repo,path,content)
  await matchReference()
  await invalid()
  await rights()
  await gaps()
  await localInputs()
  await invalidModels()
  await snapshots()
  await findMainPoms()
  console.log('DEPOT_RESOLUTION_ID='+id)
  console.log('Ziel '+repo+'/'+jar().path)
}finally{
  try{
    if(reader)await request('POST',api+'auth/logout',204,{},reader)
  }finally{
    try{
      if(created)await request('DELETE',api+'users/'+id,204)
    }finally{
      if(admin)await request('POST',api+'auth/logout',204,{})
    }
  }
}
console.log(checks+' HTTP-Prüfungen zur Maven-Auflösung bestanden.')
