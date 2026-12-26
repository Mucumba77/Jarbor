import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Activity, ArrowUpRight, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { message } from './api'
import { Button, Empty, ErrorNote, Heading, IconButton, SearchBox, date, number, type Workspace } from './shared'
import { AppliedFilters, day, ExportButton, LogPages, parameters, zone } from './LogControls'

type Entry = {id:string,time:string,actor:string,action:string,repo:string,path:string}
type Page = {items:Entry[],next:string|null,actions:Record<string,string>}
type Fields = {actor:string,repo:string,path:string,from:string,to:string}
type Filters = Fields & {q:string,action:string}
const empty:Filters = {q:'',action:'',actor:'',repo:'',path:'',from:'',to:''}
const labels:Record<keyof Filters,string> = {
  q:'Suche',action:'Aktion',actor:'Ausgeführt von',repo:'Repository',path:'Pfad',from:'Von',to:'Bis'
}
const fileActions = new Set(['UPLOAD','CACHE','COPY','PROPERTIES','UPDATE_METADATA','RESTORE'])
function readLink():Filters {
  const values=new URLSearchParams(location.hash.split('?')[1])
  return {...empty,repo:values.get('repo')||'',path:values.get('path')||''}
}

function EventTable({items,actions,info}:Pick<Page,'items'|'actions'>&Pick<Workspace,'info'>){
  const repos=new Map(info.repositories.map(r=>[r.key,r]))
  return <table className="events">
    <thead><tr><th>Aktion</th><th>Ziel</th><th>Ausgeführt von</th><th>Zeitpunkt</th></tr></thead>
    <tbody>{items.map(entry=>{
      const {id,time,actor,action,repo,path}=entry
      const target=[repo,path].filter(Boolean).join('/')||'–'
      const available=repos.get(repo)
      const file=path&&fileActions.has(action)
      const href=available&&(
        !file?'#repositories?setup='+encodeURIComponent(repo):
        available.enabled&&path.length<=511?'#artifacts?'+new URLSearchParams({repo,q:path}):null
      )
      return <tr key={id} data-action={action}>
        <td><strong className="activity-event">{actions[action]||action}</strong></td>
        <td data-label="Ziel">{href?<a className="mono" href={href}>{target}</a>:<span className="mono">{target}</span>}</td>
        <td data-label="Ausgeführt von">{actor||'–'}</td>
        <td data-label="Zeitpunkt"><time dateTime={time}>{date(time)}</time></td>
      </tr>
    })}</tbody>
  </table>
}

export function Activities({api,info}:Workspace){
  const [filters,setFilters]=useState(readLink)
  const [draft,edit]=useState<Fields>()
  const [validation,validate]=useState('')
  const [cursors,paginate]=useState<string[]>([])
  const [attempt,retry]=useState(0)
  const [result,setResult]=useState<{url:string,attempt:number,info:Workspace['info'],page?:Page,error?:string}>()
  const [actions,setActions]=useState<Record<string,string>>({})
  const [downloadError,report]=useState('')
  const summary=useRef<HTMLDivElement>(null)
  const panel=useRef<HTMLElement>(null)
  const first=useRef<HTMLInputElement>(null)
  const admin=info.role==='admin'
  const query=parameters(filters)
  const before=cursors.at(-1)
  const url='/activities?limit=30'+(query?'&'+query:'')+(before?'&before='+encodeURIComponent(before):'')
  const shown=result?.url===url&&result.attempt===attempt&&result.info===info?result:undefined
  const page=shown?.page
  const updated=!!draft&&(['actor','repo','path','from','to'] as const).some(key=>draft[key]!==filters[key])
  const active=(Object.keys(labels) as (keyof Filters)[]).filter(key=>filters[key])
  const refresh=()=>{
    retry(n=>n+1)
    report('')
  }

  useEffect(()=>{
    const visit=()=>{
      if(location.hash.split('?')[0]!=='#activities')return
      setFilters(readLink())
      edit(undefined)
      paginate([])
      validate('')
      report('')
    }
    window.addEventListener('hashchange',visit)
    return ()=>window.removeEventListener('hashchange',visit)
  },[])
  useEffect(()=>{
    const request=new AbortController()
    const {signal}=request
    const timer=window.setTimeout(async()=>{
      try{
        const data=await api.get<Page>(url,signal)
        if(signal.aborted)return
        setActions(data.actions)
        setResult({url,attempt,info,page:data})
      }catch(e){
        if(!signal.aborted)setResult({url,attempt,info,error:message(e)})
      }
    },filters.q?210:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,info,url,attempt,filters.q])

  const apply=(next:Filters,close=false)=>{
    paginate([])
    report('')
    setFilters(next)
    if(close){edit(undefined);validate('')}
    // Only keep the repository/path from a direct link in the address bar.
    const linked=readLink()
    if((linked.repo&&linked.repo!==next.repo)||(linked.path&&linked.path!==next.path)){
      const retained=new URLSearchParams()
      if(linked.repo&&linked.repo===next.repo)retained.set('repo',linked.repo)
      if(linked.path&&linked.path===next.path)retained.set('path',linked.path)
      history.replaceState(history.state,'','#activities'+(retained.size?'?'+retained:''))
    }
  }
  const focusSearch=()=>panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
  const submit=(event:FormEvent)=>{
    event.preventDefault()
    if(!draft)return
    if(draft.from&&draft.to&&day(draft.from)>day(draft.to)){
      validate('Das Enddatum muss am oder nach dem Startdatum liegen.')
      panel.current?.querySelector<HTMLInputElement>('#activity-to')?.focus()
      return
    }
    apply({...filters,actor:draft.actor.trim(),repo:draft.repo.trim(),path:draft.path.trim(),from:draft.from,to:draft.to},true)
    focusResults()
  }
  const focusResults=()=>{
    summary.current?.focus({preventScroll:true})
    summary.current?.scrollIntoView({block:'start'})
  }
  const drop=(key:keyof Filters)=>{
    apply({...filters,[key]:''})
    if(draft&&key!=='q'&&key!=='action')edit({...draft,[key]:''})
    focusSearch()
  }
  const reset=()=>{
    apply(empty,true)
    focusSearch()
  }
  const describe=(field:keyof Filters)=>{
    const value=filters[field]
    if(field==='from'||field==='to')return day(value).toLocaleDateString('de-DE')
    if(field==='action')return actions[value]||value
    return value
  }
  const field=(key:keyof Fields,value:string)=>{
    edit(previous=>previous&&{...previous,[key]:value})
    validate('')
  }
  const open=()=>{
    validate('')
    if(draft){edit(undefined);return}
    edit(filters)
    requestAnimationFrame(()=>first.current?.focus())
  }
  const go=(stack:string[])=>{paginate(stack);focusResults()}
  return <div className="activities">
    <Heading title="Aktivitäten" subtitle="Verfolge, wer wann etwas geändert hat. Verlinkte Ziele führen zum heutigen Bestand.">
      {admin&&<ExportButton key={query} api={api} label="CSV exportieren" filename="Jarbor-Aktivitaeten.csv"
        url={'activities/export.csv'+(query?'?'+query:'')} disabled={updated||!page?.items.length} error={report}/>}
    </Heading>
    <section className="panel activity-panel" ref={panel} aria-label="Änderungsverlauf">
      <div className="activity-toolbar">
        <SearchBox label="Aktivitäten durchsuchen" maxLength={511} value={filters.q} change={q=>apply({...filters,q})}/>
        <select aria-label="Aktion" value={filters.action} onChange={event=>apply({...filters,action:event.target.value})}>
          <option value="">Alle Aktionen</option>
          {Object.entries(actions).sort((a,b)=>a[1].localeCompare(b[1],'de')).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select>
        <Button className="secondary" aria-expanded={!!draft} aria-controls={draft?'activity-filters':undefined} onClick={open}>
          <SlidersHorizontal/>Weitere Filter
        </Button>
        <IconButton label="Aktivitäten aktualisieren" onClick={()=>{paginate([]);refresh()}}><RefreshCw/></IconButton>
      </div>
      {draft&&<form id="activity-filters" className="activity-filters" onSubmit={submit}>
        <label>Ausgeführt von<input ref={first} value={draft.actor} maxLength={128} placeholder="Teil des Namens" onChange={e=>field('actor',e.target.value)}/></label>
        <label>Repository<input value={draft.repo} list="activity-repos" maxLength={63} placeholder="Genauer Schlüssel" onChange={e=>field('repo',e.target.value)}/>
          <datalist id="activity-repos">{info.repositories.map(repo=><option value={repo.key} key={repo.key}/>)}</datalist>
        </label>
        <label className="activity-path">Pfad<input value={draft.path} maxLength={1500} placeholder="Vollständiger Pfad" onChange={e=>field('path',e.target.value)}/></label>
        <label>Von<input type="date" min="0001-01-01" max="9999-12-31" value={draft.from} onChange={e=>field('from',e.target.value)}/></label>
        <label>Bis<input type="date" id="activity-to" min="0001-01-01" max="9999-12-31" value={draft.to} onChange={e=>field('to',e.target.value)} aria-invalid={!!validation}/></label>
        <Button type="submit" className="primary">Filter anwenden</Button>
        <span className="hint">Beide Tage zählen vollständig in deiner lokalen Zeitzone ({zone}).{admin&&' Auch gelöschte Repositories lassen sich per Schlüssel filtern.'}</span>
        <ErrorNote text={validation}/>
      </form>}
      <AppliedFilters active={active} labels={labels} updated={updated} drop={drop} reset={reset} describe={describe}/>
      <div className="activity-results" ref={summary} tabIndex={-1}>
        <span role="status">{page?'Seite '+number(cursors.length+1)+' · '+number(page.items.length)+(page.items.length===1?' Eintrag':' Einträge'):
          shown?.error?'Abruf fehlgeschlagen':'Aktivitäten werden geladen …'}</span>
        {admin&&<span>CSV-Export bis 10.000 Zeilen. <a href="#retrievals">Abrufe ansehen <ArrowUpRight size={14}/></a></span>}
      </div>
      <ErrorNote text={downloadError}/>
      <ErrorNote text={shown?.error||''}/>
      {shown?.error&&<div className="empty"><Button className="secondary" onClick={refresh}>Erneut versuchen</Button></div>}
      {page&&(page.items.length?<EventTable items={page.items} actions={page.actions} info={info}/>:
        <Empty icon={Activity} title={active.length?'Keine Treffer':'Noch keine Aktivitäten'}>
          {active.length>0&&<p>Ändere die Filter oder setze sie zurück, um alle sichtbaren Änderungen anzuzeigen.</p>}
        </Empty>)}
      <LogPages cursors={cursors} next={page?.next} go={go}/>
    </section>
  </div>
}
