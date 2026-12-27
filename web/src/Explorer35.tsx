import { useEffect, useId, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Database, FolderOpen, GitCompareArrows, Package } from 'lucide-react'
import { message, type Artifact } from './api'
import { Button, ErrorNote, IconButton, date, number, type Workspace } from './shared'
import './explorer35.css'

export type ModuleSummary={
  groupId:string,artifactId:string,versions:number,sources:number,files:number,created:string
}
export type ModuleSelection={groupId:string,artifactId:string,offset:number}
type Reference=Pick<Artifact,'repo'|'path'|'sha256'>
type Entry=Reference & {version:string,files:number,created:string}
type Page={total:number,items:Entry[]}
type Props={
  api:Workspace['api'],items:ModuleSummary[],filters:string,
  initial?:ModuleSelection,remember?:(value?:ModuleSelection)=>void,
  select:(item:Reference,versions?:boolean)=>void,
  openFolder:(item:Pick<Reference,'repo'|'path'>)=>void
}
type RowProps=Omit<Props,'items'|'initial'|'remember'> & {
  item:ModuleSummary,start?:number,remember:(offset?:number)=>void
}
const limit=10
const files=(n:number)=>number(n)+(n===1?' Datei':' Dateien')

function Versions({api,item,filters,select,openFolder,start,remember}:RowProps){
  const [offset,move]=useState(start??0)
  const [attempt,retry]=useState(0)
  const [page,setPage]=useState<Page>()
  const [error,setError]=useState('')
  const lead=useRef<HTMLSpanElement>(null)
  const params=new URLSearchParams(filters)
  params.set('moduleGroup',item.groupId)
  params.set('moduleArtifact',item.artifactId)
  params.set('offset',String(offset))
  params.set('limit',String(limit))
  const url='/artifacts/modules?'+params
  const direction=params.get('sort')==='oldest'?'aufsteigend':'absteigend'
  useEffect(()=>{
    const request=new AbortController()
    api.get<Page>(url,request.signal).then(result=>{
      if(request.signal.aborted)return
      if(offset>0&&offset>=result.total)move(Math.max(0,Math.ceil(result.total/limit)-1)*limit)
      else setPage(result)
    }).catch(e=>{if(!request.signal.aborted)setError(message(e))})
    return ()=>request.abort()
  },[api,url,attempt,offset])
  const go=(next:number)=>{
    lead.current?.focus({preventScroll:true})
    lead.current?.scrollIntoView({block:'nearest'})
    setPage(undefined)
    setError('')
    remember(next)
    if(offset===next)retry(n=>n+1)
    else move(next)
  }
  const choose=(entry:Entry,versions?:boolean)=>{
    remember(offset)
    select(entry,versions)
  }
  const range=page&&number(offset+1)+'–'+number(offset+page.items.length)+' von '+number(page.total)
  return <>
    <div className="module-lead">
      <span ref={lead} role="status" aria-atomic="true" tabIndex={-1}>
        {error?'Versionen nicht verfügbar':!page?'Versionen werden geladen …':!page.total?'Keine passenden Versionen mehr':
          page.total===1?'Ein Eintrag':(page.total>limit?range+' Einträgen':number(page.total)+' Einträge')+' · Nach Speicherzeit '+direction}
      </span>
      {!!page?.total&&<span className="hint">Pro Version und Quelle siehst du eine passende Datei.</span>}
    </div>
    {(error||page?.total===0)&&<div className="module-retry">
      <ErrorNote text={error}/><Button className="secondary" onClick={()=>go(offset)}>Erneut versuchen</Button>
    </div>}
    {!!page?.total&&<ol className="module-entries" start={offset+1}>
      {page.items.map(entry=>{
        const name=entry.path.split('/').at(-1)!
        const label=name+' · '+entry.repo
        return <li key={entry.repo+'/'+entry.version}>
          <div className="module-entry-id">
            <strong>{entry.version}</strong>
            <span><Database aria-hidden="true"/>{entry.repo}</span>
          </div>
          <div className="module-sample">
            <button type="button" className="name-btn" aria-label={label} onClick={()=>choose(entry)}>{name}</button>
            <span>{files(entry.files)} · <time dateTime={entry.created}>{date(entry.created)}</time></span>
          </div>
          <div className="module-controls">
            <IconButton label={'Ordner öffnen · '+label} onClick={()=>{remember(offset);openFolder(entry)}}><FolderOpen/></IconButton>
            <IconButton label={'Versionen vergleichen · '+label} onClick={()=>choose(entry,true)}><GitCompareArrows/></IconButton>
            <IconButton label={'Details · '+label} onClick={()=>choose(entry)}><ChevronRight/></IconButton>
          </div>
        </li>
      })}
    </ol>}
    {page&&page.total>limit&&<div className="module-pager">
      <span>{range}</span>
      <IconButton label="Vorherige Versionen" disabled={offset===0} onClick={()=>go(offset-limit)}><ChevronLeft/></IconButton>
      <IconButton label="Weitere Versionen" disabled={offset+limit>=page.total} onClick={()=>go(offset+limit)}><ChevronRight/></IconButton>
    </div>}
  </>
}

function ModuleRow(props:RowProps){
  const {groupId,artifactId,versions,sources,created}=props.item
  const [start,expand]=useState(props.start)
  const open=start!==undefined
  const opener=useRef<HTMLButtonElement>(null)
  const id=useId()
  useEffect(()=>{
    if(props.start!==undefined&&(document.activeElement===document.body||document.activeElement?.matches('h1'))){
      opener.current?.focus({preventScroll:true})
      opener.current?.scrollIntoView({block:'nearest'})
    }
  },[])
  const toggle=()=>{
    const next=open?undefined:0
    expand(next)
    props.remember(next)
  }
  const counts=[
    number(versions)+(versions===1?' Version':' Versionen'),
    number(sources)+(sources===1?' Quelle':' Quellen'),
    files(props.item.files)
  ]
  return <article className="module-row" onKeyDown={e=>{
    if(e.key==='Escape'&&open){
      e.preventDefault()
      toggle()
      opener.current?.focus()
    }
  }}>
    <h2>
      <button type="button" ref={opener} className="module-disclosure" aria-controls={id} aria-expanded={open}
        onClick={toggle}>
        <ChevronRight aria-hidden="true"/><Package aria-hidden="true"/>
        <span className="module-id"><strong>{artifactId}</strong> <code>{groupId}</code></span>
        <span className="module-counts">{counts.map(count=><span key={count}>{count}</span>)}</span>
        <span className="module-last"><span>Zuletzt gespeichert</span><time dateTime={created}>{date(created)}</time></span>
      </button>
    </h2>
    <div className="module-versions" id={id} hidden={!open}>{open&&<Versions {...props} start={start}/>}</div>
  </article>
}

export function ModuleExplorer({items,initial,remember,...props}:Props){
  const last=useRef(initial)
  return <div className="module-explorer">
    {items.map(item=>{
      const {groupId,artifactId}=item
      const matches=(value?:ModuleSelection)=>value?.groupId===groupId&&value.artifactId===artifactId
      return <ModuleRow key={groupId+':'+artifactId} item={item} {...props}
        start={matches(initial)?initial?.offset:undefined}
        remember={offset=>{
          if(offset===undefined&&!matches(last.current))return
          last.current=offset===undefined?undefined:{groupId,artifactId,offset}
          remember?.(last.current)
        }}/>
    })}
  </div>
}
