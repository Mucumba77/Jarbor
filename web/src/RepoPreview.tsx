import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Workflow } from 'lucide-react'
import { message, RequestError, validPath, type Repo } from './api'
import { Button, ErrorNote, number, type Workspace } from './shared'
import './repo-preview.css'

type Draft=Pick<Repo,'key'|'type'|'enabled'|'offline'|'members'|'includes'|'excludes'>&{revision?:number}
const decisions={
  LOCAL:'Lokale Datei',CACHE:'Im Cache',OFFLINE:'Im Cache · Nur Cache',MISS:'Keine Datei',
  OFFLINE_MISS:'Nur Cache · keine Datei',DISABLED:'Deaktiviert',FILTERED:'Vom Gruppenfilter ausgeschlossen',
  PRIVATE:'Interne Maven-Gruppe',REMOTE_UNKNOWN:'Kein Cache-Eintrag, Remote-Quelle ungeprüft',
  EXPIRED:'Cache-Eintrag vorhanden, Frist abgelaufen'
}
const states={
  HIT:'Datei gefunden',MERGED:'Metadaten kombiniert',MISS:'Kein lokaler Treffer',
  DISABLED:'Deaktiviert',FILTERED:'Vom Gruppenfilter ausgeschlossen',PRIVATE:'Interne Gruppe gesperrt'
}
const changes={
  NEW:'Neues Repository',UNCHANGED:'Unverändert',ROUTE:'Suchweg geändert',CONTENT:'Anderer Inhalt',
  LOST:'Treffer entfällt',FOUND:'Neuer Treffer',SOURCES:'Quellen geändert'
}
type Result={
  state:keyof typeof states,sources:string[],sha256:string,uncertain:boolean,
  steps:{repo:string,metadata:boolean,result:keyof typeof decisions}[]
}
type Item={repo:string,virtual:boolean,before:Result|null,after:Result,change:keyof typeof changes}
type Comparison={path:string,checksum:string,items:Item[]}
type Phase={state:'loading'|'stale'}|{state:'error',message:string,path?:boolean}|{state:'ready',data:Comparison}

function State({title,result}:{title:string,result:Result|null}){
  if(!result)return <section className="preview-state"><h4>{title}</h4><p>Noch nicht angelegt</p></section>
  const {steps,state,sha256,sources,uncertain}=result
  return <section className="preview-state">
    <h4>{title}</h4>
    <strong>{states[state]}</strong>
    {uncertain&&<p className="preview-warning">
      {steps.some(s=>s.result==='EXPIRED')?'Eine Cache-Frist ist abgelaufen.':'Mindestens eine Remote-Quelle ist ungeprüft.'}
      {' '}Ein echter Abruf kann anders ausfallen.
    </p>}
    {sources.length>0&&<p>{sources.join(', ')}</p>}
    {state==='MERGED'&&<p>Für kombinierte Metadaten wird keine Prüfsumme berechnet.</p>}
    {(steps.length>0||sha256)&&<details>
      <summary>Suchweg ({number(steps.length)})</summary>
      {steps.length>0&&<ol>{steps.map((step,i)=><li key={i}>
        <strong>{step.repo}</strong><span>{step.metadata?'Metadaten-Vorabfrage · ':''}{decisions[step.result]}</span>
      </li>)}</ol>}
      {sha256&&<><p>SHA-256 der Basisdatei</p><code>{sha256}</code></>}
    </details>}
  </section>
}

function ComparisonRow({item}:{item:Item}){
  const {before,after,change}=item
  const hashChanged=before?.sha256&&after.sha256&&before.sha256!==after.sha256
  const uncertain=before?.uncertain||after.uncertain
  const note=hashChanged?'Die SHA-256-Prüfsummen weichen ab. Unter demselben Pfad liegt ein anderer Inhalt.':
    change==='LOST'?'Der bisherige Treffer ist mit dem Entwurf lokal nicht mehr erreichbar.':
    change==='ROUTE'&&after.sha256?'Die gespeicherten Prüfsummen stimmen überein.':
    change==='SOURCES'?'Die Quellen der Metadaten ändern sich. Prüfe den Suchweg.':''
  const warning=hashChanged||change==='CONTENT'||change==='LOST'||uncertain
  return <article className="preview-result" data-kind={warning?'warn':change==='UNCHANGED'?'neutral':'change'}>
    <header>
      <strong>{item.repo}{item.virtual?' · Virtuell':''}</strong>
      <span className="preview-change">{changes[change]}</span>
    </header>
    {note&&<p className="preview-note">{note}</p>}
    <div className="preview-comparison">
      <State title="Aktuell" result={before}/>
      <State title="Mit Entwurf" result={after}/>
    </div>
  </article>
}

type Props=Pick<Workspace,'api'|'info'>&{repository:Draft,editVersion:number,testPath?:string,initialPath?:string}
export default function RepoPreview({api,info,repository,editVersion,testPath,initialPath}:Props){
  const [path,setPath]=useState(initialPath||'')
  const [phase,setPhase]=useState<Phase>()
  const pending=useRef<AbortController|null>(null)
  const input=useRef<HTMLInputElement>(null)
  const summary=useRef<HTMLParagraphElement>(null)
  const controls=useRef<HTMLDivElement>(null)
  const focusResult=useRef(false)
  const body=JSON.stringify({path,repository})
  const busy=phase?.state==='loading'
  const data=phase?.state==='ready'?phase.data:undefined

  // Changing the draft cancels an outstanding check, even if a field is later changed back.
  useLayoutEffect(()=>{
    setPhase(previous=>previous&&previous.state!=='error'?{state:'stale'}:undefined)
    return ()=>{
      pending.current?.abort()
      pending.current=null
    }
  },[body,editVersion,info])
  useLayoutEffect(()=>{
    if(data&&focusResult.current&&summary.current&&summary.current.offsetParent){
      const active=document.activeElement
      if(active===document.body||controls.current?.contains(active)){
        summary.current.focus({preventScroll:true})
        summary.current.scrollIntoView({block:'start'})
      }
    }
  },[data])

  const run=async()=>{
    if(pending.current)return
    if(!validPath(path.replace(/\.(?:md5|sha1|sha256|sha512)$/,''))){
      setPhase({state:'error',path:true,message:'Gib einen relativen Maven-Pfad mit Dateiname ohne führenden Schrägstrich ein.'})
      input.current?.focus()
      return
    }
    const job=new AbortController()
    pending.current=job
    focusResult.current=!!controls.current?.contains(document.activeElement)
    setPhase({state:'loading'})
    try{
      const response=await api.request('/api/v1/repositories/preview',{
        method:'POST',headers:{'Content-Type':'application/json'},body,signal:job.signal
      })
      const data:Comparison=await response.json()
      if(!job.signal.aborted)setPhase({state:'ready',data})
    }catch(error){
      if(!job.signal.aborted)setPhase({state:'error',message:
        error instanceof RequestError&&error.status===409&&repository.revision?
          'Das Repository wurde inzwischen geändert. Schließe den Entwurf und öffne das Repository nach dem Aktualisieren erneut.':message(error)})
    }finally{
      if(pending.current===job)pending.current=null
    }
  }
  useEffect(()=>{
    if(initialPath){
      input.current?.focus({preventScroll:true})
      input.current?.scrollIntoView({block:'center'})
    }
  },[initialPath])
  const groups=data?data.items.length-1:0
  return <details className="repo-preview" open={initialPath?true:undefined}>
    <summary>
      <Workflow/>
      <span><strong>Auswirkungen prüfen</strong><small>Lokalen Bestand vor dem Speichern vergleichen</small></span>
      <ChevronDown/>
    </summary>
    <div className="preview-body">
      {initialPath&&<p>Der Pfad ist übernommen. Starte die Vorschau, um die heutige Konfiguration zu prüfen.</p>}
      <p className="hint">Vergleiche Aktivierung, Gruppenfilter, Quellenreihenfolge und „Nur Cache“ für einen Pfad.
        Die Vorschau speichert nichts und ruft keine Remote-Quelle ab. Verbindungsdaten, geänderte Cache-Fristen und individuelle Benutzerrechte bleiben unberücksichtigt.</p>
      <div className="preview-controls" ref={controls}>
        <label>Maven-Pfad
          <input ref={input} className="mono" autoComplete="off" spellCheck={false} maxLength={1507}
            placeholder="org/firma/app/1.0/app-1.0.jar" value={path} aria-invalid={phase?.state==='error'&&!!phase.path}
            onChange={event=>{event.stopPropagation();setPath(event.target.value)}}
            onKeyDown={event=>{
              if(event.key!=='Enter')return
              event.preventDefault()
              if(!event.repeat&&!event.nativeEvent.isComposing)void run()
            }}/>
        </label>
        <Button className="secondary" busy={busy} onClick={()=>void run()}>Vorschau anzeigen</Button>
      </div>
      {testPath&&<Button className="secondary preview-copy" onClick={()=>{setPath(testPath);input.current?.focus()}}>Testpfad übernehmen</Button>}
      {busy&&<p role="status">Suchwege werden verglichen …</p>}
      {phase?.state==='stale'&&<p role="status">Die Vorschau ist veraltet. Prüfe den aktuellen Entwurf erneut.</p>}
      {phase?.state==='error'&&<ErrorNote text={phase.message}/>}
      {data&&<div className="preview-results">
        <p className="preview-summary" tabIndex={-1} ref={summary} role="status">
          {groups>0?'Repository und '+number(groups)+(groups===1?' virtuelle Gruppe':' virtuelle Gruppen'):'Vorschau für dieses Repository'}
          <code>{data.path}{data.checksum&&'.'+data.checksum}</code>
        </p>
        {data.items.map(item=><ComparisonRow key={item.repo} item={item}/>)}
      </div>}
    </div>
  </details>
}
