import { useState, useRef, useLayoutEffect, useEffect, type FormEvent } from 'react'
import { ArrowLeft, ExternalLink, X } from 'lucide-react'
import { RequestError, message, type ImpactProject, type ImpactReport, type ImpactResult, type Session } from './api'
import { Button, ErrorNote, IconButton, date, number } from './shared'
import { Finder, options } from './MavenUsage'
import { PomLink, type OpenSource } from './UsagePath'

type Props={target:ImpactProject,api:Session,close:()=>void,openSource?:OpenSource,whole?:boolean}
type Job={id:string,controller:AbortController}
const maximum=6
const url='/api/v1/artifacts/impact'
const keyOf=(file:ImpactProject)=>file.repo+'/'+file.path
const filename=(file:ImpactProject)=>file.path.split('/').at(-1)!

// randomUUID is unavailable on internal HTTP origins.
function identifier(){
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=bytes[6]&15|64
  bytes[8]=bytes[8]&63|128
  return Array.from(bytes,(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('')
}

function cancel(api:Session,job:Job){
  job.controller.abort()
  void api.request(url+'/'+job.id,{method:'DELETE',keepalive:true}).catch(()=>{})
}

function ProjectGroup({title,kind,rows,openSource,target}:Pick<Props,'target'|'openSource'>&{
  title:string,kind:'calculated'|'open'|'other',rows:ImpactResult[]
}){
  if(!rows.length)return null
  return <section className="impact-group" data-kind={kind}>
    <h4>{title}</h4>
    <ul>{rows.map(({project,status,selectedVersion,scope,steps,activeProfiles,issues})=>{
      const text={
        selected:(steps.length>1?'Indirekte':'Direkte')+' Abhängigkeit · '+selectedVersion+(scope?' · '+scope:''),
        model:'POM als Modellquelle gelesen',
        different:'Andere Version ausgewählt · '+selectedVersion,
        absent:'Keine passende Abhängigkeit im gewählten Scope',
        incomplete:'Auflösung unvollständig'
      }
      return <li key={keyOf(project)}><details>
        <summary><strong>{filename(project)}</strong><span>{project.repo} · {text[status]}</span></summary>
        <div className="impact-info">
          <code>{project.path}</code>
          {issues.map((issue,i)=><p key={i}>{issue}</p>)}
          {!!steps.length&&status==='selected'&&<p>{steps.map(p=>p.artifactId).join(' → ')} → {filename(target)}</p>}
          {status==='model'&&<p>Diese POM floss in das Maven-Modell ein. Eine Änderung kann die Auflösung beeinflussen.</p>}
          <p className="hint">Aktive Profile · {activeProfiles.join(', ')||'keine'}</p>
          {openSource&&<PomLink pom={project} openSource={openSource}/>}
        </div>
      </details></li>
    })}</ul>
  </section>
}

function Results({report,scope,profiles,edit,...props}:Pick<Props,'target'|'openSource'|'close'>&{
  report:ImpactReport,scope:string,profiles:string,edit:()=>void
}){
  const {results,buildCount,builds,matchCount,openCount,restricted,coverage}=report
  const gap=coverage.pending+coverage.failed+coverage.partial
  return <div className="impact-result">
    <h3 tabIndex={-1}>Ergebnis für {results.length} {results.length===1?'Projekt':'Projekte'}</h3>
    <p className="hint">Scope · {scope==='all'?'Alle':scope} · Profile · {profiles.trim()||'Standard'}</p>
    <dl className="impact-totals">
      <div data-kind="calculated"><dt>Berechnete Treffer</dt><dd>{matchCount}</dd></div>
      <div data-kind="builds"><dt>Buildberichte</dt><dd>{number(buildCount)}</dd></div>
      <div data-kind="open"><dt>Offene Projekte</dt><dd>{openCount}</dd></div>
    </dl>
    <p className="access-warning">
      {restricted&&'Deine Rechte schränken die Prüfung ein. '}
      {!!openCount&&'Nicht alle Projekte konnten aufgelöst werden. '}
      {!!gap&&'Der POM-Index ist unvollständig. '}
      Diese Momentaufnahme gilt nur für die gewählte Konfiguration. Weitere Projekte können betroffen sein.
    </p>
    <p className="hint">Maven berechnet Abhängigkeiten anhand lesbarer POMs. Nur Buildberichte belegen die Verwendung dieser konkreten Datei.</p>
    <ProjectGroup {...props} title="Berechnete Treffer" kind="calculated" rows={results.filter(r=>r.status==='selected'||r.status==='model')}/>
    <ProjectGroup {...props} title="Offene Projekte" kind="open" rows={results.filter(r=>r.status==='incomplete')}/>
    <ProjectGroup {...props} title="Andere oder keine Auswahl" kind="other" rows={results.filter(r=>r.status==='absent'||r.status==='different')}/>
    <section className="impact-group" data-kind="builds">
      <h4>Buildberichte zur Datei</h4>
      <p className="hint">{buildCount?(buildCount>builds.length?number(builds.length)+' von '+number(buildCount)+' Berichten. Weitere unter „Verwendung prüfen“. ':'')+
        'Diese Nachweise gelten unabhängig von deiner Projektauswahl.':'Keine sichtbaren Buildberichte für diese Datei.'}</p>
      {!!builds.length&&<ul>{builds.map(b=><li key={b.id}><div className="impact-build">
        <div><strong>{b.name} · #{b.number}</strong><span>{date(b.created)} · {b.actor}</span></div>
        <a className="secondary" href={'#builds?id='+encodeURIComponent(b.id)} target="_blank" rel="noopener"
          aria-label={'Build öffnen · '+b.name+' #'+b.number+' in neuem Tab'}>Build öffnen<ExternalLink/></a>
      </div></li>)}</ul>}
    </section>
    <div className="impact-actions">
      <Button className="secondary" onClick={props.close}>Prüfung schließen</Button>
      <Button className="primary" onClick={edit}>Auswahl ändern</Button>
    </div>
  </div>
}

export default function Impact({api,target,openSource,close,whole}:Props){
  const [selection,filter]=useState({query:'',offset:0})
  const [limit]=useState(()=>matchMedia('(max-width: 600px)').matches?3:5)
  const [projects,choose]=useState<ImpactProject[]>([])
  const [profiles,changeProfiles]=useState('')
  const [properties,changeProperties]=useState('')
  const [scope,changeScope]=useState('all')
  const [report,setReport]=useState<ImpactReport>()
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const pending=useRef<Job|null>(null)
  const root=useRef<HTMLDivElement>(null)
  const parsed=options(profiles,properties)
  useEffect(()=>()=>{if(pending.current)cancel(api,pending.current)},[api])
  useLayoutEffect(()=>{
    const next=busy?'.impact-stop':error?'.impact-error':report?'.impact-result h3':'.usage-head button'
    root.current?.closest('dialog')?.scrollTo(0,0)
    root.current?.querySelector<HTMLElement>(next)?.focus({preventScroll:true})
  },[busy,error,report])
  const toggle=(project:ImpactProject)=>{
    const remaining=projects.filter(p=>keyOf(project)!==keyOf(p))
    if(remaining.length<projects.length)choose(remaining)
    else if(projects.length<maximum)choose([...projects,project])
  }
  const stop=(reason:string)=>{
    const job=pending.current
    if(!job)return
    pending.current=null
    cancel(api,job)
    wait(false)
    setError(reason+' Es liegt kein vollständiges Ergebnis vor. Weitere Projekte können betroffen sein.')
  }
  const run=async(e:FormEvent)=>{
    e.preventDefault()
    if(pending.current||parsed.error||!projects.length)return
    const job={controller:new AbortController(),id:identifier()}
    pending.current=job
    wait(true)
    setReport(undefined)
    setError('')
    const timer=setTimeout(()=>{if(pending.current===job)stop('Zeitlimit erreicht.')},65000)
    try{
      const {repo,path,sha256}=target
      const response=await api.request(url,{
        method:'POST',signal:job.controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({target:{repo,path,sha256},projects,scope,profiles:parsed.profiles,properties:parsed.properties,requestId:job.id})
      })
      const data:ImpactReport=await response.json()
      if(!job.controller.signal.aborted)setReport(data)
    }catch(e){
      if(job.controller.signal.aborted)return
      const status=e instanceof RequestError?e.status:0
      setError(status===404||status===409?'Die Prüfung wurde unterbrochen oder die Auswahl hat sich geändert. Es liegt kein vollständiges Ergebnis vor. Öffne die Datei erneut und überprüfe deine Auswahl.':
        status===429?'Der Server ist ausgelastet. Es liegt kein Ergebnis vor. Versuche es später erneut.':
        'Auswirkungen nicht ermittelt. '+message(e))
    }finally{
      clearTimeout(timer)
      if(!job.controller.signal.aborted){
        pending.current=null
        wait(false)
      }
    }
  }
  return <div className="impact" ref={root}>
    <div className="usage-head">
      <button type="button" className="secondary" onClick={close}><ArrowLeft/>Zurück</button>
      <div><strong>{filename(target)}</strong><span>{target.repo}</span></div>
    </div>
    <details className="usage-meta"><summary>Pfad und SHA-256</summary><code>{target.path}</code><code>{target.sha256}</code></details>
    {whole&&<p className="access-warning">Die Prüfung gilt nur für diese Datei. Prüfe die übrigen Dateien der Version separat.</p>}
    {error&&<div className="impact-error" tabIndex={-1}><ErrorNote text={error}/></div>}
    {busy&&<div className="impact-actions">
      <p role="status">Maven prüft die Auswahl. Das kann bis zu einer Minute dauern.</p>
      <Button className="secondary impact-stop" onClick={()=>stop('Prüfung abgebrochen.')}>Prüfung abbrechen</Button>
    </div>}
    {report&&<Results report={report} target={target} openSource={openSource} profiles={profiles} scope={scope} close={close} edit={()=>setReport(undefined)}/>}
    {!busy&&!report&&<form className="impact-form" autoComplete="off" onSubmit={run}>
      <section className="impact-selection">
        <h3 aria-live="polite">Projekt-POMs wählen · {projects.length} von {maximum}</h3>
        <p className="hint">Wähle die Projekte, die diese Datei verwenden könnten. Die Auswahl bleibt beim Suchen erhalten.</p>
        <div className="impact-finder" onKeyDown={event=>{if(event.key==='Enter'&&event.target instanceof HTMLInputElement)event.preventDefault()}}>
          <Finder api={api} selection={selection} filter={filter} select={toggle} multiple={{chosen:projects,max:maximum,limit}}/>
        </div>
      </section>
      {!!projects.length&&<ul className="impact-picked" aria-label="Ausgewählte Projekte">
          {projects.map(p=><li key={keyOf(p)}>
            <div><strong>{filename(p)}</strong><span>{keyOf(p)}</span></div>
            <IconButton label={'Entfernen · '+filename(p)+' aus '+p.repo} onClick={()=>{
              toggle(p)
              root.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
            }}><X/></IconButton>
          </li>)}
      </ul>}
      <div className="impact-settings">
        <label>Profile<input value={profiles} maxLength={2060} spellCheck={false} autoCapitalize="none" placeholder="z. B. prod, !test" onChange={e=>changeProfiles(e.target.value)}/></label>
        <label>Scope<select value={scope} onChange={e=>changeScope(e.target.value)}>
          <option value="all">Alle</option><option>compile</option><option>runtime</option><option>test</option>
        </select></label>
        <p className="hint">Gilt für alle ausgewählten Projekte. Profile mit Kommas trennen, mit ! deaktivieren.</p>
        <details><summary>Maven-Properties</summary>
          <label>Properties<textarea rows={3} value={properties} maxLength={7200} spellCheck={false} autoCapitalize="none" placeholder="revision=1.2.0" onChange={e=>changeProperties(e.target.value)}/></label>
          <p className="hint">Je Zeile Name=Wert. Keine Passwörter oder Tokens eingeben.</p>
        </details>
      </div>
      <ErrorNote text={parsed.error||''}/>
      <div className="impact-actions">
        <p className="hint">Ohne Änderung der Datei oder externe Downloads.</p>
        <Button type="submit" className="primary" disabled={!projects.length||!!parsed.error}>Auswahl prüfen</Button>
      </div>
    </form>}
  </div>
}
