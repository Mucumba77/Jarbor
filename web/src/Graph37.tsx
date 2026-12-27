import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronRight, CircleAlert, Copy, FileCode2, GitFork, Network, SlidersHorizontal } from 'lucide-react'
import { message, RequestError, type MavenCoordinates, type Session, type UsagePom } from './api'
import { Button, ErrorNote, SearchBox, number } from './shared'
import { options } from './MavenUsage'
import { PomLink, type OpenSource } from './UsagePath'
import './graph37.css'

type Entry = MavenCoordinates & {
  id:number,parentId:number,pom:UsagePom,scope:string,optional:boolean,
  state:'selected'|'conflict'|'duplicate'|'context',winnerId:number|null,
  managedFrom:string|null,constraint:string|null
}
type Report = {
  status:'complete'|'incomplete',issues:string[],activeProfiles:string[],nodes:Entry[],
  dependencyCount:number,conflictCount:number,managedCount:number
}
type Source = {project:UsagePom,openSource:OpenSource}
const pageSize=50

export function Graph37({api,project,openSource}:Source & {api:Session}){
  const [scope,setScope]=useState('all')
  const [profiles,setProfiles]=useState('')
  const [properties,setProperties]=useState('')
  const [busy,wait]=useState(false)
  const [report,setReport]=useState<Report>()
  const [error,setError]=useState('')
  const pending=useRef<AbortController|null>(null)
  const status=useRef<HTMLDivElement>(null)
  const parsed=options(profiles,properties)
  useEffect(()=>()=>pending.current?.abort(),[])
  useLayoutEffect(()=>{
    if(!status.current?.getClientRects().length)return
    status.current.focus({preventScroll:true})
    status.current.scrollIntoView({block:'nearest'})
  },[report,error])
  const reset=()=>{
    pending.current?.abort()
    pending.current=null
    wait(false)
    setReport(undefined)
    setError('')
  }
  const run=async(event:FormEvent)=>{
    event.preventDefault()
    if(pending.current||parsed.error)return
    const job=new AbortController()
    pending.current=job
    wait(true)
    setError('')
    setReport(undefined)
    const {repo,path,sha256}=project
    try{
      const response=await api.request('/api/v1/artifacts/graph',{
        method:'POST',signal:job.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({project:{repo,path,sha256},scope,profiles:parsed.profiles,properties:parsed.properties})
      })
      const data:Report=await response.json()
      if(!job.signal.aborted)setReport(data)
    }catch(e){
      if(!job.signal.aborted)setError(e instanceof RequestError&&[403,404,409].includes(e.status)?
        'Die POM hat sich geändert oder ist nicht mehr verfügbar. Wähle die Projektdatei erneut aus.':message(e))
    }finally{
      if(!job.signal.aborted){
        pending.current=null
        wait(false)
      }
    }
  }
  return <section className="panel graph37">
    <header>
      <h2>Abhängigkeitsgraph</h2>
      <p><strong>{project.artifactId} {project.version}</strong> · {project.groupId} · {project.repo}</p>
      <p>Maven prüft direkte und transitive Abhängigkeiten anhand lesbarer POMs in Jarbor. Kein Build, keine externen Downloads.</p>
    </header>
    <form className="graph37-options" onSubmit={run} onChange={reset} autoComplete="off">
      <label>Scope<select value={scope} onChange={e=>setScope(e.target.value)}>
        <option value="all">Alle</option><option>compile</option><option>runtime</option><option>test</option>
      </select></label>
      <details>
        <summary>Profile und Properties</summary>
        <label>Profile<input value={profiles} placeholder="z. B. prod, !test" spellCheck={false} autoCapitalize="none" maxLength={2060} onChange={e=>setProfiles(e.target.value)}/></label>
        <label>Properties<textarea value={properties} rows={3} maxLength={7200} spellCheck={false} autoCapitalize="none" placeholder="revision=1.2.0" onChange={e=>setProperties(e.target.value)}/></label>
        <p className="hint">Profile mit Kommas trennen, mit ! deaktivieren. Eine Property pro Zeile im Format Name=Wert. Keine Passwörter oder Tokens eingeben.</p>
      </details>
      <Button className="primary" type="submit" busy={busy} disabled={!!parsed.error}>Graph erstellen{!busy&&<ArrowRight/>}</Button>
      <ErrorNote text={parsed.error||''}/>
    </form>
    {busy&&<p role="status" className="dep-loading">Maven löst die Abhängigkeiten auf …</p>}
    {error&&<div className="dep-error" ref={status} tabIndex={-1}><ErrorNote text={error}/></div>}
    {report?.status==='incomplete'&&<div ref={status} tabIndex={-1} className="dep-warning">
      <h3>Auflösung unvollständig</h3>
      <p>Der Graph lässt sich nicht zuverlässig erstellen. Ob Versionskonflikte vorliegen, bleibt offen.</p>
      <ul>{report.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>
    </div>}
    {report?.status==='complete'&&<Result report={report} project={project} openSource={openSource}/>}
  </section>
}

const labels={
  selected:['Gewählt',Check],context:['Zwischenstufe',GitFork],duplicate:['Mehrfach',Copy],
  conflict:['Verworfen',CircleAlert],managed:['Gesteuert',SlidersHorizontal]
} as const

// The API numbers nodes from 1, parent first. Build the order once, without recursion.
function indexGraph(nodes:Entry[]){
  const children:number[][]=Array.from({length:nodes.length+1},()=>[])
  const depth=[0]
  const terms=['']
  for(const node of nodes){
    children[node.parentId].push(node.id)
    depth[node.id]=depth[node.parentId]+1
    terms[node.id]=[node.groupId,node.artifactId,node.version,node.extension,node.classifier,
      node.scope,node.managedFrom,node.constraint,node.pom.repo].join(':').toLowerCase()
  }
  const order:number[]=[]
  const stack=children[0].slice().reverse()
  while(stack.length){
    const id=stack.pop()!
    order.push(id)
    for(let i=children[id].length-1;i>=0;i--)stack.push(children[id][i])
  }
  return {children,depth,terms,order}
}

function Result({report,project,openSource}:Source & {report:Report}){
  const {nodes,dependencyCount,conflictCount,managedCount,activeProfiles}=report
  const {children,depth,terms,order}=useMemo(()=>indexGraph(nodes),[nodes])
  const [query,search]=useState('')
  const [filter,choose]=useState('all')
  const [folded,fold]=useState(new Set<number>())
  const [detail,select]=useState<number>()
  const [offset,page]=useState(0)
  const title=useRef<HTMLHeadingElement>(null)
  const active=useRef<HTMLDivElement>(null)
  const focusPage=useRef(true)
  const q=query.trim().toLowerCase()
  const filtered=!!q||filter!=='all'
  const matches=useMemo(()=>{
    const ids:number[]=[]
    let skip=Infinity
    for(const id of order){
      if(!filtered&&depth[id]>skip)continue
      skip=folded.has(id)?depth[id]:Infinity
      const node=nodes[id-1]
      if((filter==='all'||node.state===filter||(filter==='managed'&&node.managedFrom))&&terms[id].includes(q))ids.push(id)
    }
    return ids
  },[order,depth,folded,filtered,nodes,filter,terms,q])
  const total=matches.length
  const start=Math.min(offset,Math.max(0,Math.floor((total-1)/pageSize)*pageSize))
  const visible=new Set(matches.slice(start,start+pageSize))
  // Add nearby ancestors for context. The detail view always preserves the complete path.
  const windowIds=new Set(visible)
  for(const id of visible){
    let parent=nodes[id-1].parentId
    for(let i=0;parent&&i<4;i++){
      windowIds.add(parent)
      parent=nodes[parent-1].parentId
    }
  }
  const go=(next:number)=>{focusPage.current=true;page(next);select(undefined)}
  useLayoutEffect(()=>{
    if(!focusPage.current)return
    focusPage.current=false
    if(!title.current?.getClientRects().length)return
    title.current?.focus({preventScroll:true})
    title.current?.scrollIntoView({block:'start'})
  },[start])
  useLayoutEffect(()=>{
    const line=active.current
    const panel=line?.nextElementSibling
    if(line&&panel&&panel.getBoundingClientRect().bottom>window.innerHeight)
      line.querySelector('.graph37-node')?.scrollIntoView({block:'start'})
  },[detail])
  const branch=(id:number)=>{
    const next=new Set(folded)
    if(next.has(id))next.delete(id)
    else next.add(id)
    if(!visible.has(id))go(Math.floor(matches.indexOf(id)/pageSize)*pageSize)
    fold(next)
  }
  const tree=(ids:number[]):React.JSX.Element=><ol role="list" className="graph37-tree">
    {ids.map(id=>{
      const node=nodes[id-1]
      const {artifactId,version,groupId,state,managedFrom}=node
      const truncated=node.parentId!==0&&!windowIds.has(node.parentId)
      const [label,Icon]=labels[state==='selected'&&managedFrom?'managed':state]
      const expanded=detail===id
      const childIds=children[id].filter(child=>windowIds.has(child))
      return <li key={id} data-state={state} data-depth={depth[id]} data-deep={depth[id]>8} data-managed={!!managedFrom} data-gap={truncated}>
        <div className="graph37-line" ref={expanded?active:null}>
          {!filtered&&(childIds.length||folded.has(id))?<Button className="graph37-branch" aria-expanded={!folded.has(id)}
            aria-label={(folded.has(id)?'Zweig ausklappen':'Zweig einklappen')+' · '+artifactId+' '+version}
            onClick={()=>branch(id)}>{folded.has(id)?<ChevronRight/>:<ChevronDown/>}</Button>:<span className="graph37-dot"/>}
          <Button className="graph37-node" aria-expanded={expanded} onClick={()=>select(expanded?undefined:id)}>
            <span className="graph37-name">
              <span className="graph37-depth">{truncated&&'… '}Ebene {depth[id]}</span>
              <strong>{artifactId}</strong> <b>{version}</b>
              <small>{groupId}{node.classifier&&' · '+node.classifier}</small>
            </span>
            <span className="graph37-scope">{node.scope}</span>
            <span className="graph37-state"><Icon/>{label}</span>
            <ChevronDown/>
          </Button>
        </div>
        {expanded&&<Detail node={node} nodes={nodes} depth={depth} project={project} openSource={openSource}/>}
        {!!childIds.length&&tree(childIds)}
      </li>
    })}
  </ol>
  return <div className="graph37-result">
    <h3 tabIndex={-1} ref={title}>
      <span>{number(dependencyCount)} {dependencyCount===1?'Abhängigkeit':'Abhängigkeiten'}</span> · <span>{number(conflictCount)} {conflictCount===1?'Versionskonflikt':'Versionskonflikte'}</span>
    </h3>
    <p className="hint">Aktive Profile · {activeProfiles.join(', ')||'keine'}{managedCount>0&&' · '+number(managedCount)+' per dependencyManagement geändert'}</p>
    {!nodes.length?<p className="hint">Keine Abhängigkeiten für diese Auswahl.</p>:<>
      <p className="hint">Öffne ein Modul für den vollständigen Pfad.{conflictCount>0&&' Bei „Verworfen“ siehst du beide Versionen im Vergleich.'}</p>
      <div className="graph37-tools">
        <SearchBox label="Graph durchsuchen" placeholder="Modul, Version, Scope" value={query} maxLength={511} change={s=>{search(s);page(0);select(undefined)}}/>
        <select aria-label="Graph filtern" value={filter} onChange={e=>{choose(e.target.value);page(0);select(undefined)}}>
          <option value="all">Alle Pfade</option>
          <option value="conflict">Versionskonflikte</option>
          <option value="managed">Versionssteuerung</option>
          <option value="duplicate">Gleiche Version</option>
        </select>
        <span role="status">{!total?'Keine Treffer':(total>pageSize?number(start+1)+'–'+number(Math.min(total,start+pageSize))+' von ':'')+
          number(total)+(filtered?' Treffer':total===1?' Eintrag':' Einträge')}</span>
      </div>
      {total>0&&<div className="graph37-canvas">
        <div className="graph37-root"><Network/><strong>{project.artifactId}</strong><span>{project.version}</span><small>{project.groupId}</small></div>
        {tree(order.filter(id=>windowIds.has(id)&&!windowIds.has(nodes[id-1].parentId)))}
      </div>}
      {total>pageSize&&<div className="dep-pages graph37-page">
        <Button className="secondary" disabled={!start} onClick={()=>go(start-pageSize)}>Vorherige Seite</Button>
        <span>{number(start/pageSize+1)} / {number(Math.ceil(total/pageSize))}</span>
        <Button className="secondary" disabled={start+pageSize>=total} onClick={()=>go(start+pageSize)}>Nächste Seite</Button>
      </div>}
    </>}
  </div>
}

function comparison(selected:Entry,other:Entry,depth:number[]){
  const steps=(n:number)=>number(n)+(n===1?' Schritt':' Schritte')
  const a=depth[selected.id],b=depth[other.id]
  const lengths=a===b?'Beide Pfade haben '+steps(a)+'.':
    'Die gewählte Version liegt '+steps(a)+' vom Projekt entfernt, die verworfene '+steps(b)+'.'
  if(selected.constraint||other.constraint||selected.managedFrom||other.managedFrom)
    return lengths+' Prüfe auch die Versionsvorgaben in den POMs.'
  return lengths+(a===b?' Bei gleicher Entfernung kann die Reihenfolge der Deklarationen entscheiden.':
    a<b?' Maven bevorzugt in der Regel den kürzeren Pfad.':' Prüfe die Versionsbereiche und Vorgaben im Projekt.')
}

function Detail({node,nodes,depth,project,openSource}:Source & {node:Entry,nodes:Entry[],depth:number[]}){
  const chosen=node.winnerId?nodes[node.winnerId-1]:null
  function path(end:Entry){
    const route:Entry[]=[]
    for(let id=end.id;id;id=nodes[id-1].parentId)route.push(nodes[id-1])
    const label=end.state==='conflict'?'Verworfen':end.state==='duplicate'?'Gleiche Version':end.state==='context'?'Zwischenstufe':'Maven wählt'
    const Icon=labels[end.state][1]
    const parent=end.parentId?nodes[end.parentId-1].pom:project
    return <div data-state={end.state}>
      <strong><Icon/>{label} {end.version}</strong>
      {end.managedFrom&&<small>dependencyManagement ändert {end.managedFrom} auf {end.constraint||end.version}.</small>}
      {end.constraint&&<small>Versionsbereich {end.constraint}</small>}
      <ol role="list">{[project,...route.reverse()].map((step,i)=><li key={i}>
        <span>{step.artifactId} {step.version}</span><small>{step.groupId}</small>
      </li>)}</ol>
      <PomLink pom={end.pom} openSource={openSource}/>
      {node.state==='conflict'&&<Button className="graph37-parent" aria-haspopup="dialog"
        onClick={e=>openSource(parent,e.currentTarget)}><FileCode2/>POM von {parent.artifactId}</Button>}
    </div>
  }
  return <div className="graph37-detail">
    <p>Scope {node.scope} · {node.extension}{node.classifier&&' · Classifier '+node.classifier}{node.optional&&' · Optional'}</p>
    {chosen&&node.state==='conflict'&&<p>{comparison(chosen,node,depth)}</p>}
    {node.state==='context'&&<p>Diese Zwischenstufe zeigt den Pfad und gehört nicht zum gewählten Klassenpfad.</p>}
    {node.state==='duplicate'&&<p>Beide Pfade führen zur gleichen Version. Maven zählt die Abhängigkeit einmal.</p>}
    <div className="graph37-paths">{chosen&&path(chosen)}{path(node)}</div>
  </div>
}
