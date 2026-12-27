import {useEffect, useState, type FormEvent} from 'react'
import {ArrowRight, ArrowUpRight, Archive, Cable, ChevronRight, CircleAlert, FileBox, FileCode2, GitFork, Layers, Network, PackagePlus, Search, ShieldCheck, Upload, Workflow, type LucideIcon} from 'lucide-react'
import {message, type Artifact, type ArtifactPage, type Overview} from './api'
import {ArtifactDialog} from './ArtifactActions'
import {bytes, date, ErrorNote, Heading, number, type Workspace} from './shared'
import {JarborScene} from './JarborBrand'
import type {LiveSummary, MonitoringSummary} from './NotificationBell'
import './dashboard.css'

type Run={id:string,name:string,number:string,created:string,artifacts:number,promotions:number}
type Task={href:string,title:string,hint:string,icon:LucideIcon,warning?:boolean}

function usePanel<T>({api,info}:Workspace,path:string){
  const [state,set]=useState<{data?:T,error?:string}>({})
  useEffect(()=>{
    const request=new AbortController()
    set({})
    api.get<T>(path,request.signal)
      .then(data=>{if(!request.signal.aborted)set({data})})
      .catch(e=>{if(!request.signal.aborted)set({error:message(e)})})
    return ()=>request.abort()
  },[api,info,path])
  return state
}

function nextSteps(info:Overview,health?:MonitoringSummary){
  const actions:Task[]=[]
  const admin=info.role==='admin'
  const active=info.repositories.filter(r=>r.enabled)
  if(admin&&health&&(health.status!=='ok'||health.unread>0)){
    actions.push({href:'#monitoring',title:'Meldungen prüfen',hint:health.unread?number(health.unread)+' offen':'Aktive Warnungen ansehen',icon:CircleAlert,warning:true})
  }
  if(!active.length) {
    if(admin)actions.push({href:info.repositories.length?'#repositories':'#repositories?action=create',
      title:info.repositories.length?'Quellen prüfen':'Erstes Repository anlegen',hint:'Es ist keine aktive Quelle verfügbar.',icon:Layers})
  }else{
    actions.push({href:'#repositories?action=connect',title:'Projekt verbinden',hint:'Maven oder Gradle einrichten',icon:Cable})
    if(active.some(r=>r.type==='local'&&info.writable.includes(r.key)))
      actions.push({href:'#artifacts?upload=1',title:'Datei hochladen',hint:'Ziel aus Maven-Koordinaten bilden',icon:Upload})
  }
  if(admin)actions.push({href:'#backups?action=schedule',title:'Sicherung planen',hint:'Zeitplan prüfen oder ändern',icon:Archive})
  if(admin&&actions.length<4)actions.push({href:'#users',title:'Team einrichten',hint:'Konten und Zugriffe verwalten',icon:ShieldCheck})
  return actions
}

function Tasks({items,error}:{items:Task[],error?:string}){
  return <section className="panel dash-tasks">
    <h2>Aufgaben</h2>
    {error&&<ErrorNote text={'Serverstatus nicht verfügbar. '+error}/>}
    {items.map(({href,title,hint,icon:Icon,warning})=>
      <a href={href} key={href} className={warning?'attention':''}>
        <i><Icon/></i><span><strong>{title}</strong><small>{hint}</small></span><ChevronRight/>
      </a>)}
    {!items.length&&<p>Für dein Konto ist keine aktive Quelle sichtbar. Bitte die Administration um Zugriff.</p>}
  </section>
}

function Finder({info,total}:{info:Overview,total?:number}){
  const [term,type]=useState('')
  const search=(event:FormEvent)=>{
    event.preventDefault()
    location.hash='artifacts'+(term.trim()?'?'+new URLSearchParams({q:term.trim()}):'')
  }
  return <section className="dash-finder">
    <div className="dash-illustration"><JarborScene/></div>
    <div className="dash-summary">
      <span><Layers/>{number(info.repositories.length)} {info.repositories.length===1?'Repository':'Repositories'}</span>
      {total!==undefined&&<span><FileBox/>{number(total)} {total===1?'Datei':'Dateien'}</span>}
    </div>
    <h2>Artefakt finden</h2>
    <form onSubmit={search}>
      <Search/>
      <input type="search" value={term} maxLength={511} onChange={e=>type(e.target.value)}
        placeholder="Name, Pfad oder GAV" aria-label="Artefakt suchen"/>
      <button type="submit" aria-label="Suche starten"><ArrowRight/></button>
    </form>
    <div className="dash-links">
      <a href="#artifacts">Alle Artefakte <ArrowUpRight/></a>
      <a href="#artifacts?filter=maven">Maven-Filter <ArrowUpRight/></a>
    </div>
  </section>
}

function Explore({items}:{items:Task[]}){
  return <section aria-label="Erkunden" className="dash-explore">
    <h2>Erkunden</h2>
    {items.map(({href,title,hint,icon:Icon})=><a href={href} key={href}>
      <i><Icon/></i><span><strong>{title}</strong><small>{hint}</small></span><ArrowUpRight/></a>)}
  </section>
}

export function Dashboard(workspace:Workspace & {summary:LiveSummary}){
  const {info,refresh}=workspace
  const files=usePanel<ArtifactPage>(workspace,'/artifacts?limit=5')
  const builds=usePanel<{items:Run[]}>(workspace,'/builds?limit=4')
  const health=workspace.summary
  const [selected,select]=useState<Artifact>()
  const groups=info.repositories.filter(r=>r.type==='virtual').length
  const tasks=nextSteps(info,health.error?undefined:health.data)
  return <>
    <Heading title="Übersicht" subtitle="Pakete finden, Projekte anbinden und Änderungen verfolgen.">
      {info.role==='admin'&&<a className="secondary dash-create" href="#repositories?action=create"><PackagePlus size={17}/>Repository anlegen</a>}
    </Heading>
    <div className="dash">
      <Finder info={info} total={files.data?.total}/>
      <div className="dash-tools">
        <Tasks items={tasks} error={info.role==='admin'?health.error:undefined}/>
        <Explore items={[
          {href:'#connections',title:'Verbindungen ansehen',hint:groups?number(groups)+(groups===1?' virtuelle Gruppe':' virtuelle Gruppen')+' · Quellen und Reihenfolge':'Zugriffswege deiner Repositories',icon:Network},
          {href:'#dependencies',title:'Abhängigkeiten erkunden',hint:'Von der POM zum nächsten Modul',icon:GitFork}
        ]}/>
      </div>
      <div className="dash-feed">
        <section className="panel">
          <header><h2>Zuletzt gespeichert</h2><a href="#artifacts">Alle Dateien <ChevronRight/></a></header>
          {files.error?<ErrorNote text={files.error}/>:!files.data?<p role="status">Dateien werden geladen …</p>:
            !files.data.items.length?<p>Noch keine sichtbaren Dateien. Hier erscheinen lokale Veröffentlichungen und zwischengespeicherte Pakete.</p>:
            files.data.items.map(item=><button type="button" className="dash-line" key={item.repo+'/'+item.path}
              onClick={()=>select(item)}>
              {item.path.endsWith('.pom')?<FileCode2/>:<FileBox/>}
              <span><strong title={item.path}>{item.path.split('/').at(-1)}</strong><small>{item.repo}</small></span>
              <small>{bytes(item.size)}</small><ChevronRight/>
            </button>)}
        </section>
        <section className="panel">
          <header><h2>Letzte Builds</h2><a href="#builds">Alle Builds <ChevronRight/></a></header>
          {builds.error?<ErrorNote text={builds.error}/>:!builds.data?<p role="status">Builds werden geladen …</p>:
            !builds.data.items.length?<p>Keine sichtbaren Build-Berichte. <a href="#builds">So meldet die CI einen Build</a></p>:
            builds.data.items.map(build=><a key={build.id} className="dash-line" href={'#builds?id='+encodeURIComponent(build.id)}>
              <Workflow/><span><strong>{build.name}</strong><small>#{build.number} · {date(build.created)}</small></span>
              {build.promotions>0&&<small className="tag">Freigegeben</small>}<ChevronRight/>
            </a>)}
        </section>
      </div>
    </div>
    {selected&&<ArtifactDialog item={selected} expectedSha256={selected.sha256} workspace={workspace} close={()=>select(undefined)}
      finished={()=>{select(undefined);refresh()}}/>}
  </>
}
