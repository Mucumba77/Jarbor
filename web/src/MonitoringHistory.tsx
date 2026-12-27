import { memo, useState } from 'react'
import { Clock3, SlidersHorizontal } from 'lucide-react'
import { Button, CopyButton, Empty, ErrorNote, number } from './shared'
import './monitoring-history.css'

const periods={'1h':'1 h','24h':'24 h','7d':'7 T','30d':'30 T'}
const metrics={
  heapPercent:'JVM-Heap belegt',diskPercent:'Dateisystem belegt',cpuPercent:'Prozess-CPU',
  databaseMs:'Datenbank-Antwortzeit',requests5m:'HTTP-Anfragen in 5 Min.',
  errors5xx5m:'HTTP 5xx in 5 Min.',alerts:'Aktive Meldungen'
}
export type Period=keyof typeof periods
export type Metric=keyof typeof metrics
type Point={time:string,samples:number} & Record<Metric,number|null>
export type HistoryReport={range:Period,time:string,stepSeconds:number,points:Point[]}
type Props={
  history:{data?:HistoryReport,error:string,refresh:()=>void}
  period:Period,setPeriod:(period:Period)=>void,metric:Metric,setMetric:(metric:Metric)=>void
  limits:Record<Exclude<Metric,'alerts'>,number>,stale:boolean,edit:()=>void
}

const stamp=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'})
const clock=new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'})
const day=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',timeZone:'UTC'})
const compact=new Intl.NumberFormat('de-DE',{notation:'compact',maximumFractionDigits:1})
const valueOf=(point:Point,metric:Metric)=>point.samples>0?point[metric]:null
const format=(value:number|null,metric:Metric)=>value===null?'Keine Messung':
  number(value)+(metric.endsWith('Percent')?' %':metric==='databaseMs'?' ms':'')
const stepLabel=(seconds:number)=>seconds<3600?number(seconds/60)+' min':number(seconds/3600)+' h'

// Each bin owns one unit of the viewBox. Never connect points across a gap.
function trace(values:(number|null)[],top:number){
  const gaps:{start:number,end:number}[]=[]
  let line='',fill=''
  for(let i=0;i<values.length;){
    const start=i
    if(values[i]===null){
      while(values[i]===null)i++
      gaps.push({start,end:i})
      continue
    }
    let path=''
    while(i<values.length&&values[i]!==null){
      const y=100*(1-values[i]!/top)
      if(i===start)path+='M'+i+' '+y
      path+='L'+(i+.5)+' '+y
      i++
      if(i===values.length||values[i]===null)path+='L'+i+' '+y
    }
    line+=path
    fill+=path+'V100H'+start+'Z'
  }
  return {line,fill,gaps}
}

// Pointer and keyboard movements only change the graph's cursor, never the table.
const HistoryTable=memo(function HistoryTable({points,metric}:{points:Point[],metric:Metric}){
  return <details>
    <summary>Messwerte als Tabelle</summary>
    <div className="chart-data" tabIndex={0} role="region" aria-label={'Messwerte für '+metrics[metric]}>
      <table>
        <thead><tr><th>Beginn (UTC)</th><th aria-label="Messungen gesamt">Erfasst</th><th>{metrics[metric]}</th></tr></thead>
        <tbody>{points.map(point=><tr key={point.time}>
          <td><time dateTime={point.time}>{stamp.format(new Date(point.time))}</time></td>
          <td>{number(point.samples)}</td><td>{format(valueOf(point,metric),metric)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>
})

function HistoryGraph({data,metric,setMetric,limits,edit,stale}:Pick<Props,'metric'|'setMetric'|'limits'|'edit'|'stale'> & {data:HistoryReport}){
  const [time,select]=useState('')
  const {points,range,stepSeconds}=data
  const count=points.length
  const found=points.findIndex(p=>p.time===time)
  const index=found<0?count-1:found
  const selected=points[index]
  const values=points.map(point=>valueOf(point,metric))
  const measured=values.filter(v=>v!==null)
  const peak=measured.length?Math.max(...measured):null
  const threshold=metric==='alerts'?undefined:limits[metric]
  const scale=Math.max(1,Math.ceil(peak??0))
  const top=metric.endsWith('Percent')?100:Math.max(scale,threshold&&threshold<=4*scale?threshold:0)
  const {line,fill,gaps}=trace(values,top)
  const axis=range==='1h'||range==='24h'?clock:day
  const tick=(n:number)=>n>=1000000?compact.format(n):number(n)
  const position=(n:number)=>100*n/count+'%'
  const height=(n:number)=>100*(1-n/top)+'%'
  const when=stamp.format(new Date(selected.time))+' UTC'
  const reading=format(values[index],metric)
  const move=(i:number)=>select(i===count-1?'':points[i].time)
  return <>
    <div className="history-readout">
      <label><span>Messgröße</span>
        <select value={metric} onChange={event=>setMetric(event.target.value as Metric)}>
          {Object.entries(metrics).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="history-sample"><strong>{reading}</strong><span className="hint">Ab {when}</span></div>
      <div className="history-peak"><span className="hint">Höchstwert</span><strong>{peak===null?'–':format(peak,metric)}</strong></div>
    </div>
    <div className="history-plot">
      <div className="history-scale" aria-hidden="true"><span>{tick(top)}</span><span>{tick(top/2)}</span><span>0</span></div>
      <div className="history-canvas">
        {gaps.map(({start,end})=><i aria-hidden="true" className="history-gap" key={start}
          style={{left:position(start),width:position(end-start)}}/>)}
        <svg className="history-trace" aria-hidden="true" viewBox={'0 0 '+count+' 100'} preserveAspectRatio="none">
          <path className="history-fill" d={fill}/>
          <path className="history-line" d={line} vectorEffect="non-scaling-stroke"/>
        </svg>
        {threshold!==undefined&&threshold>0&&threshold<=top&&<i aria-hidden="true" className="history-limit" style={{top:height(threshold)}}/>}
        <i className="history-cursor" aria-hidden="true" style={{left:position(index+.5)}}>
          {values[index]!==null&&<i className="history-dot" style={{top:height(values[index])}}/>}
        </i>
        <input type="range" min={0} max={count-1} value={index} aria-label="Zeitpunkt im Messverlauf"
          aria-valuetext={metrics[metric]+' · '+stepLabel(stepSeconds)+' ab '+when+' · '+reading}
          onChange={event=>move(event.currentTarget.valueAsNumber)}
          onPointerMove={event=>{
            if(event.pointerType!=='mouse'||event.buttons)return
            const box=event.currentTarget.getBoundingClientRect()
            const i=Math.floor((event.clientX-box.left)*count/box.width)
            if(points[i])move(i)
          }}/>
      </div>
    </div>
    <div className="history-times" aria-hidden="true">
      {[0,Math.floor(count/2),count-1].map((i,n)=><span key={n}>{axis.format(new Date(points[i].time))}</span>)}
    </div>
    <div className="history-key">
      {threshold!==undefined&&<span className={threshold>0&&threshold<=top?'history-limit-key':'hint'}>
        {stale?'Letzte bekannte Grenze':'Aktuelle Grenze'} · {threshold===0?'aus':format(threshold,metric)}
        {threshold>top&&' (über der Skala)'}
      </span>}
      {metric==='alerts'&&<span>Auch quittierte Meldungen zählen bis zur Behebung.</span>}
      {gaps.length>0&&<span className="history-gap-key">Keine Messung</span>}
      {peak===null&&<span>Der Dienst misst etwa alle 30 Sekunden.</span>}
      <Button className="secondary" disabled={stale} onClick={edit}><SlidersHorizontal/>Grenzwerte bearbeiten</Button>
    </div>
    <HistoryTable points={points} metric={metric}/>
  </>
}

export function MonitoringHistory(props:Props){
  const {history,period,setPeriod}=props
  const data=history.data?.range===period?history.data:undefined
  return <section className="panel monitor-history" aria-labelledby="monitoring-history">
    <header>
      <div>
        <h2 tabIndex={-1} id="monitoring-history">Messverlauf</h2>
        <p className="hint">{data?'Höchstwert je '+stepLabel(data.stepSeconds)+' · Stand '+stamp.format(new Date(data.time))+' UTC':
          'Messwerte der letzten 30 Tage'}</p>
      </div>
      <div className="segments" role="group" aria-label="Zeitraum">
        {(Object.keys(periods) as Period[]).map(key=><Button key={key} aria-pressed={key===period} onClick={()=>setPeriod(key)}>
          {periods[key]}
        </Button>)}
      </div>
    </header>
    {history.error&&<div className="history-retry">
      <ErrorNote text={(data?'Veralteter Messverlauf. ':'Messverlauf nicht verfügbar. ')+history.error}/>
      <Button className="secondary" onClick={history.refresh}>Verlauf erneut laden</Button>
    </div>}
    {!data?!history.error&&<Empty icon={Clock3} title="Messverlauf wird geladen …"/>:
      !data.points.length?<Empty icon={Clock3} title="Noch keine Messwerte"/>:
      <HistoryGraph key={period} data={data} {...props}/>}
  </section>
}

const metricsPath='/api/v1/monitoring/metrics'
const example=`scrape_configs:
  - job_name: jarbor
    scheme: https
    metrics_path: ${metricsPath}
    basic_auth:
      username: JARBOR_ADMIN
      password_file: /etc/prometheus/jarbor.password
    static_configs:
      - targets: ['jarbor.example.org:443']`

export function Prometheus(){
  const url=location.origin+metricsPath
  return <section className="panel monitor-prometheus" aria-labelledby="monitoring-prometheus">
    <header>
      <h2 tabIndex={-1} id="monitoring-prometheus">Prometheus</h2>
      <p className="hint">Prometheus kann die Metriken mit einem Administratorkonto regelmäßig abrufen.</p>
    </header>
    <div className="prometheus-url"><code>{url}</code><CopyButton text={url} label="URL kopieren"/></div>
    <details>
      <summary>Prometheus einrichten</summary>
      <div className="prometheus-help">
        <p>Ergänze den Job unter <code>scrape_configs</code>. Verwende die von Prometheus erreichbare HTTPS-Adresse.
          Prüfe bei einem Reverse Proxy auch Port und Pfad.</p>
        <p>Trage statt <code>JARBOR_ADMIN</code> ein lokales Administratorkonto ein. Hinterlege das Passwort in einer
          geschützten Datei auf dem Prometheus-Server und passe den Dateipfad an.</p>
        <pre><code>{example}</code></pre>
        <CopyButton text={example} label="Vorlage kopieren"/>
        <p>Prüfe nach dem Laden der Konfiguration in Prometheus die Abfrage <code>up{'{job="jarbor"}'}</code> für die
          Erreichbarkeit und <code>depot_up</code> für die Betriebsbereitschaft. Beide sollten den Wert 1 liefern.</p>
      </div>
    </details>
  </section>
}
