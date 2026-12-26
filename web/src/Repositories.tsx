import { useState, useEffect } from 'react'
import { Pencil, ChevronRight, CloudOff, HardDrive, Plus, Search, Power, Cable, ArrowUpRight, FolderOpen } from 'lucide-react'
import { type Repo, type RepoType, message, repoUrl, validPath } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, RepoMark, SearchBox, bytes, number, policyNames, repoTypes, type Workspace } from './shared'

import { RepoEditor } from './RepoEditor'
import { Connect, FirstSteps, Integration } from './Connect'
import { useIntent } from './Guide'

const typeLabels:RepoType[] = ['local','remote','virtual']

function Setup({repo,workspace:{api,refresh,notify,info},close,edit}:{repo:Repo,workspace:Workspace,close:()=>void,edit:()=>void}){
  const memberships=info.repositories.filter(r=>r.type==='virtual'&&r.members.includes(repo.key))
  const [error,setError]=useState('')
  const [busy,wait]=useState(false)
  const url=repoUrl(repo.key)
  const change=async(field:'offline'|'enabled')=>{
    wait(true)
    try{
      await api.send('PATCH','/repositories/'+repo.key,{revision:repo.revision,[field]:!repo[field]})
      refresh()
      notify(field==='enabled'?(repo.enabled?'Repository deaktiviert.':'Repository aktiviert.'):repo.offline?'Externe Abrufe aktiviert.':'Nur noch zwischengespeicherte Dateien verfügbar.')
      close()
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title={repo.key} close={close} wide locked={busy}>
    <div className="stack">
      <div className="repo-detail-tools">
        <span className={'tag'+(repo.enabled?'':' warning')}>{repo.enabled?'Aktiv':'Deaktiviert'}</span>
        {info.role==='admin'&&<>
          <Button className="secondary" disabled={busy} onClick={()=>change('enabled')}><Power/>{repo.enabled?'Deaktivieren':'Aktivieren'}</Button>
          <Button className="primary" disabled={busy} onClick={edit}><Pencil/>Bearbeiten</Button>
        </>}
      </div>
      {repo.description&&<p>{repo.description}</p>}
      <dl>
        <dt>Typ</dt><dd>{repoTypes[repo.type]}{repo.type==='local'&&' · '+policyNames[repo.policy]}</dd>
        <dt>Repository-URL</dt><dd className="row"><code>{url}</code><CopyButton text={url} compact label="URL kopieren"/></dd>
        {repo.type==='remote' && <>
          <dt>Quelle</dt><dd>{repo.url}</dd>
          <dt>Externe Abrufe</dt><dd className="row">{repo.offline?'Nur Cache':'Aktiviert'}
            {info.role==='admin' && <Button className="secondary" busy={busy} onClick={()=>change('offline')}>{repo.offline?'Abrufe aktivieren':'Nur Cache nutzen'}</Button>}
          </dd>
        </>}
        {repo.type==='virtual' && <><dt>Suchreihenfolge</dt><dd>{repo.members.map((key,i)=><div key={key}>{i+1}. {info.repositories.some(r=>r.key===key&&r.enabled)?<a href={'#artifacts?repo='+key}>{key}</a>:key+' · Deaktiviert'}</div>)}</dd></>}
        {memberships.length>0&&<><dt>Mitglied von</dt>
          <dd className="repo-memberships">{memberships.map(group=>
            <a key={group.key} href={'#repositories?setup='+group.key}>{group.key}{group.enabled?'':' · Deaktiviert'} <ChevronRight size={14}/></a>)}</dd></>}
        {repo.includes.length>0&&<><dt>Erlaubte Gruppen</dt><dd>{repo.includes.join(', ')}</dd></>}
        {repo.excludes.length>0&&<><dt>Gesperrte Gruppen</dt><dd>{repo.excludes.join(', ')}</dd></>}
        {repo.type!=='local' && <><dt>Interne Gruppen</dt><dd>{info.privateGroups.join(', ')||'Keine'}</dd></>}
      </dl>
      <div className="activity-links">
        <a href={'#connections?repo='+encodeURIComponent(repo.key)}>Verbindungen ansehen <ArrowUpRight size={16}/></a>
        <a href={'#activities?'+new URLSearchParams({repo:repo.key})}>Aktivitäten anzeigen <ArrowUpRight size={16}/></a>
        {info.role==='admin'&&<a href={'#retrievals?'+new URLSearchParams({repo:repo.key})}>Abrufe anzeigen <ArrowUpRight size={16}/></a>}
      </div>
      <ErrorNote text={error}/>
      {repo.enabled?<><a className="browse-repo" href={'#artifacts?repo='+repo.key}><FolderOpen size={18}/>Artefakte anzeigen <ChevronRight size={17}/></a>
        <div className="setup-anchor" tabIndex={-1}><h3>Projekt verbinden</h3><code>{repo.key}</code></div>
        <Integration repo={repo} info={info}/>
      </>:<p>Dieses Repository ist deaktiviert. Abrufe und Uploads sind gesperrt.</p>}
    </div>
  </Dialog>
}

export function Repositories(workspace:Workspace){
  const {info}=workspace
  const [query,search]=useState('')
  const [type,filter]=useState('')
  const [selected,select]=useState('')
  const [connecting,connect]=useState(false)
  const [editing,edit]=useState<Repo|null|undefined>(null)
  const [previewPath,preview]=useState<string>()
  const repos=info.repositories
  const visible=repos.filter(r=>(!type||r.type===type)&&[r.key,r.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const physical=repos.filter(r=>r.type!=='virtual')
  const current=repos.find(r=>r.key===selected)
  const available=repos.some(r=>r.enabled)
  const count=physical.reduce((n,r)=>n+r.count,0)
  const volume=bytes(physical.reduce((total,row)=>total+row.bytes,0))
  const canUpload=physical.some(r=>r.enabled&&info.writable.includes(r.key))
  const onboard=available&&!count&&info.role==='admin'
  useIntent('repositories',action=>{
    if(editing!==null)return
    if(action==='create'&&info.role==='admin')edit(undefined)
    if(action==='connect'&&available)connect(true)
  })
  useEffect(()=>{
    function visit(){
      if(location.hash.split('?')[0]!=='#repositories')return
      const params=new URLSearchParams(location.hash.split('?')[1])
      if(params.has('preview')){
        history.replaceState(history.state,'','#repositories')
        if(editing!==null||connecting){
          workspace.notify('Schließe zuerst den offenen Dialog. Dein Entwurf bleibt erhalten.')
          return
        }
        const repo=repos.find(r=>r.key===params.get('preview'))
        const path=params.get('path')||''
        if(info.role!=='admin'||!repo){workspace.notify('Repository nicht verfügbar.');return}
        const instance=params.get('instanceId')
        if(!instance||info.repositoryIds?.[repo.key]!==instance){
          workspace.notify('Dieser Link gehört nicht zur aktuellen Repository-Instanz.')
          return
        }
        if(!validPath(path.replace(/\.(?:md5|sha1|sha256|sha512)$/,''))){workspace.notify('Ungültiger Maven-Pfad.');return}
        select('')
        preview(path)
        edit(repo)
        return
      }
      if(editing!==null)return
      const key=params.get('setup')
      if(key&&!repos.some(r=>r.key===key)){
        workspace.notify('Repository nicht verfügbar.')
        history.replaceState(null,'','#repositories')
        select('')
      }else{
        select(key||'')
        if(key&&params.get('connect')==='1'){
          history.replaceState(null,'','#repositories?setup='+encodeURIComponent(key))
          requestAnimationFrame(()=>{
            const heading=document.querySelector<HTMLElement>('dialog[open] .setup-anchor')
            heading?.focus({preventScroll:true})
            heading?.scrollIntoView({block:'start'})
          })
        }
      }
    }
    visit()
    window.addEventListener('hashchange',visit)
    return ()=>window.removeEventListener('hashchange',visit)
  },[repos,workspace.notify,info.role,info.repositoryIds,editing,connecting])
  const closeDetails=()=>{
    if(location.hash.startsWith('#repositories?setup='))history.replaceState(null,'','#repositories')
    select('')
  }
  return <>
    <Heading title="Repositories" subtitle={onboard?'Starte mit den vorhandenen Quellen oder lege ein eigenes Repository an.':'Eigene Pakete, externe Quellen und virtuelle Gruppen.'}>
      <div className="repo-heading-actions">
        {available&&!onboard&&<Button className="secondary" onClick={()=>connect(true)}><Cable/>Projekt verbinden</Button>}
        {info.role==='admin'&&<Button className="primary" onClick={()=>edit(undefined)}><Plus/>Repository anlegen</Button>}
      </div>
    </Heading>
    <section className="inventory" aria-label="Überblick">
      <div><span>Repositories</span><strong>{number(repos.length)}</strong></div>
      <a href="#artifacts" aria-label={'Artefakte '+number(count)+' · Bestand durchsuchen'} title={info.role==='admin'?'Bestand einschließlich deaktivierter Quellen. Die Suche zeigt nur abrufbare Dateien.':'Sichtbare Dateien durchsuchen'}><span>Artefakte <ArrowUpRight/></span><strong>{number(count)}</strong></a>
      {info.role==='admin'?<a href="#storage" aria-label={'Datenvolumen '+volume+' · Speicherbelegung anzeigen'} title="Summe der Dateigrößen vor Deduplizierung"><span>Datenvolumen <ArrowUpRight/></span><strong>{volume}</strong></a>:
        <div><span>Datenvolumen</span><strong>{volume}</strong></div>}
      <a className="map-jump" href="#connections">
        <svg aria-hidden="true" viewBox="0 0 120 38" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M22 19h76m-65 0c16 0 14-13 30-13h16M33 19c16 0 14 13 30 13h16"/>
          <rect x="6" y="11" width="16" height="16" rx="4" fill="var(--violet-wash)" stroke="var(--violet)"/>
          <circle cx="84" cy="6" r="4" stroke="var(--ok)"/><circle cx="103" cy="19" r="4" stroke="var(--blue)"/>
          <circle cx="84" cy="32" r="4" stroke="var(--ok)"/>
        </svg>
        <span>Verbindungen <ArrowUpRight/></span>
      </a>
    </section>
    {onboard&&<FirstSteps connect={()=>connect(true)} canUpload={canUpload}/>}
    <section className="panel repo-list">
      <div className="tools">
        <SearchBox label="Repositories durchsuchen" value={query} change={search}/>
        <div className="repo-filters" role="group" aria-label="Repository-Typ">
          {(['',...typeLabels] as const).map(t=><Button key={t} aria-pressed={type===t} onClick={()=>filter(t)}>
            {t?repoTypes[t]:'Alle'} <span>{t?repos.filter(r=>r.type===t).length:repos.length}</span>
          </Button>)}
        </div>
      </div>
      {!visible.length?<Empty icon={repos.length?Search:HardDrive} title={repos.length?'Keine passenden Repositories':'Noch keine Repositories'}>
        {repos.length>0?<Button className="secondary" onClick={()=>{search('');filter('')}}>Filter zurücksetzen</Button>:<p>{info.role==='admin'?'Lege das erste lokale Repository für eigene Pakete an.':'Für dein Konto ist kein Repository verfügbar. Bitte die Administration um eine Freigabe.'}</p>}
      </Empty>:
      <table className={'repos'+(info.role==='admin'?' manageable':'')}><thead><tr><th>Repository</th><th>Typ</th><th>Inhalt</th><th className="num">Artefakte</th><th className="num">Volumen</th><th aria-label="Aktionen"/></tr></thead>
        <tbody>{visible.map(repo=><tr key={repo.key}>
          <td><div className="identity"><RepoMark type={repo.type}/><div>
            <button type="button" className="name-btn" onClick={()=>select(repo.key)}>{repo.key}</button>
            <div className={'sub'+(repo.description?'':' mono')} title={repo.description||repoUrl(repo.key)}>{repo.description||'/artifactory/'+repo.key}</div>
          </div></div></td>
          <td data-label="Typ"><span className={'repo-label '+repo.type}>{repoTypes[repo.type]}</span></td>
          <td data-label="Inhalt">{!repo.enabled?<span className="tag warning">Deaktiviert</span>:repo.type==='virtual'?repo.members.length+(repo.members.length===1?' Quelle':' Quellen'):repo.type==='remote'?(repo.offline?<span className="tag warning"><CloudOff/>Nur Cache</span>:<span className="tag">Proxy aktiv</span>):policyNames[repo.policy]}</td>
          <td data-label="Artefakte" className="num">{repo.enabled?<a className="file-count" aria-label={(repo.type==='virtual'?'Öffnen':number(repo.count))+' · Artefakte in '+repo.key+' anzeigen'} href={'#artifacts?repo='+repo.key}>{repo.type==='virtual'?'Öffnen':number(repo.count)} <FolderOpen size={15}/></a>:repo.type==='virtual'?'–':number(repo.count)}</td>
          <td data-label="Volumen" className="num">{repo.type==='virtual'?'–':bytes(repo.bytes)}</td>
          <td className="actions"><CopyButton text={repoUrl(repo.key)} label={'URL von '+repo.key+' kopieren'} compact/>
            {info.role==='admin'&&<IconButton label={repo.key+' bearbeiten'} onClick={()=>edit(repo)}><Pencil/></IconButton>}
            <IconButton className="icon-btn repo-detail" label={repo.key+' einrichten'} onClick={()=>select(repo.key)}><ChevronRight/></IconButton></td>
        </tr>)}</tbody>
      </table>}
    </section>
    {editing!==null&&info.role==='admin'&&<RepoEditor workspace={workspace} original={editing} previewPath={previewPath}
      close={()=>{
        edit(null)
        preview(undefined)
        if(previewPath)requestAnimationFrame(()=>document.querySelector<HTMLElement>('.page h1')?.focus())
      }}/>}
    {current&&<Setup key={current.key} workspace={workspace} repo={current} close={closeDetails} edit={()=>{closeDetails();edit(current)}}/>}
    {connecting&&<Connect info={info} close={()=>connect(false)}/>}
  </>
}
