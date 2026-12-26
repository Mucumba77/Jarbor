import { useState, useEffect, useRef, Fragment, type FormEvent } from 'react'
import { Cable, ChevronLeft, ChevronRight, CircleCheck, FileBox, FileCode2, Folder, FolderOpen, FolderTree, GitCompareArrows, ListFilter, Package, Search, Tags, Trash2, Upload, Undo2, X } from 'lucide-react'
import { type Artifact, type ArtifactPage, type MavenCoordinates, type Repo, type TreeEntry, type TreePage, type TrashEntry, type TrashPage, artifactUrl, message, validPath } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, bytes, date, number, policyNames, repoIcons, type Workspace } from './shared'
import { ArtifactDialog, RestoreDialog } from './ArtifactActions'
import { PropertyFilter, type PropertyQuery } from './ArtifactProperties'
import { MavenCriteria, MavenFilter, type MavenQuery } from './MavenArtifacts'
import './artifacts.css'
import './artifact-experience.css'

const extensionOf=(name:string)=>['tar.bz2','tar.gz','tar.xz','jar.asc','pom.asc'].find(ext=>name.endsWith('.'+ext))
  ??(name.includes('.')?name.split('.').at(-1)!:'')

function mavenPath(m:MavenCoordinates){
  const {groupId,artifactId,version,classifier,extension}=m
  const segment=(value:string)=>validPath(value)&&!value.includes('/')
  if(!groupId.split('.').every(segment)||!segment(artifactId)||!segment(version)||
     (classifier&&!segment(classifier))||!segment(extension)||extension.startsWith('.')) return ''
  return groupId.replaceAll('.','/')+'/'+artifactId+'/'+version+'/'+artifactId+'-'+version+(classifier?'-'+classifier:'')+'.'+extension
}

type ArtifactDialogProps = {workspace:Workspace,close:()=>void}
function UploadForm({workspace:{api,info,refresh,notify},close,initial,folder,finished,local}:ArtifactDialogProps & {
  initial:string,folder:string,finished:(repo:string,path:string)=>void,local:Repo[]
}){
  const [repo,choose]=useState(local.find(r=>r.key===initial)?.key || local[0].key)
  const target=local.find(r=>r.key===repo)
  const allowed=!!target
  const [file,setFile]=useState<File|null>(null)
  const [customPath,setPath]=useState<string>()
  const [guided,guide]=useState(false)
  const [coords,setCoords]=useState({groupId:'',artifactId:'',version:'',classifier:'',extension:''})
  const prefix=repo===initial&&folder?folder+'/':''
  const path=guided?mavenPath(coords):customPath??(file?prefix+file.name:'')
  const [error,setError]=useState('')
  const [task,track]=useState<AbortController|null>(null)
  const submit=async(e:FormEvent)=>{
    e.preventDefault()
    if(!file || task || !allowed) return
    if(guided&&!path) return setError('Prüfe die Maven-Koordinaten. Verwende keine Schrägstriche oder Leerzeichen. Gib die Dateiendung ohne führenden Punkt an.')
    if(!validPath(path)) return setError('Der Zielpfad darf nur Buchstaben A–Z, Ziffern und _ + @ . ~ - / enthalten. Leere und relative Segmente sind unzulässig.')
    if(file.size>1024**3 || (path.split('/').at(-1)==='maven-metadata.xml' && file.size>4*1024**2)) return setError('Die Datei überschreitet das Größenlimit.')
    const job=new AbortController()
    track(job)
    setError('')
    try{
      await api.upload(repo,path,file,job.signal)
      notify('Datei hochgeladen.')
      refresh()
      finished(repo,path)
      close()
    }catch(error){setError(job.signal.aborted?'Upload abgebrochen. Bitte überprüfe den Zielpfad.':message(error))}
    finally{track(null)}
  }
  const coordinate=(key:keyof typeof coords,label:string,example:string)=><label>{label}
    <input required={key!=='classifier'} disabled={!!task} value={coords[key]} placeholder={example} autoCapitalize="none" spellCheck={false}
      onChange={e=>setCoords({...coords,[key]:e.target.value})}/>
  </label>
  return <Dialog wide title="Datei hochladen" locked={!!task} close={close}>
    <form className="stack upload-file" onSubmit={submit} onChange={()=>setError('')}>
      <label>Lokales Repository<select required disabled={!!task} value={allowed?repo:''} onChange={e=>choose(e.target.value)}>
        {!allowed&&<option value="" disabled>Neues Ziel auswählen</option>}
        {local.map(r=><option key={r.key} value={r.key}>{r.key} · {policyNames[r.policy]}</option>)}
      </select></label>
      <label>Datei<input type="file" required disabled={!!task} onChange={e=>{
        const next=e.target.files?.[0] || null
        if(!path) setPath(undefined)
        if(next) setCoords({...coords,extension:extensionOf(next.name)})
        setFile(next)
      }}/><span className="hint">Bis zu 1 GiB je Datei, 4 MiB für maven-metadata.xml.</span></label>
      <div className="segments" role="group" aria-label="Zielpfad festlegen">
        <Button aria-pressed={!guided} disabled={!!task} onClick={()=>{guide(false);setError('')}}>Pfad eingeben</Button>
        <Button aria-pressed={guided} disabled={!!task} onClick={()=>{guide(true);setError('')}}>Aus Maven-Koordinaten</Button>
      </div>
      {guided?<div className="upload-coordinates">
        {coordinate('groupId','groupId','com.firma')}
        {coordinate('artifactId','artifactId','demo')}
        {coordinate('version','Version','1.0')}
        {coordinate('extension','Dateiendung','jar')}
        {coordinate('classifier','Classifier (optional)','sources')}
      </div>:<label>Zielpfad mit Dateiname
        <input disabled={!!task} required value={path} maxLength={1500} placeholder="com/firma/demo/1.0/demo-1.0.jar" onChange={e=>setPath(e.target.value)}/>
        <span className="hint">Beginne im Repository ohne führenden Schrägstrich, z. B. com/firma/demo/1.0/demo-1.0.jar.</span>
      </label>}
      {file&&allowed&&<div className="upload-preview" role="status">
        <strong>{bytes(file.size)} · Ziel im Repository</strong>
        {path?<code>{repo}/{path}</code>:<p>{guided?'Ergänze die Koordinaten für den Zielpfad.':'Gib den Zielpfad ein.'}</p>}
      </div>}
      {info.role==='scoped'&&<p className="hint">Verwende einen für dein Konto freigegebenen Pfad. Die Berechtigung wird beim Upload geprüft.</p>}
      <p className="hint">Für eine vollständige Veröffentlichung mit POM und Metadaten nutze Maven oder Gradle.</p>
      <ErrorNote text={error}/>
      <footer><Button className="secondary" onClick={()=>task?task.abort():close()}>Abbrechen</Button>
        <Button type="submit" className="primary" disabled={!allowed} busy={!!task}>Hochladen</Button>
      </footer>
    </form>
  </Dialog>
}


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

function TrashList({items,restore}:{items:TrashEntry[],restore:(item:TrashEntry)=>void}){
  return <table className="trash">
    <thead><tr><th>Ursprünglicher Pfad</th><th>Repository</th><th>Entfernt</th><th>Umfang</th><th aria-label="Aktionen"/></tr></thead>
    <tbody>{items.map(item=><tr key={item.id}>
      <td><strong className="mono">{item.path}</strong><div className="hint">{item.action==='move'?'Verschoben':'Gelöscht'} von {item.actor}</div></td>
      <td data-label="Repository">{item.repo}</td>
      <td data-label="Entfernt">{date(item.deleted)}</td>
      <td data-label="Umfang">{number(item.count)} {item.count===1?'Datei':'Dateien'} · {bytes(item.bytes)}</td>
      <td className="actions"><Button className="secondary" onClick={()=>restore(item)}><Undo2/>Wiederherstellen</Button></td>
    </tr>)}</tbody>
  </table>
}

type Listing = {total:number,rows:TreeEntry[],removed:TrashEntry[]}
type SearchSnapshot={query:string,property?:PropertyQuery,maven?:MavenQuery,offset:number,pageSize:number}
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
  const [filterOpen,setFilterOpen]=useState<'property'|'maven'|undefined>(params.get('filter')==='maven'?'maven':undefined)
  const [maven,setMaven]=useState<MavenQuery|undefined>(saved?.maven)
  const [pageSize,setPageSize]=useState(saved?.pageSize??50)
  const [trashQuery,searchTrash]=useState('')
  const [trash,showTrash]=useState(canRestore&&params.get('trash')==='1')
  const [open,expand]=useState(false)
  const [offset,setOffset]=useState(saved?.offset??0)
  const [page,setPage]=useState<Listing>()
  const [error,setError]=useState('')
  const [upload,showUpload]=useState(params.get('upload')==='1'&&(!params.has('repo')||local.some(r=>r.key===repo)))
  const [uploaded,setUploaded]=useState<Pick<Artifact,'repo'|'path'>>()
  const [selected,select]=useState<(Pick<Artifact,'repo'|'path'>&{versions?:boolean})|null>(null)
  const [removed,restore]=useState<TrashEntry|null>(null)
  const region=useRef<HTMLElement>(null)
  const focusRow=useRef<number|null>(null)
  const q=(trash?trashQuery:query).trim()
  const searching=!!q||(!trash&&(!!property||!!maven))
  const browsing=!trash&&!!repo&&!searching
  const limit=browsing?100:trash?50:pageSize
  // Only an opaque index enters browser history. The search itself lives for this session.
  useEffect(()=>{
    if(location.hash.split('?')[0]!=='#artifacts') return
    const url=new URLSearchParams()
    if(repo) url.set('repo',repo)
    if(path) url.set('path',path)
    if(trash) url.set('trash','1')
    const hash='#artifacts'+(url.size?'?'+url:'')
    if(history.state?.artifactSearch!==entry||location.hash!==hash){
      history.replaceState({...history.state,artifactSearch:entry},'',hash)
    }
    const views=searches.get(api)??new Map<number,SearchSnapshot>()
    views.set(entry,{query,property,maven,pageSize,offset:trash?0:offset})
    if(views.size>12) views.delete(views.keys().next().value!)
    searches.set(api,views)
  },[api,entry,repo,path,query,property,maven,pageSize,offset,trash])
  const closeFilter=(kind:'property'|'maven')=>{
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
  const reset=()=>{
    if(trash) searchTrash('')
    else {search('');setProperty(undefined);setMaven(undefined);setFilterOpen(undefined)}
    setOffset(0)
    region.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
  }
  const go=(key:string,folder='')=>{
    setUploaded(undefined)
    filter(key)
    setPath(folder)
    setOffset(0)
    expand(false)
  }
  const openFolder=(item:Artifact)=>{
    const folder=item.path.split('/').slice(0,-1).join('/')
    const params=new URLSearchParams({repo:item.repo})
    if(folder) params.set('path',folder)
    const hash='#artifacts?'+params
    if(location.hash===hash) reset()
    else location.hash=hash
  }
  const switchView=(value:boolean)=>{
    showTrash(value)
    setUploaded(undefined)
    setFilterOpen(undefined)
    setOffset(0)
    setPage(undefined)
    expand(false)
  }
  const finished=()=>{
    focusRow.current=trash?(page?.removed.findIndex(t=>t.id===removed?.id)??0):(page?.rows.findIndex(t=>t.item?.repo===selected?.repo&&t.item?.path===selected?.path)??0)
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
          params.set('repo',repo)
          params.set('q',q)
          if(property){
            params.set('property',property.property)
            if(property.value) params.set('value',property.value)
          }
          if(maven) for(const [key,value] of Object.entries(maven)) if(value) params.set(key,value)
          const data=await api.get<ArtifactPage>('/artifacts?'+params,job.signal)
          const rows=data.items.map(item=>({name:item.path.split('/').at(-1)!,path:item.path,folder:false,item}))
          listing={total:data.total,rows,removed:[]}
        }
        if(job.signal.aborted) return
        if(offset>0&&offset>=listing.total) setOffset(Math.max(0,offset-limit))
        else setPage(listing)
      }catch(e){if(!job.signal.aborted) setError(message(e))}
    },q?180:0)
    return ()=>{clearTimeout(handle);job.abort()}
  },[api,info,repo,path,offset,q,trash,browsing,limit,property,maven])
  useEffect(()=>{
    if(!page||focusRow.current===null) return
    const buttons=region.current?.querySelectorAll<HTMLButtonElement>('tbody .name-btn, .trash tbody button')
    const next=buttons?.[Math.min(Math.max(0,focusRow.current),buttons.length-1)]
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
  const resultCount=page&&!error?number(page.total)+' '+(searching?'Treffer':page.total===1?'Eintrag':'Einträge'):''
  const treeNote=searching?'Suche im gesamten Repository':error?'Ordner nicht verfügbar':!page?'Ordner werden geladen …':
    page.total>limit?'Ordner der aktuellen Seite':!folders.length?'Keine Unterordner':''
  return <>
    <Heading title="Artefakte" subtitle={trash?'Entfernte Dateien lassen sich wiederherstellen, bis der Papierkorb geleert wird.':'Lokale Dateien und zwischengespeicherte Pakete durchsuchen und vergleichen.'}>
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
      {canRestore&&<div className="file-views" role="group" aria-label="Ansicht">
        <Button aria-pressed={!trash} onClick={()=>switchView(false)} disabled={!trash}><Folder/>Dateien</Button>
        <Button aria-pressed={trash} onClick={()=>switchView(true)} disabled={trash}><Trash2/>Papierkorb</Button>
      </div>}
      {!trash&&info.repositories.some(r=>r.enabled)&&<a title="Projekt verbinden" aria-label="Projekt verbinden" href={repo?'#repositories?setup='+encodeURIComponent(repo)+'&connect=1':'#repositories?action=connect'}>
        <Cable/><span>Projekt verbinden</span></a>}
    </div>
    <section className="panel explorer" aria-label={trash?'Papierkorb durchsuchen':'Dateien finden'} ref={region}>
      <div className="tools">
        {!trash&&<Button className="secondary tree-toggle" aria-label="Ordner" title="Ordner" aria-expanded={open} aria-controls="repository-tree" onClick={()=>expand(!open)}><FolderTree/><span>Ordner</span></Button>}
        <SearchBox label={trash?'Papierkorb durchsuchen':'Pfad, Koordinaten oder Prüfsumme'}
          placeholder={trash?undefined:'Datei, Pfad, Prüfsumme'} maxLength={trash?undefined:511} value={trash?trashQuery:query} change={value=>{
          if(trash) searchTrash(value); else {search(value);setUploaded(undefined)}
          setOffset(0)
        }}/>
        {!trash&&<select aria-label="Repository" value={repo} onChange={e=>go(e.target.value)}>
          <option value="">Alle Repositories</option>{info.repositories.map(r=><option key={r.key} value={r.key} disabled={!r.enabled}>{r.key}{r.enabled?'':' · Deaktiviert'}</option>)}
        </select>}
        {!trash&&<div className="file-filter-buttons">
          <Button className="secondary maven-toggle" data-active={!!maven} aria-expanded={filterOpen==='maven'} aria-controls={filterOpen==='maven'?'maven-filter':undefined}
            onClick={()=>setFilterOpen(filterOpen==='maven'?undefined:'maven')}><ListFilter/>Maven-Filter</Button>
          <Button className="secondary property-toggle" data-active={!!property} aria-expanded={filterOpen==='property'} aria-controls={filterOpen==='property'?'property-filter':undefined}
            onClick={()=>setFilterOpen(filterOpen==='property'?undefined:'property')}><Tags/>Eigenschaften</Button>
        </div>}
      </div>
      {!trash&&filterOpen==='property'&&<PropertyFilter active={property} change={applyFilter} close={()=>closeFilter('property')}/>}
      {!trash&&filterOpen==='maven'&&<MavenFilter active={maven} change={applyMaven} close={()=>closeFilter('maven')}/>}
      {!trash&&maven&&<MavenCriteria active={maven} change={applyMaven}/>}
      {!trash&&property&&<div className="property-applied">
        <Button aria-label="Eigenschaftsfilter entfernen" onClick={()=>applyFilter()}>
          <Tags/><span>{property.property}{property.value&&' = '+property.value}</span><X/>
        </Button>
      </div>}
      <div className={trash?'':'browser-grid'}>
        {!trash&&<RepositoryTree {...locationProps} open={open} repositories={info.repositories} folders={folders} note={treeNote}/>}
        <div className="file-pane">
          {!trash&&<div className="file-context">{searching?<div className="search-status"><div><strong>Suche in {repo||'allen Repositories'}</strong>
            {path&&<p className="hint">Alle Ordner durchsucht. Zurück zu <Button className="restore-folder" onClick={reset}><FolderOpen/>{path}</Button></p>}</div>
            <Button className="secondary" onClick={reset}><X/>Suche leeren</Button></div>:
            repo?<Breadcrumbs {...locationProps}/>:<strong className="file-location-title">Dateibestand</strong>}
            <span className="file-counter" role="status" aria-atomic="true">{resultCount}</span>
          </div>}
          {error?<div className="empty"><ErrorNote text={error}/><Button className="secondary" onClick={workspace.refresh}>Erneut versuchen</Button></div>:
            !page?<Empty icon={Package} title={trash?'Papierkorb wird geladen …':'Artefakte werden geladen …'}/>:
            !page.total?<Empty icon={searching?Search:trash?Trash2:browsing?Folder:Package} title={searching?'Keine Treffer':trash?'Papierkorb ist leer':browsing?'Dieser Ordner ist leer':'Noch keine Artefakte'}>
              {searching?<><p>Versuche einen kürzeren Suchbegriff oder entferne einzelne Filter.{repo&&' Prüfe auch das ausgewählte Repository.'}</p>
                <Button className="secondary" onClick={reset}>Filter zurücksetzen</Button></>:
                !trash&&<p>{local.length?'Veröffentliche eine Datei oder rufe ein Paket über eine externe Quelle ab.':'Keine Schreibziele für dieses Konto. Bitte die Administration um eine Freigabe, falls du Dateien veröffentlichen möchtest.'}</p>}
            </Empty>:<>
              {trash?<TrashList items={page.removed} restore={restore}/>:<FileList rows={page.rows} go={folder=>go(repo,folder)}
                select={(item,versions)=>select({repo:item.repo,path:item.path,versions})} openFolder={searching?openFolder:undefined}/>}
              <div className="pagination">
                {!trash&&!browsing&&(page.total>10||limit!==50)&&<select aria-label="Einträge pro Seite" value={limit}
                  onChange={e=>{setPageSize(Number(e.target.value));setOffset(0)}}>
                  {[10,25,50,100].map(size=><option key={size} value={size}>{size} pro Seite</option>)}
                </select>}
                <span>{number(offset+1)}–{number(offset+page.rows.length+page.removed.length)} von {number(page.total)}</span>
                <IconButton label="Vorherige Seite" onClick={()=>movePage(offset-limit)} disabled={offset===0}><ChevronLeft/></IconButton>
                <IconButton label="Nächste Seite" onClick={()=>movePage(offset+limit)} disabled={offset+limit>=page.total}><ChevronRight/></IconButton>
              </div>
            </>}
        </div>
      </div>
    </section>
    {selected&&<ArtifactDialog workspace={workspace} item={selected} versions={selected.versions} close={()=>select(null)} finished={finished}/>}
    {removed&&<RestoreDialog workspace={workspace} item={removed} close={()=>restore(null)} finished={finished}/>}
    {upload&&local.length>0&&<UploadForm workspace={workspace} local={local} initial={repo} folder={browsing?path:''} close={()=>showUpload(false)}
      finished={(key,path)=>{reset();go(key,path.split('/').slice(0,-1).join('/'));setUploaded({repo:key,path})}}/>}
  </>
}
