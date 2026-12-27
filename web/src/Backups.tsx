import {useIntent,PageSections} from './Guide'
import { useState, useEffect, useRef, type FormEvent } from 'react'
import { Archive, CalendarClock, CheckCircle2, CircleAlert, Clock3, FolderClosed, History, LoaderCircle, Pencil, ShieldCheck } from 'lucide-react'
import { message, watchVisible, type Session } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, bytes, number, type Workspace } from './shared'
import './backups.css'

type Item = {
  id:string,created:string,scheduled:boolean,bytes:number,objects:number,files:number,
  sha256:string,verified:string|null,valid:boolean|null,available:boolean
}
type Job = {
  id:string,action:'create'|'verify'|'restore',backupId:string,status:'running'|'success'|'failed',
  started:string,finished:string|null,message:string,target:string,scheduled:boolean
}
type Overview = {
  directory:string,restoreRoot:string,zone:string,windows:boolean,enabled:boolean,time:string,
  revision:string,nextRun:string|null,busy:boolean,jobs:Job[],items:Item[]
}
type Display = {data:Overview,stamp:(iso:string)=>string}
type RestoreRequest = {item:Item,confirmation:string}
type Submit = (request?:Item|RestoreRequest)=>Promise<Job>
const actionNames={create:'Sicherung',verify:'Integritätsprüfung',restore:'Wiederherstellung'}
const statusNames={running:'Läuft',success:'Erfolgreich',failed:'Fehlgeschlagen'}

function timestamp(zone:string){
  try{
    const fmt=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'medium',timeZone:zone})
    return (iso:string)=>fmt.format(new Date(iso))
  }catch{
    // Some JVM time zone names have no browser equivalent. Keep the explicit original offset.
    return (iso:string)=>iso
  }
}

function PlanEditor({data,api,busy,close,done,reload}:{
  data:Overview,api:Session,busy:boolean,close:()=>void,done:()=>void,reload:(latest:Overview)=>void
}){
  const [enabled,toggle]=useState(data.enabled)
  const [time,change]=useState(data.time)
  const [error,setError]=useState('')
  const [pending,wait]=useState(false)
  const valid=!enabled||/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||pending||!valid) return
    setError('')
    wait(true)
    try{
      await api.send('PUT','/backups/schedule',{enabled,time:enabled?time:data.time,revision:data.revision})
      done()
    }catch(e){
      setError(message(e))
      try{
        const latest=await api.get<Overview>('/backups')
        if(latest.revision!==data.revision){
          reload(latest)
          change(latest.time)
          toggle(latest.enabled)
          setError('Der Zeitplan hat sich geändert. Die aktuellen Einstellungen wurden neu geladen.')
        }
      }catch{ /* Keep the original error visible. */ }
    }
    finally{wait(false)}
  }
  return <Dialog title="Zeitplan bearbeiten" close={close} locked={pending}>
    <form className="stack backup-plan" onSubmit={submit}>
      <div className="segments" role="group" aria-label="Zeitplan">
        <Button aria-pressed={!enabled} disabled={pending} onClick={()=>toggle(false)}>Aus</Button>
        <Button aria-pressed={enabled} disabled={pending} onClick={()=>toggle(true)}>Täglich</Button>
      </div>
      {enabled?<div>
        <label htmlFor="backup-time">Uhrzeit</label>
        <input id="backup-time" type="time" step={60} value={time} onChange={e=>change(e.target.value)}
          required disabled={pending} aria-describedby="zone"/>
        <p className="hint" id="zone">Serverzeit · {data.zone}</p>
      </div>:<p>Jarbor erstellt nur auf Anforderung neue Sicherungen.</p>}
      <p className="hint">Vorhandene Sicherungen bleiben erhalten. Halte genügend Platz im Sicherungsordner frei.</p>
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={pending} onClick={close}>Abbrechen</Button>
        <Button type="submit" className="primary" busy={pending} disabled={busy||!valid||(enabled===data.enabled&&(!enabled||time===data.time))}>Speichern</Button>
      </footer>
    </form>
  </Dialog>
}

function CopyValue({value,label}:{value:string,label:string}){
  return <div className="backup-value">
    <code>{value}</code>
    <CopyButton text={value} label={label+' kopieren'} compact/>
  </div>
}

function Startup({target,windows}:{target:string,windows:boolean}){
  return <div className="startup">
    <p>Jarbor startet die Kopie nicht automatisch. Für einen Wechsel auf dem Server sind diese Schritte erforderlich.</p>
    <ol>
      <li><strong>Zuerst die laufende Instanz stoppen.</strong></li>
      <li>Für den neuen Start <code>DEPOT_DATA</code> auf dieses Datenverzeichnis setzen.
        <CopyValue label="Zielpfad" value={target}/>
        <p className="access-warning">Die Kopie liegt unter dem bisherigen Datenordner. Dieser übergeordnete Ordner muss erhalten bleiben.</p>
      </li>
      <li>Die Umgebungsvariable <code>DEPOT_JDBC</code> für den neuen Start entfernen.</li>
      <li>Jarbor im Installationsordner mit <code>{windows?'Jarbor.cmd':'./jarbor'}</code> starten und die wiederhergestellten Daten prüfen.</li>
    </ol>
    <p className="hint">Sicherungsplan und automatische Bereinigung sind in der Kopie ausgeschaltet.</p>
  </div>
}

function Verification({item,stamp}:{item:Item,stamp:Display['stamp']}){
  return <div className="backup-verification">
    {!item.available?<span className="tag warning"><CircleAlert/>Nicht verfügbar</span>:
      item.valid===true?<span className="tag"><CheckCircle2/>Geprüft</span>:
      item.valid===false?<span className="tag warning"><CircleAlert/>Fehlgeschlagen</span>:
      <span className="hint">Nicht geprüft</span>}
    {item.verified&&<span className="hint">{stamp(item.verified)}</span>}
  </div>
}

function JobStatus({job}:{job:Job}){
  return <span className={'job-status '+job.status}>
    {job.status==='running'?<LoaderCircle className="spin"/>:job.status==='failed'?<CircleAlert/>:<CheckCircle2/>}
    {statusNames[job.status]}
  </span>
}

function RestoreWizard({data,stamp,item,busy,submit,close,pollError}:Display & {
  item:Item,busy:boolean,submit:Submit,close:()=>void,pollError:string
}){
  const [stage,setStage]=useState<1|2|3>(1)
  const [confirmation,type]=useState('')
  const [current,track]=useState<Job>()
  const [pending,wait]=useState(false)
  const [error,setError]=useState('')
  const title=useRef<HTMLHeadingElement>(null)
  const job=data.jobs.find(j=>j.id===current?.id)||current
  const working=job?.status==='running'
  const restore=job?.action==='restore'
  const ready=item.valid===true&&item.available
  const valid=ready&&!busy&&!pending&&confirmation==='WIEDERHERSTELLEN'
  const success=restore&&job.status==='success'&&job.target
  useEffect(()=>{
    title.current?.focus({preventScroll:true})
    title.current?.closest('dialog')?.scrollTo(0,0)
  },[stage])
  function back(){
    setStage(1)
    type('')
    setError('')
    track(undefined)
  }
  async function start(e:FormEvent){
    e.preventDefault()
    if(busy||pending||stage===3||!item.available||(stage===2&&!valid)) return
    if(stage===1&&ready){setStage(2);return}
    wait(true)
    setError('')
    try{
      const started=await submit(stage===2?{item,confirmation}:item)
      track(started)
      if(stage===2) setStage(3)
    }catch(e){type('');setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Sicherung wiederherstellen" wide close={close} locked={pending}>
    <form className="stack restore-wizard" onSubmit={start}>
      <div>
        <span className="hint">Schritt {stage} von 3</span>
        <h3 ref={title} tabIndex={-1}>{stage===1?'Sicherung prüfen':stage===2?'Neues Ziel bestätigen':
          success?'Kopie erstellt':working?'Kopie wird erstellt':'Wiederherstellung fehlgeschlagen'}</h3>
      </div>
      <p className="restore-note">Die laufende Instanz bleibt unverändert.</p>
      {stage===1&&<>
        <dl className="backup-facts">
          <dt>Erstellt</dt><dd>{stamp(item.created)} · {data.zone}</dd>
          <dt>Sicherungs-ID</dt><dd><code>{item.id}</code></dd>
          <dt>Umfang</dt><dd>{bytes(item.bytes)} · {number(item.files)} Dateien · {number(item.objects)} Binärobjekte</dd>
          <dt>SHA-256</dt><dd><CopyValue value={item.sha256} label="SHA-256"/></dd>
          <dt>Integrität</dt><dd><Verification item={item} stamp={stamp}/></dd>
        </dl>
        <p>{!item.available?'Diese Sicherung ist nicht verfügbar.':ready?
          'Die Integritätsprüfung war erfolgreich. Prüfe im nächsten Schritt den Speicherort der Kopie.':
          'Für die Wiederherstellung ist eine erfolgreiche Integritätsprüfung erforderlich.'}</p>
      </>}
      {stage===2&&<>
        <div>
          <strong>Neues Datenverzeichnis</strong>
          <p>Jarbor legt für die Sicherung vom {stamp(item.created)} ein eigenes Unterverzeichnis mit der Auftrags-ID an.</p>
          <CopyValue label="Basisordner" value={data.restoreRoot}/>
          <p className="hint">Sicherungs-ID · <code>{item.id}</code></p>
        </div>
        <p className="access-warning">Die Kopie enthält die Benutzerkonten und gültigen Zugriffstokens des gesicherten Stands. Der Sicherungsplan und die automatische Bereinigung sind dort ausgeschaltet. Es erfolgt kein automatischer Wechsel.</p>
        <p>Der bisherige Abrufverlauf ist von der Sicherung ausgeschlossen. Die Kopie erfasst ihre Abrufe ab dem ersten Start.</p>
        <p>Die Kopie enthält keine verwaisten Binärobjekte. Sie übernimmt die gesicherte Haltefrist. Für ältere Sicherungen bis Format 3 gelten sieben Tage.</p>
        <div>
          <label htmlFor="restore-confirm">Bestätigung</label>
          <p className="hint" id="restore-hint">Gib <strong>WIEDERHERSTELLEN</strong> ein, um die Kopie zu erstellen.</p>
          <input id="restore-confirm" autoComplete="off" spellCheck={false} aria-describedby="restore-hint" value={confirmation}
            required disabled={pending||busy} onChange={e=>type(e.target.value)}/>
        </div>
        {!ready&&<ErrorNote text="Die Sicherung muss erneut geprüft werden."/>}
      </>}
      {success&&<Startup target={job.target} windows={data.windows}/>}
      {job&&!success&&<div className="backup-progress" role="status">
        <JobStatus job={job}/>
        <p>{job.message}</p>
        {working&&<p className="hint">Du kannst diesen Dialog schließen. Der Auftrag läuft auf dem Server weiter.</p>}
      </div>}
      <ErrorNote text={error||pollError}/>
      <footer>
        <Button className="secondary" disabled={pending} onClick={close}>{success?'Fertig':working||stage===3?'Zum Verlauf':'Abbrechen'}</Button>
        {stage===2&&<Button className="secondary" disabled={pending} onClick={back}>Zurück</Button>}
        {stage===1&&!working&&<Button className="primary" type="submit" disabled={busy||!item.available} busy={pending}>{ready?'Weiter':'Jetzt prüfen'}</Button>}
        {stage===2&&<Button className="primary" type="submit" disabled={!valid} busy={pending}>Kopie erstellen</Button>}
        {stage===3&&!working&&!success&&<Button className="secondary" onClick={back}>Erneut prüfen</Button>}
      </footer>
    </form>
  </Dialog>
}

function Summary({data,stamp,edit,busy}:Display & {edit:()=>void,busy:boolean}){
  const latest=data.items[0]
  return <section className="panel backup-summary">
    <div className="backup-state">
      <h2><Archive/>Letzte Sicherung</h2>
      <strong>{latest?stamp(latest.created):'Noch keine Sicherung'}</strong>
      {latest&&<p className="hint">{bytes(latest.bytes)} · {latest.scheduled?'Geplant':'Manuell'}{!latest.available?' · Nicht verfügbar':''}</p>}
    </div>
    <div className="backup-state">
      <h2><CalendarClock/>Zeitplan</h2>
      <strong>{data.enabled?'Täglich um '+data.time+' Uhr':'Aus'}</strong>
      <p className="hint">Serverzeit · {data.zone}</p>
      {data.enabled&&<p className="hint">Nächster Termin · {data.nextRun?stamp(data.nextRun):'Noch nicht bekannt'}</p>}
      <Button className="secondary" disabled={busy} onClick={edit}><Pencil/>Zeitplan bearbeiten</Button>
      <a href="#maintenance?action=plans">Alle Wartungszeiten vergleichen</a>
    </div>
    <div className="backup-path">
      <h2><FolderClosed/>Sicherungsordner</h2>
      <CopyValue label="Sicherungsordner" value={data.directory}/>
      <p className="hint">Die Sicherung enthält Zugangsdaten. Sichere ZIP und zugehörige JSON-Datei gemeinsam extern und schütze beide vor unbefugtem Zugriff.</p>
      <p className="hint">Der Abrufverlauf gehört nicht zur Sicherung. Benötigte Einzelberichte kannst du unter <a href="#retrievals">Abrufe</a> speichern.</p>
    </div>
  </section>
}

function Archives({data,stamp,busy,verify,restore}:Display & {busy:boolean,verify:(item:Item)=>void,restore:(item:Item)=>void}){
  return <section className="panel archive-panel">
    <header><h2 tabIndex={-1} id="backups-archives">Sicherungsverlauf</h2><p className="hint">Neueste zuerst · Serverzeit {data.zone}. Die Wiederherstellung setzt eine erfolgreiche Prüfung voraus.</p></header>
    {!data.items.length?<Empty icon={Archive} title="Noch keine Sicherungen">
      <p>Erstelle eine Sicherung oder richte den täglichen Zeitplan ein.</p>
    </Empty>:<table className="archives">
      <thead><tr><th>Erstellt</th><th>Größe</th><th>Integritätsprüfung</th><th aria-label="Aktionen"/></tr></thead>
      <tbody>{data.items.map(item=><tr key={item.id} data-backup={item.id}>
        <td>
          <strong>{stamp(item.created)}</strong>
          <span className="hint">{item.scheduled?'Geplant':'Manuell'}</span>
          <details>
            <summary>Details</summary>
            <span className="hint">Sicherungs-ID</span>
            <CopyValue label="Sicherungs-ID" value={item.id}/>
            <span className="hint">Dateien im Sicherungsordner</span>
            <code>{item.id}.zip</code><br/><code>{item.id}.json</code>
            <span className="hint">{number(item.files)} Dateien · {number(item.objects)} Binärobjekte</span>
            <span className="hint">SHA-256</span>
            <CopyValue label="SHA-256" value={item.sha256}/>
          </details>
        </td>
        <td data-label="Größe">{bytes(item.bytes)}</td>
        <td data-label="Integritätsprüfung"><Verification item={item} stamp={stamp}/></td>
        <td className="actions">
          <div className="backup-actions">
            <Button className="secondary" disabled={busy||!item.available} onClick={()=>verify(item)}><ShieldCheck/>Prüfen</Button>
            <Button className="secondary" disabled={busy||!item.available||item.valid!==true} onClick={()=>restore(item)}><History/>Wiederherstellen</Button>
          </div>
        </td>
      </tr>)}</tbody>
    </table>}
  </section>
}

function JobLog({data,stamp,open}:Display & {open:(target:string)=>void}){
  return <section className="panel archive-panel job-log">
    <header><h2 tabIndex={-1} id="backups-jobs">Aufträge</h2><p className="hint">Sicherungen, Prüfungen und Wiederherstellungen</p></header>
    {!data.jobs.length?<Empty icon={Clock3} title="Noch keine Aufträge"/>:
      <table className="backup-jobs">
        <thead><tr><th>Auftrag</th><th>Beginn</th><th>Status</th><th>Ergebnis</th></tr></thead>
        <tbody>{data.jobs.map(job=><tr key={job.id} data-job={job.id}>
          <td><strong>{actionNames[job.action]}</strong><span className="hint">{job.scheduled?'Geplant':'Manuell'}</span>
            <details><summary>Details</summary>
              <span className="hint">Auftrags-ID</span><code>{job.id}</code>
              {job.backupId&&<><span className="hint">Sicherungs-ID</span><code>{job.backupId}</code></>}
              {job.finished&&<><span className="hint">Abschluss</span>{stamp(job.finished)}</>}
            </details>
          </td>
          <td data-label="Beginn">{stamp(job.started)}</td>
          <td data-label="Status"><JobStatus job={job}/></td>
          <td data-label="Ergebnis"><div>
            {job.message}
            {job.action==='restore'&&job.target&&job.status==='success'&&<Button className="secondary" onClick={()=>open(job.target)}>Startanleitung</Button>}
          </div></td>
        </tr>)}</tbody>
      </table>}
  </section>
}

export function Backups({api,info,notify,refresh:refreshWorkspace}:Workspace){
  const [data,setData]=useState<Overview>()
  const [pollError,setPollError]=useState('')
  const [error,setError]=useState('')
  const [pending,wait]=useState(false)
  const [editing,edit]=useState<Overview>()
  const [selection,select]=useState<Item>()
  const [target,open]=useState('')
  const [revision,reload]=useState(0)
  const submitting=useRef(false)
  const activeJob=useRef('')
  const attached=useRef(true)
  useEffect(()=>{
    attached.current=true
    return ()=>{attached.current=false}
  },[])
  useEffect(()=>{
    if(info.role!=='admin') return
    return watchVisible(async signal=>{
      let delay=5000
      try{
        const result=await api.get<Overview>('/backups',signal)
        if(signal.aborted) return delay
        setData(result)
        setPollError('')
        if(activeJob.current&&result.jobs.some(job=>job.id===activeJob.current&&job.status!=='running')){
          activeJob.current=''
          refreshWorkspace()
        }
        delay=result.busy||result.jobs.some(j=>j.status==='running')?1200:30000
      }catch(e){if(!signal.aborted) setPollError(message(e))}
      return delay
    })
  },[api,info,revision])
  const latest=data?.jobs[0]
  useIntent('backups',action=>{
    if(action==='schedule'){
      if(busy)notify('Warte, bis der laufende Auftrag abgeschlossen ist.')
      else edit(data)
    }
  },!!data,action=>action==='schedule')
  const busy=pending||!!data?.busy||!!pollError||!!data?.jobs.some(j=>j.status==='running')
  const refresh=()=>reload(r=>r+1)
  const submit:Submit=async request=>{
    if(busy||submitting.current) throw Error('Ein anderer Auftrag läuft bereits.')
    submitting.current=true
    setError('')
    wait(true)
    try{
      const restore=request&&'item' in request
      const item=restore?request.item:request
      const path='/backups'+(item?'/'+encodeURIComponent(item.id)+(restore?'/restore':'/verify'):'')
      const body=restore?{sha256:request.item.sha256,confirm:request.confirmation}:{}
      const job=await api.send<Job>('POST',path,body)
      if(attached.current){
        activeJob.current=job.id
        setData(previous=>previous&&({...previous,busy:job.status==='running',jobs:[job,...previous.jobs.filter(j=>j.id!==job.id)]}))
        notify('Auftrag angenommen.')
      }
      return job
    }finally{
      submitting.current=false
      if(attached.current){wait(false);refresh()}
    }
  }
  const run=(item?:Item)=>{void submit(item).catch(e=>{if(attached.current) setError(message(e))})}
  const current=selection&&data?.items.find(i=>i.id===selection.id)
  const stamp=timestamp(data?.zone||'UTC')
  return <>
    <Heading title="Sicherungen" subtitle="Sicherungen erstellen, prüfen und als separate Instanz wiederherstellen.">
      <Button className="primary" busy={pending} disabled={!data||busy} onClick={()=>run()}><Archive/>Jetzt sichern</Button>
    </Heading>
    {data&&<PageSections page="backups"/>}
    <div className="backups stack">
      {pollError&&<div className="backup-retry">
        <ErrorNote text={pollError}/><Button className="secondary" onClick={refresh}>Erneut versuchen</Button>
      </div>}
      <ErrorNote text={error}/>
      {!data?!pollError&&<div className="panel"><Empty icon={Archive} title="Sicherungen werden geladen …"/></div>:<>
        <Summary data={data} stamp={stamp} busy={busy} edit={()=>edit(data)}/>
        {latest&&<div className={'panel latest-job '+latest.status} role="status">
          <div><strong>{actionNames[latest.action]}</strong><JobStatus job={latest}/></div>
          <p>{latest.message||stamp(latest.started)}</p>
          {latest.action==='restore'&&latest.status==='success'&&latest.target&&
            <Button className="secondary" onClick={()=>open(latest.target)}>Startanleitung</Button>}
        </div>}
        <Archives data={data} stamp={stamp} busy={busy} verify={run} restore={select}/>
        <JobLog data={data} stamp={stamp} open={open}/>
        {editing&&<PlanEditor data={editing} api={api} busy={busy} reload={latest=>{edit(latest);refresh()}} close={()=>edit(undefined)}
          done={()=>{edit(undefined);notify('Zeitplan gespeichert.');refresh();refreshWorkspace()}}/>}
        {selection&&<RestoreWizard data={data} stamp={stamp}
          item={current&&current.sha256===selection.sha256?current:{...selection,available:false}}
          close={()=>select(undefined)} busy={busy} submit={submit} pollError={pollError}/>}
        {target&&<Dialog title="Startanleitung" close={()=>open('')} wide>
          <Startup target={target} windows={data.windows}/>
          <footer><Button className="primary" onClick={()=>open('')}>Fertig</Button></footer>
        </Dialog>}
      </>}
    </div>
  </>
}
