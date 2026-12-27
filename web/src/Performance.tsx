import { useState } from 'react'
import { ArrowUpRight, LoaderCircle, Pause, Play } from 'lucide-react'
import { message, retrievalOutcomes, type Session } from './api'
import { Button, ErrorNote, number } from './shared'
import './performance.css'

type IndexState={total:number,pending:number,failed:number,partial:number,paused:boolean}
type Cache={hits:number,remote:number,offline:number,stale:number}
type Retrieval={
  requestId:string,time:string,repo:string,method:'GET'|'HEAD',status:number,
  durationMs:number,outcome:keyof typeof retrievalOutcomes
}
export type PerformanceReport={
  index:IndexState,cache:Cache,windowMinutes:number,requests:number,
  slowThresholdMs:number,slowCount:number,slow:Retrieval[]
}
type Props={data:PerformanceReport,api:Session,reload:()=>void,stale:boolean}

const clock=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'medium',timeZone:'UTC'})
const duration=(ms:number)=>ms<1000?number(ms)+' ms':number(ms/1000)+' s'
const percent=(n:number)=>n.toLocaleString('de-DE',{style:'percent',maximumFractionDigits:1})

function IndexProgress({data:{index},api,reload,stale}:Props){
  const [posting,setPosting]=useState(false)
  const [last,setLast]=useState<IndexState>()
  const [error,setError]=useState('')
  const {paused,total,pending,failed,partial}=index
  const done=total-pending
  // Keep the control focused but prevent repeats until the refreshed measurement arrives.
  const busy=posting||last===index&&!stale
  async function toggle(){
    if(busy||stale)return
    setPosting(true)
    setError('')
    try{
      await api.send('POST','/monitoring/index',{paused:!paused})
      setLast(index)
    }catch(e){setError(message(e))}
    finally{
      setPosting(false)
      reload()
    }
  }
  return <div className="perf-index">
    <div className="perf-head">
      <h3>POM-Index</h3>
      <Button className="secondary" disabled={stale} aria-disabled={busy||stale} aria-busy={busy}
        aria-describedby="perf-index-help" onClick={toggle}>
        {busy?<LoaderCircle className="spin"/>:paused?<Play/>:<Pause/>}
        {paused?'Fortsetzen':'Pausieren'}
      </Button>
    </div>
    {total>0?<><div className="perf-value"><strong>{number(done)}</strong><span>von {number(total)} bearbeitet</span></div>
      <progress max={total} value={done} aria-label="Bearbeitete POMs" aria-valuetext={number(done)+' von '+number(total)}/>
    </>:<p className="perf-empty">Noch keine POMs im Bestand.</p>}
    <p className="hint" aria-live="polite">
      {paused?'Pausiert':pending?'In Arbeit':'Keine offenen Aufgaben'}
      {pending>0&&' · '+number(pending)+' offen'}
      {partial>0&&' · '+number(partial)+' teilweise ausgewertet'}
      {failed>0&&' · '+number(failed)+' fehlgeschlagen'}
    </p>
    <p className="hint" id="perf-index-help">{paused?
      'Die Pause gilt auch nach einem Neustart. Begonnene Auswertungen können noch abschließen.':
      'Pausieren stoppt neue Auswertungen für alle Repositories, auch nach einem Neustart.'}</p>
    <ErrorNote text={error}/>
  </div>
}

function CacheStats({cache:{hits,remote,offline,stale}}:{cache:Cache}){
  const total=hits+remote
  return <div className="perf-cache">
    <div className="perf-head"><h3>Cachetreffer</h3></div>
    {total>0?<>
      <div className="perf-value"><strong>{percent(hits/total)}</strong>
        <span>bei {number(total)} {total===1?'Abruf':'Abrufen'}</span>
      </div>
      <div className="perf-bar" aria-hidden="true">
        <span className="perf-hit" style={{width:(100*hits/total)+'%'}}/>
        <span className="perf-remote" style={{width:(100*remote/total)+'%'}}/>
      </div>
      <div className="perf-legend">
        <span className="perf-hit">{number(hits)} aus dem Cache</span>
        <span className="perf-remote">{number(remote)} von der Quelle</span>
      </div>
    </>:<p className="perf-empty">Keine regulären Cachetreffer oder erfolgreichen Remote-Abrufe im Zeitraum.</p>}
    <p className="hint">Separat gezählt · {number(offline)} im Offline-Modus · {number(stale)} aus veraltetem Cache</p>
  </div>
}

function SlowRequests({data:d}:{data:PerformanceReport}){
  const longest=d.slow[0]?.durationMs
  return <div className="perf-slow">
    <h3>Langsame Abrufe</h3>
    <p className="hint">Ab {duration(d.slowThresholdMs)}
      {d.requests>0&&' · '+number(d.slowCount)+' von '+number(d.requests)+' '+(d.requests===1?'Abruf':'Abrufen')}
      {d.slowCount>d.slow.length&&' · Die '+number(d.slow.length)+' langsamsten werden angezeigt'}
    </p>
    {!d.slow.length?<p className="perf-empty">{d.requests?'Alle Abrufe lagen unter der Schwelle.':'Keine Abrufe im Zeitraum erfasst.'}</p>:
      <ol>{d.slow.map(row=>{
        const time=clock.format(new Date(row.time))+' UTC'
        return <li key={row.requestId}>
          <strong>{duration(row.durationMs)}<span aria-hidden="true" style={{width:100*row.durationMs/longest+'%'}}/></strong>
          <div>
            <code>{row.repo}</code>
            <p className="hint"><time dateTime={row.time}>{time}</time> · {row.method} · HTTP {row.status} · {retrievalOutcomes[row.outcome]}</p>
          </div>
          <a className="retrieval-jump" href={'#retrievals?'+new URLSearchParams({requestId:row.requestId})}
            aria-label={'Abruf prüfen · '+row.repo+' · '+time+' · '+row.method+' · '+duration(row.durationMs)}>
            Abruf prüfen <ArrowUpRight aria-hidden="true"/>
          </a>
        </li>
      })}</ol>}
  </div>
}

export function Performance(props:Props){
  const {data,stale}=props
  return <section className="panel monitor-performance" aria-labelledby="monitoring-performance">
    <header>
      <h2 tabIndex={-1} id="monitoring-performance">Leistung</h2>
      <p className="hint">{stale&&'Veralteter Stand · '}Cache und Abrufe der letzten {number(data.windowMinutes)} Minuten · bis zu 100.000 protokollierte Anfragen</p>
    </header>
    <div className="perf-overview">
      <IndexProgress {...props}/>
      <CacheStats cache={data.cache}/>
    </div>
    <SlowRequests data={data}/>
  </section>
}
