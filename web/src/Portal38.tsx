import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ChevronLeft, ChevronRight, Download, FileCode2, FolderOpen, Package, X } from 'lucide-react'
import { message, repoUrl, validPath, type Artifact, type ArtifactPage, type ArtifactDetail, type Overview, type Repo, type Session } from './api'
import { Button, CopyButton, Empty, ErrorNote, Heading, IconButton, RepoMark, SearchBox, number, policyNames, repoTypes, type Workspace } from './shared'
import { canPublish, portalConfig, portalJar } from './portalConfig'
import { TerminalCommands } from './TerminalCommands'
import './portal38.css'

type Selection=Pick<Artifact,'repo'|'path'|'sha256'>
type Tool='maven'|'gradle'|'cli'
type Config=ReturnType<typeof portalConfig>
type Check={selection:Selection,info:Overview,detail?:ArtifactDetail,error?:string}
const limit=5

function start(repos:Repo[]){
  const params=new URLSearchParams(location.hash.split('?')[1])
  const repo=params.get('repo')??''
  const path=params.get('path')??''
  const sha256=params.get('sha256')??''
  const key=params.has('repo')?repo:repos.find(r=>r.key==='maven-public'&&r.type==='virtual')?.key
    ??repos.find(r=>r.type==='virtual')?.key??repos[0]?.key
  const attached=params.has('path')||params.has('sha256')
  const invalid=['repo','path','sha256'].some(k=>params.getAll(k).length>1)
    ||attached&&(!repos.some(r=>r.key===repo&&r.type!=='virtual')||!validPath(path)||!/^[a-f0-9]{64}$/.test(sha256))
  return {key,invalid,selection:attached&&!invalid?{repo,path,sha256}:undefined}
}

// The link and the result list are references only. Re-read the physical item before
// using its coordinates, including when a repository or a permission changes.
function useSelection(api:Session,info:Overview,repo:Repo|undefined,selection?:Selection){
  const [check,set]=useState<Check>()
  useEffect(()=>{
    if(!selection||!repo)return
    const request=new AbortController()
    const {path,repo:physical,sha256}=selection
    api.get<ArtifactDetail>('/artifacts/detail?'+new URLSearchParams({repo:physical,path}),request.signal)
      .then(detail=>{
        if(request.signal.aborted)return
        const error=detail.item.repo!==physical||detail.item.path!==path
          ?'Die Datei hat sich geändert. Wähle sie erneut aus.':portalJar(detail,repo,sha256)
        set({selection,info,error,detail:error?undefined:detail})
      })
      .catch(e=>{if(!request.signal.aborted)set({selection,info,error:message(e)})})
    return ()=>request.abort()
  },[api,info,repo,selection])
  return check?.selection===selection&&check?.info===info?check:undefined
}

function JarSearch({api,info,repo,choose}:{api:Session,info:Overview,repo:Repo,choose:(selection:Selection)=>void}){
  const [query,search]=useState('')
  const [offset,move]=useState(0)
  const [attempt,retry]=useState(0)
  const [result,set]=useState<{info?:Overview,page?:ArtifactPage,error?:string}>({})
  const lead=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const request=new AbortController()
    const timer=window.setTimeout(()=>{
      const params=new URLSearchParams({repo:repo.key,extension:'jar',match:'exact',q:query.trim(),limit:String(limit),offset:String(offset)})
      api.get<ArtifactPage>('/artifacts?'+params,request.signal).then(page=>{
        if(request.signal.aborted)return
        if(offset>0&&offset>=page.total)move(Math.max(0,Math.ceil(page.total/limit)-1)*limit)
        else set({info,page})
      }).catch(e=>{if(!request.signal.aborted)set({info,error:message(e)})})
    },query?180:0)
    return ()=>{request.abort();window.clearTimeout(timer)}
  },[api,info,repo,query,offset,attempt])
  const go=(next:number)=>{
    lead.current?.focus({preventScroll:true})
    lead.current?.scrollIntoView({block:'nearest'})
    set({})
    move(next)
  }
  const {page,error}=result.info===info?result:{}
  return <>
    <SearchBox label="JAR suchen" maxLength={511}
      value={query} change={s=>{set({});move(0);search(s)}}/>
    <span ref={lead} role="status" tabIndex={-1} className="hint">{error?'':!page?'JARs werden gesucht …':
      !page.total?query?'Keine passende JAR gefunden.':'Keine JAR im sichtbaren Bestand.':
      number(offset+1)+'–'+number(offset+page.items.length)+' von '+number(page.total)}</span>
    {error&&<><ErrorNote text={error}/><Button className="secondary" onClick={()=>{set({});retry(n=>n+1)}}>Erneut versuchen</Button></>}
    {page&&page.total>0&&<div className="portal38-results">
      {page.items.map(({path,repo,sha256})=>{
        const parts=path.split('/')
        return <Button key={repo+'/'+path} className="portal38-result" onClick={()=>choose({path,repo,sha256})}>
          <strong>{parts.at(-1)}</strong>
          <small>{parts.slice(0,-3).join('.')} · {repo}</small>
        </Button>
      })}
    </div>}
    {page&&page.total>limit&&<div className="portal38-pages">
      <IconButton label="Vorherige Seite" disabled={!offset} onClick={()=>go(offset-limit)}><ChevronLeft/></IconButton>
      <span>{number(offset/limit+1)} / {number(Math.ceil(page.total/limit))}</span>
      <IconButton label="Nächste Seite" disabled={offset+limit>=page.total} onClick={()=>go(offset+limit)}><ChevronRight/></IconButton>
    </div>}
  </>
}

function download(file:Config['files'][number]){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([file.text],{type:'text/plain;charset=utf-8'}))
  a.download=file.name
  a.click()
  window.setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

function Code({text}:{text:string}){
  const lines=text.split('\n')
  const first=lines.findIndex(line=>/^\s*(<dependency>|implementation\()/.test(line))
  const last=Math.max(first,lines.findIndex(line=>line.trim()==='</dependency>'))
  return <code>{lines.map((line,i)=><Fragment key={i}>{i>0&&'\n'}<span className={
    i>=first&&i<=last?'portal38-line portal38-dependency':'portal38-line'}>{
    line.split(/(<\/?[\w.:-]+>?|"(?:[^"\\]|\\.)*"|\$\{[^}]+\})/g).map((part,k)=>k%2
      ?<span key={k} className={part.startsWith('<')?'portal38-tag':'portal38-value'}>{part}</span>:part)
  }</span></Fragment>)}</code>
}

function Preview({config,publish,dependency}:{config:Config,publish:boolean,dependency:boolean}){
  const {files,command,notes,error}=config
  const [current,show]=useState(dependency?'pom.xml':'')
  const file=files.find(f=>f.name===current)??files[0]
  const preview=useRef<HTMLPreElement>(null)
  useLayoutEffect(()=>{
    const box=preview.current
    const entry=box?.querySelector('.portal38-dependency')
    if(box&&entry)box.scrollTop+=entry.getBoundingClientRect().top-box.getBoundingClientRect().top-42
  },[file?.text])
  if(error)return <ErrorNote text={error}/>
  return <>
    <p className="hint">Nutze für die Vorlagen ein eigenes Verzeichnis. Überschreibe keine vorhandene Konfiguration.</p>
    {files.length>1&&<div className="portal38-tabs" role="group" aria-label="Vorlagendatei">
      {files.map(f=><Button key={f.name} aria-pressed={file===f} onClick={()=>show(f.name)}>{f.name}</Button>)}
    </div>}
    <div className="portal38-file" key={file.name}>
      <div className="portal38-bar">
        <strong><FileCode2/>{file.name}</strong>
        <CopyButton text={file.text} label={file.name+' kopieren'}/>
        <IconButton label={file.name+' herunterladen'} onClick={()=>download(file)}><Download/></IconButton>
      </div>
      <pre ref={preview} tabIndex={0} role="region" aria-label={'Vorschau '+file.name}><Code text={file.text}/></pre>
      <p className="hint">{file.hint}</p>
    </div>
    {!!notes.length&&<ul className="portal38-notes">{notes.map(note=><li key={note}>{note}</li>)}</ul>}
    {command&&<div className="portal38-command">
      <strong>{publish?'Veröffentlichen':dependency?'Abhängigkeit abrufen':'Projekt prüfen'}</strong>
      {publish&&<p>Ersetze die Beispielkoordinaten vor dem Veröffentlichen durch eigene.</p>}
      <div><code>{command}</code><CopyButton key={command} text={command} label="Befehl kopieren" compact/></div>
    </div>}
  </>
}

export function Portal38({api,info}:Workspace){
  const repos=info.repositories.filter(r=>r.enabled)
  const [initial]=useState(()=>start(repos))
  const [key,chooseRepo]=useState(initial.invalid?'':initial.key)
  const [tool,chooseTool]=useState<Tool>('maven')
  const [linux,setLinux]=useState(false)
  const cli=tool==='cli'
  const title=cli?'Terminalbefehle':'Projektvorlagen'
  const [publish,setPublish]=useState(false)
  const [ci,setCi]=useState(!!info.federated)
  const [selection,choose]=useState(initial.selection)
  const repo=repos.find(r=>r.key===key)
  const writable=!!repo&&canPublish(repo,info)
  const uploading=publish&&writable
  const checked=useSelection(api,info,repo,selection)
  const detail=checked?.detail
  const access=ci||info.federated?'ci':'account'
  const picker=useRef<HTMLElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const select=(item?:Selection)=>{
    choose(item)
    requestAnimationFrame(()=>{
      if(!picker.current||document.querySelector('dialog[open]'))return
      const next=picker.current.querySelector<HTMLElement>(item?'.portal38-chosen':'input')
      next?.focus({preventScroll:true})
      next?.scrollIntoView({block:'nearest'})
    })
  }
  const reset=()=>{
    choose(undefined)
    if(location.hash.startsWith('#portal?'))history.replaceState(history.state,'','#portal')
  }
  return <div className="portal38">
    <Heading title="Entwicklerportal" subtitle="Richte Maven oder Gradle ein oder nutze Jarbor im Terminal."/>
    {!repos.length?<Empty icon={Package} title="Kein aktives Repository verfügbar">
      {info.role==='admin'?<a href="#repositories">Repositories verwalten</a>:<p>Bitte die Administration um Zugriff auf ein Repository.</p>}
    </Empty>:<div className="portal38-workspace">
      <section className="portal38-selection" aria-label="Projekt einrichten">
        <h2>Projekt einrichten</h2>
        <div className="segments" role="group" aria-label="Werkzeug">
          <Button aria-pressed={tool==='maven'} onClick={()=>chooseTool('maven')}>Maven</Button>
          <Button aria-pressed={tool==='gradle'} onClick={()=>chooseTool('gradle')}>Gradle Kotlin</Button>
          <Button aria-pressed={cli} onClick={()=>chooseTool('cli')}>Jarbor CLI</Button>
        </div>
        <div className="portal38-fields">
          <label>Repository<select value={repo?.key??''} onChange={e=>{
            chooseRepo(e.target.value)
            setPublish(false)
            reset()
          }}>
            {!repo&&<option value="" disabled>Repository wählen</option>}
            {repos.map(r=><option key={r.key} value={r.key}>{r.key} · {repoTypes[r.type]}</option>)}
          </select></label>
          {repo&&<div className="portal38-source">
            <RepoMark type={repo.type}/><code>{repoUrl(repo.key)}</code>
            <CopyButton key={repo.key} text={repoUrl(repo.key)} label="URL kopieren" compact/>
          </div>}
          {writable&&<label>Aufgabe<select value={uploading?'publish':'read'} onChange={e=>{
            setPublish(e.target.value==='publish')
            reset()
          }}>
            <option value="read">Pakete abrufen</option>
            <option value="publish">{cli?'Datei hochladen':'Veröffentlichen'} · {policyNames[repo.policy]}</option>
          </select></label>}
          <label>Zugang<select value={access} onChange={e=>setCi(e.target.value==='ci')}>
            {!info.federated&&<option value="account">Konto und Passwort</option>}
            <option value="ci">CI mit Token</option>
          </select></label>
          {info.federated&&<p className="hint">Für dein Firmenkonto benötigst du {cli?'im Terminal':'im Build'} einen technischen Zugang.</p>}
          {repo&&info.releaseProtected?.includes(repo.key)&&<p className="hint">
            Freigabe erforderlich. Veröffentlichungen erfolgen über <a href="#builds">Builds</a>.
          </p>}
          {repo&&(!selection||detail)&&<Button className="portal38-jump secondary" onClick={()=>{
            heading.current?.focus({preventScroll:true})
            heading.current?.scrollIntoView({block:'start'})
          }}>{cli?'Zu den Befehlen':'Zu den Vorlagen'} <ArrowDown/></Button>}
        </div>
        {repo&&!uploading&&<section className="portal38-picker" ref={picker} aria-label="Abhängigkeit auswählen">
          <h3>{cli?'JAR auswählen':'Abhängigkeit'} <span className="hint">· optional</span></h3>
          {selection?<div className="portal38-chosen" tabIndex={-1} data-state={detail?'selected':checked?'error':'pending'}>
            <strong role="status">{detail?detail.item.path.split('/').at(-1):checked?'JAR nicht verfügbar':'JAR wird geprüft …'}</strong>
            <small>{detail?detail.maven?.groupId+' · '+detail.item.repo:''}</small>
            <IconButton label={cli?'JAR entfernen':'Abhängigkeit entfernen'} onClick={()=>{reset();select()}}><X/></IconButton>
          </div>:<JarSearch key={repo.key} api={api} info={info} repo={repo} choose={select}/>}
          {detail&&<a href={'#artifacts?'+new URLSearchParams({repo:detail.item.repo,path:detail.item.path.split('/').slice(0,-1).join('/')})}>
            <FolderOpen size={16}/> Ordner öffnen
          </a>}
          {checked?.error&&<><ErrorNote text={checked.error}/>
            <Button className="secondary" onClick={()=>choose({...checked.selection})}>Erneut versuchen</Button></>}
        </section>}
      </section>
      <section className="portal38-preview" aria-label={title}>
        <h2 ref={heading} tabIndex={-1}>{title}</h2>
        {!repo?<ErrorNote text="Diese Auswahl ist ungültig oder nicht verfügbar. Wähle ein Repository."/>:
          selection&&!detail?<p className="hint">{checked?'Entferne die nicht verfügbare JAR oder prüfe sie erneut.':'Die Auswahl wird geprüft.'}</p>:
          cli?<TerminalCommands repo={repo} info={info} access={access} detail={detail} upload={uploading}
            linux={linux} setLinux={setLinux}/>:
          <Preview key={[repo.key,tool,uploading,access,detail?.item.sha256].join(':')}
            config={portalConfig(repo,info,tool,uploading?'publish':'read',access,detail?.maven??undefined)}
            publish={uploading} dependency={!!detail}/>}
      </section>
    </div>}
  </div>
}
