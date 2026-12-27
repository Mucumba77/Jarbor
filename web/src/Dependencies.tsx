import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Download, FileCode2, FolderOpen, GitFork, Network, Search, SlidersHorizontal } from 'lucide-react'
import { artifactUrl, message, RequestError, validPath, type ArtifactPage } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, SearchBox, number, type Workspace } from './shared'
import './dependencies.css'
import { ModuleFiles } from './ModuleFiles'
import { SourceView } from './ArtifactActions'
import { Graph37 } from './Graph37'

type Pom = {repo:string,path:string,sha256:string}
type Module = {groupId:string,artifactId:string,version:string}
type Edge = Module & {
  scope:string,type:string,classifier:string,optional:boolean,managed:boolean,
  exclusions:string[],locations:Pom[],more:boolean
}
type Model = Module & Pom & {dependencies:Edge[],notes:string[]}
type Step = Pom & {label:string,hash:string}
type OpenFiles = (target:Pom,button:HTMLButtonElement,source?:boolean)=>void
type Journey = {steps:Step[],visit:(target:Pom)=>void,openFiles:OpenFiles}
type Finder = {query:string,repo:string,offset:number}
const link = ({repo,path}:Pom) => '#dependencies?'+new URLSearchParams({repo,path})
const same = (left:Pom,right:Pom) => left.repo===right.repo && left.path===right.path
const unavailable = 'Im sichtbaren Bestand ist für diese Datei keine POM verfügbar.'
const pageSize = 10

// Keep only the route and its navigation context. Re-read the POM on every visit.
export function Dependencies(workspace:Workspace) {
  const {api,info}=workspace
  const [hash,setHash]=useState(location.hash)
  const [finder,find]=useState<Finder>({query:'',repo:'',offset:0})
  const [files,showFiles]=useState<{target:Pom,button:HTMLButtonElement,source:boolean}>()
  const openFiles:OpenFiles=(target,button,source=false)=>showFiles({target,button,source})
  const closeFiles=()=>{
    showFiles(undefined)
    requestAnimationFrame(()=>{
      if(location.hash!==hash||document.querySelector('dialog[open]'))return
      const target=files?.button
      if(target?.isConnected)target.focus()
      else document.querySelector<HTMLElement>('.dependencies h1')?.focus()
    })
  }
  const history=useRef(new Map<string,{ancestors:Step[],expected:string}>())
  useEffect(()=>{
    const changed=()=>{
      showFiles(undefined)
      setHash(location.hash)
      document.querySelector<HTMLElement>('main h1')?.focus()
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[])
  const repos=info.repositories.filter(r=>r.enabled&&r.type!=='virtual').map(r=>r.key)
  const query=new URLSearchParams(hash.split('?')[1])
  const repo=query.get('repo')||'', path=query.get('path')||''
  const browsing=query.has('repo')||query.has('path')
  const remember=(target:Pom,ancestors:Step[]=[])=>{
    const routes=history.current
    routes.delete(link(target))
    routes.set(link(target),{ancestors,expected:target.sha256})
    if(routes.size>64) routes.delete(routes.keys().next().value!)
  }
  return <div className="dependencies">
    <Heading title="Abhängigkeiten" subtitle={browsing?'Prüfe direkte Abhängigkeiten oder vergleiche die Versionsauswahl von Maven.':'Wähle eine POM, um Abhängigkeiten und Versionskonflikte zu prüfen.'}>
      {browsing&&<a href="#dependencies" className="secondary"><Search/>POM wechseln</a>}
    </Heading>
    {!browsing ? <FinderPanel api={api} info={info} repos={repos} finder={finder} find={find} visit={remember} openFiles={openFiles}/> :
      !validPath(path)||!repos.includes(repo) ? <ErrorNote text={unavailable}/> :
      <Explorer key={hash} api={api} info={info} hash={hash} url={'/artifacts/dependencies?'+new URLSearchParams({repo,path})}
        {...history.current.get(hash)} remember={remember} openFiles={openFiles}/>}
    {files&&(files.source?<Dialog wide title="POM-Quelltext" close={closeFiles}>
      <SourceView api={api} pom={files.target} close={closeFiles}/>
    </Dialog>:<ModuleFiles workspace={workspace} pom={files.target} close={closeFiles}/>)}
  </div>
}

type Source=Pick<Workspace,'api'|'info'>
function useCatalog<T>({api,info}:Source,url:string,delay=0){
  const [attempt,retry]=useState(0)
  const [result,set]=useState<{url:string,info:Workspace['info'],attempt:number,data?:T,error?:string}>()
  useEffect(()=>{
    const request=new AbortController()
    const {signal}=request
    const timer=window.setTimeout(async()=>{
      try{
        const data=await api.get<T>(url,signal)
        if(!signal.aborted)set({url,info,attempt,data})
      }catch(e){
        if(!signal.aborted)set({url,info,attempt,error:e instanceof RequestError&&[403,404].includes(e.status)?unavailable:message(e)})
      }
    },delay)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,info,url,delay,attempt])
  const latest=result?.url===url&&result.info===info&&result.attempt===attempt?result:null
  return {data:latest?.data,status:latest?.error?<div className="dep-error">
    <ErrorNote text={latest.error}/><Button className="secondary" onClick={()=>retry(attempt+1)}>Erneut versuchen</Button>
  </div>:<p className="dep-loading" role="status">POM-Daten werden geladen …</p>}
}

function Paging({offset,total,change}:{offset:number,total:number,change:(offset:number)=>void}){
  if(total<=pageSize&&!offset)return null
  return <div className="dep-pages">
    <Button className="secondary" disabled={!offset} onClick={()=>change(offset-pageSize)}>Vorherige Seite</Button>
    <span>{Math.floor(offset/pageSize)+1} / {Math.max(1,Math.ceil(total/pageSize))}</span>
    <Button className="secondary" disabled={offset+pageSize>=total} onClick={()=>change(offset+pageSize)}>Nächste Seite</Button>
  </div>
}

function FinderPanel({repos,finder,find,visit,openFiles,...source}:Source&{
  repos:string[],finder:Finder,find:(finder:Finder)=>void,visit:Journey['visit'],openFiles:OpenFiles
}){
  const {query,repo,offset}=finder
  const title=useRef<HTMLHeadingElement>(null)
  const navigate=(selection:Finder)=>{
    find(selection)
    title.current?.focus()
    title.current?.scrollIntoView({block:'start'})
  }
  const url='/artifacts?'+new URLSearchParams({q:query.trim(),repo,extension:'pom',match:'exact',offset:String(offset),limit:String(pageSize)})
  const {data,status}=useCatalog<ArtifactPage>(source,url,query?220:0)
  return <section className="panel dep-finder">
    <div className="dep-head">
      <h2 tabIndex={-1} ref={title}>Startmodul auswählen</h2>
      <p>Wähle die Projektdatei (POM) einer Version aus. Jarbor durchsucht lokale Repositories und den vorhandenen Remote-Cache.</p>
      <div className="dep-tools">
        <SearchBox label="POM suchen" placeholder="POM suchen" maxLength={511} value={query} change={query=>find({...finder,query,offset:0})}/>
        <select aria-label="Repository" value={repo} onChange={e=>find({...finder,repo:e.target.value,offset:0})}>
          <option value="">Alle Repositories</option>{repos.map(key=><option key={key}>{key}</option>)}
        </select>
      </div>
      <span className="hint">Suche nach einem Namen, Pfad oder den genauen Koordinaten <code>groupId:artifactId:version</code>.</span>
    </div>
    {!data?status:<>
      <p className="dep-count" role="status">
        {data.total>pageSize&&data.items.length>0&&number(offset+1)+'–'+number(offset+data.items.length)+' von '}
        {number(data.total)} {data.total===1?'POM-Datei':'POM-Dateien'}
      </p>
      {data.items.length?<ul>{data.items.map(pom=><li key={link(pom)}>
        <span className="mark local"><FileCode2/></span>
        <div><strong>{pom.path.split('/').at(-1)}</strong><span>{pom.repo}</span><code>{pom.path}</code></div>
        <PomButton pom={pom} open={openFiles}/>
        <a href={link(pom)} onClick={()=>visit(pom)} className="secondary" aria-label={'POM öffnen · '+pom.repo+'/'+pom.path}>POM öffnen<ArrowRight/></a>
      </li>)}</ul>:<Empty icon={Search} title="Keine passende POM im sichtbaren Bestand">
        {query||repo?<Button className="secondary" onClick={()=>navigate({query:'',repo:'',offset:0})}>Suche zurücksetzen</Button>:
          <p>Hier erscheinen für dich lesbare Maven-Projektdateien, sobald sie in Jarbor gespeichert sind.</p>}
      </Empty>}
      <Paging total={data.total} offset={offset} change={offset=>navigate({...finder,offset})}/>
    </>}
  </section>
}

function Explorer({hash,url,ancestors=[],expected,remember,openFiles,...source}:Source&{
  hash:string,url:string,ancestors?:Step[],expected?:string,remember:(target:Pom,ancestors:Step[])=>void
  openFiles:OpenFiles
}){
  const {data,status}=useCatalog<Model>(source,url)
  const [resolved,showGraph]=useState(false)
  const parent=ancestors.at(-1)
  if(!data)return <>{parent&&<a href={parent.hash} className="secondary"><ArrowLeft/>Zurück</a>}{status}</>
  const {repo,path,sha256,artifactId,version}=data
  const steps=[...ancestors,{repo,path,sha256,label:artifactId+' '+version,hash}]
  return <>
    {parent&&<nav aria-label="Besuchte Module" className="dep-trail">
      <a className="secondary" href={parent.hash}><ArrowLeft/>Zurück</a>
      {steps.map((step,i)=><span key={step.hash}>
        {i>0&&<ChevronRight/>}
        {i===steps.length-1?<strong aria-current="page">{step.label}</strong>:<a href={step.hash} title={step.repo+'/'+step.path}>{step.label}</a>}
      </span>)}
    </nav>}
    {expected&&expected!==sha256&&<p role="status" className="dep-warning">Der Inhalt der POM hat sich seit der Auswahl geändert. Du siehst jetzt die aktuelle Fassung.</p>}
    <div className="file-toolbar">
      <div className="file-views graph37-views" role="group" aria-label="Ansicht der Abhängigkeiten">
        <Button aria-pressed={!resolved} onClick={()=>showGraph(false)}><GitFork/>Direkt</Button>
        <Button aria-pressed={resolved} onClick={()=>showGraph(true)}><Network/>Graph &amp; Konflikte</Button>
      </div>
    </div>
    <div hidden={resolved}>
      <Graph data={data} steps={steps} visit={target=>remember(target,steps)} openFiles={openFiles}/>
    </div>
    <div hidden={!resolved}>
      <Graph37 api={source.api} project={data} openSource={(pom,button)=>openFiles(pom,button,true)}/>
    </div>
  </>
}

function Graph({data,steps,visit,openFiles}:Journey&{data:Model}){
  const [query,search]=useState('')
  const [scope,choose]=useState('')
  const [missing,limit]=useState(false)
  const [expanded,expand]=useState(false)
  const [offset,page]=useState(0)
  const {dependencies:all}=data
  const scopes=[...new Set(all.map(edge=>edge.scope))].sort()
  const results=all.filter(edge=>
    (!scope||scope===edge.scope)&&(!missing||!edge.locations.length)&&
    [edge.groupId,edge.artifactId,edge.version,edge.classifier,edge.type].join(':').toLowerCase().includes(query.trim().toLowerCase())
  )
  const reset=()=>{
    search('');choose('');limit(false);page(0)
    const field=document.querySelector<HTMLInputElement>('#dep-filters input')
    if(field?.offsetParent)field.focus()
    else document.querySelector<HTMLElement>('.dep-toggle')?.focus()
  }
  const shown=results.slice(offset,offset+pageSize)
  const title=useRef<HTMLHeadingElement>(null)
  return <section className="panel dep-graph">
    <div className="dep-head">
      <h2 tabIndex={-1} ref={title}>Direkte Abhängigkeiten</h2>
      <p>Nur gespeicherte POMs aus lokalen Repositories und dem Remote-Cache. Maven kann andere Versionen auflösen.</p>
      {all.length>0&&<>
        <Button className="secondary dep-toggle" aria-controls="dep-filters" aria-expanded={expanded} onClick={()=>expand(!expanded)}><SlidersHorizontal/>Filter</Button>
        <div id="dep-filters" className={'dep-tools'+(expanded?' expanded':'')}>
          <SearchBox label="Direkte Abhängigkeiten filtern" placeholder="Modul filtern" value={query} change={s=>{search(s);page(0)}}/>
          <select aria-label="Scope" value={scope} onChange={e=>{choose(e.target.value);page(0)}}>
            <option value="">Alle Scopes</option>{scopes.map(s=><option key={s}>{s}</option>)}
          </select>
          <label><input type="checkbox" checked={missing} onChange={e=>{limit(e.target.checked);page(0)}}/>Ohne POM-Fundort</label>
        </div>
        <div className="dep-summary">
          <span role="status">{number(results.length)} von {number(all.length)} auf dieser Ebene</span>
          {(query||scope||missing)&&<Button className="dep-reset" onClick={reset}>Filter zurücksetzen</Button>}
        </div>
      </>}
    </div>
    {data.notes.length>0&&<details className="dep-notes" open={window.matchMedia('(min-width: 621px)').matches}>
      <summary>Hinweise zur POM ({number(data.notes.length)})</summary>
      <div>{data.notes.map(note=><span key={note}>{note}</span>)}</div>
    </details>}
    <div className={'dep-canvas'+(!shown.length?' no-links':'')}>
      <article className="dep-root">
        <div><Network/><span>Ebene {steps.length} · {data.repo}</span></div>
        <h3>{data.artifactId}</h3>
        <span>{data.groupId}</span>
        <strong>{data.version}</strong>
        <FilesButton pom={data} open={openFiles}/>
        <Descriptor pom={data}/>
      </article>
      {!shown.length?<Empty icon={Network} title={all.length?'Keine passenden Einträge':'Keine direkten Abhängigkeiten'}>
        {all.length?<p>Ändere die Filter für diese Ebene.</p>:<p>Diese POM deklariert keine direkten Abhängigkeiten.</p>}
      </Empty>:<ol className="dep-edges" aria-label={'Direkte Abhängigkeiten von '+data.artifactId}>
        {shown.map((edge,i)=><li key={offset+i+'-'+edge.groupId+':'+edge.artifactId+':'+edge.version}>
          <Target edge={edge} steps={steps} visit={visit} openFiles={openFiles}/>
        </li>)}
      </ol>}
    </div>
    <Paging total={results.length} offset={offset} change={n=>{page(n);title.current?.focus();title.current?.scrollIntoView({block:'start'})}}/>
    <p className="dep-foot">Ein Fundort belegt die POM im Katalog. „Moduldateien“ zeigt die zugehörigen Dateien im Bestand. Weitere Pakete findest du unter <a href="#artifacts">Artefakte</a>.</p>
  </section>
}

function PomButton({pom,open}:{pom:Pom,open:OpenFiles}){
  return <Button className="secondary pom-open" aria-haspopup="dialog"
    aria-label={'POM-Quelltext · '+pom.path.split('/').at(-1)+' aus '+pom.repo}
    onClick={event=>open(pom,event.currentTarget,true)}><FileCode2/>POM-Quelltext</Button>
}

function FilesButton({pom,open}:{pom:Pom,open:OpenFiles}){
  return <div className="pom-actions">
    <Button className="secondary dep-module-files" aria-haspopup="dialog"
      aria-label={'Moduldateien · '+pom.path.split('/').at(-1)+' aus '+pom.repo}
      onClick={event=>open(pom,event.currentTarget)}><FolderOpen/>Moduldateien</Button>
    <PomButton pom={pom} open={open}/>
  </div>
}

function Descriptor({pom}:{pom:Pom}){
  return <details className="dep-description">
    <summary>POM-Details</summary>
    <span>Pfad</span><code>{pom.path}</code>
    <span>SHA-256</span><code>{pom.sha256}</code>
    <div>
      <a href={artifactUrl(pom.repo,pom.path)} download><Download/>POM herunterladen</a>
      <CopyButton text={pom.sha256} label={'SHA-256 aus '+pom.repo+' kopieren'} compact/>
    </div>
  </details>
}

function absent(edge:Edge){
  if([edge.groupId,edge.artifactId,edge.version].some(s=>s.includes('$'+'{')))return 'Platzhalter in den Koordinaten nicht aufgelöst'
  if(!edge.version)return 'Keine Version in dieser POM angegeben'
  if(edge.version.startsWith('[')||edge.version.startsWith('('))return 'Versionsbereich ohne konkrete Auflösung'
  return 'Keine POM im sichtbaren Bestand'
}

function Target({edge,steps,visit,openFiles}:Journey&{edge:Edge}){
  const locations=edge.locations.map(pom=>{
    const index=steps.findIndex(step=>same(step,pom))
    return <div key={link(pom)} className="dep-source">
      <div>
        <strong>{pom.repo}</strong>
        {index===steps.length-1?<span>Selbstbezug</span>:index>=0?
          <a href={steps[index].hash}>Zurück zu Ebene {index+1}<ArrowLeft/></a>:
          <a href={link(pom)} aria-label={'POM öffnen · '+edge.artifactId+' aus '+pom.repo} onClick={()=>visit(pom)}>POM öffnen<ArrowRight/></a>}
      </div>
      <FilesButton pom={pom} open={openFiles}/>
      <Descriptor pom={pom}/>
    </div>
  })
  const differs=new Set(edge.locations.map(pom=>pom.sha256)).size>1
  return <article className="dep-target">
    <div className="dep-identity">
      <div><h3>{edge.artifactId||'Unbekanntes Modul'}</h3><span>{edge.groupId}</span></div>
      {edge.version&&<strong>{edge.version}</strong>}
    </div>
    <div className="dep-tags">
      <span>{edge.scope}</span><span>{edge.type}</span>
      {edge.classifier&&<span>Classifier {edge.classifier}</span>}
      {edge.optional&&<span>Optional</span>}
      {edge.managed&&<span>Version aus dependencyManagement</span>}
    </div>
    {edge.exclusions.length>0&&<details><summary>Ausschlüsse ({number(edge.exclusions.length)})</summary>
      <ul>{edge.exclusions.map((item,i)=><li key={i}><code>{item}</code></li>)}</ul>
    </details>}
    {!locations.length?<p className="dep-absent">{absent(edge)}</p>:
      locations.length===1?locations:<>
        {differs&&<p className="dep-difference">Die POMs haben unterschiedliche Inhalte.</p>}
        <details className="dep-locations">
          <summary>{locations.length}{edge.more?'+':''} POM-Fundorte</summary>
          {locations}
          {edge.more&&<p>Weitere Fundorte sind über die POM-Suche erreichbar.</p>}
        </details>
      </>}
  </article>
}
