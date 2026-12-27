import {useEffect, useRef, useState, type FormEvent} from 'react'
import {Archive, ArrowRight, CalendarClock, CalendarX, CheckCircle2, CircleAlert, CircleSlash, Clock3, Eraser, History, Play, ShieldCheck, TriangleAlert} from 'lucide-react'
import {RequestError, message, type Session} from './api'
import {PageSections, useIntent} from './Guide'
import {useLive} from './NotificationBell'
import {Button, Dialog, Empty, ErrorNote, Heading, number, type Workspace} from './shared'
import './maintenance.css'

const tasks={
  backup:{name:'Sicherung',icon:Archive,path:'/backups/schedule',href:'#backups?action=jobs',link:'Aufträge'},
  integrity:{name:'Integritätsprüfung',icon:ShieldCheck,path:'/storage/integrity/schedule',href:'#storage?action=integrity',link:'Prüfberichte'},
  cleanup:{name:'Bereinigung',icon:Eraser,path:'/storage/retention',href:'#storage?action=cleanup',link:'Speicher'}
}
const actions={create:'Sicherung',verify:'Archivprüfung',restore:'Wiederherstellung',check:'Integritätsprüfung',
  trash:'Papierkorb leeren',orphans:'Verwaiste Objekte',auto:'Bereinigung'}
const statuses={running:'Läuft',success:'Erfolgreich',failed:'Fehlgeschlagen',cancelled:'Abgebrochen',warning:'Mit Befund',missed:'Verpasst'}
const statusIcons={running:Clock3,success:CheckCircle2,failed:CircleAlert,cancelled:CircleSlash,warning:TriangleAlert,missed:CalendarX}
const modes={off:'Aus',hourly:'Stündlich',daily:'Täglich',weekly:'Wöchentlich'}
const weekdays=['','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag']
type Task=keyof typeof tasks
type Mode=keyof typeof modes
type Plan={task:Task,enabled:boolean,revision:string,frequency:Exclude<Mode,'off'>,time:string,weekday:number,
  next:string|null,days:number,orphanDays:number}
type Run={id:string,task:Task,action:keyof typeof actions,status:keyof typeof statuses,scheduled:boolean,
  started:string,finished:string|null,summary:string}
type Overview={time:string,zone:string,plans:Plan[],runs:Run[]}
type Stamp=(iso:string)=>string

function formatter(zone:string,seconds=false):Stamp{
  try{
    const format=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:seconds?'medium':'short',timeZone:zone})
    return iso=>format.format(new Date(iso))
  }catch{
    // Unknown server zones retain the offset of the supplied timestamp.
    return iso=>iso
  }
}
function duration(run:Run,now:string){
  const seconds=Math.max(0,Math.floor((Date.parse(run.finished??now)-Date.parse(run.started))/1000))
  if(seconds<60)return seconds===0?'< 1 s':seconds+' s'
  if(seconds<3600)return Math.floor(seconds/60)+' min '+seconds%60+' s'
  return Math.floor(seconds/3600)+' h '+Math.floor(seconds%3600/60)+' min'
}
function rhythm(p:Plan){
  if(!p.enabled)return 'Automatik aus'
  if(p.frequency==='hourly')return 'Stündlich'
  return (p.weekday?weekdays[p.weekday]:'Täglich')+' um '+p.time
}
function overlaps(plan:Plan,plans:Plan[]){
  if(!plan.enabled)return []
  return plans.filter(other=>{
    if(other.task===plan.task||!other.enabled)return false
    if(plan.next&&other.next&&Date.parse(plan.next)===Date.parse(other.next))return true
    return plan.frequency!=='hourly'&&other.frequency!=='hourly'&&plan.time===other.time&&
      (!plan.weekday||!other.weekday||plan.weekday===other.weekday)
  }).map(other=>tasks[other.task].name)
}
const afterDays=(value:number)=>value===1?'einem Tag':number(value)+' Tagen'

type ModalProps={api:Session,data:Overview,stale:boolean,close:()=>void,refresh:()=>void,done:(note:string)=>void}

function Editor({initial,api,data,stale,close,refresh,done,reload}:ModalProps&{initial:Plan,reload:(plan:Plan)=>void}){
  const {task,revision}=initial
  const cleanup=task==='cleanup'
  const [mode,setMode]=useState<Mode>(initial.enabled?initial.frequency:'off')
  const [time,setTime]=useState(initial.time)
  const [weekday,setWeekday]=useState(initial.weekday||1)
  const [keep,setKeep]=useState(initial.days?String(initial.days):'')
  const [hold,setHold]=useState(String(initial.orphanDays))
  const [confirmation,setConfirmation]=useState('')
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [conflict,block]=useState(false)
  const group=useRef<HTMLDivElement>(null)
  const fault=useRef<HTMLDivElement>(null)
  const locked=busy||conflict||stale
  const enabled=mode!=='off'
  const scheduled=mode==='daily'||mode==='weekly'
  const days=cleanup&&enabled?Number(keep):0
  const orphanDays=Number(hold)
  const confirm=cleanup&&(enabled||initial.orphanDays!==orphanDays)
  const draft:Plan={...initial,enabled,days,orphanDays,frequency:enabled?mode:initial.frequency,
    time:scheduled?time:initial.time,weekday:!enabled?initial.weekday:mode==='weekly'?weekday:0,next:null}
  const changed=initial.enabled!==enabled||initial.frequency!==draft.frequency||initial.time!==draft.time||
    initial.weekday!==draft.weekday||initial.days!==days||initial.orphanDays!==orphanDays
  const inRange=(v:number)=>Number.isInteger(v)&&v>=1&&v<=3650
  const valid=changed&&(!scheduled||/^([01]\d|2[0-3]):[0-5]\d$/.test(time))&&
    (!cleanup||inRange(orphanDays)&&(!enabled||inRange(days)))&&(!confirm||confirmation==='AKTIVIEREN')
  const same=overlaps(draft,data.plans)
  const reason=error||(stale?'Die Pläne sind derzeit nicht aktuell. Bitte schließe den Dialog und lade die Wartung erneut.':
    conflict?'Der Zeitplan wurde inzwischen geändert. Beim Laden der aktuellen Werte wird dein Entwurf verworfen.':'')
  useEffect(()=>{
    if(reason)fault.current?.focus()
    else group.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()
  },[reason])
  async function submit(event:FormEvent){
    event.preventDefault()
    if(busy||stale||(!conflict&&!valid))return
    wait(true)
    warn('')
    try{
      if(conflict){
        const latest=await api.get<Overview>('/maintenance')
        const plan=latest.plans.find(item=>item.task===task)
        if(!plan)throw Error('Zeitplan nicht verfügbar.')
        reload(plan)
        refresh()
        return
      }
      const body=cleanup?{revision,days,orphanDays,time:draft.time,weekday:draft.weekday,frequency:draft.frequency,
        ...(confirm&&{confirm:confirmation})}:{revision,enabled,time:draft.time,...(task==='integrity'&&{weekday:draft.weekday})}
      await api.send('PUT',tasks[task].path,body)
      done('Zeitplan gespeichert · '+tasks[task].name)
    }catch(error){
      setConfirmation('')
      if(error instanceof RequestError&&error.status===409)block(true)
      else warn(message(error))
      if(error instanceof RequestError&&[401,403].includes(error.status))refresh()
    }finally{wait(false)}
  }
  return <Dialog title={'Zeitplan · '+tasks[task].name} close={close} locked={busy}>
    <form className="stack maintenance-editor" onSubmit={submit}
      onChange={event=>{if((event.target as HTMLElement).id!=='maintenance-confirm')setConfirmation('')}}>
      {reason&&<div ref={fault} tabIndex={-1}><ErrorNote text={reason}/></div>}
      <div className="segments" ref={group} role="group" aria-label="Rhythmus">
        {(Object.keys(modes) as Mode[]).filter(key=>key==='off'||key==='daily'||(key==='hourly'?cleanup:task!=='backup'))
          .map(key=><Button key={key} aria-pressed={mode===key} disabled={locked} onClick={()=>{
            if(mode!==key){setMode(key);setConfirmation('')}
          }}>{modes[key]}</Button>)}
      </div>
      {scheduled&&<div className="maintenance-fields">
        {mode==='weekly'&&<label><span>Wochentag</span>
          <select id="maintenance-weekday" value={weekday} disabled={locked} onChange={e=>setWeekday(Number(e.target.value))}>
            {weekdays.slice(1).map((name,i)=><option value={i+1} key={name}>{name}</option>)}
          </select>
        </label>}
        <label><span>Uhrzeit</span><input id="maintenance-time" type="time" required step={60} value={time}
          disabled={locked} aria-describedby="maintenance-zone" onChange={e=>setTime(e.target.value)}/></label>
      </div>}
      {scheduled&&<p id="maintenance-zone" className="hint">Serverzeit · {data.zone}</p>}
      {mode==='hourly'&&<p>{initial.enabled&&initial.frequency==='hourly'?'Der nächste Termin bleibt erhalten.':
        'Der erste Lauf beginnt eine Stunde nach dem Aktivieren.'} Weitere Läufe folgen stündlich.</p>}
      {same.length>0&&<p className="access-warning" role="status">Gleiche Startzeit wie {same.join(' und ')}. Wähle möglichst unterschiedliche Zeiten.</p>}
      {!enabled&&<p>{cleanup?'Jarbor löscht nichts automatisch.':'Nur manuelle Starts.'} Laufende Aufträge bleiben aktiv.</p>}
      {enabled&&task==='integrity'&&<p>Jeder Lauf ersetzt den aktuellen Befund. Ältere Prüfberichte bleiben im Verlauf lesbar. Reparaturen startest du separat.</p>}
      {enabled&&task==='backup'&&<p>Die Sicherung läuft täglich. Vorhandene Archive bleiben erhalten. Achte auf genügend freien Speicher.</p>}
      {cleanup&&<>
        <div className="maintenance-fields">
          {enabled&&<label><span>Papierkorb (Tage)</span><input id="maintenance-days" type="number" min={1} max={3650}
            step={1} required disabled={locked} value={keep} aria-describedby="maintenance-keep" onChange={e=>setKeep(e.target.value)}/></label>}
          <label><span>Haltefrist (Tage)</span><input id="maintenance-orphan-days" type="number" min={1} max={3650}
            step={1} required disabled={locked} value={hold} aria-describedby="maintenance-hold" onChange={e=>setHold(e.target.value)}/></label>
        </div>
        {enabled&&<p className="access-warning" id="maintenance-keep">Jarbor entfernt abgelaufene Papierkorbeinträge und ungeschützte verwaiste Objekte in allen Repositories endgültig. Bei weniger als einer Stunde Verspätung holt Jarbor den Lauf nach. Danach gilt er als verpasst.</p>}
        <p id="maintenance-hold" className="hint">Die Haltefrist beginnt, sobald kein Verweis auf das Binärobjekt mehr besteht. Bei unbekannten Objekten zählt die erste Erfassung. Jede Frist erlaubt 1 bis 3.650 volle Tage.</p>
        {inRange(orphanDays)&&orphanDays<initial.orphanDays&&<p className="access-warning">Die bisherige Haltefrist von {afterDays(initial.orphanDays)} wird kürzer. Bereits verwaiste Objekte können sofort zur Löschung freigegeben sein.</p>}
        {confirm&&!enabled&&<p className="hint">Du bestätigst damit nur die neue Haltefrist. Die Automatik bleibt aus.</p>}
        {confirm&&<label><span>Zur Bestätigung AKTIVIEREN eingeben</span>
          <input id="maintenance-confirm" autoComplete="off" spellCheck={false} required disabled={locked}
            value={confirmation} onChange={e=>setConfirmation(e.target.value)}/>
        </label>}
      </>}
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit" busy={busy} disabled={stale||(!conflict&&!valid)}>
          {conflict?'Aktuelle Werte laden':'Speichern'}
        </Button>
      </footer>
    </form>
  </Dialog>
}

type ManualTask=Exclude<Task,'cleanup'>
function Start({task,api,stale,data,close,done,refresh}:ModalProps&{task:ManualTask}){
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const running=data.runs.some(run=>run.task===task&&run.status==='running')
  async function submit(){
    if(stale||busy||running)return
    wait(true)
    warn('')
    try{
      await api.send('POST',task==='backup'?'/backups':'/storage/integrity',{})
      done('Auftrag angenommen · '+tasks[task].name)
    }catch(error){
      warn(message(error))
      refresh()
    }finally{wait(false)}
  }
  return <Dialog title={tasks[task].name+' starten'} close={close} locked={busy}>
    <div className="stack maintenance-editor">
      <p>{task==='backup'?'Jarbor erstellt ein neues Sicherungsarchiv. Vorhandene Archive bleiben erhalten.':
        'Jarbor prüft den Binärspeicher und ersetzt den aktuellen Befund. Es erfolgt keine automatische Reparatur.'}</p>
      <p className="hint">Der Zeitplan bleibt unverändert. Verfolge den Auftrag im Verlauf.</p>
      <ErrorNote text={error||(stale?'Der aktuelle Stand fehlt. Bitte lade die Wartung erneut.':running?'Ein Auftrag läuft bereits.':'')}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" busy={busy} disabled={stale||running} onClick={submit}>Jetzt starten</Button>
      </footer>
    </div>
  </Dialog>
}

function Agenda({data,stale,edit,start}:{data:Overview,stale:boolean,edit:(plan:Plan)=>void,start:(task:ManualTask)=>void}){
  const stamp=formatter(data.zone)
  const next=(plan:Plan)=>plan.enabled&&plan.next?Date.parse(plan.next):Infinity
  const plans=[...data.plans].sort((a,b)=>next(a)-next(b))
  return <section className="panel maintenance-plans" aria-labelledby="maintenance-plans">
    <header><div>
      <h2 tabIndex={-1} id="maintenance-plans">Zeitpläne</h2>
      <p className="hint">Nächste Termine in Serverzeit · {data.zone}</p>
    </div></header>
    <ol>{plans.map(plan=>{
      const {task}=plan
      const {name,icon:Icon}=tasks[task]
      const running=data.runs.some(run=>run.task===task&&run.status==='running')
      const same=overlaps(plan,plans)
      const overdue=next(plan)<=Date.parse(data.time)
      return <li key={task} className="maintenance-task" data-kind={task} data-enabled={plan.enabled}>
        <div className="maintenance-slot">
          <strong>{!plan.enabled?'Kein Termin':plan.next?<time dateTime={plan.next}>{stamp(plan.next)}</time>:'Termin offen'}</strong>
          <span className="hint">{overdue&&'Ausstehend · '}{rhythm(plan)}</span>
        </div>
        <div className="maintenance-symbol" aria-hidden="true"><Icon/></div>
        <div className="maintenance-name">
          <h3>{name}</h3>
          <span className="hint">{running?'Auftrag läuft':task==='backup'?'Daten und Dateien sichern':
            task==='integrity'?'Größe und Prüfsummen prüfen':
              (plan.enabled?'Papierkorb nach '+afterDays(plan.days)+' · ':'')+'Haltefrist '+number(plan.orphanDays)+(plan.orphanDays===1?' Tag':' Tage')}</span>
          {same.length>0&&<p className="maintenance-overlap"><TriangleAlert aria-hidden="true"/>Gleiche Startzeit wie {same.join(' und ')}</p>}
        </div>
        <div className="maintenance-actions">
          <Button className="secondary" disabled={stale} aria-label={'Zeitplan bearbeiten · '+name} onClick={()=>edit(plan)}>
            <CalendarClock/>Zeitplan bearbeiten
          </Button>
          {task==='cleanup'?<a href={tasks.cleanup.href}>Bereinigung prüfen<ArrowRight/></a>:
            <Button className="secondary" aria-label={'Jetzt starten · '+name} disabled={stale||running} onClick={()=>start(task)}>
              <Play/>Jetzt starten
            </Button>}
        </div>
      </li>
    })}</ol>
  </section>
}

const pageSize=10
function RunHistory({data}:{data:Overview}){
  const [task,filterTask]=useState('')
  const [status,filterStatus]=useState('')
  const [trigger,filterTrigger]=useState('')
  const [limit,show]=useState(pageSize)
  const list=useRef<HTMLOListElement>(null)
  const stamp=formatter(data.zone,true)
  const filtered=data.runs.filter(run=>(!task||run.task===task)&&(!status||run.status===status)&&
    (!trigger||(run.scheduled?'scheduled':'manual')===trigger))
  const active=!!(task||status||trigger)
  useEffect(()=>{
    if(limit>pageSize)list.current?.children[limit-pageSize]?.querySelector('a')?.focus()
  },[limit])
  return <section className="panel maintenance-history" aria-labelledby="maintenance-history">
    <header><div>
      <h2 tabIndex={-1} id="maintenance-history">Verlauf</h2>
      <p className="hint">Bis zu 100 Aufträge, davon höchstens 30 abgeschlossene Prüfberichte · Serverzeit {data.zone}</p>
    </div><span className="hint" role="status">{number(Math.min(filtered.length,limit))} von {number(filtered.length)} angezeigt</span></header>
    <div className="maintenance-filters">
      <label><span>Aufgabe</span><select value={task} onChange={e=>{filterTask(e.target.value);show(pageSize)}}>
        <option value="">Alle Aufgaben</option>
        {Object.entries(tasks).map(([key,{name}])=><option key={key} value={key}>{name}</option>)}
      </select></label>
      <label><span>Status</span><select value={status} onChange={e=>{filterStatus(e.target.value);show(pageSize)}}>
        <option value="">Alle Status</option>
        {Object.entries(statuses).map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select></label>
      <label><span>Auslöser</span><select value={trigger} onChange={e=>{filterTrigger(e.target.value);show(pageSize)}}>
        <option value="">Alle Auslöser</option><option value="manual">Manuell</option><option value="scheduled">Geplant</option>
      </select></label>
      <Button className="secondary" disabled={!active} onClick={event=>{
        event.currentTarget.parentElement?.querySelector('select')?.focus()
        filterStatus('');filterTask('');filterTrigger('');show(pageSize)
      }}>Filter zurücksetzen</Button>
    </div>
    {!filtered.length?<Empty icon={History} title={active?'Keine passenden Aufträge':'Noch keine Aufträge'}>
      <p>{active?'Ändere die Filter, um weitere Aufträge zu sehen.':'Hier erscheinen manuelle und geplante Läufe.'}</p>
    </Empty>:<ol ref={list}>{filtered.slice(0,limit).map(run=>{
      const Icon=statusIcons[run.status]
      const {href,link}=tasks[run.task]
      return <li key={run.task+'-'+run.id} className="maintenance-run" data-kind={run.task} data-status={run.status}>
        <div className="maintenance-slot">
          <strong><time dateTime={run.started}>{stamp(run.started)}</time></strong>
          <span className="hint">{run.status==='missed'?'Kein Start':'Dauer · '+duration(run,data.time)}</span>
        </div>
        <div className="maintenance-name"><h3>{actions[run.action]}</h3>
          <span className="hint">{run.scheduled?'Geplant':'Manuell'}</span>
        </div>
        <div className="maintenance-result"><strong><Icon aria-hidden="true"/>{statuses[run.status]}</strong>
          {run.summary&&<span className="hint">{run.summary}</span>}
        </div>
        <div className="maintenance-actions"><a href={href}>{link}<ArrowRight/></a></div>
      </li>
    })}</ol>}
    {limit<filtered.length&&<footer>
      <Button className="secondary" onClick={()=>show(n=>n+pageSize)}>Mehr anzeigen</Button>
    </footer>}
  </section>
}

export function Maintenance({api,info,notify}:Workspace){
  const {data,error,refresh}=useLive<Overview>(api,info,'/maintenance',10000)
  const [editing,edit]=useState<Plan>()
  const [starting,start]=useState<ManualTask>()
  const close=()=>{edit(undefined);start(undefined)}
  const done=(note:string)=>{close();notify(note);refresh()}
  useEffect(()=>{
    // Revoked access must also clear any editor that was open during the last successful read.
    if(!data&&error)close()
  },[data,error])
  useIntent('maintenance',action=>edit(data?.plans.find(p=>p.task===action)),!!data&&!error,
    action=>Object.hasOwn(tasks,action))
  const props={api,stale:!!error,close,refresh,done}
  return <>
    <Heading title="Wartung" subtitle={data?(error?'Veralteter Stand':'Stand')+' · '+formatter(data.zone,true)(data.time)+' · '+data.zone:
      'Sicherungen, Integritätsprüfungen und Bereinigungen planen.'}/>
    {data&&<PageSections page="maintenance"/>}
    <div className="maintenance stack">
      {error&&<div className="maintenance-retry">
        <ErrorNote text={(data?'Wartungsdaten sind veraltet. ':'')+error}/>
        <Button className="secondary" onClick={refresh}>Erneut versuchen</Button>
      </div>}
      {!data?!error&&<div className="panel"><Empty icon={CalendarClock} title="Wartung wird geladen …"/></div>:<>
        <Agenda data={data} stale={!!error} edit={edit} start={start}/>
        <RunHistory data={data}/>
        {editing&&<Editor key={editing.revision} initial={editing} data={data} reload={edit} {...props}/>}
        {starting&&<Start task={starting} data={data} {...props}/>}
      </>}
    </div>
  </>
}
