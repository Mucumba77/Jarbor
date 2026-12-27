import {PageSections,useIntent} from './Guide'
import {Integrity,useIntegrity} from './Integrity'
import { useState, useEffect, useRef, type FormEvent } from 'react'
import { Archive, Box, Clock3, Database, Files, HardDrive, Pencil, Settings2, Trash2, type LucideIcon } from 'lucide-react'
import { message, RequestError } from './api'
import { bytes, Button, date, Dialog, Empty, ErrorNote, Heading, number, SearchBox, type Workspace } from './shared'
import './storage.css'

type RepositoryUsage = {
  key:string,type:'local'|'remote',activeBytes:number,trashBytes:number,trashCount:number,quotaBytes:number,revision:string
}
type Held = {heldCount:number,heldBytes:number}
type Retention = Held & {orphanDays:number,untrackedCount:number,nextEligibleAt:string|null}
type Usage = Retention & {
  eligibleCount:number,eligibleBytes:number,
  activeBytes:number,trashBytes:number,objectBytes:number,orphanBytes:number,freeBytes:number,
  orphanCount:number,trashCount:number,days:number,revision:string,lastRun:string|null,lastResult:string,cleanupSchedule:string,cleanupNext:string|null,
  repositories:RepositoryUsage[]
}
type Mode = 'trash'|'orphans'
type Cleanup = {mode:Mode,repo:string,days:number}
type Preview = Retention & {
  revision:string,count:number,files:number,bytes:number,objects:number,freeBytes:number,
  items:{repo:string,path:string,deleted:string,bytes:number}[]
}
type Result = Held & {count:number,objects:number,freeBytes:number,failed:number}
type EditorProps = {workspace:Workspace,close:()=>void,finish:(text:string)=>void}

const units=['Byte','KiB','MiB','GiB','TiB','PiB']
const maxQuota=2**50
const exactBytes=(n:number)=>number(n)+' Byte'
const operations=(count:number)=>number(count)+(count===1?' Vorgang':' Vorgänge')
const objects=(count:number)=>number(count)+(count===1?' Objekt':' Objekte')
const daysText=(days:number)=>number(days)+(days===1?' Tag':' Tage')
const localZone=Intl.DateTimeFormat().resolvedOptions().timeZone

function Metric({icon:Icon,label,value,caption}:{icon:LucideIcon,label:string,value:number,caption?:string}){
  return <div className="storage-metric">
    <span><Icon/>{label}</span>
    <strong title={exactBytes(value)}>{bytes(value)}</strong>
    {caption&&<span className="hint">{caption}</span>}
  </div>
}

function UsageSummary({data}:{data:Usage}){
  return <section className="panel storage-summary" aria-label="Speicherbelegung">
    <div>
      <h2>Dateien</h2>
      <div className="storage-metrics">
        <Metric icon={Files} label="Aktive Dateien" value={data.activeBytes}/>
        <Metric icon={Trash2} label="Papierkorb" value={data.trashBytes} caption={operations(data.trashCount)}/>
      </div>
      <p className="hint">Jede Datei zählt mit ihrer vollen Größe, auch bei identischem Inhalt.</p>
    </div>
    <div>
      <h2>Binärspeicher</h2>
      <div className="storage-metrics">
        <Metric icon={Database} label="Insgesamt belegt" value={data.objectBytes}/>
        <Metric icon={Box} label="Davon verwaist" value={data.orphanBytes} caption={objects(data.orphanCount)}/>
      </div>
      <p className="hint">Identische Inhalte belegen nur einmal Platz. Verwaiste Objekte haben keine Verweise mehr.</p>
    </div>
    <div className="disk-space"><HardDrive/>Auf dem Dateisystem verfügbar <strong title={exactBytes(data.freeBytes)}>{bytes(data.freeBytes)}</strong></div>
  </section>
}

function QuotaUsage({row}:{row:RepositoryUsage}){
  if(!row.quotaBytes) return <span className="hint">Ohne Limit</span>
  const percent=100*row.activeBytes/row.quotaBytes
  const label=percent>0&&percent<0.1?'< 0,1':percent>99.9&&percent<100?'> 99,9':percent.toLocaleString('de-DE',{maximumFractionDigits:1})
  return <div className="quota-usage">
    <span>{label} %</span>
    <progress aria-label={'Auslastung von '+row.key} className={percent>=90?'almost-full':''} max={row.quotaBytes} value={row.activeBytes}/>
    {percent>=100&&<span className="hint">{percent>100?'Limit überschritten':'Limit erreicht'}</span>}
  </div>
}

function Quotas({rows,edit}:{rows:RepositoryUsage[],edit:(r:RepositoryUsage)=>void}){
  const [query,search]=useState('')
  const local=rows.filter(r=>r.type==='local')
  const visible=local.filter(r=>r.key.toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="panel quota-panel">
    <div className="tools">
      <div><h2 tabIndex={-1} id="storage-quotas">Repository-Quoten</h2><p className="hint">Es zählen aktive lokale Dateien inklusive Metadaten. Der Papierkorb bleibt unberücksichtigt.</p></div>
      <SearchBox label="Lokale Repositories suchen" placeholder="Repositories suchen" value={query} change={search}/>
    </div>
    {visible.length?<table className="quotas">
      <thead><tr><th>Repository</th><th>Aktiv</th><th>Papierkorb</th><th>Limit</th><th>Auslastung</th><th aria-label="Aktionen"/></tr></thead>
      <tbody>{visible.map(row=><tr key={row.key}>
        <td><strong>{row.key}</strong></td>
        <td data-label="Aktiv" title={exactBytes(row.activeBytes)}>{bytes(row.activeBytes)}</td>
        <td data-label="Papierkorb" title={exactBytes(row.trashBytes)}>{bytes(row.trashBytes)}</td>
        <td data-label="Limit" title={row.quotaBytes?exactBytes(row.quotaBytes):''}>{row.quotaBytes?bytes(row.quotaBytes):'–'}</td>
        <td data-label="Auslastung"><QuotaUsage row={row}/></td>
        <td className="actions"><Button className="secondary" aria-label={'Quote für '+row.key+' bearbeiten'} onClick={()=>edit(row)}><Pencil/>Bearbeiten</Button></td>
      </tr>)}</tbody>
    </table>:<Empty icon={HardDrive} title={local.length?'Keine Treffer':'Keine lokalen Repositories'}>
      {!!query&&<Button className="secondary" onClick={()=>search('')}>Suche zurücksetzen</Button>}
    </Empty>}
  </section>
}

// Preserve byte-exact API values even when a quota is not a multiple of MiB.
function initialUnit(quota:number){
  if(!quota) return 3
  for(let i=units.length-1;i>0;i--) if(quota%1024**i===0) return i
  return 0
}

function QuotaEditor({workspace:{api},row,close,finish}:EditorProps & {row:RepositoryUsage}){
  const [limited,setLimited]=useState(row.quotaBytes>0)
  const [unit,setUnit]=useState(initialUnit(row.quotaBytes))
  const [value,setValue]=useState(row.quotaBytes?String(row.quotaBytes/1024**unit):'')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const quotaBytes=limited?Number(value)*1024**unit:0
  const problem=!limited?'':!Number.isSafeInteger(Number(value))||quotaBytes<=0||quotaBytes>maxQuota?
    'Wähle eine positive ganze Zahl bis maximal 1 PiB.':
    quotaBytes<row.activeBytes?'Die Quote darf die aktive Belegung nicht unterschreiten.':''
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||problem) return
    wait(true)
    setError('')
    try{
      await api.send('PUT','/storage/quota',{repo:row.key,revision:row.revision,quotaBytes})
      finish('Speicherquote für „'+row.key+'“ '+(limited?'gespeichert.':'aufgehoben.'))
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Speicherquote bearbeiten" close={close} locked={busy}>
    <form className="stack storage-form" onSubmit={submit}>
      <div><strong>{row.key}</strong><p>Aktive Belegung · {exactBytes(row.activeBytes)}</p></div>
      <div className="segments" role="group" aria-label="Speicherquote">
        <Button aria-pressed={!limited} disabled={busy} onClick={()=>{setLimited(false);setError('')}}>Ohne Limit</Button>
        <Button aria-pressed={limited} disabled={busy} onClick={()=>{setLimited(true);setError('')}}>Limit setzen</Button>
      </div>
      {limited?<div>
        <div className="quota-fields">
          <div>
            <label htmlFor="quota-value">Limit</label>
            <input id="quota-value" type="number" inputMode="numeric" min={1} max={maxQuota/1024**unit} step={1} required disabled={busy}
              aria-describedby="quota-help" value={value} onChange={e=>{setValue(e.target.value);setError('')}}/>
          </div>
          <div>
            <label htmlFor="quota-unit">Einheit</label>
            <select id="quota-unit" value={unit} disabled={busy} onChange={e=>{setUnit(Number(e.target.value));setError('')}}>
              {units.map((unit,i)=><option value={i} key={unit}>{unit}</option>)}
            </select>
          </div>
        </div>
        <p id="quota-help" className={'hint'+(value&&problem?' field-invalid':'')}>
          {problem||'Neues Limit · '+exactBytes(quotaBytes)}
        </p>
        <p className="hint">Jarbor lehnt Uploads ab, die das Limit überschreiten. Vorhandene Dateien bleiben erhalten.</p>
      </div>:<p>Für dieses Repository gilt keine Speichergrenze.</p>}
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit" busy={busy} disabled={!!problem}>Speichern</Button>
      </footer>
    </form>
  </Dialog>
}

function Confirmation({word,value,change,busy}:{word:string,value:string,change:(text:string)=>void,busy:boolean}){
  return <div>
    <label htmlFor="confirmation">Bestätigung</label>
    <p id="confirm-help" className="hint">Gib <strong>{word}</strong> ein, um fortzufahren.</p>
    <input id="confirmation" autoComplete="off" spellCheck={false} aria-describedby="confirm-help"
      required disabled={busy} value={value} onChange={e=>change(e.target.value)}/>
  </div>
}

function OrphanHold({data,workspace:{api,notify,refresh},busy,locked,change}:{
  data:Usage,workspace:Workspace,busy:boolean,locked:boolean,change:()=>void
}){
  const [observing,wait]=useState(false)
  const [error,setError]=useState('')
  const heading=useRef<HTMLHeadingElement>(null)
  const observe=async()=>{
    if(observing||busy||locked)return
    wait(true)
    setError('')
    try{
      await api.send('POST','/storage/observe',{})
      notify('Verwaiste Objekte geprüft. Es wurde nichts gelöscht.')
      heading.current?.focus()
      refresh()
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <section className="orphan-hold" aria-labelledby="hold-heading">
    <header>
      <h3 ref={heading} id="hold-heading" tabIndex={-1}>Verwaiste Binärobjekte</h3>
      <span>Haltefrist · {daysText(data.orphanDays)}</span>
      <Button className="orphan-edit" disabled={busy||observing} onClick={change}>Haltefrist ändern</Button>
    </header>
    <div className="orphan-totals">
      <div><span>Noch geschützt</span><strong title={exactBytes(data.heldBytes)}>{objects(data.heldCount)} · {bytes(data.heldBytes)}</strong></div>
      <div><span>Löschbar</span><strong title={exactBytes(data.eligibleBytes)}>{objects(data.eligibleCount)} · {bytes(data.eligibleBytes)}</strong></div>
    </div>
    <p className="hint">Die Haltefrist gilt für jede Bereinigung.
      {data.nextEligibleAt&&<> Nächster Fristablauf · <time dateTime={data.nextEligibleAt}>{date(data.nextEligibleAt)} ({localZone})</time>.</>}
    </p>
    {data.untrackedCount>0&&<div className="orphan-untracked">
      <p><strong>Frist noch nicht gestartet</strong> · {objects(data.untrackedCount)} im geschützten Bestand.
        Jarbor kann den Beginn erst bei der ersten sicheren Prüfung bestimmen. Du kannst diese Prüfung jetzt starten. Sie löscht nichts.</p>
      <Button className="secondary" disabled={busy||locked} busy={observing} onClick={observe}>Haltefrist starten</Button>
    </div>}
    <ErrorNote text={error}/>
  </section>
}

function RetentionEditor({workspace:{api,refresh},data,close,finish,focusHold}:EditorProps & {data:Usage,focusHold:boolean}){
  const [enabled,enable]=useState(data.days>0)
  const [value,setValue]=useState(data.days?String(data.days):'')
  const [hold,setHold]=useState(String(data.orphanDays))
  const [confirm,type]=useState('')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const [revision,setRevision]=useState(data.revision)
  const input=useRef<HTMLInputElement>(null)
  const days=enabled?Number(value):0
  const orphanDays=Number(hold)
  const changed=orphanDays!==data.orphanDays
  const confirmationRequired=enabled||changed
  const inRange=(n:number)=>Number.isInteger(n)&&n>=1&&n<=3650
  const valid=revision===data.revision&&(changed||days!==data.days)&&inRange(orphanDays)&&
    (!enabled||inRange(days))&&(!confirmationRequired||confirm==='AKTIVIEREN')
  useEffect(()=>{
    if(focusHold)input.current?.focus()
  },[focusHold])
  useEffect(()=>{
    if(revision===data.revision)return
    setRevision(data.revision)
    enable(data.days>0)
    setValue(data.days?String(data.days):'')
    setHold(String(data.orphanDays))
    type('')
    setError('Die Einstellungen wurden inzwischen geändert. Prüfe die neu geladenen Fristen.')
  },[data,revision])
  function change(next:boolean){
    enable(next)
    type('')
    setError('')
  }
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||!valid)return
    wait(true)
    try{
      await api.send('PUT','/storage/retention',{days,orphanDays,revision,...(confirmationRequired&&{confirm})})
      finish(enabled?'Fristen gespeichert. Die Automatik ist aktiv.':'Haltefrist gespeichert. Die Automatik ist aus.')
    }catch(e){
      type('')
      setError(message(e))
      if(e instanceof RequestError&&e.status===409)refresh()
    }finally{wait(false)}
  }
  return <Dialog title="Fristen und Automatik" close={close} locked={busy}>
    <form className="stack storage-form" onSubmit={submit}>
      <div>
        <label htmlFor="orphan-days">Haltefrist in Tagen</label>
        <input ref={input} id="orphan-days" type="number" min={1} max={3650} step={1} value={hold} required disabled={busy}
          aria-describedby="orphan-help" onChange={e=>{setHold(e.target.value);change(enabled)}}/>
        <p id="orphan-help" className="hint">1 bis 3.650 volle Tage ab dem letzten Verweis. Die Frist schützt verwaiste Binärobjekte in allen Repositories, auch wenn die Automatik aus ist.</p>
        {changed&&inRange(orphanDays)&&<p className="hint">Bisher {daysText(data.orphanDays)}. Die Änderung gilt auch für bereits verwaiste Objekte.</p>}
      </div>
      <div>
        <h3>Automatische Bereinigung</h3>
        <div className="segments" role="group" aria-label="Automatik">
          <Button aria-pressed={!enabled} disabled={busy} onClick={()=>change(false)}>Aus</Button>
          <Button aria-pressed={enabled} disabled={busy} onClick={()=>change(true)}>Ein</Button>
        </div>
      </div>
      {enabled?<div>
        <label htmlFor="keep-days">Aufbewahrung in Tagen</label>
        <input id="keep-days" type="number" min={1} max={3650} step={1} value={value} required disabled={busy}
          aria-describedby="keep-help" onChange={e=>{setValue(e.target.value);change(true)}}/>
        <p id="keep-help" className="hint">1 bis 3.650 Tage im Papierkorb aller Repositories. Danach beginnt für neu verwaiste Objekte die separate Haltefrist.</p>
      </div>:<p>Es wird nichts automatisch gelöscht. Nach Ablauf der Haltefrist kannst du verwaiste Objekte manuell bereinigen.</p>}
      {enabled&&<p className="access-warning">Jarbor entfernt fällige Papierkorbvorgänge und verwaiste Binärobjekte nach ihren jeweiligen Fristen endgültig. Zeitplan in Serverzeit · {data.cleanupSchedule}.</p>}
      {changed&&inRange(orphanDays)&&orphanDays<data.orphanDays&&<p className="access-warning">Eine kürzere Haltefrist kann bisher geschützte Objekte sofort zur Löschung freigeben.</p>}
      {confirmationRequired&&<>
        {!enabled&&<p className="hint">Die Bestätigung gilt für die neue Haltefrist und schaltet die Automatik nicht ein.</p>}
        <Confirmation word="AKTIVIEREN" value={confirm} change={type} busy={busy}/>
      </>}
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit" busy={busy} disabled={!valid}>Speichern</Button>
      </footer>
    </form>
  </Dialog>
}

function CleanupEditor({workspace:{api},mode,data,close,applied,check}:Omit<EditorProps,'finish'> & {
  mode:Mode,data:Usage,applied:(result:Result)=>void,check:ReturnType<typeof useIntegrity>
}){
  const trash=mode==='trash'
  const [repo,pick]=useState<string>()
  const [value,setValue]=useState('0')
  const [preview,show]=useState<Preview>()
  const [confirm,type]=useState('')
  const [error,setError]=useState('')
  const [busy,wait]=useState(false)
  const cancel=useRef<HTMLButtonElement>(null)
  const form=useRef<HTMLFormElement>(null)
  const request:Cleanup={mode,repo:repo||'',days:Number(value)}
  const eligible=trash?preview?.count:preview?.objects
  const daysValid=!!value&&Number.isInteger(request.days)&&request.days>=0&&request.days<=3650
  const valid=!check.lock&&(!trash||repo!==undefined&&daysValid)&&(!preview||!!eligible&&confirm==='LÖSCHEN')
  const back=()=>{
    show(undefined)
    type('')
    setError('')
  }
  useEffect(()=>{
    if(check.lock)back()
  },[check.lock])
  useEffect(()=>{
    if(preview) cancel.current?.focus({preventScroll:true})
    form.current?.closest('dialog')?.scrollTo(0,0)
  },[preview])
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||!valid) return
    wait(true)
    setError('')
    try{
      if(preview) applied(await api.send<Result>('POST','/storage/apply',{...request,revision:preview.revision,confirm}))
      else show(await api.send<Preview>('POST','/storage/preview',request))
    }catch(e){
      back()
      if(e instanceof RequestError&&e.status===409)check.refresh()
      setError(e instanceof RequestError&&e.status===409?message(e)+' Prüfe die Auswahl mit einer neuen Vorschau.':message(e))
    }
    finally{wait(false)}
  }
  return <Dialog wide title={trash?'Papierkorb leeren':'Verwaiste Objekte bereinigen'} close={close} locked={busy}>
    <form className="storage-form stack" ref={form} onSubmit={submit}>
      {!preview&&trash&&<>
        <div>
          <label htmlFor="purge-repo">Repository</label>
          <select id="purge-repo" disabled={busy} value={repo??'-'} onChange={e=>{pick(e.target.value);back()}}>
            <option value="-" disabled>Bereich wählen</option>
            <option value="">Alle Repositories</option>
            {data.repositories.filter(r=>r.type==='local').map(r=><option key={r.key} value={r.key}>{r.key} · {operations(r.trashCount)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="purge-days">Mindestalter in Tagen</label>
          <input id="purge-days" value={value} type="number" min={0} max={3650} step={1} required disabled={busy}
            aria-describedby="purge-help" onChange={e=>{setValue(e.target.value);back()}}/>
          <p id="purge-help" className="hint">0 berücksichtigt alle Vorgänge. Maximal 3.650 Tage.</p>
        </div>
        <p>Beim Leeren entfernst du Papierkorbeinträge endgültig. Binärobjekte ohne weiteren Verweis bleiben zunächst geschützt. Dadurch wird noch kein Speicherplatz frei.</p>
      </>}
      {!trash&&!preview&&<p>Jarbor prüft alle Repositories. Löschbar sind nur verwaiste Binärobjekte nach Ablauf der Haltefrist ({daysText(data.orphanDays)}).</p>}
      {preview&&<>
        <h3>Vorschau</h3>
        <dl className="cleanup-summary">
          {trash&&<>
            <dt>Bereich</dt><dd>{repo||'Alle Repositories'}</dd>
            <dt>Alter</dt><dd>{request.days?'Mindestens '+daysText(request.days):'Alle Vorgänge'}</dd>
            <dt>Papierkorb</dt><dd>{operations(preview.count)} · {number(preview.files)} {preview.files===1?'Datei':'Dateien'}</dd>
            <dt>Dateigröße</dt><dd title={exactBytes(preview.bytes)}>{bytes(preview.bytes)}</dd>
          </>}
          <dt>Haltefrist</dt><dd>{daysText(preview.orphanDays)}</dd>
          <dt>{trash?'Neu geschützt':'Noch geschützt'}</dt>
          <dd title={exactBytes(preview.heldBytes)}>{objects(preview.heldCount)} · {bytes(preview.heldBytes)}</dd>
          {!trash&&<><dt>Löschbar</dt><dd>{objects(preview.objects)}</dd></>}
          <dt>{trash?'Sofort frei':'Voraussichtlich frei'}</dt><dd title={exactBytes(preview.freeBytes)}><strong>{bytes(preview.freeBytes)}</strong></dd>
        </dl>
        {trash&&!!eligible&&<p className="hold-note">Das Leeren lässt alle Binärobjekte auf dem Datenträger. Nur für neu verwaiste Objekte beginnt die Haltefrist. Erst eine spätere Bereinigung kann den Speicherplatz freigeben.</p>}
        {!trash&&preview.heldCount>0&&<div className="hold-note">
          <p>Geschützte Objekte bleiben erhalten.</p>
          {preview.nextEligibleAt&&<p>Nächster Fristablauf · <time dateTime={preview.nextEligibleAt}>{date(preview.nextEligibleAt)} ({localZone})</time></p>}
          {preview.untrackedCount>0&&<p>Ohne erfassten Fristbeginn · {objects(preview.untrackedCount)}. Wähle im Speicherbereich „Haltefrist starten“.</p>}
        </div>}
        {trash&&preview.items.length>0&&<div>
          <p className="hint">{number(preview.items.length)} von {number(preview.count)} Vorgängen</p>
          <ul className="cleanup-items" aria-label="Betroffene Vorgänge" tabIndex={0}>
            {preview.items.map((item,i)=><li key={i}>
              <code>{item.repo}/{item.path}</code>
              <span className="hint">{date(item.deleted)} · {bytes(item.bytes)}</span>
            </li>)}
          </ul>
        </div>}
        {eligible?<>
          <p className="access-warning"><strong>Keine Wiederherstellung möglich.</strong> {trash?
            'Diese Vorgänge werden endgültig entfernt. Release-Pfade bleiben gegen abweichende Inhalte geschützt.':
            'Nur die löschbaren Binärobjekte werden endgültig entfernt.'}</p>
          <Confirmation word="LÖSCHEN" value={confirm} change={type} busy={busy}/>
        </>:<p role="status">Für diese Auswahl gibt es nichts zu bereinigen.</p>}
      </>}
      <ErrorNote text={check.lock||error}/>
      <footer>
        <button type="button" className="secondary" disabled={busy} ref={cancel} onClick={close}>Abbrechen</button>
        {preview&&<Button className="secondary" disabled={busy} onClick={back}>Zurück</Button>}
        {(!preview||!!eligible)&&<Button key={preview?'apply':'preview'} type="submit" className={preview?'primary danger':'primary'}
          busy={busy} disabled={!valid}>{preview?'Endgültig löschen':'Vorschau'}</Button>}
      </footer>
    </form>
  </Dialog>
}

export function Storage(workspace:Workspace){
  const [denied,deny]=useState('')
  if(workspace.info.role!=='admin')return null
  if(denied)return <>
    <Heading title="Speicher" subtitle="Administratorrechte erforderlich."/>
    <div className="panel empty"><ErrorNote text={denied}/>
      <Button className="secondary" onClick={()=>deny('')}>Erneut versuchen</Button>
    </div>
  </>
  return <StoragePage workspace={workspace} deny={deny}/>
}

function StoragePage({workspace,deny}:{workspace:Workspace,deny:(reason:string)=>void}){
  const {api,info,refresh,notify}=workspace
  const check=useIntegrity(workspace,deny)
  const [data,setData]=useState<Usage>()
  const [error,setError]=useState('')
  const [editing,edit]=useState<RepositoryUsage>()
  const [retention,configure]=useState<'hold'|'auto'>()
  const [mode,clean]=useState<Mode>()
  const [result,report]=useState<Result>()
  const [reload,retry]=useState(0)
  const [busy,wait]=useState(false)
  useEffect(()=>{
    if(!document.querySelector('dialog[open]'))document.querySelector<HTMLElement>('.page h1')?.focus({preventScroll:true})
  },[])
  useEffect(()=>{
    if(info.role!=='admin') return
    const controller=new AbortController()
    setError('')
    wait(true)
    api.get<Usage>('/storage',controller.signal)
      .then(data=>{if(!controller.signal.aborted) setData(data)})
      .catch(e=>{
        if(controller.signal.aborted)return
        if(e instanceof RequestError&&(e.status===403||e.status===401))return deny(message(e))
        setError(message(e))
        setData(undefined)
      })
      .finally(()=>{if(!controller.signal.aborted) wait(false)})
    return ()=>controller.abort()
  },[api,info,reload,deny])
  useIntent('storage',()=>configure('hold'),!!data&&!busy,action=>action==='hold')
  function close(){
    edit(undefined)
    configure(undefined)
    clean(undefined)
  }
  function finish(text:string){
    close()
    notify(text)
    refresh()
  }
  const props={workspace,close,finish}
  return <>
    <Heading title="Speicher" subtitle="Belegung, Bereinigung, Integrität und Quoten für alle Repositories."/>
    {(data||error)&&<PageSections page="storage" only={error?'integrity':undefined}/>}
    {error?<div className="stack storage">
      <div className="panel empty"><ErrorNote text={'Die Speicherbelegung ist nicht verfügbar. '+error}/><Button className="secondary" onClick={()=>retry(n=>n+1)}>Erneut versuchen</Button></div>
      <Integrity check={check}/>
    </div>:
      !data?<div className="panel"><Empty icon={HardDrive} title="Speicherbelegung wird ermittelt …"/></div>:
      <div className="stack storage" aria-busy={busy}>
        <UsageSummary data={data}/>
        {result&&<div className={result.failed?'access-warning':'cleanup-success'} role="status">
          <strong>Letzte manuelle Bereinigung</strong>
          <p>Entfernt · {operations(result.count)} und {objects(result.objects)}. Freigegeben · {bytes(result.freeBytes)}.</p>
          {result.heldCount>0&&<p>Noch geschützt · {objects(result.heldCount)} · {bytes(result.heldBytes)}.</p>}
          {result.failed>0&&<p>Das Löschen ist bei {result.failed===1?'einem Objekt':number(result.failed)+' Objekten'} fehlgeschlagen. Prüfe die verwaisten Objekte.</p>}
        </div>}
        <section className="panel cleanup">
          <div className="cleanup-row">
            <div>
              <h2 tabIndex={-1} id="storage-cleanup">Bereinigung</h2>
              <p className="hint">Prüfe die Auswahl vor dem endgültigen Löschen. <a href="#artifacts?trash=1">Papierkorb prüfen und Dateien zurückholen</a></p>
              {check.lock&&<p className="hint">{check.lock} <a href="#storage?action=integrity">Zum Prüfstatus</a></p>}
            </div>
            <div className="cleanup-actions">
              <Button className="secondary" disabled={busy||!!check.lock} onClick={()=>clean('trash')}><Trash2/>Papierkorb leeren</Button>
              <Button className="secondary" disabled={busy||!!check.lock} onClick={()=>clean('orphans')}><Archive/>Verwaiste Objekte</Button>
            </div>
          </div>
          <OrphanHold data={data} workspace={workspace} busy={busy} locked={!!check.lock} change={()=>configure('hold')}/>
          <div className="cleanup-row">
            <div>
              <strong className="automation"><Clock3/>Automatik {data.days?'ein':'aus'}</strong>
              <p className="hint">{data.days?
                data.cleanupSchedule+' · Papierkorb nach '+(data.days===1?'einem Tag':number(data.days)+' Tagen')+', verwaiste Objekte nach Ablauf der Haltefrist.':
                'Keine automatische Löschung.'}</p>
              {data.cleanupNext&&<p className="hint">Nächster Termin (Ortszeit) · {date(data.cleanupNext)}</p>}
              <a href="#maintenance?action=cleanup">Bereinigung planen</a>
              {data.lastRun&&<p className="hint">Letzter Lauf · {date(data.lastRun)} {data.lastResult&&'· '+data.lastResult}</p>}
            </div>
            <Button className="secondary" disabled={busy} onClick={()=>configure('auto')}><Settings2/>Automatik einstellen</Button>
          </div>
        </section>
        <Integrity check={check}/>
        <Quotas rows={data.repositories} edit={edit}/>
        {editing&&<QuotaEditor {...props} row={editing}/>}
        {retention&&<RetentionEditor {...props} data={data} focusHold={retention==='hold'}/>}
        {mode&&<CleanupEditor {...props} check={check} mode={mode} data={data} applied={output=>{
          report(output)
          finish(output.failed?'Bereinigung mit Fehlern abgeschlossen.':'Bereinigung abgeschlossen.')
        }}/>}
      </div>}
  </>
}
