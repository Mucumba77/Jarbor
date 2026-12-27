import { useState, useEffect, useRef, useLayoutEffect, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { message, RequestError, type ArtifactPage, type MavenCoordinates, type MavenResolution, type Session, type UsagePom } from './api'
import { Button, ErrorNote, IconButton, SearchBox, number } from './shared'
import { PathDetails, PomEntry, PomLink, type OpenSource } from './UsagePath'
import './maven-usage.css'

type FileRef=Pick<UsagePom,'repo'|'path'|'sha256'>
type Selection={query:string,offset:number}
type Props={target:FileRef,maven:MavenCoordinates,initial?:UsagePom,openSource:OpenSource,api:Session}
const limit=10
const refOf=({repo,path,sha256}:FileRef)=>({repo,path,sha256})
const filename=(file:FileRef)=>file.path.split('/').at(-1)!
const gav=(file:MavenCoordinates,version=file.version)=>[file.groupId,file.artifactId,version].join(':')
const names=/^[-A-Za-z0-9_.]{1,100}$/

export function options(ids:string,properties:string){
  const profiles=ids.trim().split(/[,\s]+/).filter(Boolean)
  const plain=profiles.map(id=>id.replace(/^!/,''))
  if(profiles.length>20||plain.some(id=>!names.test(id)))return {error:'Bis zu 20 Profile. Je ID sind 1–100 Buchstaben (A–Z, a–z), Ziffern, Punkte, Bindestriche und Unterstriche erlaubt.'}
  if(new Set(plain).size!==plain.length)return {error:'Jedes Profil darf nur einmal vorkommen.'}
  const entries=new Map<string,string>()
  for(const row of properties.split('\n')){
    if(!row.trim())continue
    const index=row.indexOf('='),name=row.slice(0,index).trim(),value=row.slice(index+1)
    if(index<=0||!names.test(name))return {error:'Erwarte pro Zeile Name=Wert. Namen dürfen 1–100 Buchstaben (A–Z, a–z), Ziffern, Punkte, Bindestriche und Unterstriche enthalten.'}
    if(entries.has(name))return {error:'Jede Property darf nur einmal vorkommen.'}
    if(value.length>256||/[\x00-\x1f\x7f-\x9f]/.test(value))return {error:'Werte dürfen höchstens 256 Zeichen und keine Steuerzeichen enthalten.'}
    entries.set(name,value)
  }
  if(entries.size>20)return {error:'Höchstens 20 Properties sind möglich.'}
  return {profiles,properties:Object.fromEntries(entries)}
}

export function Finder({api,selection,filter,select,multiple}:{
  api:Session,selection:Selection,filter:(value:Selection)=>void,select:(file:FileRef)=>void,
  multiple?:{chosen:FileRef[],max:number,limit:number}
}){
  const limit=multiple?.limit??10
  const {query,offset}=selection
  const [attempt,retry]=useState(0)
  const [result,set]=useState<{url:string,page?:ArtifactPage,error?:string}>()
  const tools=useRef<HTMLDivElement>(null)
  const status=useRef<HTMLSpanElement>(null)
  const focus=useRef(false)
  const url='/artifacts?'+new URLSearchParams({q:query.trim(),extension:'pom',match:'exact',mainPom:'true',offset:String(offset),limit:String(limit)})
  const invalid=/[\x00-\x1f\x7f-\x9f]/.test(query)
  const current=result?.url===url&&!invalid?result:undefined
  const page=current?.page
  const error=invalid?'Entferne die Steuerzeichen aus der Suche.':current?.error
  useLayoutEffect(()=>{if(!multiple)tools.current?.querySelector('input')?.focus()},[])
  useEffect(()=>{
    if(invalid)return
    const request=new AbortController()
    const timer=setTimeout(()=>{
      api.get<ArtifactPage>(url,request.signal).then(data=>{
        if(request.signal.aborted)return
        if(offset&&offset>=data.total)filter({query,offset:Math.max(0,offset-limit)})
        else set({url,page:data})
      }).catch(e=>{if(!request.signal.aborted)set({url,error:message(e)})})
    },query?180:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,url,query,offset,invalid,filter,attempt])
  useLayoutEffect(()=>{
    if(!focus.current||!current)return
    focus.current=false
    status.current?.focus({preventScroll:true})
    status.current?.scrollIntoView({block:'nearest'})
  },[current])
  const go=(offset:number)=>{focus.current=true;filter({query,offset})}
  return <>
    {!multiple&&<><h3>Ausgangsprojekt wählen</h3>
    <p className="hint">Suche die Haupt-POM des Projekts, dessen Abhängigkeiten du prüfen möchtest.</p></>}
    <div className="resolver-search" ref={tools}>
      <SearchBox label={multiple?'Projekt-POMs suchen':'Ausgangs-POM suchen'} placeholder="Name, Pfad oder GAV" value={query} maxLength={511} change={query=>filter({query,offset:0})}/>
    </div>
    <span ref={status} role="status" tabIndex={-1}>{error?'Suche fehlgeschlagen':!page?'POMs werden geladen …':
      !page.total?'Keine passende POM im sichtbaren Bestand.':page.total>limit?
      number(offset+1)+'–'+number(Math.min(offset+limit,page.total))+' von '+number(page.total)+' POMs':number(page.total)+(page.total===1?' POM':' POMs')}</span>
    {error&&<><ErrorNote text={error}/>{!invalid&&<Button className="secondary" onClick={()=>{set(undefined);focus.current=true;retry(attempt+1)}}>Erneut versuchen</Button>}</>}
    {page&&!!page.total&&<ul className={multiple?'impact-candidates':'resolver-projects'}>
      {page.items.map(project=>{
        const label=<div><strong>{filename(project)}</strong><span>{project.repo}</span><code>{project.path}</code></div>
        const checked=multiple?.chosen.some(p=>p.repo===project.repo&&p.path===project.path)
        return <li key={project.repo+'/'+project.path}>
          {multiple?<label><input type="checkbox" checked={checked} disabled={!checked&&multiple.chosen.length>=multiple.max}
            onChange={()=>select(refOf(project))}/>{label}</label>:<>{label}
          <Button className="secondary" aria-label={'Auswählen · '+filename(project)+' aus '+project.repo} onClick={()=>select(refOf(project))}>Auswählen</Button></>}
        </li>
      })}
    </ul>}
    {page&&page.total>limit&&<div className="pagination">
      <span>Seite {number(offset/limit+1)} von {number(Math.ceil(page.total/limit))}</span>
      <IconButton label="Vorherige Seite" disabled={!offset} onClick={()=>go(offset-limit)}><ChevronLeft/></IconButton>
      <IconButton label="Nächste Seite" disabled={offset+limit>=page.total} onClick={()=>go(offset+limit)}><ChevronRight/></IconButton>
    </div>}
  </>
}

const kinds={selected:'match',different:'conflict',absent:'missing',incomplete:'partial'}

function Dependencies({entries}:{entries:MavenResolution['dependencies']}){
  const [query,filter]=useState('')
  const [shown,show]=useState(limit)
  const list=useRef<HTMLUListElement>(null)
  const q=query.trim().toLowerCase()
  const filtered=q?entries.filter(dep=>[gav(dep),dep.scope,dep.extension,dep.classifier].join(' ').toLowerCase().includes(q)):entries
  const more=()=>{
    show(shown+limit)
    requestAnimationFrame(()=>list.current?.children[shown]?.querySelector('strong')?.focus())
  }
  return <details className="resolver-dependencies">
    <summary>Aufgelöste Abhängigkeiten ({number(entries.length)})</summary>
    {entries.length>limit&&<SearchBox label="Abhängigkeiten filtern" placeholder="Modul oder Scope"
      maxLength={511} value={query} change={value=>{filter(value);show(limit)}}/>}
    {(!filtered.length||q)&&<p className="hint" role="status">{!entries.length?'Keine Abhängigkeiten aufgelöst.':
      filtered.length?number(filtered.length)+' von '+number(entries.length):'Keine Treffer für diesen Filter.'}</p>}
    <ul ref={list}>{filtered.slice(0,shown).map((dep,i)=><li key={i}>
      <div><strong tabIndex={-1}>{gav(dep)}</strong>
        <span>Scope {dep.scope} · Endung {dep.extension}{dep.classifier&&' · Classifier '+dep.classifier}{dep.optional&&' · Optional'}</span>
      </div>
    </li>)}</ul>
    {shown<filtered.length&&<Button className="secondary" onClick={more}>Weitere Abhängigkeiten anzeigen</Button>}
  </details>
}

function Resolution({result,target,maven,openSource}:Pick<Props,'target'|'maven'|'openSource'>&{result:MavenResolution}){
  const {status,selectedVersion,scope,steps,dependencyCount,activeProfiles,issues,omittedVersions,sources}=result
  const heading=useRef<HTMLHeadingElement>(null)
  const [shown,show]=useState(10)
  const list=useRef<HTMLUListElement>(null)
  const snapshotConflict=status==='different'&&(maven.version.endsWith('-SNAPSHOT')||/-\d{8}\.\d{6}-\d+$/.test(selectedVersion??''))
  const modelSource=status==='absent'&&maven.extension==='pom'&&!maven.classifier&&sources.some(pom=>
    pom.repo===target.repo&&pom.path===target.path&&pom.sha256===target.sha256)
  const title={
    selected:'Maven wählt die geprüfte Version '+(selectedVersion??maven.version),
    different:'Maven wählt Version '+selectedVersion+(snapshotConflict?'':' statt '+maven.version),
    absent:'Abhängigkeit nicht enthalten',
    incomplete:'Auflösung unvollständig'
  }
  useLayoutEffect(()=>{
    heading.current?.focus({preventScroll:true})
    heading.current?.scrollIntoView({block:'start'})
  },[])
  const more=()=>{
    show(shown+10)
    requestAnimationFrame(()=>list.current?.querySelectorAll<HTMLButtonElement>('.pom-open')[shown]?.focus())
  }
  return <>
    <div className="resolver-result" data-status={status} data-kind={kinds[status]}>
      <h3 tabIndex={-1} ref={heading}>{title[status]}</h3>
      {snapshotConflict&&<p>Geprüfte Datei <code>{filename(target)}</code> · Maven-Auswahl <strong>{selectedVersion}</strong></p>}
      <p>{status==='incomplete'?'Das Ergebnis ist vorläufig. Eine Verwendung lässt sich weder bestätigen noch ausschließen.':
        modelSource?'Maven hat diese Haupt-POM als Modellquelle gelesen. Im gewählten Klassenpfad ist sie keine Abhängigkeit.':
        status==='absent'?'Das gewählte Projekt enthält in dieser Konfiguration keine passende Abhängigkeit.':
        'Aufgelöste Koordinaten '+gav(maven,selectedVersion??maven.version)+(scope?' · Scope '+scope:'')}</p>
      <p className="hint">{number(dependencyCount)} {dependencyCount===1?'Abhängigkeit':'Abhängigkeiten'} · Aktive Profile: {activeProfiles.join(', ')||'keine'}</p>
      {!!omittedVersions.length&&<p>Verworfene Versionen: {omittedVersions.join(', ')}</p>}
      {!!issues.length&&<ul className="resolver-issues">{issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
    </div>
    {!!steps.length&&selectedVersion&&<PathDetails steps={steps} openSource={openSource}>
      <strong>{gav(maven,selectedVersion)}</strong><span>{status==='incomplete'?'Vorläufige Auswahl':'Maven-Auswahl'} · {maven.extension}{maven.classifier&&' · '+maven.classifier}</span>
    </PathDetails>}
    <Dependencies entries={result.dependencies}/>
    {!!sources.length&&<details className="resolver-sources">
      <summary>Ausgewertete POMs ({number(sources.length)})</summary>
      <ul ref={list}>{sources.slice(0,shown).map((pom,i)=><li key={i}><PomEntry pom={pom} openSource={openSource}/></li>)}</ul>
      {shown<sources.length&&<Button className="secondary" onClick={more}>Weitere POMs anzeigen</Button>}
    </details>}
  </>
}

export function MavenUsage({api,target,maven,initial,openSource}:Props){
  const [selection,filter]=useState<Selection>({query:'',offset:0})
  const [project,select]=useState<FileRef|undefined>(initial)
  const [profiles,changeProfiles]=useState('')
  const [properties,changeProperties]=useState('')
  const [scope,changeScope]=useState('all')
  const [error,setError]=useState('')
  const [busy,wait]=useState(false)
  const [result,setResult]=useState<MavenResolution>()
  const pending=useRef<AbortController|null>(null)
  const title=useRef<HTMLHeadingElement>(null)
  const alert=useRef<HTMLDivElement>(null)
  const parsed=options(profiles,properties)
  useEffect(()=>()=>pending.current?.abort(),[])
  useLayoutEffect(()=>{
    if(project){
      title.current?.focus({preventScroll:true})
      title.current?.scrollIntoView({block:'nearest'})
    }
  },[project])
  useLayoutEffect(()=>{if(error)alert.current?.focus()},[error])
  const reset=()=>{
    pending.current?.abort()
    pending.current=null
    wait(false)
    setError('')
    setResult(undefined)
  }
  const run=async(event:FormEvent)=>{
    event.preventDefault()
    if(!project||parsed.error||pending.current)return
    const job=new AbortController()
    pending.current=job
    wait(true)
    setResult(undefined)
    setError('')
    try{
      const response=await api.request('/api/v1/artifacts/resolution',{
        method:'POST',signal:job.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({target:refOf(target),project:refOf(project),scope,profiles:parsed.profiles,properties:parsed.properties})
      })
      const data:MavenResolution=await response.json()
      if(!job.signal.aborted)setResult(data)
    }catch(e){
      if(!job.signal.aborted)setError(e instanceof RequestError&&[404,409].includes(e.status)?
        'Ausgangs-POM oder Zieldatei hat sich geändert oder ist nicht mehr verfügbar. Wähle das Projekt oder die Zieldatei erneut aus.':message(e))
    }finally{
      if(!job.signal.aborted){
        pending.current=null
        wait(false)
      }
    }
  }
  return <section className="usage-maven">
    {!project?<Finder api={api} selection={selection} filter={filter} select={select}/>:<>
      <h3 ref={title} tabIndex={-1}>Ausgangsprojekt</h3>
      <div className="resolver-project">
        <div><strong>{filename(project)}</strong><span>{project.repo}</span><code>{project.path}</code></div>
        <div className="usage-pom-actions">
          <Button className="secondary" onClick={()=>{reset();select(undefined);changeProperties('');changeProfiles('');changeScope('all')}}>Projekt wechseln</Button>
          {!busy&&<PomLink pom={project} openSource={openSource}/>}
        </div>
      </div>
      <form className="resolver-tools" onSubmit={run} onChange={reset} autoComplete="off">
        <label>Profile<input value={profiles} placeholder="z. B. prod, !test" spellCheck={false} autoCapitalize="none" maxLength={2060} onChange={event=>changeProfiles(event.target.value)}/></label>
        <label>Scope<select value={scope} onChange={event=>changeScope(event.target.value)}>
          <option value="all">Alle</option><option>compile</option><option>runtime</option><option>test</option>
        </select></label>
        <details className="resolver-properties">
          <summary>Maven-Properties</summary>
          <label>Properties<textarea value={properties} rows={3} maxLength={7200} spellCheck={false} autoCapitalize="none"
            placeholder="revision=1.2.0" onChange={event=>changeProperties(event.target.value)}/></label>
          <p className="hint">Eine Zeile pro Property im Format Name=Wert. Keine Passwörter oder Tokens eingeben.</p>
        </details>
        <Button className="primary" type="submit" busy={busy} disabled={!!parsed.error}>Auflösung prüfen</Button>
        <p className="hint">Scope wählt den Klassenpfad. Profile mit Kommas trennen, mit ! deaktivieren.</p>
        <ErrorNote text={parsed.error||''}/>
      </form>
      {busy&&<p role="status">Abhängigkeiten werden aufgelöst …</p>}
      {error&&<div ref={alert} tabIndex={-1}><ErrorNote text={error}/></div>}
      {result&&<Resolution result={result} target={target} maven={maven} openSource={openSource}/>}
    </>}
    <p className="hint">Maven 3.9.16 prüft die Koordinaten <code>{gav(maven)} · {maven.extension}{maven.classifier&&' · '+maven.classifier}</code> anhand lesbarer POMs in Jarbor. Kein Build, keine externen Downloads. Die konkrete Datei und ihr Abrufort bleiben unbestätigt.</p>
  </section>
}
