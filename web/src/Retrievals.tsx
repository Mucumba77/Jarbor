import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, RefreshCw, Route, SlidersHorizontal } from 'lucide-react'
import { message, type RepoType, type Session } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, date, number, repoTypes, type Workspace } from './shared'
import { AppliedFilters, day, ExportButton, LogPages, parameters, zone } from './LogControls'
import './retrievals.css'

const outcomes = {
  LOCAL:'Lokaler Bestand', CACHE:'Cache-Treffer', OFFLINE:'Nur Cache', REMOTE:'Remote-Abruf',
  STALE:'Veralteter Cache', MERGED:'Metadaten kombiniert', MISS:'Nicht gefunden', DENIED:'Abgelehnt', ERROR:'Fehler'
}
const decisions:Record<string,string> = {
  ...outcomes, NEGATIVE:'Treffer im Negativcache', OFFLINE_MISS:'Offline und nicht im Cache',
  DISABLED:'Deaktiviert', FILTERED:'Pfad ausgeschlossen', PRIVATE:'Interne Gruppe', ACCEPTED:'Anfrage angenommen'
}
const rules = {
  DIRECT:'Das Repository wurde direkt angefragt.',
  FIRST:'Die sichtbaren Quellen wurden in der Reihenfolge der Gruppe abgefragt. Der erste Treffer hat Vorrang.',
  SNAPSHOT:'Für Snapshots können Versionsmetadaten die Quelle festlegen. Vorabfragen sind im Suchweg gekennzeichnet.',
  METADATA:'Jarbor prüfte die Metadaten der Gruppe.',
  MERGE:'Jarbor kombinierte Metadaten aus mehreren Quellen.'
}
type Step={repo:string,type:RepoType,revision:number,instanceId:string,metadata:boolean,result:string,access:string}
type Entry={
  id:string,requestId:string,time:string,actor:string,identity:'account'|'token',method:'GET'|'HEAD',repo:string,
  virtual:boolean,path:string,checksum:string,status:number,durationMs:number,source:string,
  outcome:keyof typeof outcomes,rule:keyof typeof rules,sha256:string,stale:boolean,steps:Step[]
}
type Page={items:Entry[],next:string|null,retentionDays:number,maxEntries:number}
const labels={
  q:'Suche',outcome:'Ergebnis',requestId:'Anfrage-ID',actor:'Ausgeführt von',method:'Methode',
  repo:'Angefragtes Repository',source:'Quelle',status:'HTTP-Status',path:'Pfad',from:'Von',to:'Bis'
}
type Field=keyof typeof labels
type Filters=Record<Field,string>
const clear:Filters={q:'',outcome:'',requestId:'',actor:'',method:'',repo:'',source:'',status:'',path:'',from:'',to:''}
const linkFields=['requestId','repo','source','path'] as const
const source=(e:Entry)=>e.outcome==='MERGED'?'Mehrere Quellen':e.source||'–'
const target=(e:Entry)=>e.path+(e.checksum?'.'+e.checksum:'')
function readLink(){
  const query=new URLSearchParams(location.hash.split('?')[1])
  const filters={...clear}
  for(const key of linkFields)filters[key]=query.get(key)||''
  return filters
}
function kind(result:string){
  if(result==='ERROR'||result==='DENIED')return 'error'
  return ['LOCAL','CACHE','REMOTE','OFFLINE','MERGED','ACCEPTED'].includes(result)?'ok':'warn'
}

function Status({entry}:{entry:Entry}){
  const tone=entry.status>=500?'error':entry.stale?'warn':kind(entry.outcome)
  return <span className="retrieval-status" data-kind={tone}>
    <strong>HTTP {entry.status}</strong><span>{outcomes[entry.outcome]}</span>
  </span>
}

function Details({entry:e,api,close,canPreview}:{entry:Entry,api:Session,close:()=>void,canPreview:boolean}){
  const [error,report]=useState('')
  return <Dialog title="Abrufdetails" wide close={close}>
    <div className="retrieval-detail">
      <section className="retrieval-overview">
        <Status entry={e}/>
        <strong>{e.method} · {e.repo}{e.virtual?' (virtuell)':''}</strong>
        <code>{target(e)}</code>
        <CopyButton text={target(e)} label="Anfragepfad kopieren" compact/>
        <p>{rules[e.rule]}</p>
        {e.status===304?<p>Die Datei war unverändert. Jarbor hat keinen Dateiinhalt gesendet.</p>:
          e.method==='HEAD'&&<p>HEAD fragt nur die Antwortheader ab.</p>}
        {e.stale&&<p>Jarbor hat auf einen veralteten Cache-Eintrag zurückgegriffen.</p>}
      </section>
      {canPreview&&<>
        <div className="activity-links">
          <a href={'#repositories?'+new URLSearchParams({preview:e.repo,instanceId:e.steps[0].instanceId,path:target(e)})}>Pfad im Editor prüfen</a>
        </div>
        <p className="hint">Übernimmt den Pfad zum Vergleich mit der heutigen Konfiguration. Änderungen seit dem Abruf sind möglich.</p>
      </>}
      <h3>Suchweg</h3>
      {e.steps.length?<ol className="retrieval-steps" role="list">
        {e.steps.map((step,i)=><li data-kind={kind(step.result)} key={i}>
          <div>
            <strong>{step.repo}</strong>
            <span>{repoTypes[step.type]} · Revision {step.revision}{step.metadata?' · Metadaten-Vorabfrage':''}</span>
          </div>
          <b>{decisions[step.result]||step.result}</b>
          {step.access&&<p>Zugriffsregel · {step.access}</p>}
          {step.instanceId&&<details><summary>Repository-Identität</summary><code>{step.instanceId}</code></details>}
        </li>)}
      </ol>:<p>Zu dieser Anfrage sind keine Suchschritte aufgezeichnet.</p>}
      <h3>Anfragedaten</h3>
      <dl className="retrieval-data">
        <div><dt>Anfrage-ID</dt><dd><code>{e.requestId}</code><CopyButton text={e.requestId} label="Anfrage-ID kopieren" compact/></dd></div>
        <div><dt>Zeitpunkt</dt><dd><time dateTime={e.time}>{date(e.time)}</time> ({zone})</dd></div>
        <div><dt>Dauer</dt><dd>{number(e.durationMs)} ms</dd></div>
        <div><dt>Ausgeführt von</dt><dd>{e.actor} ({e.identity==='token'?'Token':'Konto'})</dd></div>
        <div><dt>Quelle</dt><dd>{source(e)}</dd></div>
        {e.checksum&&<div><dt>Prüfsummenabruf</dt><dd>{e.checksum}</dd></div>}
        {e.sha256&&<div><dt>{e.checksum?'SHA-256 der Basisdatei':'SHA-256'}</dt><dd><code>{e.sha256}</code><CopyButton text={e.sha256} label="SHA-256 kopieren" compact/></dd></div>}
      </dl>
      <p className="hint">Der JSON-Bericht enthält Kontonamen und Pfade. Gib ihn nur an berechtigte Personen weiter.</p>
      <ErrorNote text={error}/>
      <div className="retrieval-actions">
        <Button className="secondary" onClick={close}>Zurück zur Liste</Button>
        <ExportButton api={api} primary label="Bericht speichern" error={report}
          filename={'Jarbor-Abruf-'+e.requestId+'.json'} url={'retrievals/'+encodeURIComponent(e.requestId)+'/export.json'}/>
      </div>
    </div>
  </Dialog>
}

function Table({items,open}:{items:Entry[],open:(entry:Entry)=>void}){
  return <table className="retrieval-list">
    <thead><tr><th>Anfrage</th><th>Ergebnis</th><th>Quelle</th><th>Ausgeführt von</th><th>Zeitpunkt</th></tr></thead>
    <tbody>{items.map(e=><tr key={e.id}>
      <td><Button className="retrieval-open" aria-haspopup="dialog" onClick={()=>open(e)}>
        <span>{e.method} · {e.repo}</span><code>{target(e)}</code><ChevronRight/>
      </Button></td>
      <td data-label="Ergebnis"><Status entry={e}/></td>
      <td data-label="Quelle">{source(e)}</td>
      <td data-label="Ausgeführt von"><div>{e.actor}<span className="hint">{e.identity==='token'?'Token':'Konto'}</span></div></td>
      <td data-label="Zeitpunkt"><div><time dateTime={e.time}>{date(e.time)}</time><span className="hint">{number(e.durationMs)} ms</span></div></td>
    </tr>)}</tbody>
  </table>
}

function FiltersForm({apiInfo,draft,edit,apply}:{
  apiInfo:Workspace['info'],draft:Filters,edit:(draft:Filters)=>void,apply:(draft:Filters)=>void
}){
  const [error,validate]=useState('')
  const end=useRef<HTMLInputElement>(null)
  const first=useRef<HTMLInputElement>(null)
  useEffect(()=>first.current?.focus(),[])
  const field=(key:Field,value:string)=>{
    edit({...draft,[key]:value})
    validate('')
  }
  const submit=(event:FormEvent)=>{
    event.preventDefault()
    if(draft.from&&draft.to&&day(draft.from)>day(draft.to)){
      validate('Das Enddatum muss am oder nach dem Startdatum liegen.')
      end.current?.focus()
      return
    }
    const clean={...draft}
    for(const key of Object.keys(clean) as Field[])clean[key]=clean[key].trim()
    apply(clean)
  }
  return <form id="retrieval-filters" className="activity-filters retrieval-filters" onSubmit={submit}>
    <label>Anfrage-ID<input ref={first} value={draft.requestId} maxLength={36} placeholder="Vollständige UUID"
      pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
      title="Vollständige Anfrage-ID mit Bindestrichen" onChange={e=>field('requestId',e.target.value)}/></label>
    <label>Ausgeführt von<input maxLength={128} value={draft.actor} placeholder="Teil des Namens" onChange={e=>field('actor',e.target.value)}/></label>
    <label>Methode<select value={draft.method} onChange={e=>field('method',e.target.value)}>
      <option value="">Alle Methoden</option><option>GET</option><option>HEAD</option>
    </select></label>
    <label>Angefragtes Repository<input value={draft.repo} list="request-repos" maxLength={63} placeholder="Genauer Schlüssel" onChange={e=>field('repo',e.target.value)}/></label>
    <label>Quelle<input value={draft.source} list="source-repos" maxLength={63} placeholder="Physisches Repository" onChange={e=>field('source',e.target.value)}/></label>
    <datalist id="request-repos">{apiInfo.repositories.map(r=><option key={r.key} value={r.key}/>)}</datalist>
    <datalist id="source-repos">{apiInfo.repositories.filter(r=>r.type!=='virtual').map(r=><option key={r.key} value={r.key}/>)}</datalist>
    <label>HTTP-Status<input value={draft.status} type="number" placeholder="100 bis 599" min={100} max={599} step={1} onChange={e=>field('status',e.target.value)}/></label>
    <label className="activity-path">Pfad<input value={draft.path} maxLength={1500} placeholder="Ohne Prüfsummen-Endung" onChange={e=>field('path',e.target.value)}/></label>
    <label>Von<input type="date" min="0001-01-01" max="9999-12-31" value={draft.from} onChange={e=>field('from',e.target.value)}/></label>
    <label>Bis<input type="date" min="0001-01-01" max="9999-12-31" value={draft.to} ref={end} aria-invalid={!!error} onChange={e=>field('to',e.target.value)}/></label>
    <Button className="primary" type="submit">Filter anwenden</Button>
    <span className="hint">Die Quelle hat die Datei oder einen Teil der Metadaten geliefert. Reine Vorabfragen zählen nicht. Beide Tage zählen vollständig in deiner lokalen Zeitzone ({zone}).</span>
    <ErrorNote text={error}/>
  </form>
}

export function Retrievals({api,info}:Workspace){
  const [filters,setFilters]=useState(readLink)
  const [draft,edit]=useState<Filters>()
  const [cursors,paginate]=useState<string[]>([])
  const [attempt,retry]=useState(0)
  const [result,setResult]=useState<{url:string,attempt:number,info:Workspace['info'],page?:Page,error?:string}>()
  const [entry,open]=useState<Entry>()
  const panel=useRef<HTMLElement>(null)
  const summary=useRef<HTMLDivElement>(null)
  const before=cursors.at(-1)
  const query=parameters(filters)
  const url='/retrievals?limit=30'+(query?'&'+query:'')+(before?'&before='+encodeURIComponent(before):'')
  const shown=result?.url===url&&result.attempt===attempt&&result.info===info?result:undefined
  const page=shown?.page
  const active=(Object.keys(labels) as Field[]).filter(key=>filters[key])
  const updated=!!draft&&(Object.keys(labels) as Field[]).some(key=>draft[key]!==filters[key])
  useEffect(()=>{
    const focus=()=>document.querySelector<HTMLElement>('.retrievals h1')?.focus({preventScroll:true})
    focus()
    const visit=()=>{
      if(location.hash.split('?')[0]!=='#retrievals')return
      setFilters(readLink())
      edit(undefined)
      paginate([])
      open(undefined)
      focus()
    }
    window.addEventListener('hashchange',visit)
    return ()=>window.removeEventListener('hashchange',visit)
  },[])
  useEffect(()=>{
    const request=new AbortController()
    const {signal}=request
    open(undefined)
    const timer=window.setTimeout(async()=>{
      try{
        const data=await api.get<Page>(url,signal)
        if(!signal.aborted)setResult({url,attempt,info,page:data})
      }catch(e){
        if(!signal.aborted)setResult({url,attempt,info,error:message(e)})
      }
    },filters.q?210:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,info,url,attempt,filters.q])
  const focusSearch=()=>panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
  const focusResults=()=>{
    summary.current?.focus({preventScroll:true})
    summary.current?.scrollIntoView({block:'start'})
  }
  const apply=(next:Filters)=>{
    setFilters(next)
    paginate([])
    const linked=readLink()
    if(linkFields.some(k=>linked[k]&&linked[k]!==next[k])){
      const retained=new URLSearchParams()
      for(const field of linkFields)if(linked[field]&&linked[field]===next[field])retained.set(field,next[field])
      history.replaceState(history.state,'','#retrievals'+(retained.size?'?'+retained:''))
    }
  }
  const instant=(key:Field,value:string)=>{
    apply({...filters,[key]:value})
    if(draft)edit({...draft,[key]:value})
  }
  const describe=(key:Field)=>{
    if(key==='from'||key==='to')return day(filters[key]).toLocaleDateString('de-DE')
    if(key==='outcome')return outcomes[filters[key] as keyof typeof outcomes]
    return filters[key]
  }
  return <div className="activities retrievals">
    <Heading title="Abrufe" subtitle="Prüfe, wie Jarbor eine Maven-Anfrage zum damaligen Zeitpunkt beantwortet hat."/>
    <section className="panel activity-panel" aria-label="Abrufverlauf" ref={panel}>
      <div className="activity-toolbar">
        <SearchBox label="Abrufe durchsuchen" maxLength={511} placeholder="Pfad, Name, Repo oder ID" value={filters.q} change={q=>instant('q',q)}/>
        <select aria-label="Ergebnis" value={filters.outcome} onChange={e=>instant('outcome',e.target.value)}>
          <option value="">Alle Ergebnisse</option>
          {Object.entries(outcomes).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select>
        <Button className="secondary" aria-expanded={!!draft} aria-controls={draft?'retrieval-filters':undefined} onClick={()=>edit(draft?undefined:filters)}>
          <SlidersHorizontal/>Weitere Filter
        </Button>
        <IconButton label="Abrufe aktualisieren" onClick={()=>{paginate([]);retry(n=>n+1)}}><RefreshCw/></IconButton>
      </div>
      {draft&&<FiltersForm apiInfo={info} draft={draft} edit={edit} apply={next=>{apply(next);edit(undefined);focusResults()}}/>}
      <AppliedFilters active={active} labels={labels} updated={updated} describe={describe}
        drop={key=>{instant(key,'');focusSearch()}} reset={()=>{apply(clear);edit(undefined);focusSearch()}}/>
      <div className="activity-results" ref={summary} tabIndex={-1}>
        <span role="status">{page?'Seite '+number(cursors.length+1)+' · '+number(page.items.length)+(page.items.length===1?' Abruf':' Abrufe'):
          shown?.error?'Abruf fehlgeschlagen':'Abrufe werden geladen …'}</span>
        {page&&<span>Seit Version 1.4 · höchstens {number(page.retentionDays)} Tage und {number(page.maxEntries)} Einträge</span>}
      </div>
      <ErrorNote text={shown?.error||''}/>
      {shown?.error&&<div className="empty"><Button className="secondary" onClick={()=>retry(n=>n+1)}>Erneut versuchen</Button></div>}
      {page&&(page.items.length?<Table items={page.items} open={open}/>:
        <Empty icon={Route} title={active.length?'Keine passenden Abrufe':'Noch keine Abrufe'}>
          <p>Jarbor erfasst angemeldete Maven-Anfragen mit GET oder HEAD. Anfragen vor der Anmeldung und ältere, bereits entfernte Einträge fehlen.</p>
          {active.length>0&&<p>Prüfe die Filter oder setze sie zurück.</p>}
        </Empty>)}
      <LogPages cursors={cursors} next={page?.next} go={stack=>{paginate(stack);focusResults()}}/>
    </section>
    {entry&&page&&<Details entry={entry} api={api} close={()=>open(undefined)}
      canPreview={info.role==='admin'&&entry.steps[0]?.repo===entry.repo&&!!entry.steps[0].instanceId&&
        info.repositoryIds?.[entry.repo]===entry.steps[0].instanceId&&info.repositories.some(repo=>repo.key===entry.repo)}/>}
  </div>
}
