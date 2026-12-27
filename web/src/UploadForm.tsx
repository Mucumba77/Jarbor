import { useState, useLayoutEffect, useRef, Suspense } from 'react'
import { Workflow } from 'lucide-react'
import { RequestError, type ArtifactDetail, type MavenCoordinates, type Repo, message, validPath } from './api'
import { Button, Dialog, ErrorNote, bytes, policyNames, type Workspace } from './shared'
import { Impact } from './ArtifactActions'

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
export default function UploadForm({workspace:{api,info,refresh,notify},close,initial,folder,finished,local}:ArtifactDialogProps & {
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
  const [replacement,confirm]=useState<ArtifactDetail>()
  const [inspecting,inspect]=useState(false)
  const warning=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if(replacement&&!inspecting){
      const notice=warning.current
      if(notice)(notice.querySelector('button')??notice).focus()
    }
  },[replacement,inspecting])
  const submit=async(replace=false)=>{
    if(!file || task || !allowed) return
    if(guided&&!path) return setError('Prüfe die Maven-Koordinaten. Verwende keine Schrägstriche oder Leerzeichen. Gib die Dateiendung ohne führenden Punkt an.')
    if(!validPath(path)) return setError('Der Zielpfad darf nur Buchstaben A–Z, Ziffern und _ + @ . ~ - / enthalten. Leere und relative Segmente sind unzulässig.')
    if(file.size>1024**3 || (path.split('/').at(-1)==='maven-metadata.xml' && file.size>4*1024**2)) return setError('Die Datei überschreitet das Größenlimit.')
    const job=new AbortController()
    track(job)
    setError('')
    try{
      const snapshot=path.split('/').at(-2)?.endsWith('-SNAPSHOT')&&
        !path.endsWith('/maven-metadata.xml')&&!/\.(md5|sha1|sha256|sha512)$/.test(path)
      if(snapshot&&!replace){
        try{
          const current=await api.get<ArtifactDetail>('/artifacts/detail?'+new URLSearchParams({repo,path}),job.signal)
          if(!job.signal.aborted)confirm(current)
          return
        }catch(e){if(!(e instanceof RequestError&&e.status===404))throw e}
      }
      if(replace&&(!snapshot||!replacement||replacement.item.repo!==repo||replacement.item.path!==path))return
      await api.upload(repo,path,file,job.signal,snapshot?(replace?replacement!.item.sha256:'missing'):undefined)
      notify('Datei hochgeladen.')
      refresh()
      finished(repo,path)
      close()
    }catch(error){
      confirm(undefined)
      setError(job.signal.aborted?'Upload abgebrochen. Bitte überprüfe den Zielpfad.':
        error instanceof RequestError&&error.status===412?'Die Datei am Ziel hat sich geändert. Prüfe den Zielpfad und starte den Upload erneut.':message(error))
    }
    finally{track(null)}
  }
  const coordinate=(key:keyof typeof coords,label:string,example:string)=><label>{label}
    <input required={key!=='classifier'} disabled={!!task} value={coords[key]} placeholder={example} autoCapitalize="none" spellCheck={false}
      onChange={e=>setCoords({...coords,[key]:e.target.value})}/>
  </label>
  return <Dialog wide title={inspecting?'Auswirkungen prüfen':'Datei hochladen'} locked={!!task} close={inspecting?()=>inspect(false):close}>
    {inspecting&&replacement&&<div>
      <Suspense fallback={<p role="status">Prüfung wird geladen …</p>}>
        <Impact target={replacement.item} api={api} close={()=>inspect(false)}/>
      </Suspense>
    </div>}
    <div hidden={inspecting}>
      <form className="stack upload-file" onSubmit={e=>{e.preventDefault();if(!replacement)void submit()}} onChange={()=>{setError('');confirm(undefined)}}>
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
          <Button aria-pressed={!guided} disabled={!!task} onClick={()=>{guide(false);setError('');confirm(undefined)}}>Pfad eingeben</Button>
          <Button aria-pressed={guided} disabled={!!task} onClick={()=>{guide(true);setError('');confirm(undefined)}}>Aus Maven-Koordinaten</Button>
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
        {replacement&&<div className="impact-replace" tabIndex={-1} ref={warning}>
          <p role="status">Diese Snapshot-Datei ist bereits vorhanden. Beim Ersetzen können Builds andere Inhalte erhalten.</p>
          {replacement.maven&&<Button className="secondary impact-entry" disabled={!!task} onClick={()=>inspect(true)}><Workflow/>Auswirkungen prüfen</Button>}
        </div>}
        <ErrorNote text={error}/>
        <footer><Button className="secondary" onClick={()=>task?task.abort():close()}>Abbrechen</Button>
          {replacement?<Button className="primary danger" disabled={!allowed} busy={!!task} onClick={()=>submit(true)}>Snapshot ersetzen</Button>:
            <Button type="submit" className="primary" disabled={!allowed} busy={!!task}>Hochladen</Button>}
        </footer>
      </form>
    </div>
  </Dialog>
}
