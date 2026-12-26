import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, RefreshCw } from 'lucide-react'
import { message, RequestError, type ArtifactDetail, type ArtifactUsage, type Session, type UsagePom } from './api'
import { Button, IconButton, SearchBox, ErrorNote, date, number } from './shared'
import { PathDetails, PomEntry, type OpenSource, type PrepareResolution } from './UsagePath'
import { MavenUsage } from './MavenUsage'

type View='builds'|'poms'|'transitive'
type Context={api:Session,data:ArtifactDetail,invalidate:()=>void}
type Result={key:string,report?:ArtifactUsage,error?:string}
type Coverage=ArtifactUsage['coverage']
type Selection={view:View,query:string,offset:number,attempt:number}
const initial:Selection={view:'builds',query:'',offset:0,attempt:0}
const limit=10
const incomplete=(c:Coverage)=>!!(c.pending||c.partial||c.failed)
const count=(n:number,single:string,plural:string)=>number(n)+' '+(n===1?single:plural)

function useReport({api,data:{item:{repo,path,sha256}},invalidate}:Context,{view,query,offset,attempt}:Selection,size:number):Result|undefined{
  const [result,set]=useState<Result>()
  const q=query.trim()
  const invalid=/[\x00-\x1f\x7f-\x9f]/.test(query)
  const url='/artifacts/usage?'+new URLSearchParams({repo,path,sha256,view,transitive:'true',q,offset:String(offset),limit:String(size)})
  const key=url+'#'+attempt
  useEffect(()=>{
    if(invalid)return
    const request=new AbortController()
    const timer=setTimeout(()=>{
      api.get<ArtifactUsage>(url,request.signal).then(report=>{
        if(!request.signal.aborted)set({key,report})
      }).catch(e=>{
        if(request.signal.aborted)return
        const status=e instanceof RequestError?e.status:0
        const stale=status===404||status===409
        const error=status===409?'Die Datei hat sich seit der Auswahl geändert. Öffne sie erneut.':
          status===404?'Diese Datei ist im sichtbaren Bestand nicht mehr verfügbar.':
          status===503?'Die Verwendung ist derzeit nicht abrufbar. Versuche es später erneut.':message(e)
        if(stale)invalidate()
        set({key,error})
      })
    },q?180:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,url,q,key,invalid,invalidate])
  if(invalid)return {key,error:'Entferne die Steuerzeichen aus der Suche.'}
  return result?.key===key?result:undefined
}

// Fetch just the counts when showing a destructive single-file preview.
export function UsageSummary({ready,...props}:Context&{ready:()=>void}){
  const result=useReport(props,initial,1)
  useLayoutEffect(()=>{if(result)ready()},[result,ready])
  const report=result?.report
  const maven=props.data.maven
  if(!report)return <>{result?.error||'Verwendung wird geprüft …'}</>
  return <>
    {count(report.buildCount,'Buildbericht','Buildberichte')}
    {maven&&' · '+count(report.pomCount,'POM mit direktem Verweis','POMs mit direktem Verweis')}
    {maven&&' · '+(report.truncated?'mindestens ':'')+count(report.transitiveCount,'POM mit indirektem Verweis','POMs mit indirektem Verweis')}.
    {' '}{maven&&incomplete(report.coverage)?'POM-Auswertung unvollständig. ':''}
    {maven&&report.truncated&&'Indirekte Treffer sind eine Untergrenze. '}
    {report.buildCount||maven&&(report.pomCount||report.transitiveCount)?'Abrufe am bisherigen Pfad können fehlschlagen.':'Weitere Verwendungen sind möglich.'}
  </>
}

function CoverageNote({coverage:c,truncated}:{coverage:Coverage,truncated:boolean}){
  const details=[
    c.pending&&number(c.pending)+' noch in Bearbeitung',
    c.failed&&number(c.failed)+' nicht auswertbar',
    c.partial&&number(c.partial)+' teilweise ausgewertet'
  ].filter(Boolean)
  return <p className="usage-coverage hint" data-kind={incomplete(c)||truncated?'warning':'neutral'}>
    {incomplete(c)&&<strong>POM-Auswertung unvollständig. </strong>}
    {count(c.total,'sichtbare POM','sichtbare POMs')} insgesamt{details.length?' · '+details.join(' · '):''}.
    {!!c.pending&&' Aktualisiere die Ansicht später erneut.'}
    {truncated&&' Die Pfadsuche hat ihre Grenze erreicht. Die Zahl der indirekten Treffer ist eine Untergrenze.'}
  </p>
}

type Props=Context&{close:()=>void,openSource:OpenSource}

function resultText(view:View,total:number,offset:number,truncated:boolean,filtered:boolean){
  const indirect=view==='transitive'
  if(!total){
    if(filtered)return 'Keine Treffer für diese Suche.'
    if(view==='builds')return 'Keine bestätigte Abhängigkeit in sichtbaren Buildberichten.'
    return indirect?'Keine indirekten Verweise in den geprüften Pfaden.':'Keine passende direkte Deklaration in den ausgewerteten POMs.'
  }
  const minimum=indirect&&truncated
  if(total>limit)return (view==='builds'?'Buildberichte ':'POM-Dateien ')+number(offset+1)+'–'+
    number(Math.min(offset+limit,total))+' von '+(minimum?'mindestens ':'')+number(total)
  if(view==='builds')return count(total,'Buildbericht','Buildberichte')
  return (minimum?'Mindestens ':'')+count(total,'POM','POMs')+' mit '+(indirect?'indirektem':'direktem')+' Verweis'
}

export default function Usage(props:Props){
  const {data:{item,maven},close,openSource}=props
  const [selection,choose]=useState(initial)
  const [solver,solve]=useState<{project?:UsagePom,origin?:HTMLButtonElement}>()
  const prepare:PrepareResolution=(project,origin)=>solve({project,origin})
  const backToList=()=>{
    const origin=solver?.origin
    if(!origin){close();return}
    solve(undefined)
    requestAnimationFrame(()=>{
      if(origin.isConnected){
        origin.focus({preventScroll:true})
        origin.scrollIntoView({block:'nearest'})
      }
    })
  }
  const {view,query,offset,attempt}=selection
  const result=useReport(props,selection,limit)
  const report=result?.report
  const builds=view==='builds'
  const indirect=view==='transitive'
  const total=report&&(builds?report.buildCount:indirect?report.transitiveCount:report.pomCount)
  const back=useRef<HTMLButtonElement>(null)
  const status=useRef<HTMLSpanElement>(null)
  const tools=useRef<HTMLDivElement>(null)
  const focus=useRef(false)
  const go=(next:number)=>{
    focus.current=true
    choose({...selection,offset:next})
  }
  useLayoutEffect(()=>{
    back.current?.closest('dialog')?.scrollTo(0,0)
    back.current?.focus({preventScroll:true})
  },[])
  useLayoutEffect(()=>{
    const dialog=back.current?.closest('dialog')
    const escape=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing&&!back.current?.closest('[hidden]')){
        event.preventDefault()
        backToList()
      }
    }
    dialog?.addEventListener('keydown',escape)
    return ()=>dialog?.removeEventListener('keydown',escape)
  },[close,solver])
  useLayoutEffect(()=>{
    if(total!==undefined&&offset&&offset>=total){
      choose(s=>({...s,offset:Math.max(0,Math.floor((total-1)/limit)*limit)}))
      return
    }
    if(!result||!focus.current)return
    focus.current=false
    status.current?.focus({preventScroll:true})
    status.current?.scrollIntoView({block:'nearest'})
  },[offset,total,result])
  const filter=(query:string)=>choose({...selection,query,offset:0})
  const tab=(v:View,label:string,n?:number)=><Button aria-pressed={!solver&&view===v}
    onClick={()=>{solve(undefined);if(view!==v)choose({...selection,view:v,offset:0})}}>
    {label} <span>{n===undefined?'…':(v==='transitive'&&report?.truncated?'≥ ':'')+number(n)}</span>
  </Button>
  return <div className="usage">
    <div className="usage-head">
      <button type="button" ref={back} className="secondary" onClick={backToList}><ArrowLeft/>Zurück</button>
      <div><strong>{item.path.split('/').at(-1)}</strong><span>{item.repo}{maven&&' · Version '+maven.version}</span></div>
      {!solver&&<Button className="secondary" onClick={()=>choose({...selection,attempt:attempt+1})}><RefreshCw/>Aktualisieren</Button>}
    </div>
    <details className="usage-meta"><summary>Pfad und SHA-256</summary><code>{item.path}</code><code>{item.sha256}</code></details>
    {!solver&&<><p className="hint">Verschieben oder Löschen kann Builds am bisherigen Pfad stören.
      {maven&&' Bei einem Wechsel müssen Projekte feste Versionsangaben selbst anpassen.'} Auch ohne Treffer ist eine Nutzung möglich.</p>
    <div className="usage-tools" ref={tools}>
      <SearchBox label="Verwendung durchsuchen" placeholder={indirect?'Projekt, Quelle, Pfad':maven?'Name, Nummer, Pfad':'Buildname oder Nummer'} value={query} change={filter} maxLength={511}/>
      {query&&<Button className="secondary" onClick={()=>{filter('');tools.current?.querySelector('input')?.focus()}}>Suche leeren</Button>}
    </div>
    {maven&&report&&<CoverageNote coverage={report.coverage} truncated={report.truncated}/>}</>}
    {maven?<div className="usage-tabs segments" role="group" aria-label="Nachweise">
      {tab('builds','Buildberichte',report?.buildCount)}
      {tab('poms','POM-Deklarationen',report?.pomCount)}
      {tab('transitive','Transitiv',report?.transitiveCount)}
      <Button aria-pressed={!!solver} onClick={()=>{if(!solver)solve({})}}>Maven</Button>
    </div>:<h3>Buildberichte</h3>}
    {solver&&maven&&<MavenUsage api={props.api} target={item} maven={maven} initial={solver.project} openSource={openSource}/>}
    <div hidden={!!solver}><section className={builds?'usage-builds':indirect?'usage-transitive':'usage-poms'}>
      <p className="hint">{builds?
        'Diese Builds melden die Datei als Abhängigkeit. Repository, Pfad, Größe und SHA-256 stimmen überein.':indirect?
        'Die Suche filtert Projekte, die nur indirekt auf die Datei verweisen. Pro POM zeigt Jarbor einen der kürzesten Pfade mit 2 bis 8 Schritten. Maven kann anders auflösen.':
        'Jede POM mit direkter Abhängigkeit zählt einmal, auch bei mehreren Scopes. Gruppe, Artefakt-ID, Version, Dateityp und Classifier stimmen überein. Quelle und konkreter Snapshot-Build bleiben offen.'}
        {!builds&&maven?.extension==='pom'&&' Reine Verweise auf eine Eltern-POM, BOM-Importe und JAR-Abhängigkeiten zählen hier nicht.'}
        {!maven&&' Ohne Maven-Koordinaten kann Jarbor nur Buildberichte zuordnen.'}</p>
      <span role="status" tabIndex={-1} ref={status}>
        {result?.error?'Verwendung nicht ermittelt':!report||total===undefined?'Verwendung wird geprüft …':
          resultText(view,total,offset,report.truncated,!!query.trim())}
      </span>
      {result?.error&&<ErrorNote text={result.error}/>}
      {report&&!!total&&<ul>
        {builds?report.builds.map(build=><li key={build.id}>
          <div><strong>{build.name} · #{build.number}</strong><span>{date(build.created)} · {build.actor}</span></div>
          <a className="secondary" href={'#builds?id='+encodeURIComponent(build.id)} target="_blank" rel="noopener"
            aria-label={'Build öffnen · '+build.name+' #'+build.number+' in neuem Tab'}>Build öffnen<ExternalLink/></a>
        </li>):indirect?report.transitive.map(({steps})=>
          <li key={steps[0].repo+'/'+steps[0].path}>
            <PomEntry pom={steps[0]} openSource={openSource} prepare={prepare}/>
            <PathDetails steps={steps} openSource={openSource}>
              <strong>{item.path.split('/').at(-1)}</strong><span>Ausgewählte Datei · {item.repo}</span>
            </PathDetails>
          </li>
        ):report.poms.map(pom=><li key={pom.repo+'/'+pom.path}>
          <PomEntry pom={pom} openSource={openSource} prepare={prepare} detail={pom.scopes.join(' · ')}/>
        </li>)}
      </ul>}
      {total!==undefined&&total>limit&&<div className="pagination">
        <span>{number(offset+1)}–{number(Math.min(offset+limit,total))} von {indirect&&report?.truncated&&'mindestens '}{number(total)}</span>
        <IconButton label="Vorherige Seite" disabled={!offset} onClick={()=>go(offset-limit)}><ChevronLeft/></IconButton>
        <IconButton label="Nächste Seite" disabled={offset+limit>=total} onClick={()=>go(offset+limit)}><ChevronRight/></IconButton>
      </div>}
    </section></div>
  </div>
}
