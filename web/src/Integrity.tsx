import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CircleCheck, CircleDashed, CirclePause, CircleX, ShieldCheck, TriangleAlert, Wrench, X } from 'lucide-react'
import { message, RequestError } from './api'
import { bytes, Button, date, ErrorNote, number, type Workspace } from './shared'
import { ExportButton, zone } from './LogControls'
import { Repair, type RepairTarget } from './Repair'
import { IntegrityHistory, IntegrityPlan } from './IntegrityPlan'
import './integrity.css'

const endpoint='/storage/integrity'
const reasons={
  missing:['Objekt fehlt','Die referenzierte Datei fehlt im Binärspeicher.'],
  size:['Größe abweichend','Die Dateigröße stimmt nicht mit dem gespeicherten Wert überein.'],
  checksum:['Prüfsumme abweichend','Der Inhalt stimmt nicht mit der gespeicherten SHA-256-Prüfsumme überein.'],
  unreadable:['Nicht lesbar','Jarbor konnte das Objekt nicht vollständig lesen. Prüfe Datenträger und Zugriffsrechte.'],
  metadata:['Metadaten widersprüchlich','Die gespeicherten Angaben zu diesem Objekt sind widersprüchlich.']
}
type Issue={sha256:string,repo:string,path:string,trash:boolean,references:number,reason:keyof typeof reasons}
type Job={
  id:string,status:'running'|'cancelling'|'completed'|'cancelled'|'failed',started:string,finished:string|null,
  total:number,checked:number,bytesRead:number,errors:number,issues:Issue[],message:string
}
const active=(job?:Job|null)=>job?.status==='running'||job?.status==='cancelling'

// Only the lightweight job endpoint is polled. Idle pages must not keep sessions alive.
export function useIntegrity({api,info}:Workspace,deny:(reason:string)=>void){
  const [job,setJob]=useState<Job|null>()
  const [pending,wait]=useState(false)
  const [error,setError]=useState('')
  const [pollError,setPollError]=useState('')
  const [revision,reload]=useState(0)
  const request=useRef<AbortController|null>(null)
  const refresh=useCallback(()=>reload(r=>r+1),[])
  useEffect(()=>{
    if(info.role!=='admin'||pending)return
    let timer:number
    function pause(){
      clearTimeout(timer)
      request.current?.abort()
    }
    async function read(){
      pause()
      if(document.hidden)return
      const controller=new AbortController()
      request.current=controller
      try{
        const result=await api.get<{job:Job|null}>(endpoint,controller.signal)
        if(controller.signal.aborted)return
        setJob(result.job)
        setPollError('')
        if(active(result.job))timer=window.setTimeout(read,1500)
      }catch(e){
        if(controller.signal.aborted)return
        if(e instanceof RequestError&&(e.status===403||e.status===401))return deny(message(e))
        setPollError(message(e))
      }
    }
    void read()
    document.addEventListener('visibilitychange',read)
    return ()=>{pause();document.removeEventListener('visibilitychange',read)}
  },[api,info,pending,revision,deny])
  async function submit(){
    if(info.role!=='admin'||pending||pollError||job===undefined||job?.status==='cancelling')return
    const cancel=job?.status==='running'
    const url=cancel?endpoint+'/'+encodeURIComponent(job.id)+'/cancel':endpoint
    request.current?.abort()
    wait(true)
    setError('')
    try{
      setJob(await api.send<Job>('POST',url,{}))
    }catch(e){
      setError(message(e))
      if(e instanceof RequestError&&(e.status===403||e.status===401))deny(message(e))
    }finally{
      wait(false)
      refresh()
    }
  }
  const lock=pollError?'Prüfstatus unbekannt. Bitte aktualisiere die Integritätsprüfung.':
    job===undefined?'Prüfstatus wird geladen …':pending||active(job)?'Während der Integritätsprüfung ist die Bereinigung gesperrt.':''
  return {api,job,pending,error,pollError,lock,refresh,revision,submit,setError,deny}
}

function Issues({job,repaired,select,pending}:{
  job:Job,repaired:string[],select:(target:RepairTarget)=>void,pending:boolean
}){
  const [limit,show]=useState(5)
  const issues=useRef<HTMLDivElement>(null)
  const count=Math.min(limit,job.issues.length)
  useLayoutEffect(()=>{
    if(limit<=5)return
    const first=issues.current?.querySelectorAll('summary')[limit-10]
    first?.focus({preventScroll:true})
    first?.scrollIntoView({block:'start'})
  },[limit])
  return <div ref={issues} className="integrity-issues">
    <h3>Betroffene Binärobjekte</h3>
    <p className="hint">{job.errors===1?'Ein Fehler gefunden.':number(count)+' von '+number(job.errors)+' Fehlern angezeigt.'} Je Objekt siehst du einen Beispielpfad.
      {job.errors>job.issues.length&&<> Auch der JSON-Bericht enthält höchstens 100 Fehlerdetails.</>}</p>
    {job.issues.slice(0,limit).map(issue=><details key={issue.sha256}>
      <summary id={'issue-'+issue.sha256}>
        <strong>{reasons[issue.reason][0]}</strong>
        <code>{issue.repo}/{issue.path}</code>
        <span>{issue.trash?'Papierkorb':'Aktiv'}</span>
      </summary>
      <p>{reasons[issue.reason][1]}</p>
      <dl>
        <dt>Verweise</dt><dd>{number(issue.references)}</dd>
        <dt>Erwartete SHA-256</dt><dd><code>{issue.sha256}</code></dd>
      </dl>
      {job.status==='completed'&&['missing','size','checksum'].includes(issue.reason)&&
        <div className="repair-entry">
          {repaired.includes(issue.sha256)?
            <p className="hint" role="status">Repariert. Dieser Bericht zeigt den früheren Zustand. Starte zur Kontrolle eine neue Prüfung.</p>:
            <>
              <p className="hint">Aus einer geprüften Sicherung für alle Verweise wiederherstellen.</p>
              <Button className="secondary" disabled={pending} onClick={()=>select({...issue,report:job.id})}><Wrench/>Reparatur prüfen</Button>
            </>}
        </div>}
    </details>)}
    {count<job.issues.length&&<Button className="secondary" onClick={()=>show(n=>n+10)}>Weitere Fehler anzeigen</Button>}
  </div>
}

function state(job:Job|null|undefined,error:string){
  if(error)return {kind:'warning',icon:TriangleAlert,title:'Prüfstatus nicht aktuell'}
  if(job===undefined)return {kind:'empty',icon:CircleDashed,title:'Prüfstatus wird geladen …'}
  if(!job)return {kind:'empty',icon:CircleDashed,title:'Noch keine Prüfung'}
  switch(job.status){
    case 'running':return {kind:'running',icon:CircleDashed,title:'Prüfung läuft'}
    case 'cancelling':return {kind:'running',icon:CirclePause,title:'Abbruch angefordert'}
    case 'cancelled':return {kind:'warning',icon:CirclePause,title:'Prüfung abgebrochen · Teilergebnis'}
    case 'failed':return {kind:'error',icon:CircleX,title:'Prüfung fehlgeschlagen · Teilergebnis'}
    case 'completed':return job.errors?
      {kind:'warning',icon:TriangleAlert,title:'Prüfung mit Fehlern abgeschlossen'}:
      {kind:'done',icon:CircleCheck,title:job.total?'Prüfung ohne Fehler abgeschlossen':'Prüfung abgeschlossen · Keine referenzierten Objekte'}
  }
}

export function Integrity({check}:{check:ReturnType<typeof useIntegrity>}){
  const {job,api,pending,error,pollError,refresh,submit,setError,deny}=check
  const [target,select]=useState<RepairTarget>()
  const [repaired,mark]=useState<{report:string,objects:string[]}>()
  const {kind,icon:Icon,title}=state(job,pollError)
  const running=active(job)
  const finished=job&&!running
  const known=job&&job.total>0
  const current=!!target&&job?.id===target.report&&job.status==='completed'&&!pollError
  const objects=job&&repaired?.report===job.id?repaired.objects:[]
  function close(success:boolean,again:boolean){
    if(!target)return
    select(undefined)
    if(success&&current){
      mark({report:target.report,objects:[...objects,target.sha256]})
      if(again)void submit()
    }
    if(success||!current)requestAnimationFrame(()=>{
      const source=success&&!again&&current?document.getElementById('issue-'+target.sha256):null
      const focus=source||document.getElementById('storage-integrity')
      focus?.focus({preventScroll:true})
      focus?.scrollIntoView({block:'nearest'})
    })
  }
  return <section className="panel integrity" aria-labelledby="storage-integrity" data-job={job?.id}>
    <header>
      <div>
        <h2 tabIndex={-1} id="storage-integrity">Integritätsprüfung</h2>
        <p className="hint">Vergleicht Größe und SHA-256 für aktive Dateien, Cache und Papierkorb zum Prüfstart.
          Jedes Binärobjekt zählt einmal. Verwaiste Objekte bleiben ausgenommen.</p>
      </div>
      <div className="integrity-actions">
        {finished&&!pollError&&<ExportButton key={job.id} api={api} disabled={pending}
          url={'storage/integrity/'+encodeURIComponent(job.id)+'/export.json'}
          filename={'Jarbor-Integritaet-'+job.id+'.json'} label="JSON-Bericht" error={text=>{setError(text);if(text)refresh()}}/>}
        {pollError?<Button className="secondary" onClick={refresh}>Erneut versuchen</Button>:
          <Button className="secondary" busy={pending} disabled={job===undefined||job?.status==='cancelling'} onClick={submit}>
            {!pending&&(running?<X/>:<ShieldCheck/>)}{running?'Prüfung abbrechen':'Prüfung starten'}
          </Button>}
      </div>
    </header>
    <IntegrityPlan api={api} deny={deny} revision={check.revision} refresh={refresh}/>
    <div className="integrity-state" data-kind={kind} role="status">
      <Icon aria-hidden="true"/>
      <div>
        <strong>{title}</strong>
        {job?.message&&!pollError&&<p className="hint">{job.message}</p>}
      </div>
    </div>
    <ErrorNote text={pollError||error}/>
    {job&&!pollError&&<>
      {running&&<div className="integrity-progress">
        <strong>{known?'Binärobjekte prüfen':'Bestand wird erfasst …'}</strong>
        <span>{known?number(Math.floor(job.checked*1000/job.total)/10)+' %':'Gesamtzahl noch offen'}</span>
        <progress aria-label="Geprüfte Binärobjekte" value={known?job.checked:undefined} max={known?job.total:undefined}/>
      </div>}
      <div className="integrity-summary">
        <div><span>Geprüfte Objekte</span><strong>{known?number(job.checked)+' von '+number(job.total):number(job.checked)}</strong></div>
        <div><span>Gelesen</span><strong title={number(job.bytesRead)+' Byte'}>{bytes(job.bytesRead)}</strong></div>
        <div><span>Fehler</span><strong>{number(job.errors)}</strong></div>
      </div>
      <p className="hint">Beginn · {date(job.started)}{job.finished&&<> · Ende · {date(job.finished)}</>} ({zone})</p>
      {finished&&<p className="hint">Ein neuer Lauf ersetzt den aktuellen Befund. Die letzten 30 beendeten Prüfungen bleiben im Verlauf erhalten.</p>}
      {job.errors>0&&<Issues key={job.id} job={job} repaired={objects} select={select} pending={pending}/>}
    </>}
    <p className="hint">Die Prüfung liest lokal. Reparaturen erfordern eine separate Bestätigung.</p>
    <IntegrityHistory api={api} deny={deny} latest={finished?job.id:undefined}/>
    {target&&<Repair api={api} target={target} current={current} close={close} refresh={refresh} deny={deny}/>}
  </section>
}
