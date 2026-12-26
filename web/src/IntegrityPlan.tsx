import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CalendarClock, ChevronDown, History, RefreshCw } from 'lucide-react'
import { message, RequestError, type Session } from './api'
import { Button, bytes, date, Dialog, ErrorNote, IconButton, number } from './shared'
import { ExportButton, zone } from './LogControls'
import './integrity-plan.css'

const endpoint='/storage/integrity'
const weekdays=['Täglich','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag']
type Access={api:Session,deny:(reason:string)=>void}
type Plan={revision:string,enabled:boolean,time:string,weekday:number,zone:string,next:string|null}
type Run={
  id:string,status:'completed'|'cancelled'|'failed',scheduled:boolean,started:string,finished:string,
  total:number,checked:number,bytesRead:number,errors:number,message:string
}
function nextDate(plan:Plan){
  if(!plan.enabled)return 'Kein Termin geplant'
  if(!plan.next)return 'Nächster Termin steht noch nicht fest'
  try{
    const fmt=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:plan.zone})
    return 'Nächster Termin · '+fmt.format(new Date(plan.next))
  }catch{
    // Keep the UTC offset explicit for JVM zone IDs that the browser does not support.
    return 'Nächster Termin · '+plan.next
  }
}
function denied(e:unknown){
  return e instanceof RequestError&&(e.status===401||e.status===403)
}

function Editor({api,deny,initial,update,close}:Access&{
  initial:Plan,update:(plan:Plan,saved:boolean)=>void,close:()=>void
}){
  const frequency=(plan:Plan)=>!plan.enabled?'Aus':plan.weekday?'Wöchentlich':'Täglich'
  const [basis,setBasis]=useState(initial)
  const [mode,choose]=useState<string>(frequency(initial))
  const [weekday,setDay]=useState(initial.weekday||1)
  const [time,setTime]=useState(initial.time)
  const [busy,wait]=useState(false)
  const [conflict,block]=useState(false)
  const [error,warn]=useState('')
  const [notice,inform]=useState('')
  const pending=useRef(false)
  const controls=useRef<HTMLDivElement>(null)
  const errorArea=useRef<HTMLDivElement>(null)
  const enabled=mode!=='Aus'
  const day=mode==='Wöchentlich'?weekday:0
  const changed=enabled!==basis.enabled||enabled&&(day!==basis.weekday||time!==basis.time)
  const valid=changed&&(!enabled||/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
  const locked=busy||conflict
  useLayoutEffect(()=>{
    if(error)errorArea.current?.focus()
    else if(!busy)controls.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()
  },[busy,error])
  async function submit(){
    if(pending.current||(!conflict&&!valid))return
    pending.current=true
    wait(true)
    warn('')
    inform('')
    try{
      if(conflict){
        const latest=await api.get<Plan>(endpoint+'/schedule')
        update(latest,false)
        setBasis(latest)
        choose(frequency(latest))
        setDay(latest.weekday||1)
        setTime(latest.time)
        block(false)
        inform('Aktuelle Einstellungen geladen. Prüfe den Zeitplan und passe ihn bei Bedarf erneut an.')
      }else{
        const saved=await api.send<Plan>('PUT',endpoint+'/schedule',{
          revision:basis.revision,enabled,time:enabled?time:basis.time,weekday:enabled?day:basis.weekday
        })
        update(saved,true)
        close()
      }
    }catch(e){
      if(denied(e))return deny(message(e))
      if(e instanceof RequestError&&e.status===409){
        block(true)
        warn('Der Zeitplan wurde inzwischen geändert. Beim Laden der aktuellen Werte wird dein Entwurf verworfen.')
      }else warn(message(e))
    }finally{
      pending.current=false
      wait(false)
    }
  }
  return <Dialog title="Prüfplan bearbeiten" close={close} locked={busy}>
    <div className="stack integrity-plan">
      {error&&<div ref={errorArea} tabIndex={-1}><ErrorNote text={error}/></div>}
      {notice&&<p role="status">{notice}</p>}
      <div className="segments" ref={controls} role="group" aria-label="Prüfrhythmus">
        {['Aus','Täglich','Wöchentlich'].map(name=><Button key={name} disabled={locked}
          aria-pressed={mode===name} onClick={()=>{choose(name);inform('')}}>{name}</Button>)}
      </div>
      {enabled&&<div className="plan-fields">
        {mode==='Wöchentlich'&&<div>
          <label htmlFor="plan-weekday">Wochentag</label>
          <select id="plan-weekday" disabled={locked} value={weekday} onChange={event=>setDay(Number(event.target.value))}>
            {weekdays.slice(1).map((name,i)=><option key={name} value={i+1}>{name}</option>)}
          </select>
        </div>}
        <div>
          <label htmlFor="plan-time">Uhrzeit</label>
          <input id="plan-time" type="time" required step={60} disabled={locked} value={time}
            onChange={event=>setTime(event.target.value)} aria-describedby="plan-zone"/>
        </div>
      </div>}
      <p className="hint" id="plan-zone">Serverzeit · {basis.zone}</p>
      <p className="plan-preview">{changed&&'Bisher gespeichert · '}{nextDate(basis)}
        {changed&&enabled&&<>. Den neuen Termin berechnet Jarbor beim Speichern.</>}</p>
      {enabled?<>
        <p>Jarbor holt während eines Serverstillstands verpasste Termine nicht nach. Bei einer Kollision wartet Jarbor bis zu einer Stunde.</p>
        <p className="hint">Bei der Zeitumstellung verschiebt sich eine ausgelassene Uhrzeit um die Zeitlücke. Bei doppelter Uhrzeit gilt der erste Termin.</p>
        <p className="access-warning">Jeder neue Lauf ersetzt den aktuellen Befund. Ältere Berichte bleiben im Verlauf nur zum Lesen verfügbar. Reparaturen erfolgen ausschließlich manuell.</p>
      </>:<p>Jarbor prüft nur auf Anforderung. Das Ausschalten beendet keine laufende Prüfung.</p>}
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" busy={busy} disabled={!conflict&&!valid} onClick={submit}>
          {conflict?'Aktuelle Werte laden':'Speichern'}
        </Button>
      </footer>
    </div>
  </Dialog>
}

export function IntegrityPlan({api,deny,revision,refresh}:Access&{revision:number,refresh:()=>void}){
  const [plan,show]=useState<Plan>()
  const [editing,edit]=useState<Plan>()
  const [error,warn]=useState('')
  const [saved,announce]=useState(false)
  const request=useRef<AbortController|null>(null)
  const due=plan?.enabled&&plan.next?Date.parse(plan.next)+12_000:0
  useEffect(()=>{
    const read=()=>{
      request.current?.abort()
      if(document.hidden)return
      const controller=new AbortController()
      request.current=controller
      api.get<Plan>(endpoint+'/schedule',controller.signal).then(result=>{
        if(controller.signal.aborted)return
        show(result)
        announce(false)
        warn('')
      }).catch(e=>{
        if(controller.signal.aborted)return
        if(denied(e))return deny(message(e))
        show(undefined)
        warn(message(e))
      })
    }
    read()
    document.addEventListener('visibilitychange',read)
    return ()=>{request.current?.abort();document.removeEventListener('visibilitychange',read)}
  },[api,deny,revision])
  useEffect(()=>{
    // Check once shortly after the server's next slot. A delayed or missed slot
    // must not turn into a polling loop or repeatedly extend the session.
    const delay=due-Date.now()
    if(!(delay>0&&delay<=2_147_483_647))return
    const timer=setTimeout(()=>{if(!document.hidden)refresh()},delay)
    return ()=>clearTimeout(timer)
  },[due,refresh])
  const update=(plan:Plan,saved:boolean)=>{
    request.current?.abort()
    show(plan)
    warn('')
    announce(saved)
  }
  return <div className="integrity-schedule">
    <div>
      <strong>Prüfplan{plan&&(plan.enabled?' · '+weekdays[plan.weekday]+' um '+plan.time:' aus')}</strong>
      {plan?<p className="hint">{nextDate(plan)} · Serverzeit {plan.zone}</p>:
        error?<ErrorNote text={error}/>:<p className="hint">Zeitplan wird geladen …</p>}
      {due>0&&due<=Date.now()&&<p className="schedule-due" role="status">Der Termin ist verstrichen. Aktualisiere den Prüfstatus manuell.</p>}
      {saved&&<p className="hint" role="status">Prüfplan gespeichert.</p>}
    </div>
    <div className="schedule-actions">
      {error?<Button className="secondary" onClick={()=>{warn('');refresh()}}>Prüfplan erneut laden</Button>:<>
        <IconButton label="Prüfstatus aktualisieren" onClick={refresh}><RefreshCw/></IconButton>
        <Button className="secondary" disabled={!plan} onClick={()=>{announce(false);edit(plan)}}>
          <CalendarClock/>Zeitplan bearbeiten
        </Button>
      </>}
    </div>
    {editing&&<Editor api={api} deny={deny} initial={editing} update={update} close={()=>edit(undefined)}/>}
  </div>
}

function Report({entry,index,api,deny}:Access&{entry:Run,index:number}){
  const [error,warn]=useState('')
  const ended=entry.status==='completed'
  const kind=entry.status==='failed'?'error':!ended||entry.errors?'warning':'done'
  const state=ended?entry.errors?'Mit Fehlern':'Ohne Fehler':
    entry.status==='cancelled'?'Abgebrochen · Teilergebnis':'Fehlgeschlagen · Teilergebnis'
  return <article data-kind={kind} tabIndex={-1}>
    <div>
      <strong>{state} · {entry.scheduled?'Geplant':'Manuell'}</strong>
      <p className="hint">Beginn · {date(entry.started)} · Ende · {date(entry.finished)}</p>
      <p className="hint">{number(entry.checked)} von {number(entry.total)} geprüft · {bytes(entry.bytesRead)} gelesen · {number(entry.errors)} Fehler</p>
      {entry.message&&<p className="hint">{entry.message}</p>}
      <ErrorNote text={error}/>
    </div>
    <ExportButton api={api} label="JSON laden" ariaLabel={'JSON laden · Bericht '+number(index+1)+' vom '+date(entry.started)}
      url={'storage/integrity/history/'+encodeURIComponent(entry.id)+'/export.json'}
      filename={'Jarbor-Integritaet-'+entry.id+'.json'} error={(text,status)=>{
        if(status===401||status===403)deny(text)
        else warn(status===404?'Bericht nicht mehr verfügbar. Öffne den Verlauf erneut.':text)
      }}/>
  </article>
}

function Reports({api,deny,latest}:Access&{latest?:string}){
  const [rows,list]=useState<Run[]>()
  const [error,warn]=useState('')
  const [attempt,retry]=useState(0)
  const [limit,more]=useState(5)
  const panel=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if(limit<=5)return
    const next=panel.current?.querySelectorAll('article')[limit-5]
    next?.focus({preventScroll:true})
    next?.scrollIntoView({block:'start'})
  },[limit])
  useEffect(()=>{
    const controller=new AbortController()
    warn('')
    api.get<{items:Run[]}>(endpoint+'/history',controller.signal).then(result=>{
      if(!controller.signal.aborted)list(result.items)
    }).catch(e=>{
      if(controller.signal.aborted)return
      if(denied(e))return deny(message(e))
      list(undefined)
      warn(message(e))
    })
    return ()=>controller.abort()
  },[api,deny,latest,attempt])
  if(error)return <><ErrorNote text={error}/><Button className="secondary" onClick={()=>retry(i=>i+1)}>Verlauf erneut laden</Button></>
  if(!rows)return <p role="status">Berichte werden geladen …</p>
  return <>
    <div className="history-actions">
      <p className="hint">Die letzten 30 beendeten Prüfungen, neueste zuerst ({zone}). Diese Berichte dienen nur zum Lesen.</p>
      <Button className="secondary" onClick={()=>retry(i=>i+1)}>Verlauf aktualisieren</Button>
    </div>
    {!rows.length&&<p role="status">Noch keine beendeten Prüfungen.</p>}
    <div className="integrity-runs" ref={panel}>
      {rows.slice(0,limit).map((entry,index)=><Report key={entry.id} api={api} deny={deny} entry={entry} index={index}/>)}
    </div>
    {rows.length>limit&&<Button className="secondary" onClick={()=>more(n=>n+5)}>Weitere Berichte anzeigen</Button>}
  </>
}

export function IntegrityHistory({api,deny,latest}:Access&{latest?:string}){
  const [open,toggle]=useState(false)
  return <div className="integrity-history">
    <Button className="integrity-toggle" aria-expanded={open} aria-controls="integrity-reports" onClick={()=>toggle(!open)}>
      <History/>Prüfverlauf<ChevronDown/>
    </Button>
    <div id="integrity-reports" hidden={!open}>
      {open&&<Reports api={api} deny={deny} latest={latest}/>}
    </div>
  </div>
}
