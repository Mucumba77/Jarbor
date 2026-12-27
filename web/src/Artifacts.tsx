import { useState, useEffect, lazy, useRef, Fragment, Suspense } from 'react'
import { Cable, ChevronLeft, ChevronRight, CircleCheck, FileBox, FileCode2, Folder, FolderOpen, FolderTree, GitCompareArrows, Layers, ListFilter, Package, Search, SlidersHorizontal, Tags, Trash2, Upload, Undo2, X } from 'lucide-react'
import { type Artifact, type ArtifactPage, type Repo, type TreeEntry, type TreePage, type TrashEntry, type TrashPage, artifactUrl, message, validPath } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, bytes, date, number, repoIcons, type Workspace } from './shared'
import { ArtifactDialog, RestoreDialog } from './ArtifactActions'
import { PropertyFilter, type PropertyQuery } from './ArtifactProperties'
import { MavenCriteria, MavenFilter, type MavenQuery } from './MavenArtifacts'
import './artifacts.css'
import './artifact-experience.css'
import { ModuleExplorer, type ModuleSummary, type ModuleSelection } from './Explorer35'
import { AdvancedSearch, AdvancedCriteria, type AdvancedQuery } from './AdvancedSearch'

const UploadForm=lazy(()=>import('./UploadForm').catch(()=>({
  default:({close}:{close:()=>void})=><Dialog title="Datei hochladen" close={close}>
    <ErrorNote text="Das Uploadformular konnte nicht geladen werden. Lade die Seite neu."/>
  </Dialog>
})))


type LocationProps = {
  repo:string,path:string,go:(repo:string,path?:string)=>void
}
type Folder = {path:string,name:string}

function trail(path:string):Folder[]{
  const parts=path.split('/').filter(Boolean)
  return parts.map((name,i)=>({name,path:parts.slice(0,i+1).join('/')}))
}

function Breadcrumbs({repo,path,go}:LocationProps){
  return <nav className="folder-path" aria-label="Ordnerpfad">
    <Button onClick={()=>go('')} aria-current={!repo?'page':undefined}>Alle Repositories</Button>
    {repo&&[{name:repo,path:''},...trail(path)].map(folder=><Fragment key={folder.path}>
      <ChevronRight/><Button onClick={()=>go(repo,folder.path)} aria-current={folder.path===path?'page':undefined}>{folder.name}</Button>
    </Fragment>)}
  </nav>
}

function RepositoryTree({repositories,repo,path,go,open,folders,note}:LocationProps & {
  repositories:Repo[],open:boolean,folders:Folder[],note:string
}){
  const ancestors=trail(path)
  return <nav className={'folder-tree'+(open?' shown':'')} aria-label="Repository-Baum" id="repository-tree">
    <h2>Repositories <span>{number(repositories.length)}</span></h2>
    <Button className="branch" aria-label="Alle Repositories öffnen" onClick={()=>go('')} aria-current={!repo?'location':undefined}>
      <FolderTree/><span>Alle Repositories</span>
    </Button>
    {repositories.map(r=>{
      const active=r.key===repo
      const Icon=repoIcons[r.type]
      return <div key={r.key}>
        <Button className="branch" aria-label={r.key+(r.enabled?(active?' schließen':' öffnen'):' · Deaktiviert')} onClick={()=>go(active?'':r.key)}
          aria-expanded={active} disabled={!r.enabled} aria-current={active&&!path?'location':undefined}>
          <ChevronRight/><Icon/><span>{r.key}{r.enabled?'':' · Deaktiviert'}</span>
        </Button>
        {active&&<>
          {ancestors.map((a,i)=><Button key={a.path} className="branch" aria-expanded="true" aria-label={a.name+' schließen'}
            aria-current={a.path===path?'location':undefined} style={{paddingLeft:8+Math.min(i+1,5)*16}}
            onClick={()=>go(repo,ancestors[i-1]?.path||'')}>
            <ChevronRight/><FolderOpen/><span>{a.name}</span>
          </Button>)}
          {folders.map(f=><Button key={f.path} className="branch" aria-expanded="false" aria-label={f.name+' öffnen'}
            style={{paddingLeft:8+Math.min(ancestors.length+1,5)*16}} onClick={()=>go(repo,f.path)}>
            <ChevronRight/><Folder/><span>{f.name}</span>
          </Button>)}
          {note&&<p className="hint">{note}</p>}
        </>}
      </div>
    })}
  </nav>
}

function FileList({rows,go,select,openFolder}:{
  rows:TreeEntry[],go:(path:string)=>void,select:(item:Artifact,versions?:boolean)=>void,openFolder?:(item:Artifact)=>void
}){
  return <table className="artifacts">
    <thead><tr><th>Name</th><th>Physisches Repository</th><th className="num">Größe</th><th>Gespeichert</th><th aria-label="Aktionen"/></tr></thead>
    <tbody>{rows.map(({name,path,folder,item})=>{
      if(folder||!item) return <tr key={'folder:'+path} className="folder-row">
        <td colSpan={4}><div className="identity"><Folder/><button type="button" className="name-btn" onClick={()=>go(path)}>{name}</button></div></td>
        <td className="actions"><IconButton label={'Ordner '+name+' anzeigen'} onClick={()=>go(path)}><ChevronRight/></IconButton></td>
      </tr>
      const parts=item.path.split('/')
      const artifact=parts.at(-3), version=parts.at(-2)
      // The detail response decides whether a Maven comparison is available.
      const base=artifact+'-'+version?.replace(/-SNAPSHOT$/,'')
      const candidate=parts.length>=4&&name.includes('.')&&(name.startsWith(base+'.')||name.startsWith(base+'-'))
      const Icon=name.endsWith('.pom')||name.endsWith('.xml')?FileCode2:name.endsWith('.jar')?Package:FileBox
      return <tr key={item.repo+'/'+item.path}>
        <td><div className="identity"><Icon className={Icon===FileCode2?'descriptor':Icon===Package?'archive':''}/><div>
          <button type="button" className="name-btn" title={name} onClick={()=>select(item)}>{name}</button>
          {openFolder?<Button className="result-folder" title={'Ordner von '+name+' öffnen'} onClick={()=>openFolder(item)}>
            <FolderOpen/><span>{item.path.slice(0,item.path.lastIndexOf('/')+1)||'Hauptordner'}</span></Button>:
            <div className="sub mono" title={item.path}>{item.path}</div>}
        </div></div></td>
        <td data-label="Physisches Repository"><a className="source-link" href={'#repositories?setup='+encodeURIComponent(item.repo)}
          title={item.repo+' einrichten'} aria-label={item.repo+' einrichten'}>{item.repo}</a></td>
        <td data-label="Größe" className="num">{bytes(item.size)}</td>
        <td data-label="Gespeichert">{date(item.created)}</td>
        <td className="actions">{candidate&&<IconButton label={'Versionen vergleichen · '+name} onClick={()=>select(item,true)}><GitCompareArrows/></IconButton>}
          <CopyButton text={artifactUrl(item.repo,item.path)} label="URL kopieren" compact/><IconButton label="Details" onClick={()=>select(item)}><ChevronRight/></IconButton></td>
      </tr>
    })}</tbody>
  </table>
}

function TrashList({items,releaseProtected,restore}:{items:TrashEntry[],releaseProtected?:string[],restore:(item:TrashEntry)=>void}){
  return <table className="trash">
    <thead><tr><th>Ursprünglicher Pfad</th><th>Repository</th><th>Entfernt</th><th>Umfang</th><th aria-label="Aktionen"/></tr></thead>
    <tbody>{items.map(item=><tr key={item.id}>
      <td><strong className="mono">{item.path}</strong><div className="hint">{item.action==='move'?'Verschoben':'Gelöscht'} von {item.actor}</div></td>
      <td data-label="Repository">{item.repo}</td>
      <td data-label="Entfernt">{date(item.deleted)}</td>
      <td data-label="Umfang">{number(item.count)} {item.count===1?'Datei':'Dateien'} · {bytes(item.bytes)}</td>
      {releaseProtected?.includes(item.repo)?
        <td data-label="Status"><span className="hint" tabIndex={-1}>Wiederherstellung durch Freigabeschutz gesperrt.</span></td>:
        <td className="actions"><Button className="secondary" onClick={()=>restore(item)}><Undo2/>Wiederherstellen</Button></td>}
    </tr>)}</tbody>
  </table>
}

type Listing = {total:number,rows:TreeEntry[],removed:TrashEntry[],modules?:ModuleSummary[],moduleKey?:string}
type FilterKind='property'|'maven'|'advanced'
type SearchSnapshot={query:string,property?:PropertyQuery,maven?:MavenQuery,advanced?:AdvancedQuery,offset:number,pageSize:number,activeModule?:ModuleSelection}
const searches=new WeakMap<Workspace['api'],Map<number,SearchSnapshot>>()
let lastView=0
function entryNumber(){
  const saved=history.state?.artifactSearch
  if(typeof saved==='number'){
    lastView=Math.max(lastView,saved)
    return saved
  }
  return ++lastView
}

export function Artifacts(workspace:Workspace){
  const [entry,changed]=useState(entryNumber)
  useEffect(()=>{
    const visit=()=>{if(location.hash.split('?')[0]==='#artifacts') changed(entryNumber())}
    const back=(e:PopStateEvent)=>{if(e.state?.artifactSearch) visit()}
    window.addEventListener('hashchange',visit)
    window.addEventListener('popstate',back)
    return ()=>{
      window.removeEventListener('hashchange',visit)
      window.removeEventListener('popstate',back)
    }
  },[])
  return <ArtifactBrowser key={entry} entry={entry} {...workspace}/>
}

function ArtifactBrowser(workspace:Workspace & {entry:number}){
  const {api,info,entry}=workspace
  const local=info.repositories.filter(r=>r.type==='local'&&r.enabled&&info.writable.includes(r.key))
  const canRestore=info.role==='admin'||info.removable.length>0
  const [params]=useState(()=>new URLSearchParams(location.hash.split('?')[1]))
  const [saved]=useState(()=>params.has('q')||params.has('upload')?undefined:searches.get(api)?.get(history.state?.artifactSearch))
  const [repo,filter]=useState(()=>info.repositories.find(r=>r.key===params.get('repo')&&r.enabled)?.key||'')
  const [path,setPath]=useState(()=>repo&&validPath(params.get('path')||'')?params.get('path')!:'')
  const [query,search]=useState(saved?.query??params.get('q')?.slice(0,511)??'')
  const [property,setProperty]=useState<PropertyQuery|undefined>(saved?.property)
  const [advanced,setAdvanced]=useState<AdvancedQuery|undefined>(saved?.advanced)
  const [filterOpen,setFilterOpen]=useState<FilterKind|undefined>(()=>{
    const kind=params.get('filter')
    return kind==='maven'||kind==='advanced'?kind:undefined
  })
  const [maven,setMaven]=useState<MavenQuery|undefined>(saved?.maven)
  const [pageSize,setPageSize]=useState(saved?.pageSize??50)
  const [trashQuery,searchTrash]=useState('')
  const [trash,showTrash]=useState(canRestore&&params.get('trash')==='1')
  const [modules,showModules]=useState(!trash&&params.get('view')==='modules')
  const [open,expand]=useState(false)
  const [offset,setOffset]=useState(saved?.offset??0)
  const [response,setPage]=useState<Listing>()
  const [error,setError]=useState('')
  const [upload,showUpload]=useState(params.get('upload')==='1'&&(!params.has('repo')||local.some(r=>r.key===repo)))
  const [uploaded,setUploaded]=useState<Pick<Artifact,'repo'|'path'>>()
  const [selected,select]=useState<(Pick<Artifact,'repo'|'path'>&{versions?:boolean,sha256?:string})|null>(null)
  const [removed,restore]=useState<TrashEntry|null>(null)
  const region=useRef<HTMLElement>(null)
  const focusRow=useRef<number|null>(null)
  const q=(trash?trashQuery:query).trim()
  const searching=!!q||(!trash&&(!!property||!!maven||!!advanced))
  const browsing=!trash&&!modules&&!!repo&&!searching
  const limit=browsing?100:trash?50:pageSize
  const criteria=new URLSearchParams({repo,q})
  if(property){
    criteria.set('property',property.property)
    if(property.value) criteria.set('value',property.value)
  }
  if(maven) for(const [key,value] of Object.entries(maven)) if(value) criteria.set(key,value)
  if(advanced) for(const [key,value] of Object.entries(advanced)) if(value) criteria.set(key,value)
  const filters=criteria.toString()
  const moduleKey=filters+'|'+offset+'|'+limit
  const page=modules&&response?.moduleKey!==moduleKey?undefined:response
  const remember=(value?:ModuleSelection)=>{
    const view=searches.get(api)?.get(entry)
    if(view) view.activeModule=value
  }
  // Only an opaque index enters browser history. The search itself lives for this session.
  useEffect(()=>{
    if(location.hash.split('?')[0]!=='#artifacts') return
    const url=new URLSearchParams()
    if(repo) url.set('repo',repo)
    if(path) url.set('path',path)
    if(trash) url.set('trash','1')
    if(modules) url.set('view','modules')
    const hash='#artifacts'+(url.size?'?'+url:'')
    if(history.state?.artifactSearch!==entry||location.hash!==hash){
      history.replaceState({...history.state,artifactSearch:entry},'',hash)
    }
    const views=searches.get(api)??new Map<number,SearchSnapshot>()
    const previous=views.get(entry)
    const activeModule=modules&&previous?.query===query&&previous.property===property&&previous.maven===maven&&previous.advanced===advanced&&
      previous.offset===offset&&previous.pageSize===pageSize?previous.activeModule:undefined
    views.set(entry,{query,property,maven,advanced,pageSize,offset:trash?0:offset,activeModule})
    if(views.size>12) views.delete(views.keys().next().value!)
    searches.set(api,views)
  },[api,entry,repo,path,query,property,maven,advanced,pageSize,offset,trash,modules])
  const closeFilter=(kind:FilterKind)=>{
    setFilterOpen(undefined)
    region.current?.querySelector<HTMLButtonElement>('.'+kind+'-toggle')?.focus()
  }
  const applyFilter=(value?:PropertyQuery)=>{
    setProperty(value)
    setOffset(0)
    closeFilter('property')
  }
  const applyMaven=(value?:MavenQuery)=>{
    setMaven(value)
    setOffset(0)
    closeFilter('maven')
  }
  const applyAdvanced=(value?:AdvancedQuery)=>{
    setAdvanced(value)
    setOffset(0)
    closeFilter('advanced')
  }
  const reset=()=>{
    if(trash) searchTrash('')
    else {search('');setProperty(undefined);setMaven(undefined);setAdvanced(undefined);setFilterOpen(undefined)}
    setOffset(0)
    region.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
  }
  const go=(key:string,folder='')=>{
    setUploaded(undefined)
    remember(undefined)
    filter(key)
    setPath(folder)
    setOffset(0)
    expand(false)
  }
  const openFolder=(item:Pick<Artifact,'repo'|'path'>)=>{
    const folder=item.path.split('/').slice(0,-1).join('/')
    const params=new URLSearchParams({repo:item.repo})
    if(folder) params.set('path',folder)
    const hash='#artifacts?'+params
    // When the result is in this very folder, still give Back a distinct search entry.
    location.hash=location.hash===hash?hash+'&view=files':hash
  }
  const switchView=(view:'files'|'modules'|'trash')=>{
    if(view===(trash?'trash':modules?'modules':'files'))return
    showTrash(view==='trash')
    showModules(view==='modules')
    setUploaded(undefined)
    setFilterOpen(undefined)
    setOffset(0)
    setPage(undefined)
    expand(false)
  }
  const finished=()=>{
    const active=searches.get(api)?.get(entry)?.activeModule
    focusRow.current=modules?(page?.modules?.findIndex(m=>m.groupId===active?.groupId&&m.artifactId===active.artifactId)??0):
      trash?(page?.removed.findIndex(t=>t.id===removed?.id)??0):
      (page?.rows.findIndex(t=>t.item?.repo===selected?.repo&&t.item?.path===selected?.path)??0)
    setUploaded(undefined)
    select(null)
    restore(null)
    setPage(undefined)
    workspace.refresh()
  }
  useEffect(()=>{
    const job=new AbortController()
    setError('')
    setPage(undefined)
    const handle=setTimeout(async()=>{
      const params=new URLSearchParams({offset:String(offset),limit:String(limit)})
      try {
        let listing:Listing
        if(trash){
          params.set('q',q)
          const data=await api.get<TrashPage>('/trash?'+params,job.signal)
          listing={total:data.total,rows:[],removed:data.items}
        }else if(browsing){
          params.set('repo',repo)
          params.set('path',path)
          const data=await api.get<TreePage>('/artifacts/tree?'+params,job.signal)
          listing={total:data.total,rows:data.items,removed:[]}
        }else{
          new URLSearchParams(filters).forEach((value,key)=>params.set(key,value))
          if(modules){
            const data=await api.get<{total:number,items:ModuleSummary[]}>('/artifacts/modules?'+params,job.signal)
            listing={total:data.total,rows:[],removed:[],modules:data.items,moduleKey}
          }else{
            const data=await api.get<ArtifactPage>('/artifacts?'+params,job.signal)
            const rows=data.items.map(item=>({name:item.path.split('/').at(-1)!,path:item.path,folder:false,item}))
            listing={total:data.total,rows,removed:[]}
          }
        }
        if(job.signal.aborted) return
        if(offset>0&&offset>=listing.total) setOffset(Math.max(0,Math.ceil(listing.total/limit)-1)*limit)
        else setPage(listing)
      }catch(e){if(!job.signal.aborted) setError(message(e))}
    },q?180:0)
    return ()=>{clearTimeout(handle);job.abort()}
  },[api,info,repo,path,offset,q,trash,browsing,limit,modules,filters,moduleKey])
  useEffect(()=>{
    if(!page||focusRow.current===null) return
    const targets=region.current?.querySelectorAll<HTMLElement>('.module-disclosure, tbody .name-btn, .trash tbody :is(button,[tabindex="-1"])')
    const next=targets?.[Math.min(Math.max(0,focusRow.current),targets.length-1)]
    ;(next||region.current?.querySelector<HTMLInputElement>('input[type=search]'))?.focus()
    focusRow.current=null
  },[page])
  const movePage=(n:number)=>{
    focusRow.current=0
    setOffset(n)
    region.current?.scrollIntoView()
  }
  const folders=browsing?page?.rows.filter(t=>t.folder)??[]:[]
  const locationProps={repo,path,go}
  const trashHint=info.releaseProtected?.length?
    'Geschützte Repositories erlauben nur die Freigabe über Builds. Für andere Ziele kannst du hier entfernte Dateien wiederherstellen.':
    'Entfernte Dateien lassen sich wiederherstellen, bis der Papierkorb geleert wird.'
  const resultCount=page&&!error?number(page.total)+' '+(modules?(page.total===1?'Modul':'Module'):searching?'Treffer':page.total===1?'Eintrag':'Einträge'):''
  const treeNote=searching?(advanced?.folder?'Der Ordnerfilter gilt auch für Unterordner.':'Suche im gesamten Repository'):error?'Ordner nicht verfügbar':!page?'Ordner werden geladen …':
    page.total>limit?'Ordner der aktuellen Seite':!folders.length?'Keine Unterordner':''
  return <>
    <Heading title="Artefakte" subtitle={trash?trashHint:modules?'Öffne ein Modul, um Versionen und ihre physischen Repositories zu sehen.':'Lokale Dateien und zwischengespeicherte Pakete durchsuchen und vergleichen.'}>
      {!trash&&local.length>0&&<Button className="primary" onClick={()=>showUpload(true)}><Upload/>Datei hochladen</Button>}
    </Heading>
    {!trash&&uploaded&&<section className="uploaded-file" aria-label="Erfolgreicher Upload">
      <CircleCheck/><div><strong>Datei hochgeladen</strong><code>{uploaded.repo}/{uploaded.path}</code></div>
      <Button className="secondary" onClick={()=>select(uploaded)}>Dateidetails öffnen</Button>
      <IconButton label="Uploadhinweis schließen" onClick={()=>setUploaded(undefined)}><X/></IconButton>
    </section>}
    {!trash&&params.get('upload')==='1'&&!local.length&&<p className="access-warning">
      Für einen Upload brauchst du ein aktives lokales Repository mit Schreibzugriff. {info.role==='admin'?<a href="#repositories">Repositories verwalten</a>:'Bitte die Administration um eine Freigabe.'}
    </p>}
    <div className="file-toolbar">
      <div className="file-views with-modules" role="group" aria-label="Ansicht">
        <Button aria-pressed={!trash&&!modules} onClick={()=>switchView('files')}><Folder/>Dateien</Button>
        <Button aria-pressed={modules} aria-label="Maven-Module" onClick={()=>switchView('modules')}>
          <Layers/><span><span className="module-qualifier">Maven-</span>Module</span>
        </Button>
        {canRestore&&<Button aria-pressed={trash} onClick={()=>switchView('trash')}><Trash2/>Papierkorb</Button>}
      </div>
      {!trash&&info.repositories.some(r=>r.enabled)&&<a title="Projekt verbinden" aria-label="Projekt verbinden" href={repo?'#repositories?setup='+encodeURIComponent(repo)+'&connect=1':'#repositories?action=connect'}>
        <Cable/><span>Projekt verbinden</span></a>}
    </div>
    <section className={modules?"panel explorer module-view":"panel explorer"} aria-label={modules?'Maven-Module finden':trash?'Papierkorb durchsuchen':'Dateien finden'} ref={region}>
      <div className="tools">
        {!trash&&!modules&&<Button className="secondary tree-toggle" aria-label="Ordner" title="Ordner" aria-expanded={open} aria-controls="repository-tree" onClick={()=>expand(!open)}><FolderTree/><span>Ordner</span></Button>}
        <SearchBox label={trash?'Papierkorb durchsuchen':'Pfad, Koordinaten oder Prüfsumme'}
          placeholder={trash?undefined:modules?'Gruppe:Artefakt oder Pfad':'Datei, Pfad, Prüfsumme'} maxLength={trash?undefined:511} value={trash?trashQuery:query} change={value=>{
          if(trash) searchTrash(value); else {search(value);setUploaded(undefined)}
          setOffset(0)
        }}/>
        {!trash&&<select aria-label="Repository" value={repo} onChange={e=>go(e.target.value)}>
          <option value="">Alle Repositories</option>{info.repositories.map(r=><option key={r.key} value={r.key} disabled={!r.enabled}>{r.key}{r.enabled?'':' · Deaktiviert'}</option>)}
        </select>}
        {!trash&&<div className="file-filter-buttons with-advanced">
          <Button className="secondary maven-toggle" aria-label="Maven-Filter" data-active={!!maven} aria-expanded={filterOpen==='maven'} aria-controls={filterOpen==='maven'?'maven-filter':undefined}
            onClick={()=>setFilterOpen(filterOpen==='maven'?undefined:'maven')}><ListFilter/><span>Maven<span className="filter-suffix">-Filter</span></span></Button>
          <Button className="secondary property-toggle" aria-label="Eigenschaften" data-active={!!property} aria-expanded={filterOpen==='property'} aria-controls={filterOpen==='property'?'property-filter':undefined}
            onClick={()=>setFilterOpen(filterOpen==='property'?undefined:'property')}><Tags/><span>Eigenschaften</span></Button>
          <Button className="secondary advanced-toggle" aria-label="Weitere Filter" data-active={!!advanced} aria-expanded={filterOpen==='advanced'}
            aria-controls={filterOpen==='advanced'?'advanced-filter':undefined} onClick={()=>setFilterOpen(filterOpen==='advanced'?undefined:'advanced')}>
            <SlidersHorizontal/><span>Weitere<span className="filter-suffix"> Filter</span></span>
          </Button>
        </div>}
      </div>
      {!trash&&filterOpen==='property'&&<PropertyFilter active={property} change={applyFilter} close={()=>closeFilter('property')}/>}
      {!trash&&filterOpen==='maven'&&<MavenFilter active={maven} change={applyMaven} close={()=>closeFilter('maven')}/>}
      {!trash&&filterOpen==='advanced'&&<AdvancedSearch active={advanced} folder={path} change={applyAdvanced} close={()=>closeFilter('advanced')}/>}
      {!trash&&advanced&&<AdvancedCriteria active={advanced} change={applyAdvanced}/>}
      {!trash&&maven&&<MavenCriteria active={maven} change={applyMaven}/>}
      {!trash&&property&&<div className="property-applied">
        <Button aria-label="Eigenschaftsfilter entfernen" onClick={()=>applyFilter()}>
          <Tags/><span>{property.property}{property.value&&' = '+property.value}</span><X/>
        </Button>
      </div>}
      <div className={trash||modules?'':'browser-grid'}>
        {!trash&&!modules&&<RepositoryTree {...locationProps} open={open} repositories={info.repositories} folders={folders} note={treeNote}/>}
        <div className="file-pane">
          {!trash&&<div className="file-context">{searching?<div className="search-status"><div><strong>Suche in {repo||'allen Repositories'}</strong>
            {path&&!modules&&<p className="hint">{advanced?.folder?'Mit Unterordnern.':'Alle Ordner durchsucht.'} Zurück zu <Button className="restore-folder" onClick={reset}><FolderOpen/>{path}</Button></p>}</div>
            <Button className="secondary" onClick={reset}><X/>Suche leeren</Button></div>:
            modules?<strong className="file-location-title">{repo||'Alle Repositories'}</strong>:
            repo?<Breadcrumbs {...locationProps}/>:<strong className="file-location-title">Dateibestand</strong>}
            <span className="file-counter" role="status" aria-atomic="true">{resultCount}</span>
          </div>}
          {error?<div className="empty"><ErrorNote text={error}/><Button className="secondary" onClick={workspace.refresh}>Erneut versuchen</Button></div>:
            !page?<Empty icon={Package} title={trash?'Papierkorb wird geladen …':modules?'Module werden geladen …':'Artefakte werden geladen …'}/>:
            !page.total?<Empty icon={searching?Search:trash?Trash2:browsing?Folder:Package} title={searching?'Keine Treffer':trash?'Papierkorb ist leer':modules?'Keine Maven-Module':browsing?'Dieser Ordner ist leer':'Noch keine Artefakte'}>
              {searching?<><p>Versuche einen kürzeren Suchbegriff oder entferne einzelne Filter.{repo&&' Prüfe auch das ausgewählte Repository.'}</p>
                <Button className="secondary" onClick={reset}>Filter zurücksetzen</Button></>:
                modules?<p>Die Ansicht zeigt gespeicherte Dateien mit erkennbaren Maven-Koordinaten. Unter „Dateien“ findest du auch andere Pfade.</p>:
                !trash&&<p>{local.length?'Veröffentliche eine Datei oder rufe ein Paket über eine externe Quelle ab.':'Keine Schreibziele für dieses Konto. Bitte die Administration um eine Freigabe, falls du Dateien veröffentlichen möchtest.'}</p>}
            </Empty>:<>
              {modules?<ModuleExplorer key={moduleKey} api={api} items={page.modules??[]} filters={filters}
                initial={searches.get(api)?.get(entry)?.activeModule} remember={remember} openFolder={openFolder}
                select={(item,versions)=>select({...item,versions})}/>:trash?<TrashList items={page.removed} releaseProtected={info.releaseProtected} restore={restore}/>:<FileList rows={page.rows} go={folder=>go(repo,folder)}
                select={(item,versions)=>select({repo:item.repo,path:item.path,versions})} openFolder={searching?openFolder:undefined}/>}
              <div className="pagination">
                {!trash&&!browsing&&(page.total>10||limit!==50)&&<select aria-label="Einträge pro Seite" value={limit}
                  onChange={e=>{setPageSize(Number(e.target.value));setOffset(0)}}>
                  {[10,25,50,100].map(size=><option key={size} value={size}>{size} pro Seite</option>)}
                </select>}
                <span>{number(offset+1)}–{number(offset+(page.modules?.length??page.rows.length+page.removed.length))} von {number(page.total)}</span>
                <IconButton label="Vorherige Seite" onClick={()=>movePage(offset-limit)} disabled={offset===0}><ChevronLeft/></IconButton>
                <IconButton label="Nächste Seite" onClick={()=>movePage(offset+limit)} disabled={offset+limit>=page.total}><ChevronRight/></IconButton>
              </div>
            </>}
        </div>
      </div>
    </section>
    {selected&&<ArtifactDialog workspace={workspace} item={selected} versions={selected.versions} expectedSha256={selected.sha256} fromModule={modules} close={()=>select(null)} finished={finished}/>}
    {removed&&<RestoreDialog workspace={workspace} item={removed} close={()=>restore(null)} finished={finished}/>}
    {upload&&local.length>0&&<Suspense fallback={<Dialog title="Datei hochladen" close={()=>showUpload(false)}>
      <p role="status">Formular wird geladen …</p>
      <footer><Button className="secondary" onClick={()=>showUpload(false)}>Abbrechen</Button></footer>
    </Dialog>}>
      <UploadForm workspace={workspace} local={local} initial={repo} folder={browsing?path:''} close={()=>showUpload(false)}
        finished={(key,path)=>{reset();showModules(false);go(key,path.split('/').slice(0,-1).join('/'));setUploaded({repo:key,path})}}/>
    </Suspense>}
  </>
}
