import {useIntent,PageSections} from './Guide'
import { useState, useEffect, type FormEvent } from 'react'
import { AlertTriangle, ChartNoAxesCombined, Check, CheckCircle2, CircleAlert, Clock3, Cpu, Database, HardDrive, HeartPulse, MemoryStick, SlidersHorizontal } from 'lucide-react'
import { message, RequestError, type RepoType, type Session } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, SearchBox, bytes, number, repoTypes, type Workspace } from './shared'
import {health,useLive,type MonitoringSummary} from './NotificationBell'
import { Performance, type PerformanceReport } from './Performance'
import { MonitoringHistory, Prometheus, type HistoryReport, type Metric, type Period } from './MonitoringHistory'

type Settings={
  revision:string,heapPercent:number,diskPercent:number,quotaPercent:number,failures:number,backupHours:number,
  cpuPercent:number,databaseMs:number,requests5m:number
}
type Alert={
  id:string,code:string,repo:string,severity:'warning'|'critical',message:string,opened:string,
  acknowledged:string|null,acknowledgedBy:string,resolved:string|null
}
type Failure={time:string,requestId:string,area:'maven'|'api'|'auth',method:string,status:number,repo:string,message:string,durationMs:number}
type Counts={requests:number,errors4xx:number,errors5xx:number}
type Traffic=Counts & {downloads:number,uploads:number,sentBytes:number,receivedBytes:number}
type Sample=Counts & {time:string}
type Source=Traffic & {key:string,type:RepoType,enabled:boolean,files:number,bytes:number,quotaBytes:number}
type Report=MonitoringSummary & Traffic & {
  time:string,started:string,uptimeSeconds:number,version:string,ready:boolean,databaseMs:number|null,storeReady:boolean,
  requests5m:number,errors5xx5m:number,
  cpuPercent:number|null,heapBytes:number,heapMaxBytes:number,freeBytes:number,totalBytes:number,threads:number,backupAt:string|null,
  series:Sample[],repositories:Source[],alerts:Alert[],errors:Failure[],settings:Settings,performance:PerformanceReport
}

const zones={maven:'Maven',api:'API',auth:'Anmeldung'}
const full=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'medium',timeZone:'UTC'})
const clock=new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'})
const stamp=(time:string)=>full.format(new Date(time))
const minute=(time:string)=>clock.format(new Date(time))
const decimal=(n:number)=>n.toLocaleString('de-DE',{maximumFractionDigits:1})
const pct=(n:number)=>decimal(n)+' %'
const since=(total:number)=>{
  const days=Math.floor(total/86400),hours=Math.floor(total/3600)%24,minutes=Math.floor(total/60)%60
  return total<60?number(total)+' s':(days?number(days)+' T ':'')+(hours||days?hours+' h ':'')+minutes+' min'
}

const limits=[
  {id:'heapPercent',label:'JVM-Heap belegt (%)',min:1,max:100},
  {id:'diskPercent',label:'Dateisystem belegt (%)',min:1,max:100},
  {id:'cpuPercent',label:'Prozess-CPU (%)',min:0,max:100},
  {id:'databaseMs',label:'Datenbank-Antwortzeit (ms)',min:0,max:60000},
  {id:'requests5m',label:'HTTP-Anfragen in 5 Minuten',min:0,max:1000000000},
  {id:'failures',label:'HTTP-5xx in 5 Minuten',min:1,max:10000},
  {id:'quotaPercent',label:'Repository-Quote belegt (%)',min:1,max:100},
  {id:'backupHours',label:'Alter der Sicherung (Stunden)',min:0,max:8760}
] as const

function Thresholds({api,initial,close,changed}:{
  api:Session,initial:Settings,close:()=>void,changed:()=>void
}){
  const [settings,setSettings]=useState(initial)
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const [conflict,mark]=useState(false)
  const form=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    if(busy||conflict) return
    const input=new FormData(e.currentTarget)
    const body={...settings}
    for(const field of limits){
      const value=Number(input.get(field.id))
      if(!Number.isInteger(value)||value<field.min||value>field.max){
        setError('Bitte prüfe den Wert für „'+field.label+'“.')
        return
      }
      body[field.id]=value
    }
    wait(true)
    setError('')
    try{
      await api.send('PUT','/monitoring/settings',body)
      changed()
    }catch(e){
      if(e instanceof RequestError&&e.status===409){
        mark(true)
        setError('Die Grenzwerte wurden zwischenzeitlich geändert. Lade die aktuellen Werte, bevor du sie erneut bearbeitest.')
      }else setError(message(e))
    }finally{wait(false)}
  }
  async function reset(){
    wait(true)
    try{
      setSettings((await api.get<Report>('/monitoring')).settings)
      setError('')
      mark(false)
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Grenzwerte bearbeiten" wide close={close} locked={busy}>
    <form className="stack threshold-form" onSubmit={form}>
      <p>Jarbor meldet, sobald ein Wert die Grenze erreicht. Die Grenzen gelten für die gesamte Instanz. Speicherquoten bleiben unverändert.</p>
      <div key={settings.revision} className="threshold-fields">
        {limits.map(({id,label,min,max})=><div key={id}>
          <label htmlFor={id}>{label}</label>
          <input type="number" id={id} name={id} inputMode="numeric" min={min} max={max} step={1} required disabled={busy}
            aria-describedby={id+'-hint'} defaultValue={settings[id]}/>
          <p className="hint" id={id+'-hint'}>{number(Math.max(1,min))} bis {number(max)}{min===0&&' · 0 = aus'}</p>
        </div>)}
      </div>
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        {conflict?<Button className="primary" busy={busy} onClick={reset}>Aktuelle Werte laden</Button>:
          <Button className="primary" type="submit" busy={busy}>Speichern</Button>}
      </footer>
    </form>
  </Dialog>
}

function AlertContext({alert,data}:{alert:Alert,data:Report}){
  if(alert.resolved) return null
  const {settings}=data
  const usage=(used:number,total:number,limit:number)=>total>0&&
    <span>{pct(100*used/total)} belegt · Grenze {pct(limit)}</span>
  switch(alert.code){
    case 'quota':{
      const repo=data.repositories.find(r=>r.key===alert.repo)
      return <p className="hint">{repo&&usage(repo.bytes,repo.quotaBytes,settings.quotaPercent)} <a href="#storage">Quoten ansehen</a></p>
    }
    case 'heap':return <p className="hint">{usage(data.heapBytes,data.heapMaxBytes,settings.heapPercent)}</p>
    case 'disk':return <p className="hint">{usage(data.totalBytes-data.freeBytes,data.totalBytes,settings.diskPercent)}</p>
    case 'cpu':return <p className="hint">{data.cpuPercent!==null&&pct(data.cpuPercent)+' · '}Grenze {pct(settings.cpuPercent)}</p>
    case 'database':return <p className="hint">{data.databaseMs!==null&&number(data.databaseMs)+' ms · '}Grenze {number(settings.databaseMs)} ms</p>
    case 'requests':return <p className="hint">{number(data.requests5m)} HTTP-Anfragen in fünf Minuten · Grenze {number(settings.requests5m)}</p>
    case 'failures':return <p className="hint">{number(data.errors5xx5m)} HTTP 5xx in fünf Minuten · Grenze {number(settings.failures)}</p>
    case 'backup':return <p className="hint">Altersgrenze · {number(settings.backupHours)} h · <a href="#backups">Sicherungen ansehen</a></p>
    case 'backup_job':return <p className="hint"><a href="#backups">Aufträge ansehen</a></p>
    case 'cleanup':return <p className="hint"><a href="#storage">Bereinigung ansehen</a></p>
    case 'integrity':
    case 'integrity_job':return <p className="hint"><a href="#storage?action=integrity">Integritätsprüfung ansehen</a></p>
    default:return null
  }
}

const alertMetrics=new Map<string,Metric>([
  ['heap','heapPercent'],['disk','diskPercent'],['cpu','cpuPercent'],['database','databaseMs'],
  ['requests','requests5m'],['failures','errors5xx5m']
])

function Alerts({data,api,changed,stale,inspect}:{
  data:Report,api:Session,changed:()=>void,stale:boolean,inspect:(metric:Metric)=>void
}){
  const [pending,wait]=useState('')
  const [error,setError]=useState('')
  const active=data.alerts.filter(a=>!a.resolved)
  const open=active.filter(a=>!a.acknowledged)
  const acknowledged=active.filter(a=>a.acknowledged)
  const resolved=data.alerts.filter(a=>a.resolved)
  const ack=async(item:Alert)=>{
    if(pending||stale||item.resolved||item.acknowledged) return
    wait(item.id)
    setError('')
    try{
      await api.send('POST','/monitoring/alerts/'+encodeURIComponent(item.id)+'/ack',{})
      changed()
    }catch(e){setError(message(e))}
    finally{wait('')}
  }
  const alert=(a:Alert)=><li className={'monitor-alert '+(a.resolved?'resolved':a.severity)} data-alert={a.id} key={a.id}>
    {a.resolved?<CheckCircle2/>:a.severity==='critical'?<CircleAlert/>:<AlertTriangle/>}
    <div>
      <strong>{a.resolved?'Behoben':health[a.severity]}{a.repo?' · '+a.repo:''}</strong>
      <p>{a.message}</p>
      <AlertContext alert={a} data={data}/>
      {!a.resolved&&alertMetrics.has(a.code)&&<Button className="history-jump" onClick={()=>inspect(alertMetrics.get(a.code)!)}>
        <ChartNoAxesCombined aria-hidden="true"/>Im Verlauf ansehen
      </Button>}
      <p className="hint">Beginn · {stamp(a.opened)} UTC</p>
      {a.acknowledged&&<p className="hint">Quittiert von {a.acknowledgedBy} · {stamp(a.acknowledged)} UTC</p>}
      {a.resolved&&<p className="hint">Behoben · {stamp(a.resolved)} UTC</p>}
    </div>
    {!a.resolved&&!a.acknowledged&&<Button className="secondary" busy={pending===a.id} disabled={!!pending||stale}
      onClick={()=>ack(a)}><Check/>Quittieren</Button>}
  </li>
  return <section className="panel monitor-alerts" aria-label="Benachrichtigungen">
    <header>
      <h2>Benachrichtigungen</h2>
      <p className="hint">{number(open.length)} offen · {number(acknowledged.length)} quittiert und weiterhin aktiv</p>
    </header>
    <ErrorNote text={error}/>
    {!active.length?<p className="monitor-clear"><CheckCircle2/>Keine aktiven Meldungen</p>:
      <ul>{open.map(alert)}{acknowledged.map(alert)}</ul>}
    {!!resolved.length&&<details>
      <summary>Behobene Meldungen ({number(resolved.length)})</summary>
      <ul>{resolved.map(alert)}</ul>
    </details>}
  </section>
}

function Capacity({used,total,limit,label}:{used:number,total:number,limit:number,label:string}){
  if(!(total>0&&used>=0&&Number.isFinite(used))) return <span>Keine Messung</span>
  const value=100*used/total
  return <>
    <strong>{pct(value)}</strong>
    <progress className={value>=limit?'threshold':''} value={used} max={total} aria-label={label}/>
    <span className="hint">{bytes(used)} von {bytes(total)} · Grenze {pct(limit)}</span>
  </>
}

function Resources({data:d}:{data:Report}){
  return <section className="panel monitor-resources">
    <header>
      <h2>System und Ressourcen</h2>
      <p className="hint">Jarbor {d.version} · Gestartet {stamp(d.started)} UTC · Laufzeit {since(d.uptimeSeconds)}</p>
    </header>
    <div className="monitor-vitals">
      <div><h3><MemoryStick/>JVM-Heap</h3><Capacity label="JVM-Heap belegt" used={d.heapBytes} total={d.heapMaxBytes} limit={d.settings.heapPercent}/></div>
      <div><h3><HardDrive/>Dateisystem</h3><Capacity label="Dateisystem belegt" used={d.totalBytes-d.freeBytes} total={d.totalBytes} limit={d.settings.diskPercent}/>
        {d.totalBytes>0&&<span className="hint">{bytes(d.freeBytes)} frei</span>}</div>
      <div><h3><Cpu/>Prozess-CPU</h3><strong>{d.cpuPercent==null?'Keine Messung':pct(d.cpuPercent)}</strong>
        <span className="hint">{number(d.threads)} Threads{d.settings.cpuPercent>0&&' · Grenze '+pct(d.settings.cpuPercent)}</span></div>
      <div><h3><Database/>Datenbank</h3><strong>{d.databaseMs==null?'Keine Messung':number(d.databaseMs)+' ms'}</strong>
        <span className="hint">Antwortzeit{d.settings.databaseMs>0&&' · Grenze '+number(d.settings.databaseMs)+' ms'}</span></div>
    </div>
    <div className="monitor-service">
      <span>Dienst · <strong>{d.ready?'Bereit':'Nicht bereit'}</strong></span>
      <span>Objektspeicher · <strong>{d.storeReady?'Bereit':'Nicht bereit'}</strong></span>
      <span>Letzte Sicherung · <strong>{d.backupAt?stamp(d.backupAt)+' UTC':'Keine'}</strong></span>
    </div>
  </section>
}

const chartFields={requests:'Anfragen',errors4xx:'HTTP 4xx',errors5xx:'HTTP 5xx'}
type ChartField=keyof Counts

function History({data}:{data:Report}){
  const [field,choose]=useState<ChartField>('requests')
  const [time,select]=useState('')
  const series=data.series
  const started=Date.parse(data.started)
  const value=(s:Sample)=>Date.parse(s.time)+60000>started?s[field]:null
  const top=Math.max(0,...series.map(s=>value(s)??0))
  const found=series.findIndex(s=>s.time===time)
  const index=found<0?series.length-1:found
  const selected=series[index]
  const description=selected?minute(selected.time)+' UTC · '+(value(selected)==null?'Keine Messung':number(selected[field])+' '+chartFields[field]):''
  return <section className="panel traffic-history">
    <header>
      <div>
        <h2 tabIndex={-1} id="monitoring-traffic">HTTP-Verlauf</h2>
        <p className="hint">Letzte 60 Minuten · pro Minute, einschließlich der laufenden Minute. HTTP 4xx und 5xx sind Teil der Anfragen.</p>
      </div>
      <div className="segments" role="group" aria-label="Messreihe">
        {(Object.keys(chartFields) as ChartField[]).map(key=><Button key={key} aria-pressed={field===key} onClick={()=>choose(key)}>{chartFields[key]}</Button>)}
      </div>
    </header>
    {!selected?<Empty icon={Clock3} title="Noch keine Messwerte"/>:<>
      <div className={'monitor-chart '+field}>
        <div className="chart-caption">
          <strong>{description}</strong>
          <span className="hint">Grau schraffiert · vor dem Start</span>
        </div>
        <div className="chart-area">
          <div className="chart-values" aria-hidden="true"><span>{top?number(top):''}</span><span>{top>1?decimal(top/2):''}</span><span>0</span></div>
          <div>
            <div className="chart-columns">
              {series.map((sample,i)=>{
                const n=value(sample)
                return <div key={sample.time} aria-hidden="true" className={'chart-column'+(n===null?' unknown':'')+(i===index?' selected':'')}>
                  {n!==null&&n>0&&<div style={{height:100*n/top+'%'}}/>}
                </div>
              })}
              <input aria-label="Minute im HTTP-Verlauf" aria-valuetext={description} type="range" min={0} max={series.length-1} value={index}
                onChange={e=>select(series[Number(e.target.value)].time)}
                onPointerMove={e=>{
                  if(e.pointerType!=='mouse') return
                  const box=e.currentTarget.getBoundingClientRect()
                  const i=Math.floor((e.clientX-box.left)*series.length/box.width)
                  if(series[i]) select(series[i].time)
                }}/>
            </div>
            <div className="chart-times" aria-hidden="true">
              <span>{minute(series[0].time)}</span>
              <span>{minute(series[Math.floor(series.length/2)].time)}</span>
              <span>{minute(series[series.length-1].time)} UTC</span>
            </div>
          </div>
        </div>
      </div>
      <details>
        <summary>Minutenwerte als Tabelle</summary>
        <div className="chart-data" tabIndex={0}>
          <table>
            <thead><tr><th>Zeit (UTC)</th><th>Anfragen</th><th>4xx</th><th>5xx</th></tr></thead>
            <tbody>{series.map(s=><tr key={s.time}>
              <td><time dateTime={s.time} title={stamp(s.time)+' UTC'}>{minute(s.time)}</time></td>
              {value(s)===null?<td colSpan={3}>Keine Messung</td>:<><td>{number(s.requests)}</td><td>{number(s.errors4xx)}</td><td>{number(s.errors5xx)}</td></>}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </>}
  </section>
}

function RepositoryStats({data:d}:{data:Report}){
  const [query,search]=useState('')
  const visible=d.repositories.filter(row=>row.key.toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="panel repository-stats">
    <header>
      <div><h2 tabIndex={-1} id="monitoring-usage">Traffic nach Repository</h2><p className="hint">Seit dem Start · Zugriffe zählen beim angefragten Repository.</p></div>
      <SearchBox label="Repository suchen" value={query} change={search}/>
    </header>
    <div className="monitor-totals">
      <div><span>HTTP-Anfragen</span><strong>{number(d.requests)}</strong><small>davon {number(d.errors4xx)} × 4xx · {number(d.errors5xx)} × 5xx</small></div>
      <div><span>Downloads</span><strong>{number(d.downloads)}</strong><small>{bytes(d.sentBytes)} gesendet</small></div>
      <div><span>Uploads</span><strong>{number(d.uploads)}</strong><small>{bytes(d.receivedBytes)} empfangen</small></div>
    </div>
    <p className="hint stat-help">HTTP gesamt enthält Maven, API und Anmeldung ohne Monitoring und Zustandsabfragen. Übertragungen zählen erfolgreiche Maven-Downloads und Uploads ohne separate Prüfsummendateien. Uploads per Prüfsumme zählen mit 0 Byte.</p>
    {!visible.length?<Empty icon={HardDrive} title={query?'Keine Treffer':'Keine Repositories'}/>:
      <table className="traffic-table">
        <thead><tr><th>Repository</th><th>Aktive Dateien</th><th>Anfragen</th><th>4xx / 5xx</th><th>Downloads</th><th>Uploads</th></tr></thead>
        <tbody>{visible.map(row=><tr key={row.key}>
          <td><strong><a href={'#repositories?setup='+row.key}>{row.key}</a></strong><span className="hint">{repoTypes[row.type]}{!row.enabled?' · Deaktiviert':''}</span></td>
          <td data-label="Aktive Dateien">{row.type==='virtual'?'–':<div>{number(row.files)}
            <span className="hint">{bytes(row.bytes)}{row.quotaBytes>0?' von '+bytes(row.quotaBytes):''}</span></div>}</td>
          <td data-label="Anfragen">{number(row.requests)}</td>
          <td data-label="4xx / 5xx">{number(row.errors4xx)} / {number(row.errors5xx)}</td>
          <td data-label="Downloads"><div>{number(row.downloads)}<span className="hint">{bytes(row.sentBytes)}</span></div></td>
          <td data-label="Uploads"><div>{number(row.uploads)}<span className="hint">{bytes(row.receivedBytes)}</span></div></td>
        </tr>)}</tbody>
      </table>}
  </section>
}

function ErrorLog({errors}:{errors:Failure[]}){
  const [query,search]=useState('')
  const [status,filter]=useState('')
  const [area,select]=useState('')
  const visible=errors.filter(e=>(!status||String(e.status).startsWith(status))&&(!area||e.area===area)&&
    [e.requestId,e.message,e.status,e.method,e.repo,zones[e.area]].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="panel error-log">
    <header><h2 tabIndex={-1} id="monitoring-errors">Fehlerprotokoll</h2>
      <p className="hint">Letzte 200 HTTP-Fehler einschließlich 404 · {number(visible.length)} von {number(errors.length)} angezeigt</p>
    </header>
    <div className="tools">
      <SearchBox label="Fehler durchsuchen" value={query} change={search}/>
      <select aria-label="Statusklasse" value={status} onChange={e=>filter(e.target.value)}>
        <option value="">Alle Statusklassen</option><option value="4">HTTP 4xx</option><option value="5">HTTP 5xx</option>
      </select>
      <select aria-label="Bereich" value={area} onChange={e=>select(e.target.value)}>
        <option value="">Alle Bereiche</option>
        {Object.entries(zones).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select>
    </div>
    {!visible.length?<Empty icon={CircleAlert} title={errors.length?'Keine Treffer':'Keine Fehler protokolliert'}>
      {errors.length>0&&<Button className="secondary" onClick={()=>{search('');select('');filter('')}}>Filter zurücksetzen</Button>}
    </Empty>:<div className="error-scroll" tabIndex={0}>
      <table className="failure-table">
        <thead><tr><th>Status</th><th>Zeit (UTC)</th><th>Bereich</th><th>Fehler und Anfrage-ID</th><th>Dauer</th></tr></thead>
        <tbody>{visible.map(e=><tr key={e.requestId}>
          <td><span className={'tag '+(e.status>=500?'critical':'warning')}>{e.status}</span><span className="hint">{e.method}</span></td>
          <td data-label="Zeit (UTC)">{stamp(e.time)}</td>
          <td data-label="Bereich"><div>{zones[e.area]}{e.repo&&<span className="hint">{e.repo}</span>}</div></td>
          <td><div>{e.message}</div><div className="failure-id"><code>{e.requestId}</code><CopyButton compact label="Anfrage-ID kopieren" text={e.requestId}/></div>
            {e.area==='maven'&&e.requestId&&['GET','HEAD'].includes(e.method)&&
              <a className="retrieval-jump" href={'#retrievals?'+new URLSearchParams({requestId:e.requestId})}>Abruf prüfen</a>}
          </td>
          <td data-label="Dauer">{decimal(e.durationMs)} ms</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}

export function Monitoring({api,info,refresh,notify,publishSummary}:Workspace & {publishSummary:(value?:MonitoringSummary)=>void}){
  const {data,error,refresh:reload}=useLive<Report>(api,info,'/monitoring',15000)
  const [period,setPeriod]=useState<Period>('24h')
  const [metric,setMetric]=useState<Metric>('heapPercent')
  const history=useLive<HistoryReport>(api,info,'/monitoring/history?range='+period,30000)
  const inspect=(field:Metric)=>{
    setMetric(field)
    const heading=document.getElementById('monitoring-history')
    heading?.focus({preventScroll:true})
    heading?.scrollIntoView({block:'start'})
  }
  const [editing,edit]=useState<Settings>()
  useIntent('monitoring',action=>{if(action==='thresholds'&&!error)edit(data?.settings)},!!data,action=>action==='thresholds')
  useEffect(()=>{
    publishSummary(data&&!error?{status:data.status,unread:data.unread}:undefined)
    return ()=>publishSummary(undefined)
  },[publishSummary,data,error])
  useEffect(()=>{if(!data) edit(undefined)},[data])
  const changed=(text:string)=>{
    edit(undefined)
    notify(text)
    reload()
    refresh()
  }
  return <>
    <Heading title="Monitoring" subtitle={data?'Messung · '+stamp(data.time)+' UTC · Aktualisierung alle 15 Sekunden':'Systemzustand und HTTP-Verkehr'}>
      <Button className="secondary" disabled={!data||!!error} onClick={()=>edit(data?.settings)}><SlidersHorizontal/>Grenzwerte</Button>
    </Heading>
    {data&&<PageSections page="monitoring"/>}
    <div className="monitor stack">
      {error&&<div className="monitor-retry">
        <ErrorNote text={(data?'Veralteter Stand. ':'')+error}/>
        <Button className="secondary" onClick={reload}>Erneut versuchen</Button>
      </div>}
      {!data?!error&&<div className="panel"><Empty icon={HeartPulse} title="Messwerte werden geladen …"/></div>:<>
        <div className={'monitor-status '+(error?'stale':data.status)} role="status">
          {data.status==='ok'&&!error?<CheckCircle2/>:<CircleAlert/>}
          <strong>Systemzustand · {error?'Veraltet':health[data.status]}</strong>
          <span>{number(data.unread)} {data.unread===1?'offene Meldung':'offene Meldungen'}</span>
        </div>
        <Alerts data={data} api={api} stale={!!error} inspect={inspect} changed={()=>changed('Meldung quittiert. Der Zustand wird weiter überwacht.')}/>
        <Resources data={data}/>
        <MonitoringHistory history={history} period={period} setPeriod={setPeriod} metric={metric} setMetric={setMetric}
          limits={{...data.settings,errors5xx5m:data.settings.failures}} stale={!!error} edit={()=>edit(data.settings)}/>
        <Performance data={data.performance} api={api} reload={reload} stale={!!error}/>
        <History data={data}/>
        <RepositoryStats data={data}/>
        <ErrorLog errors={data.errors}/>
        <Prometheus/>
        {editing&&<Thresholds api={api} initial={editing} close={()=>edit(undefined)} changed={()=>changed('Grenzwerte gespeichert.')}/>}
      </>}
    </div>
  </>
}
