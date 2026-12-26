import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRightLeft } from 'lucide-react'
import { message, RequestError, type MavenCoordinates, type Session } from './api'
import { Button, bytes, date, ErrorNote, number, SearchBox } from './shared'
import { ExportButton, zone } from './LogControls'
import type { VersionRef } from './MavenArtifacts'

const pomStatus={
  ok:'POM ausgewertet',unavailable:'Keine lesbare POM im Bestand',invalid:'POM ungültig',
  tooLarge:'POM überschreitet die Auswertungsgrenze',unreadable:'POM konnte nicht gelesen werden'
}
const changes={added:'Hinzugefügt',removed:'Entfernt',changed:'Geändert',unchanged:'Unverändert'}
const edgeFields={version:'Version',scope:'Scope',optional:'Optional',managed:'Version aus dependencyManagement',exclusions:'Ausschlüsse'}
type Side=VersionRef&MavenCoordinates&{size:number,created:string,pom:{
  status:keyof typeof pomStatus,path:string|null,sha256:string|null,notes:string[]
}}
type Change=keyof typeof changes
type Field=keyof typeof edgeFields
type Edge={groupId:string,artifactId:string,type:string,classifier:string,version:string,scope:string,optional:boolean,
  managed:boolean,exclusions:string[]}
type Difference={before:Edge|null,after:Edge|null,change:Change,fields:Field[]}
type ComparisonResult={
  base:Side,target:Side,order:'higher'|'lower'|'equal',sameContent:boolean,sizeDelta:number,
  properties:{key:string,before:string[],after:string[]}[],dependencies:Difference[]|null
}

function FileSide({label,file}:{label:string,file:Side}){
  const pom=file.pom
  return <section className="compare-side" aria-label={label}>
    <span>{label}</span>
    <h3>{file.version}</h3>
    <strong>{file.repo}</strong>
    <code>{file.path}</code>
    <p className="hint" title={number(file.size)+' Byte'}>{bytes(file.size)} · Gespeichert am {date(file.created)} ({zone})</p>
    <p className="hint" data-pom={pom.status}>{pomStatus[pom.status]}</p>
    <details>
      <summary>SHA-256 und POM-Details</summary>
      <dl>
        <dt>SHA-256 der Datei</dt><dd><code>{file.sha256}</code></dd>
        {pom.path&&<><dt>POM-Pfad</dt><dd><code>{pom.path}</code></dd></>}
        {pom.sha256&&<><dt>SHA-256 der POM</dt><dd><code>{pom.sha256}</code></dd></>}
      </dl>
      {pom.notes.map((note,index)=><p key={index} className="hint">{note}</p>)}
    </details>
  </section>
}

function Summary({result}:{result:ComparisonResult}){
  const {base,target,order,sameContent,sizeDelta}=result
  return <>
    <div className="compare-heading">
      <code>{base.groupId}:{base.artifactId}</code>
      <p className="hint">Dateiendung · {base.extension} · Classifier · {base.classifier||'Ohne'}</p>
    </div>
    <div className="compare-sides">
      <FileSide label="Basis" file={base}/><FileSide label="Ziel" file={target}/>
    </div>
    <div className="compare-result" data-same={sameContent} role="status">
      <div><span>Maven-Versionsrang</span><strong>{order==='higher'?'Ziel höher':order==='lower'?'Ziel niedriger':'Gleichrangig'}</strong></div>
      <div><span>Dateiinhalt (SHA-256)</span><strong>{sameContent?'Identisch':'Unterschiedlich'}</strong></div>
      <div><span>Größe · Ziel minus Basis</span><strong title={number(sizeDelta)+' Byte'}>{sizeDelta>0?'+':sizeDelta<0?'−':''}{bytes(Math.abs(sizeDelta))}</strong></div>
    </div>
    {order==='equal'&&!sameContent&&<p className="hint">Maven stuft beide Versionen gleich ein. Die Dateien haben unterschiedliche Prüfsummen.</p>}
  </>
}

function EdgeValues({edge,fields}:{edge:Edge|null,fields:Field[]}){
  if(!edge)return <p>Nicht vorhanden</p>
  const value=(field:Field)=>{
    switch(field){
      case 'version':return edge.version||'Nicht angegeben'
      case 'scope':return edge.scope
      case 'optional':case 'managed':return edge[field]?'Ja':'Nein'
      case 'exclusions':return edge.exclusions.join(', ')||'Keine'
    }
  }
  return <>{(Object.keys(edgeFields) as Field[]).map(field=>{
    if(!['version','scope'].includes(field)&&!fields.includes(field)&&
      !(field==='exclusions'?edge.exclusions.length:edge[field]))return null
    const name=fields.includes(field)?<strong>{edgeFields[field]}</strong>:edgeFields[field]
    return <p key={field}>{name} · <code>{value(field)}</code></p>
  })}</>
}

function ChangeRow({name,change,hint,before,after}:{
  name:string,change:Change,hint?:string,before:ReactNode,after:ReactNode
}){
  return <li data-change={change} tabIndex={-1}>
    <div className="compare-key"><strong>{name}</strong><span>{changes[change]}</span>{hint&&<p className="hint">{hint}</p>}</div>
    <div className="compare-values">
      <div><span>Basis</span>{before}</div>
      <div><span>Ziel</span>{after}</div>
    </div>
  </li>
}

function DifferenceList<T>({title,kind,rows,render,children}:{
  title:string,kind:string,rows:T[],render:(row:T,index:number)=>ReactNode,children:ReactNode
}){
  const [limit,more]=useState(10)
  const list=useRef<HTMLUListElement>(null)
  useLayoutEffect(()=>{
    if(limit<=10)return
    const next=list.current?.querySelectorAll('li')[limit-10]
    next?.focus({preventScroll:true})
    next?.scrollIntoView({block:'start'})
  },[limit])
  return <section className={'compare-diff compare-'+kind} aria-label={title}>
    <h3>{title}</h3>
    {children}
    {rows.length>0&&<ul className="compare-list" ref={list}>{rows.slice(0,limit).map(render)}</ul>}
    {limit<rows.length&&<Button className="secondary" onClick={()=>more(n=>n+10)}>Weitere {kind==='properties'?'Eigenschaften':'Abhängigkeiten'} anzeigen</Button>}
  </section>
}

const values=(items:string[])=>items.length?items.map(value=><code key={value}>{value}</code>):<p>Nicht vorhanden</p>
const defaults={query:'',mode:'all',unchanged:false}
type Filters=typeof defaults
function Differences({result,selection,change}:{result:ComparisonResult,selection:Filters,change:(filters:Filters)=>void}){
  const {query,mode,unchanged}=selection
  const term=query.trim().toLowerCase()
  const matches=(change:Change,parts:string[])=>{
    if(mode!=='all'&&change!==mode)return false
    return !term||parts.some(part=>part.toLowerCase().includes(term))
  }
  const properties=result.properties.map(row=>({...row,change:(!row.before.length?'added':!row.after.length?'removed':'changed') as Change}))
    .filter(row=>matches(row.change,[row.key,...row.before,...row.after]))
  const dependencies=result.dependencies?.filter(row=>{
    if(row.change==='unchanged'&&!unchanged)return false
    const parts=(edge:Edge|null)=>edge?[edge.groupId+':'+edge.artifactId,edge.type,edge.classifier,edge.version,edge.scope,...edge.exclusions]:[]
    return matches(row.change,[...parts(row.before),...parts(row.after),...row.fields.map(field=>edgeFields[field])])
  })??[]
  const all=result.dependencies??[]
  const changed=all.filter(row=>row.change!=='unchanged').length
  const filter=JSON.stringify([term,mode,unchanged])
  return <>
    <div className="compare-filter" role="group" aria-label="Vergleich filtern">
      <SearchBox label="Vergleich durchsuchen" placeholder="Name oder Wert" value={query} change={query=>change({...selection,query})} maxLength={511}/>
      <select aria-label="Änderungsart" value={mode} onChange={event=>change({...selection,mode:event.target.value})}>
        <option value="all">Alle Änderungsarten</option>
        <option value="added">Hinzugefügt</option>
        <option value="removed">Entfernt</option>
        <option value="changed">Geändert</option>
      </select>
      {all.length>changed&&<label><input type="checkbox" checked={mode==='all'&&unchanged} disabled={mode!=='all'}
        onChange={event=>change({...selection,unchanged:event.target.checked})}/>Unveränderte Abhängigkeiten zeigen</label>}
      {(query||mode!=='all'||unchanged)&&<Button className="secondary" onClick={event=>{
        event.currentTarget.closest('.compare-filter')?.querySelector('input')?.focus()
        change(defaults)
      }}>Filter zurücksetzen</Button>}
    </div>
    <DifferenceList title="Eigenschaften" kind="properties" rows={properties} key={'props'+filter}
      render={row=><ChangeRow key={row.key} name={row.key} change={row.change} before={values(row.before)} after={values(row.after)}/>}>
      <p role="status" className="hint">{!result.properties.length?'Keine Unterschiede bei den Eigenschaften.':
        !properties.length?'Keine Eigenschaften passen zum Filter.':number(properties.length)+' von '+number(result.properties.length)+' Unterschieden im Filter.'}</p>
    </DifferenceList>
    <DifferenceList title="Direkte Abhängigkeiten" kind="dependencies" rows={dependencies} key={'deps'+filter}
      render={(row,index)=>{
        const edge=row.after??row.before!
        const hint='Typ · '+edge.type+' · Classifier · '+(edge.classifier||'Ohne')+
          (row.fields.length?' · Geändert · '+row.fields.map(field=>edgeFields[field]).join(', '):'')
        return <ChangeRow key={index} name={edge.groupId+':'+edge.artifactId} change={row.change} hint={hint}
          before={<EdgeValues edge={row.before} fields={row.fields}/>} after={<EdgeValues edge={row.after} fields={row.fields}/>}/>
      }}>
      {result.dependencies===null?<p role="status">Kein Abhängigkeitsvergleich möglich. Dafür müssen beide POMs auswertbar sein.</p>:<>
        <p role="status" className="hint">{number(changed)} von {number(all.length)} abweichend. {number(dependencies.length)} im Filter.</p>
        <p className="hint">Direkte Angaben der gespeicherten POMs. Maven kann durch Eltern-POMs, Profile oder transitive Abhängigkeiten weitere Versionen verwenden.</p>
        {(result.base.pom.notes.length>0||result.target.pom.notes.length>0)&&<p className="hint">Hinweise zur Auswertung findest du oben in den POM-Details.</p>}
      </>}
    </DifferenceList>
  </>
}

export function Comparison({api,left,right,back,invalidate}:{
  api:Session,left:VersionRef,right:VersionRef,back:()=>void,invalidate:(value:boolean)=>void
}){
  const [reverse,flip]=useState(false)
  const [attempt,retry]=useState(0)
  const [filters,setFilters]=useState(defaults)
  const [report,setReport]=useState<{url:string,result:ComparisonResult}>()
  const [error,warn]=useState('')
  const [exportError,warnExport]=useState('')
  const opener=useRef<HTMLButtonElement>(null)
  const [a,b]=reverse?[right,left]:[left,right]
  const url=new URLSearchParams({repo:a.repo,path:a.path,sha256:a.sha256,otherRepo:b.repo,otherPath:b.path,otherSha256:b.sha256}).toString()
  const result=report?.url===url?report.result:undefined
  useLayoutEffect(()=>{
    // Repeated native dialog cancellations may be non-cancelable in Chrome.
    // Escape closes only this inner view and keeps the version selection.
    const dialog=opener.current?.closest('dialog')
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing)return
      event.preventDefault()
      back()
    }
    dialog?.addEventListener('keydown',escape)
    return ()=>dialog?.removeEventListener('keydown',escape)
  },[back])
  useLayoutEffect(()=>{
    opener.current?.focus({preventScroll:true})
    opener.current?.closest('dialog')?.scrollTo(0,0)
  },[attempt,error])
  useEffect(()=>{
    const request=new AbortController()
    setReport(undefined)
    warn('')
    warnExport('')
    api.get<ComparisonResult>('/artifacts/compare?'+url,request.signal).then(result=>{
      if(!request.signal.aborted)setReport({url,result})
    }).catch(e=>{
      if(request.signal.aborted)return
      const status=e instanceof RequestError?e.status:0
      if([401,403,404,409].includes(status))invalidate(true)
      warn(status===409?'Eine Datei wurde seit der Auswahl geändert. Gehe zurück und wähle sie erneut aus.':
        [403,404].includes(status)?'Mindestens eine Datei ist nicht mehr verfügbar.':message(e))
    })
    return ()=>request.abort()
  },[api,url,attempt,invalidate])
  return <div className="comparison">
    <div className="compare-actions">
      <button ref={opener} type="button" className="secondary" onClick={back}><ArrowLeft/>Zurück zur Auswahl</button>
      {!error&&<Button className="secondary" aria-disabled={!result} onClick={()=>{if(result)flip(!reverse)}}><ArrowRightLeft/>Richtung tauschen</Button>}
      {result&&<ExportButton api={api} key={url} expectedJson={result} label="JSON laden" filename="Jarbor-Versionsvergleich.json"
          url={'artifacts/compare.json?'+url} error={(text,status)=>{
            if(status&&[401,403,404,409].includes(status)){
              invalidate(true)
              setReport(undefined)
              warn(text)
            }else warnExport(text)
          }}/>}
    </div>
    <ErrorNote text={exportError}/>
    {error?<><ErrorNote text={error}/><Button className="secondary" onClick={()=>retry(i=>i+1)}>Erneut versuchen</Button></>:
      !result?<p role="status">Versionen werden verglichen …</p>:<>
        <Summary result={result}/>
        <Differences result={result} selection={filters} change={setFilters}/>
      </>}
  </div>
}
