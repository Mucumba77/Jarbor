import { lazy, Suspense, useCallback, useState, useEffect, useLayoutEffect, useRef, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, CopyPlus, Download, FileBox, FileCode2, Files, Network, Search, Trash2, Workflow } from 'lucide-react'
import { type Artifact, type ArtifactAction, type ArtifactDetail, type ActionPreview, type TrashEntry, artifactUrl, message, validPath } from './api'
import { Button, CopyButton, Dialog, ErrorNote, bytes, date, number, type Workspace } from './shared'
import { PropertyList, PropertyEditor } from './ArtifactProperties'
import { Dependency, RelatedArtifacts, Versions, type CompareAction, type VersionRef } from './MavenArtifacts'
import { Comparison } from './Comparison'
import { ModuleFiles } from './ModuleFiles'
import type { SourceProps } from './PomSource'
import './pom-source.css'
import './usage.css'
import './impact.css'

export const Impact=lazy(()=>import('./Impact').catch(()=>({
  default:({close}:{close:()=>void})=><div className="impact">
    <ErrorNote text="Die Prüfung konnte nicht geladen werden. Lade die Seite neu."/>
    <Button className="secondary" onClick={close}>Zurück</Button>
  </div>
})))

const Usage=lazy(()=>import('./Usage').catch(()=>({
  default:({close}:{close:()=>void})=><div className="usage"><ErrorNote text="Die Ansicht konnte nicht geladen werden. Lade die Seite neu."/>
    <Button className="secondary" onClick={close}>Zurück</Button></div>
})))
const UsageSummary=lazy(()=>import('./Usage').then(m=>({default:m.UsageSummary})).catch(()=>({
  default:function SummaryError({ready}:{ready:()=>void}){
    useEffect(ready,[ready])
    return <>Die Verwendung konnte nicht geprüft werden.</>
  }
})))
type Origin={button:HTMLButtonElement,scroll:number}
type Inspect=(button:HTMLButtonElement,impact?:boolean,whole?:boolean)=>void

const PomSource=lazy(()=>import('./PomSource').catch(()=>({
  default:({close}:SourceProps)=><div className="pom-source">
    <ErrorNote text="Die Quelltextansicht konnte nicht geladen werden. Lade die Seite neu."/>
    <Button className="secondary" onClick={close}><ArrowLeft/>Zurück</Button>
  </div>
})))

export function SourceView(props:SourceProps){
  return <Suspense fallback={<p role="status">Quelltextansicht wird geladen …</p>}><PomSource {...props}/></Suspense>
}

type Props = {workspace:Workspace,close:()=>void,finished:()=>void}
const titles={copy:'Datei kopieren',move:'Verschieben',delete:'Löschen'}
const confirms={copy:'Kopieren',move:'Verschieben',delete:'In den Papierkorb'}
const success={copy:'kopiert.',move:'verschoben.',delete:'in den Papierkorb verschoben.'}
const origins:Record<string,string>={
  UPLOAD:'Upload',CACHE:'Cache',COPY:'Kopie',MOVE:'Verschoben',RESTORE:'Wiederhergestellt',UPDATE_METADATA:'Metadaten aktualisiert',PROPERTIES:'Eigenschaften geändert'
}
const countText=(count:number)=>number(count)+(count===1?' Datei':' Dateien')

function AffectedFiles({data}:{data:ActionPreview|TrashEntry}){
  const paths=data.paths.slice(0,100)
  return <section className="affected">
    <strong>{countText(data.count)} · {bytes(data.bytes)}</strong>
    {paths.length>0&&<ul aria-label="Betroffene Dateien" className="mono" tabIndex={0}>{paths.map(path=><li key={path}>{path}</li>)}</ul>}
    {paths.length<data.count&&<p className="hint">{number(paths.length)} von {countText(data.count)} angezeigt.</p>}
  </section>
}

function Details({data,workspace:{api,info},act,setLock,edit,returning,close,compare,versions,openFiles,returnToGraph,openSource,inspect}:{
  data:ArtifactDetail,workspace:Workspace,act:(value:ArtifactAction)=>void,setLock:(value:boolean)=>void,edit:()=>void,returning:boolean,close:()=>void
  compare:CompareAction,versions?:boolean,openFiles?:()=>void,returnToGraph?:()=>void
  openSource:(pom:SourceProps['pom'],button:HTMLButtonElement)=>void
  inspect:Inspect
}){
  const [error,setError]=useState('')
  const [task,track]=useState<AbortController|null>(null)
  const {item,coordinates,actor,action,versionOnly,maven}=data
  const pom=maven?.extension==='pom'?item:
    data.pomPath&&data.pomSha256?{repo:item.repo,path:data.pomPath,sha256:data.pomSha256}:null
  const download=async()=>{
    const job=new AbortController()
    track(job)
    setLock(true)
    setError('')
    try{await api.download(item,job.signal)}
    catch(e){if(!job.signal.aborted) setError(message(e))}
    finally{track(null);setLock(false)}
  }
  const repo=info.repositories.find(r=>r.key===item.repo)
  const origin=repo?.type==='remote'?'Remote-Cache':'Lokal'
  const url=artifactUrl(item.repo,item.path)
  const lines=[
    ['Pfad',item.path],['URL',url],
    ['Quelle',repo?.type==='remote'?repo.url:''],['Gespeichert',date(item.created)],
    ['Vorgang',[origins[action]||action,actor].filter(Boolean).join(' · ')],['SHA-256',item.sha256]
  ]
  const checksums=[['SHA-512',item.sha512],['SHA-1',item.sha1],['MD5',item.md5]]
  const rows=(pairs:(string|undefined)[][])=><dl>{pairs.filter(([,v])=>v).map(([k,v])=><div key={k} className="pair">
    <dt>{k}</dt><dd className="row">{k==='URL'?<a href={v} download aria-label={'Datei aus '+item.repo+' herunterladen '+v}><code>{v}</code></a>:<code className={k?.startsWith('SHA')?'file-digest':undefined}>{v}</code>}{k!=='URL'&&<CopyButton text={v!} label={k+' kopieren'} compact/>}</dd>
  </div>)}</dl>
  const metadata=item.path.split('/').at(-1)==='maven-metadata.xml'
  const canWrite=data.canCopy&&info.repositories.some(r=>r.type==='local'&&r.enabled&&info.writable.includes(r.key)&&(!versionOnly||r.key!==item.repo))
  return <div className="file-details">
    <section className="artifact-overview" aria-label="Datei und Repository">
      <div className="artifact-source">
        <FileBox/><strong>{item.repo}</strong>
        <span className="hint">{origin} · {bytes(item.size)}</span>
      </div>
      {maven&&<>
        <div className="row artifact-coordinate"><code>{coordinates.split(':').map((part,i)=><span key={i}>{i>0&&<wbr/>}{i>0?':':''}{part}</span>)}</code><CopyButton text={coordinates} label="Koordinaten kopieren" compact/></div>
        <div className="artifact-parts">
          <span>Version <strong>{maven.version}</strong></span>
          {maven.classifier&&<span>Classifier <strong>{maven.classifier}</strong></span>}
          <span>Dateiendung <strong>{maven.extension}</strong></span>
        </div>
      </>}
    </section>
    <div className="artifact-use">
      <Button className="primary" busy={!!task} onClick={download}>{!task&&<Download/>}Herunterladen</Button>
      {task?<Button className="secondary" onClick={()=>task.abort()}>Abbrechen</Button>:<CopyButton text={url} label="URL kopieren"/>}
      {!task&&maven&&openFiles&&<Button className="secondary module-open" onClick={openFiles}><Files/>Moduldateien</Button>}
      {!task&&data.pomPath&&<a className="secondary dep-show" href={'#dependencies?'+new URLSearchParams({repo:item.repo,path:data.pomPath})}
        onClick={event=>{
          if(!returnToGraph||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||location.hash!==event.currentTarget.hash)return
          event.preventDefault()
          returnToGraph()
        }}><Network/>Abhängigkeiten anzeigen</a>}
      {!task&&pom&&<Button className="secondary pom-open" onClick={event=>openSource(pom,event.currentTarget)}><FileCode2/>POM-Quelltext</Button>}
      {!task&&<Button className="secondary usage-open" onClick={event=>inspect(event.currentTarget)}><Search/>Verwendung prüfen</Button>}
      {!task&&maven&&<Button className="secondary impact-entry" onClick={event=>inspect(event.currentTarget,true)}><Workflow/>Auswirkungen prüfen</Button>}
    </div>
    <ErrorNote text={error}/>
    {maven&&<Versions api={api} repo={item.repo} path={item.path} compare={compare} locked={!!task} initial={versions}/>}
    {!maven&&versions&&<p className="hint" role="status">Für diese Datei sind keine Maven-Koordinaten verfügbar. Ein Versionsvergleich ist deshalb nicht möglich.</p>}
    {maven&&<Dependency maven={maven} repo={item.repo}/>}
    <h3 className="artifact-location-heading">Ablage und Herkunft</h3>
    <div className="activity-links">
      {!task&&maven?.extension==='jar'&&<a href={'#portal?'+new URLSearchParams({repo:item.repo,path:item.path,sha256:item.sha256})}>Im Entwicklerportal öffnen <ArrowUpRight size={16}/></a>}
      <a href={'#activities?'+new URLSearchParams({repo:item.repo,path:item.path})}>Aktivitäten anzeigen <ArrowUpRight size={16}/></a>
      {info.role==='admin'&&<a href={'#retrievals?'+new URLSearchParams({source:item.repo,path:item.path})}>Abrufe anzeigen <ArrowUpRight size={16}/></a>}
    </div>
    {rows(lines)}
    <details><summary>Weitere Prüfsummen</summary>{rows(checksums)}</details>
    <RelatedArtifacts data={data} close={close}/>
    <PropertyList data={data} edit={edit} disabled={!!task} returning={returning}/>
    {metadata?<p className="hint file-operations">Jarbor verwaltet die Maven-Metadaten automatisch.</p>:
      (canWrite||data.canRemove)&&<section className="file-operations">
        {versionOnly&&<p className="hint">Dieser Snapshot kann nur als ganze Version bearbeitet werden.</p>}
        <div>
          {canWrite&&<Button className="secondary" disabled={!!task} onClick={()=>act('copy')}><CopyPlus/>{titles.copy}</Button>}
          {canWrite&&data.canRemove&&<Button className="secondary" disabled={!!task} onClick={()=>act('move')}><ArrowRightLeft/>{titles.move}</Button>}
          {data.canRemove&&<Button className="secondary danger" disabled={!!task} onClick={()=>act('delete')}><Trash2/>{titles.delete}</Button>}
        </div>
      </section>}
  </div>
}

function ActionForm({workspace:{api,info,notify},data,action,close,finished,setLock,inspect,checking,obsolete,invalidate}:Props & {
  data:ArtifactDetail,action:ArtifactAction,setLock:(value:boolean)=>void
  inspect:Inspect,checking:boolean,obsolete:boolean,invalidate:()=>void
}){
  const {item,versionPath,versionOnly}=data
  const deleting=action==='delete'
  const protectedSource=info.releaseProtected?.includes(item.repo)
  const destinations=info.repositories.filter(r=>r.type==='local'&&r.enabled&&info.writable.includes(r.key))
  const other=destinations.find(r=>r.key!==item.repo)
  const [version,whole]=useState(versionOnly)
  const [targetRepo,choose]=useState(other?.key||destinations[0]?.key||'')
  const [targetPath,setPath]=useState(item.path)
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const [preview,show]=useState<ActionPreview>()
  const [checkState,check]=useState<'pending'|'done'|'timeout'>('pending')
  const checked=useCallback(()=>check('done'),[])
  const pending=!!preview&&!version&&action!=='copy'&&checkState==='pending'
  const cancel=useRef<HTMLButtonElement>(null)
  const form=useRef<HTMLFormElement>(null)
  useEffect(()=>{if(obsolete)show(undefined)},[obsolete])
  // The deadline also covers loading the review chunk. Unmounting cancels any in-flight GET.
  useEffect(()=>{
    if(!pending||checking)return
    const timer=setTimeout(()=>check('timeout'),8000)
    return ()=>clearTimeout(timer)
  },[pending,checking])
  useEffect(()=>{
    if(preview) cancel.current?.focus({preventScroll:true})
    form.current?.closest('dialog')?.scrollTo(0,0)
  },[preview])
  const sourcePath=version?versionPath:item.path
  const destinationPath=version?versionPath:targetPath
  const invalid=obsolete?'Die Datei hat sich geändert oder ist nicht mehr verfügbar. Öffne sie erneut.':
    deleting?'':version&&!other?'Für eine ganze Version ist ein anderes lokales Schreibziel erforderlich.':
    !destinations.some(r=>r.key===targetRepo)?'Wähle ein freigegebenes lokales Schreibziel.':
    !validPath(destinationPath)?'Gib einen relativen Pfad mit Dateiname ohne leere Abschnitte an.':
    targetRepo===item.repo&&destinationPath===sourcePath?'Quelle und Ziel sind identisch. Ändere das Repository oder den Pfad.':''
  const request={
    action,repo:item.repo,path:item.path,expectedSha256:item.sha256,scope:version?'version':'file',
    ...(!deleting&&{targetRepo}),...(!deleting&&!version&&{targetPath})
  }
  const run=async(e:FormEvent)=>{
    e.preventDefault()
    if(busy||invalid||checking||pending) return
    wait(true)
    setLock(true)
    setError('')
    try{
      if(preview){
        const result=await api.send<{count:number}>('POST','/artifacts/apply',{...request,revision:preview.revision})
        notify(countText(result.count)+' '+success[action])
        finished()
      }else{
        check('pending')
        show(await api.send<ActionPreview>('POST','/artifacts/preview',request))
      }
    }catch(e){setError(message(e));show(undefined)}
    finally{wait(false);setLock(false)}
  }
  return <form className="stack file-action" ref={form} onSubmit={run} onChange={()=>setError('')}>
    <div className="file-location"><FileBox/><div><strong>Quelle</strong><code>{item.repo}/{sourcePath}</code></div></div>
    {!preview&&versionPath&&<div>
      <div className="segments" role="group" aria-label="Umfang">
        <Button aria-pressed={!version} disabled={busy||versionOnly} onClick={()=>{setError('');whole(false)}}>Einzeldatei</Button>
        <Button aria-pressed={version} disabled={busy||(!deleting&&!other)} onClick={()=>{
          setError('')
          if(other&&targetRepo===item.repo) choose(other.key)
          whole(true)
        }}>Ganze Version</Button>
      </div>
      <p className="hint">{versionOnly&&'Dieser Snapshot kann nur als ganze Version bearbeitet werden. '}
        {version?'Die ganze Version umfasst alle direkt im Versionsordner gespeicherten Dateien.':
          !deleting&&!other?'Für eine ganze Version wird ein zweites lokales Schreibziel benötigt.':'Nur die ausgewählte Datei wird berücksichtigt.'}</p>
    </div>}
    {!deleting&&(preview?
      <div className="file-location"><ArrowRight/><div><strong>Ziel</strong><code>{targetRepo}/{destinationPath}</code></div></div>:
      <>
        <div>
          <label htmlFor="target-repo">Ziel-Repository</label>
          <select id="target-repo" disabled={busy} value={targetRepo} required onChange={e=>choose(e.target.value)}>
            {destinations.filter(r=>!version||r.key!==item.repo).map(r=><option key={r.key}>{r.key}</option>)}
          </select>
        </div>
        {!version&&<label>Zielpfad mit Dateiname
          <input required disabled={busy} autoCapitalize="none" spellCheck={false} value={targetPath} maxLength={1500} onChange={e=>setPath(e.target.value)}/>
        </label>}
        <p className="hint">Bestehende Dateien werden nicht überschrieben. Jarbor verwaltet die Maven-Metadaten automatisch.</p>
      </>)}
    {!preview&&action!=='copy'&&<p className="access-warning">{protectedSource?
      'Freigabeschutz aktiv. Die Quelle landet im Papierkorb und kann von dort nicht wiederhergestellt werden. Für eine erneute Veröffentlichung ist eine Build-Freigabe nötig.':deleting?
      'Die Auswahl wird aus dem Repository entfernt und bleibt bis zur Wiederherstellung im Papierkorb.':
      'Die Quelle wird nach dem Verschieben im Papierkorb aufbewahrt. Eine Wiederherstellung lässt das Ziel bestehen.'}</p>}
    {preview&&<>
      {preview.warnings.map((w,i)=><p key={i} className="access-warning">{w}</p>)}
      {action==='move'&&!protectedSource&&<p className="hint">Eine spätere Wiederherstellung der Quelle lässt das Ziel bestehen.</p>}
      <AffectedFiles data={preview}/>
    </>}
    {action!=='copy'&&(
      <div className="usage-advice" data-kind="warning">
        <p role="status">{version?'Prüfe die Verwendung für jede Datei dieser Version einzeln.':preview&&!checking?
          checkState==='timeout'?'Zeitüberschreitung. Verwendung nicht ermittelt. Beim Fortfahren können Abrufe fehlschlagen.':
          <Suspense fallback="Verwendung wird geprüft …"><UsageSummary api={api} data={data} invalidate={invalidate} ready={checked}/></Suspense>:
          'Am bisherigen Pfad können Abrufe künftig fehlschlagen.'}</p>
        {!version&&<Button className="secondary usage-open" disabled={busy} onClick={event=>{check('pending');inspect(event.currentTarget)}}><Search/>Verwendung prüfen</Button>}
        {data.maven&&<Button className="secondary impact-entry" disabled={busy||obsolete} onClick={event=>{check('pending');inspect(event.currentTarget,true,version)}}><Workflow/>Auswirkungen prüfen</Button>}
      </div>)}
    <ErrorNote text={invalid||error}/>
    <footer>
      <button type="button" className="secondary" disabled={busy} ref={cancel} onClick={close}>Abbrechen</button>
      {preview&&<Button className="secondary" disabled={busy} onClick={()=>show(undefined)}>Zurück</Button>}
      <Button key={preview?'apply':'preview'} type="submit" className={'primary'+(preview&&deleting?' danger':'')} busy={busy} disabled={!!invalid||pending}>
        {preview?confirms[action]:'Vorschau'}
      </Button>
    </footer>
  </form>
}

export function ArtifactDialog(props:Props & {item:Pick<Artifact,'repo'|'path'>,expectedSha256?:string,fromModule?:boolean,versions?:boolean,backLabel?:string,returnToGraph?:()=>void}){
  const {workspace:{api},item,close}=props
  const [data,setData]=useState<ArtifactDetail>()
  const [action,act]=useState<ArtifactAction>()
  const [editing,edit]=useState(false)
  const [revision,retry]=useState(0)
  const [returning,setReturning]=useState(false)
  const [locked,setLock]=useState(false)
  const [error,setError]=useState('')
  const [comparison,select]=useState<VersionRef>()
  const [pom,showSource]=useState<SourceProps['pom']>()
  const [usage,review]=useState<Origin & {impact?:boolean,whole?:boolean}>()
  const [obsolete,markObsolete]=useState(false)
  const invalidateUsage=useCallback(()=>markObsolete(true),[])
  const [files,showFiles]=useState(false)
  const returningToFiles=useRef(false)
  useLayoutEffect(()=>{
    if(!files&&returningToFiles.current&&(data||error)){
      returningToFiles.current=false
      document.querySelector<HTMLElement>('dialog[open] .module-open')?.focus()
    }
  },[files,data,error])
  const [stale,invalidate]=useState(false)
  const origin=useRef<Origin|undefined>(undefined)
  const inspect:Inspect=(button,impact,whole)=>review({button,impact,whole,scroll:button.closest('dialog')?.scrollTop??0})
  const openSource=(target:SourceProps['pom'],button:HTMLButtonElement)=>{
    origin.current={button,scroll:button.closest('dialog')?.scrollTop??0}
    invalidate(false)
    showSource(target)
  }
  const compare:CompareAction=(target,button)=>{
    origin.current={button,scroll:button.closest('dialog')?.scrollTop??0}
    invalidate(false)
    select(target)
  }
  const back=()=>{
    if(usage&&!pom){
      origin.current=usage
      review(undefined)
      return
    }
    select(undefined)
    showSource(undefined)
    if(stale){
      setData(undefined)
      setError('')
      retry(n=>n+1)
      props.workspace.refresh()
    }
  }
  useLayoutEffect(()=>{
    if(comparison||pom||!origin.current)return
    const {button,scroll}=origin.current
    origin.current=undefined
    if(button.isConnected){
      const dialog=button.closest('dialog')
      if(dialog)dialog.scrollTop=scroll
      button.focus({preventScroll:true})
      button.scrollIntoView({block:'nearest'})
    }else document.querySelector<HTMLElement>('dialog[open] header button')?.focus()
  },[comparison,pom,usage])
  useEffect(()=>{
    const request=new AbortController()
    const params=new URLSearchParams({repo:item.repo,path:item.path})
    api.get<ArtifactDetail>('/artifacts/detail?'+params,request.signal)
      .then(detail=>{
        if(request.signal.aborted) return
        if(props.expectedSha256&&detail.item.sha256!==props.expectedSha256){
          setError((props.backLabel||props.fromModule)?'Die Datei hat sich seit der Auswahl geändert. Gehe zurück und wähle sie erneut aus.':
            'Die Datei stimmt nicht mehr mit der SHA-256 dieses Builds überein. Aktualisiere den Build, um den aktuellen Stand zu sehen.')
          return
        }
        setData(detail)
      })
      .catch(e=>{if(!request.signal.aborted) setError(message(e))})
    return ()=>request.abort()
  },[api,item,revision,props.expectedSha256])
  const exit=(reload:boolean)=>{
    edit(false)
    setReturning(true)
    if(reload){
      setData(undefined)
      setError('')
      retry(n=>n+1)
      props.workspace.refresh()
    }
  }
  if(files&&data)return <ModuleFiles workspace={props.workspace} pom={data.item} finished={props.finished}
    close={()=>{
      returningToFiles.current=true
      showFiles(false)
      setData(undefined)
      setError('')
      retry(n=>n+1)
    }}/>
  return <Dialog wide locked={locked} close={comparison||pom||usage?back:close} title={pom?'POM-Quelltext':usage?.impact?'Auswirkungen prüfen':usage?'Verwendung prüfen':comparison?'Versionen vergleichen':editing?'Eigenschaften bearbeiten':action?titles[action]:item.path.split('/').at(-1)!}>
    {props.backLabel&&!comparison&&!pom&&!usage&&!editing&&!action&&<Button className="secondary module-back" disabled={locked} onClick={close}><ArrowLeft/>{props.backLabel}</Button>}
    {error?<ErrorNote text={error}/>:!data?<p role="status">Details werden geladen …</p>:
      editing?<PropertyEditor workspace={props.workspace} data={data} exit={exit} locked={locked} setLock={setLock}/>:
      <>
        <div hidden={!!comparison||!!pom||!!usage}>
          {action?<ActionForm {...props} data={data} action={action} setLock={setLock} inspect={inspect}
            checking={!!usage} obsolete={obsolete} invalidate={invalidateUsage}/>:
          <Details workspace={props.workspace} data={data} act={act} setLock={setLock} edit={()=>edit(true)} returning={returning} close={close}
            openSource={openSource} inspect={inspect}
            openFiles={props.backLabel?undefined:()=>showFiles(true)} returnToGraph={props.returnToGraph} compare={compare} versions={props.versions&&!returning}/>}
        </div>
        {usage&&<div hidden={!!pom}>
          <Suspense fallback={<p role="status">Verwendung wird geladen …</p>}>
            {usage.impact?<Impact api={api} target={data.item} close={back} openSource={openSource} whole={usage.whole}/>:
              <Usage data={data} api={api} close={back} openSource={openSource} invalidate={invalidateUsage}/>}
          </Suspense>
        </div>}
        {pom&&<SourceView api={api} pom={pom} close={back}/>}
        {comparison&&<Comparison api={api} left={data.item} right={comparison} back={back} invalidate={invalidate}/>}
      </>}
  </Dialog>
}

export function RestoreDialog({workspace:{api,notify},item,close,finished}:Props & {item:TrashEntry}){
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const restore=async()=>{
    if(busy) return
    wait(true)
    try{
      const data=await api.send<{count:number}>('POST','/trash/'+encodeURIComponent(item.id)+'/restore',{})
      notify(countText(data.count)+' wiederhergestellt.')
      finished()
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Wiederherstellen?" wide locked={busy} close={close}>
    <div className="stack">
      <div className="file-location"><FileBox/><div><strong>Ursprünglicher Ort</strong><code>{item.repo}/{item.path}</code></div></div>
      <AffectedFiles data={item}/>
      <p>Bestehende Dateien werden nicht überschrieben.{item.action==='move'?' Die Dateien am Ziel der Verschiebung bleiben erhalten.':''}</p>
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" autoFocus disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" busy={busy} onClick={restore}>Wiederherstellen</Button>
      </footer>
    </div>
  </Dialog>
}
