import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleCheck, CloudOff, FolderOpen, Info, Network, PowerOff } from 'lucide-react'
import { type Repo, type RepoType, repoUrl } from './api'
import { bytes, CopyButton, Empty, Heading, IconButton, number, policyNames, RepoMark, repoTypes, type Workspace } from './shared'
import './repository-map.css'

const types:RepoType[] = ['virtual','local','remote']
const pageSize = 6
const link = (key:string) => '#connections?repo='+encodeURIComponent(key)
const selection = () => new URLSearchParams(location.hash.split('?')[1]).get('repo')

// Positions are relative to the visible member list, including in the reverse view.
function connections(repo:Repo, repos:Repo[]) {
  const visible = new Map(repos.map(r=>[r.key,r]))
  const sources = (group:Repo) => group.members.filter(key=>visible.has(key))
  if(repo.type==='virtual') return sources(repo).map((key,i)=>({target:visible.get(key)!,position:i+1}))
  return repos.filter(group=>group.type==='virtual'&&group.members.includes(repo.key))
    .map(group=>({target:group,position:sources(group).indexOf(repo.key)+1}))
}

function State({repo}:{repo:Repo}) {
  if(!repo.enabled) return <span className="tag warning"><PowerOff/>Deaktiviert</span>
  if(repo.type==='remote'&&repo.offline) return <span className="tag warning"><CloudOff/>Nur Cache</span>
  return <span className="tag"><CircleCheck/>{repo.type==='remote'?'Proxy aktiv':'Aktiv'}</span>
}

function Selected({repo}:{repo:Repo}) {
  const url=repoUrl(repo.key)
  return <section className="map-selected" aria-label="Ausgewähltes Repository">
    <div className="map-label">
      <RepoMark type={repo.type}/>
      <span>{repoTypes[repo.type]}</span>
      <State repo={repo}/>
    </div>
    <h2>{repo.key}</h2>
    {repo.type!=='virtual'&&<p>
      {repo.type==='local'?policyNames[repo.policy]:'Im Cache'} · {number(repo.count)} {repo.count===1?'Datei':'Dateien'} · {bytes(repo.bytes)}
    </p>}
    {repo.enabled?<div className="map-url">
      <code>{location.origin}<wbr/>{url.slice(location.origin.length)}</code>
      <CopyButton compact text={url} label="Repository-URL kopieren"/>
    </div>:<p className="map-disabled">Keine Abrufe über dieses Repository.</p>}
    <div className="map-actions">
      {repo.enabled&&<a href={'#artifacts?repo='+encodeURIComponent(repo.key)}><FolderOpen/>Artefakte</a>}
      <a href={'#repositories?setup='+encodeURIComponent(repo.key)}>Details <ArrowUpRight/></a>
    </div>
  </section>
}

function Diagram({repo,repos}:{repo:Repo,repos:Repo[]}) {
  const forward=repo.type==='virtual'
  const related=connections(repo,repos)
  const [offset,setOffset]=useState(0)
  const links=useRef<HTMLOListElement>(null)
  const total=related.length
  const first=Math.min(offset,Math.max(0,Math.floor((total-1)/pageSize)*pageSize))
  const end=Math.min(first+pageSize,total)
  const label=forward?'Suchreihenfolge':'Mitglied von'
  function show(start:number) {
    setOffset(start)
    // At either end the button just pressed becomes disabled.
    requestAnimationFrame(()=>links.current?.querySelector('a')?.focus())
  }
  return <>
    <div className="map-caption">
      <h2>{label}</h2>
      <span role="status">
        {number(total)} {forward?(total===1?'Quelle':'Quellen'):(total===1?'Gruppe':'Gruppen')}
        {total>pageSize&&' ('+number(first+1)+'–'+number(end)+')'}
      </span>
      {total>pageSize&&<div className="map-pager">
        <IconButton label="Vorherige Verbindungen" disabled={!first} onClick={()=>show(first-pageSize)}><ChevronLeft/></IconButton>
        <IconButton label="Weitere Verbindungen" disabled={end===total} onClick={()=>show(end)}><ChevronRight/></IconButton>
      </div>}
    </div>
    <div className={'map-board'+(forward?'':' reverse')}>
      <Selected repo={repo}/>
      {total===0?<div className="map-empty">
        <Network size={24}/>
        <h3>{forward?'Keine sichtbaren Quellen':'Keine sichtbaren Gruppen'}</h3>
        <p>{forward?'Wähle eine andere Gruppe oder prüfe deine Zugriffsrechte.':'Keine für dich sichtbare Gruppe nutzt dieses Repository.'}</p>
      </div>:<ol ref={links} className="map-links" start={first+1} aria-label={label}>
        {related.slice(first,end).map(({target,position})=>
          <li key={target.key} className={repo.enabled&&target.enabled?'':'map-inactive'}>
            <a href={link(target.key)} className="map-target">
              <span className="map-position">{forward?<>Quelle {position}</>:<>Position {position}</>}</span>
              <span className="map-label">
                <RepoMark type={target.type}/>
                <span>{repoTypes[target.type]}{target.type==='local'&&' · '+policyNames[target.policy]}</span>
                <State repo={target}/>
              </span>
              <strong>{target.key}</strong>
              <ChevronRight className="map-go" size={18} aria-hidden="true"/>
            </a>
          </li>)}
      </ol>}
    </div>
    <div className="map-note">
      <Info size={17} aria-hidden="true"/>
      <div>
        <p>{forward?'Die Nummern zeigen die Suchreihenfolge der für dich sichtbaren Quellen.':'Die Position bezieht sich auf die für dich sichtbaren Quellen der jeweiligen Gruppe.'}</p>
        <details>
          <summary>Wie wählt Jarbor die Quelle aus?</summary>
          <p>Jarbor berücksichtigt Berechtigungen und Pfadregeln. Deaktivierte Quellen werden übersprungen.
            „Nur Cache“ liefert ausschließlich bereits gespeicherte Dateien. „Proxy aktiv“ erlaubt externe Abrufe, die Erreichbarkeit wird hier nicht geprüft.</p>
          <p>Bei Releases zählt der erste Treffer. Bei Snapshots können die Versionsmetadaten die Quelle festlegen.
            Jarbor kann Metadaten aus mehreren Quellen zusammenführen.</p>
        </details>
      </div>
    </div>
  </>
}

export function RepositoryMap({info,notify}:Workspace) {
  const repos=info.repositories
  const [key,setKey]=useState(selection)
  const picker=useRef<HTMLSelectElement>(null)
  const selected=repos.find(r=>r.key===key)
  const repo=selected??repos.find(r=>r.key==='maven-public'&&r.enabled&&r.type==='virtual')
    ??repos.find(r=>r.type==='virtual'&&r.enabled)??repos.find(r=>r.enabled)??repos[0]
  useEffect(()=>{
    const visit=()=>{
      if(location.hash.split('?')[0]!=='#connections') return
      setKey(selection())
      picker.current?.focus({preventScroll:true})
    }
    window.addEventListener('hashchange',visit)
    return ()=>window.removeEventListener('hashchange',visit)
  },[])
  useEffect(()=>{
    if(key!==null&&!selected&&location.hash.split('?')[0]==='#connections'){
      history.replaceState(null,'','#connections')
      setKey(null)
      notify('Repository nicht verfügbar.')
    }
  },[key,selected,notify])
  return <>
    <Heading title="Verbindungen" subtitle="Wähle ein Repository, um seine Quellen oder virtuellen Gruppen zu sehen."/>
    <section className="panel repo-map" aria-label="Repository-Verbindungen">
      {repo?<div className="map-picker">
        <label htmlFor="map-repo">Repository</label>
        <select ref={picker} id="map-repo" value={repo.key} onChange={event=>{location.hash=link(event.target.value)}}>
          {types.map(type=>{
            const options=repos.filter(r=>r.type===type)
            return options.length>0&&<optgroup key={type} label={repoTypes[type]}>
              {options.map(r=><option key={r.key} value={r.key}>{r.key}{!r.enabled?' · Deaktiviert':''}</option>)}
            </optgroup>
          })}
        </select>
      </div>:<Empty icon={Network} title="Keine sichtbaren Repositories">
        <p>Hier erscheinen Verbindungen, sobald du ein Repository sehen kannst.</p>
      </Empty>}
      {repo&&<Diagram key={repo.key} repo={repo} repos={repos}/>}
    </section>
  </>
}
