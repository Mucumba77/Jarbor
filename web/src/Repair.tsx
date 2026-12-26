import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ShieldCheck, Wrench } from 'lucide-react'
import { message, RequestError, type Session } from './api'
import { Button, bytes, date, Dialog, ErrorNote, number } from './shared'
import { zone } from './LogControls'
import './repair.css'

export type RepairTarget={report:string,sha256:string,repo:string,path:string,trash:boolean,references:number}
type Archive={id:string,created:string,sha256:string,verified:string|null,valid:boolean|null,available:boolean}
type Result={sha256:string,bytes:number,active:number,trash:number}
type Preview=Result & {
  revision:string,backupId:string,backupSha256:string,reason:'missing'|'size'|'checksum',
  paths:{repo:string,path:string,trash:boolean}[]
}
type Props={
  api:Session,target:RepairTarget,current:boolean,close:(repaired:boolean,again:boolean)=>void,
  refresh:()=>void,deny:(reason:string)=>void
}
const problem={missing:'Objekt fehlt',size:'Größe abweichend',checksum:'Prüfsumme abweichend'}
const lifetime=15*60*1000
const expired='Die Vorschau ist abgelaufen. Prüfe die Sicherung erneut.'

export function Repair({api,target,current,close,refresh,deny}:Props){
  const [archives,list]=useState<Archive[]>()
  const [attempt,retry]=useState(0)
  const [selected,choose]=useState('')
  const [plan,preview]=useState<{data:Preview,until:number}>()
  const [result,finish]=useState<Result>()
  const [confirmation,type]=useState('')
  const [pending,wait]=useState(false)
  const [error,warn]=useState('')
  const [loadError,setLoadError]=useState('')
  const submitting=useRef(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const backup=archives?.find(item=>item.id===selected)
  const step=result?3:plan?2:1
  const allowed=current&&!pending&&!!backup&&(!plan||confirmation==='REPARIEREN')
  const back=(text='')=>{
    preview(undefined)
    type('')
    warn(text)
  }
  useEffect(()=>{
    const request=new AbortController()
    setLoadError('')
    list(undefined)
    api.get<{items:Archive[]}>('/backups',request.signal).then(data=>{
      if(request.signal.aborted)return
      list(data.items.filter(a=>a.available&&a.valid===true&&a.verified)
        .sort((a,b)=>Date.parse(b.created)-Date.parse(a.created)))
    }).catch(e=>{
      if(request.signal.aborted)return
      if(e instanceof RequestError&&(e.status===403||e.status===401))return deny(message(e))
      setLoadError(message(e))
    })
    return ()=>request.abort()
  },[api,attempt,deny])
  useLayoutEffect(()=>{
    heading.current?.focus({preventScroll:true})
    heading.current?.closest('dialog')?.scrollTo(0,0)
  },[step,error,loadError,current])
  useEffect(()=>{
    if(!plan||pending||result)return
    if(!current)return back()
    const timer=setTimeout(()=>back(expired),Math.max(0,plan.until-Date.now()))
    return ()=>clearTimeout(timer)
  },[plan,pending,result,current])
  const send=async()=>{
    if(!allowed||submitting.current||!backup||result)return
    if(plan&&Date.now()>=plan.until)return back(expired)
    submitting.current=true
    wait(true)
    warn('')
    const base='/storage/integrity/'+encodeURIComponent(target.report)+'/repair/'
    const request={sha256:target.sha256,backupId:backup.id}
    try{
      if(plan){
        const repaired=await api.send<Result>('POST',base+'apply',{...request,revision:plan.data.revision,confirm:confirmation})
        finish(repaired)
      }else{
        const data=await api.send<Preview>('POST',base+'preview',request)
        if(data.sha256!==target.sha256||data.backupId!==backup.id||data.backupSha256!==backup.sha256){
          throw new RequestError(409,'Die Sicherung stimmt nicht mehr mit deiner Auswahl überein.')
        }
        // The server issues the approval only after it has scanned the archive.
        preview({data,until:Date.now()+lifetime})
      }
    }catch(e){
      if(e instanceof RequestError&&(e.status===403||e.status===401))return deny(message(e))
      back(message(e)+(plan&&!(e instanceof RequestError)?' Der Ausgang ist unklar. Prüfe den Bestand vor einem weiteren Versuch.':''))
      if(e instanceof RequestError&&(e.status===409||e.status===404)){
        choose('')
        retry(i=>i+1)
        refresh()
      }
    }finally{
      submitting.current=false
      wait(false)
    }
  }
  const planData=plan?.data
  const stale=!current&&!result&&!pending
  const done=()=>close(!!result,false)
  const count=planData?planData.active+planData.trash:target.references
  return <Dialog wide title="Binärobjekt reparieren" close={done} locked={pending}>
    <div className="repair stack">
      <h3 ref={heading} className="repair-step" data-kind={result?'done':undefined} tabIndex={-1}>
        Schritt {step} von 3 · {result?'Reparatur abgeschlossen':plan?'Reparatur bestätigen':'Sicherung auswählen'}
      </h3>
      <ErrorNote text={error}/>
      {stale&&<ErrorNote text="Der Prüfbericht ist nicht mehr aktuell oder nicht verfügbar. Schließe den Dialog und prüfe den aktuellen Stand."/>}
      {!stale&&loadError&&<ErrorNote text={loadError}/>}
      <div className="repair-target">
        <strong>{result?'Repariertes Objekt':planData?problem[planData.reason]:'Beispielpfad aus dem Prüfbericht'}</strong>
        <code>{target.repo}/{target.path}</code>
        <span>{target.trash?'Papierkorb':'Aktiv'} · {number(target.references)} {target.references===1?'Verweis':'Verweise'} im Prüfbericht</span>
      </div>
      {!stale&&!result&&!planData&&<>
        {loadError?<Button className="secondary" onClick={()=>retry(i=>i+1)}>Erneut versuchen</Button>:
          !archives?<p role="status">Sicherungen werden geladen …</p>:
          !archives.length?<p role="status">Keine geprüfte Sicherung verfügbar. Prüfe zunächst eine vorhandene Sicherung.</p>:
          <div>
            <label htmlFor="repair-archive">Sicherung</label>
            <select id="repair-archive" value={selected} disabled={pending} aria-describedby="repair-help"
              onChange={e=>{choose(e.target.value);back()}}>
              <option value="" disabled>Bitte auswählen</option>
              {archives.map(item=><option key={item.id} value={item.id}>{date(item.created)} · {item.id}</option>)}
            </select>
            <p id="repair-help" className="hint">Nur verfügbare, erfolgreich geprüfte Sicherungen. Neueste zuerst ({zone}).</p>
            {backup&&<p className="hint">Zuletzt geprüft · {date(backup.verified!)} · <code>{backup.id}</code></p>}
          </div>}
        <p>Die Vorschau prüft die Sicherung und die aktuellen Verweise. Sie ändert keine Dateien.</p>
        {!pending&&<a href="#backups?action=archives" onClick={done}>Zu den Sicherungen</a>}
      </>}
      {!stale&&planData&&backup&&!result&&<>
        <dl className="repair-summary">
          <dt>Sicherung</dt><dd>{date(backup.created)} ({zone}) <code>{backup.id}</code></dd>
          <dt>Objektgröße</dt><dd title={number(planData.bytes)+' Byte'}>{bytes(planData.bytes)}</dd>
          <dt>Aktive Verweise</dt><dd>{number(planData.active)}</dd>
          <dt>Im Papierkorb</dt><dd>{number(planData.trash)}</dd>
          <dt>Objekt · SHA-256</dt><dd><code>{planData.sha256}</code></dd>
          <dt>Sicherung · SHA-256</dt><dd><code>{planData.backupSha256}</code></dd>
        </dl>
        {planData.paths.length>0&&<details className="repair-paths">
          <summary>Betroffene Pfade · {number(planData.paths.length)} von {number(count)}</summary>
          <ul>{planData.paths.map((path,index)=><li key={index}>
            <code>{path.repo}/{path.path}</code><span>{path.trash?'Papierkorb':'Aktiv'}</span>
          </li>)}</ul>
        </details>}
        <p className="access-warning"><strong>{planData.reason==='missing'?'Jarbor stellt das fehlende Objekt wieder her.':'Jarbor ersetzt den defekten Inhalt ohne separate Kopie.'}</strong>{' '}
          {count===1?'Die Änderung gilt für den angezeigten Verweis.':
            'Die Änderung gilt für alle '+number(count)+' Verweise.'}{' '}
          {count>planData.paths.length&&<>Die Liste zeigt nur die ersten {number(planData.paths.length)}. </>}
          Der Prüfbericht bleibt unverändert.</p>
        <div>
          <label htmlFor="repair-confirm">Bestätigung</label>
          <p id="repair-note" className="hint">Gib <strong>REPARIEREN</strong> ein. Die Vorschau gilt höchstens 15 Minuten. Jarbor prüft die Sicherung vor der Reparatur erneut.</p>
          <input id="repair-confirm" aria-describedby="repair-note" autoComplete="off" disabled={pending} spellCheck={false}
            value={confirmation} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/>
        </div>
      </>}
      {result&&<>
        <p role="status">{bytes(result.bytes)} aus der Sicherung übernommen. Aktive Verweise · {number(result.active)}. Im Papierkorb · {number(result.trash)}.</p>
        <p>Der bisherige Bericht zeigt den Zustand vor der Reparatur. Starte zur Kontrolle eine neue Prüfung. Die letzten 30 beendeten Prüfungen bleiben im Verlauf erhalten.</p>
      </>}
      {pending&&<p role="status">{plan?'Sicherung wird erneut geprüft und Objekt repariert.':'Sicherung und Objekt werden geprüft.'} Dies kann einige Zeit dauern.</p>}
      <footer>
        <Button className="secondary" disabled={pending} onClick={done}>{result?'Fertig':'Abbrechen'}</Button>
        {result?current&&<Button className="primary" onClick={()=>close(true,true)}><ShieldCheck/>Prüfung starten</Button>:
          !stale&&<>
            {plan&&<Button className="secondary" disabled={pending} onClick={()=>back()}>Zurück</Button>}
            {!!archives?.length&&<Button key={step} className={plan?'primary danger':'primary'} busy={pending} disabled={!allowed} onClick={send}>
              {!pending&&plan&&<Wrench/>}{plan?'Reparieren':'Vorschau'}
            </Button>}
          </>}
      </footer>
    </div>
  </Dialog>
}
