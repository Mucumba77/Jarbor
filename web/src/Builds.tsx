import { useState, useEffect, useRef, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, CodeXml, FolderOpen, GitBranch, History, Package, PackageCheck, Workflow, X } from 'lucide-react'
import { type ActionPreview, type Repo, message, RequestError } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, bytes, date, number, policyNames, type Workspace } from './shared'
import './builds.css'
import { ArtifactDialog } from './ArtifactActions'
import { Governance, GateNote, useChecks } from './Governance'

type Build = {
  id:string,name:string,number:string,created:string,actor:string,
  artifacts:number,dependencies:number,bytes:number,promotions:number
}
type File = {module:string,repo:string,path:string,sha256:string,size:number,state:'available'|'changed'|'missing'}
type Promotion = {targetRepo:string,created:string,actor:string,count:number,bytes:number}
type Detail = {build:Build,artifacts:File[],dependencies:File[],promotions:Promotion[],promotable:boolean}
type Listing = {total:number,items:Build[]}
type Filter = {query:string,name:string,offset:number}
const emptyFilter:Filter={query:'',name:'',offset:0}
const limit=50
const availability={available:'Verfügbar',changed:'Geändert',missing:'Fehlt'}
const tabs={artifacts:'Artefakte',dependencies:'Abhängigkeiten',promotions:'Freigaben'}
const count=(n:number)=>number(n)+(n===1?' Artefakt':' Artefakte')
const buildPath=(id:string)=>'/builds/'+encodeURIComponent(id)

function acceptsPaths(repo:Repo,artifacts:File[]){
  const prefixes=(groups:string[])=>groups.map(group=>group.replaceAll('.','/'))
  const includes=prefixes(repo.includes),excludes=prefixes(repo.excludes)
  return artifacts.every(({path})=>{
    const matches=(prefix:string)=>path===prefix||path.startsWith(prefix+'/')
    return (!includes.length||includes.some(matches))&&!excludes.some(matches)
  })
}

function useBuildData<T>({api,info}:Workspace,path:string,delay=0){
  const [data,show]=useState<T>()
  const [error,setError]=useState('')
  const [revision,retry]=useState(0)
  useEffect(()=>{
    const request=new AbortController()
    show(undefined)
    setError('')
    const handle=window.setTimeout(async()=>{
      try{
        const result=await api.get<T>(path,request.signal)
        if(!request.signal.aborted) show(result)
      }catch(e){if(!request.signal.aborted) setError(message(e))}
    },delay)
    return ()=>{window.clearTimeout(handle);request.abort()}
  },[api,info,path,delay,revision])
  return {data,error,refresh:()=>retry(n=>n+1)}
}

function LoadError({error,refresh}:{error:string,refresh:()=>void}){
  return <div className="empty">
    <ErrorNote text={error}/><Button className="secondary" onClick={refresh}>Erneut versuchen</Button>
  </div>
}

function CiHelp({workspace:{info},close}:{workspace:Workspace,close:()=>void}){
  const [windows,toggle]=useState(false)
  const repo=info.repositories.find(r=>r.enabled&&r.type==='local'&&r.policy!=='snapshot'&&info.writable.includes(r.key))?.key||'staging-local'
  const endpoint=window.location.origin+'/api/v1/builds'
  const samplePath='com/firma/demo/1.0/demo-1.0.jar'
  const script=windows?[
    "$ErrorActionPreference = 'Stop'",
    "$sha = (Get-FileHash 'target/demo-1.0.jar' -Algorithm SHA256).Hash.ToLowerInvariant()",
    "$build = @{",
    "  name = 'demo'",
    "  number = '42'",
    "  artifacts = @(@{",
    "    module = 'com.firma:demo:1.0'",
    "    repo = '"+repo+"'",
    "    path = '"+samplePath+"'",
    "    sha256 = $sha",
    "  })",
    "  dependencies = @()",
    "}",
    "$headers = @{ Authorization = \"Bearer $env:DEPOT_TOKEN\" }",
    "Invoke-RestMethod -Uri '"+endpoint+"' -Method Post -Headers $headers -ContentType 'application/json' -Body ($build | ConvertTo-Json -Depth 4)"
  ].join('\n'):[
    'set -eu',
    'sha=$(sha256sum target/demo-1.0.jar)',
    'sha=${sha%% *}',
    'body=$(cat <<JSON',
    '{',
    '  "name": "demo",',
    '  "number": "42",',
    '  "artifacts": [{',
    '    "module": "com.firma:demo:1.0",',
    '    "repo": "'+repo+'",',
    '    "path": "'+samplePath+'",',
    '    "sha256": "$sha"',
    '  }],',
    '  "dependencies": []',
    '}',
    'JSON',
    ')',
    'printf \'Authorization: Bearer %s\\n\' "$DEPOT_TOKEN" | curl --fail-with-body --silent --show-error --header @- --header "Content-Type: application/json" --data-binary "$body" "'+endpoint+'"'
  ].join('\n')
  return <Dialog wide title="Build aus der CI melden" close={close}>
    <div className="stack ci-help">
      <ol>
        <li>Hinterlege ein Zugriffstoken als geschützte CI-Variable <code>DEPOT_TOKEN</code>. Die Pipeline benötigt Schreibrechte für die Ausgaben und Leserechte für die Abhängigkeiten.</li>
        <li>Veröffentliche die Ausgaben zuerst in einem direkt beschreibbaren lokalen Repository. Geschützte Ziele stehen erst unter „Build freigeben“ zur Verfügung. Gib für Abhängigkeiten immer die physische Quelle an.</li>
        <li>Passe Name, Nummer, Modul, Repository und Pfade im Beispiel an. Name und Nummer bilden zusammen einen unveränderlichen Build.</li>
        <li>Übermittle alle Ausgaben unter <code>artifacts</code>. Gib Abhängigkeiten im selben Format unter <code>dependencies</code> an. Verwende jeweils die SHA-256 der Datei.</li>
      </ol>
      <div>
        <div className="segments" role="group" aria-label="Betriebssystem">
          <Button aria-pressed={!windows} onClick={()=>toggle(false)}>Linux · Bash</Button>
          <Button aria-pressed={windows} onClick={()=>toggle(true)}>Windows · PowerShell</Button>
        </div>
        <pre tabIndex={0}><code>{script}</code></pre>
      </div>
      <footer>
        <CopyButton text={script} label="Beispiel kopieren"/>
        <Button className="primary" onClick={close}>Fertig</Button>
      </footer>
    </div>
  </Dialog>
}

function BuildHistory({workspace,filter,change}:{workspace:Workspace,filter:Filter,change:(f:Filter)=>void}){
  const {name,query,offset}=filter
  const params=new URLSearchParams({q:query.trim(),offset:String(offset),limit:String(limit)})
  if(name) params.set('name',name)
  const {data,error,refresh}=useBuildData<Listing>(workspace,'/builds?'+params,query?180:0)
  const [help,guide]=useState(false)
  const results=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    if(!document.querySelector('dialog[open]'))document.querySelector<HTMLElement>('.page h1')?.focus({preventScroll:true})
  },[])
  useEffect(()=>{
    if(data&&offset>=data.total&&offset>0) change({...filter,offset:Math.max(0,offset-limit)})
  },[data,offset,filter,change])
  function move(value:number){
    change({...filter,offset:value})
    results.current?.focus({preventScroll:true})
    window.scrollTo(0,0)
  }
  return <>
    <Heading title="Builds" subtitle="Hier findest du die Berichte deiner CI-Pipeline mit den erzeugten Dateien, Abhängigkeiten und Freigaben.">
      <Button className="secondary" onClick={()=>guide(true)}><CodeXml/>CI einrichten</Button>
    </Heading>
    <section className="panel build-history">
      <div className="tools">
        <SearchBox label="Builds durchsuchen" placeholder="Build, Pfad oder SHA-256" maxLength={512} value={query} change={query=>change({...filter,query,offset:0})}/>
        {name&&<Button className="name-filter" onClick={()=>change({...filter,name:'',offset:0})} aria-label="Namensfilter entfernen"><span>{name}</span><X/></Button>}
        <span className="hint build-results" role="status" ref={results} tabIndex={-1}>
          {data?<>{data.total>limit&&`${number(offset+1)}–${number(offset+data.items.length)} von `}{number(data.total)} {data.total===1?'Build':'Builds'}</>:error?'Fehler beim Laden':'Lädt …'}
        </span>
      </div>
      {error?<LoadError error={error} refresh={refresh}/>:!data?<Empty icon={Workflow} title="Builds werden geladen …"/>:
        !data.total?<Empty icon={Workflow} title={query||name?'Keine Treffer':'Keine sichtbaren Builds'}>
          {query||name?<Button className="secondary" onClick={()=>change(emptyFilter)}>Filter zurücksetzen</Button>:
            <>
              <p>Deine Pipeline veröffentlicht zuerst die Dateien in Jarbor und meldet anschließend den Build. Für die Anzeige brauchst du Leserechte auf alle beteiligten Dateien.</p>
              <Button className="secondary" onClick={()=>guide(true)}>Beispiel für die Pipeline ansehen</Button>
            </>}
        </Empty>:
        <>
          <table className="build-list">
            <thead><tr><th>Build</th><th>Erfasst</th><th>Ausgaben</th><th>Abhängigkeiten</th><th>Freigaben</th></tr></thead>
            <tbody>{data.items.map(b=><tr key={b.id}>
              <td>
                <a className="build-name" href={'#builds?id='+encodeURIComponent(b.id)}>
                  <Workflow/><span><strong>{b.name}</strong><span>#{b.number}</span></span><ChevronRight/>
                </a>
              </td>
              <td data-label="Erfasst"><div>{date(b.created)}<span className="hint">{b.actor}</span></div></td>
              <td data-label="Ausgaben"><div>{count(b.artifacts)}<span className="hint">{bytes(b.bytes)}</span></div></td>
              <td data-label="Abhängigkeiten">{number(b.dependencies)}</td>
              <td data-label="Freigaben">{b.promotions?<span className="tag"><CheckCircle2/>{number(b.promotions)}</span>:'–'}</td>
            </tr>)}</tbody>
          </table>
          <div className="pagination">
            <span>{number(offset+1)}–{number(offset+data.items.length)} von {number(data.total)}</span>
            <IconButton label="Vorherige Seite" onClick={()=>move(offset-limit)} disabled={offset===0}><ChevronLeft/></IconButton>
            <IconButton label="Nächste Seite" onClick={()=>move(offset+limit)} disabled={offset+limit>=data.total}><ChevronRight/></IconButton>
          </div>
        </>}
    </section>
    {help&&<CiHelp workspace={workspace} close={()=>guide(false)}/>}
  </>
}

function Files({items,dependency,inspect}:{items:File[],dependency:boolean,inspect:(file:File)=>void}){
  const [module,filter]=useState('')
  const [issuesOnly,restrict]=useState(false)
  const modules=Array.from(new Set(items.map(item=>item.module).filter(Boolean)))
  const selection=module?items.filter(item=>item.module===module):items
  const issues=selection.filter(item=>item.state!=='available')
  const visible=issuesOnly&&issues.length?issues:selection
  if(!items.length) return <Empty icon={GitBranch} title={dependency?'Keine Abhängigkeiten gemeldet':'Keine Ausgaben gemeldet'}/>
  return <>
    <div className="tools build-file-tools">
      <p className="hint">{dependency?'Diese Dateien hat der Build verwendet.':'Diese Dateien hat der Build erzeugt.'} Größe und SHA-256 stammen aus dem Bericht. Der Status zeigt, ob die Datei heute noch übereinstimmt.</p>
      {modules.length>1&&<select aria-label="Modul" value={module} onChange={e=>{filter(e.target.value);restrict(false)}}>
        <option value="">Alle Module</option>{modules.map(m=><option key={m}>{m}</option>)}
      </select>}
    </div>
    {issues.length>0&&<div className="build-file-issues">
      <span><CircleAlert/>{number(issues.length)} von {number(selection.length)} {selection.length===1?'Datei':'Dateien'} {issues.length===1?'fehlt oder wurde geändert.':'fehlen oder wurden geändert.'}</span>
      <Button className="secondary" aria-pressed={issuesOnly} onClick={()=>restrict(!issuesOnly)}>{issuesOnly?'Alle anzeigen':'Nur Abweichungen'}</Button>
    </div>}
    <table className="build-files">
      <thead><tr><th>Modul und Pfad</th><th>Repository</th><th>Größe</th><th>SHA-256 beim Build</th><th>Status heute</th></tr></thead>
      <tbody>{visible.map((item,i)=>{
        const path=item.path.split('/').slice(0,-1).join('/')
        const params=new URLSearchParams({repo:item.repo,path})
        return <tr key={i}>
          <td>{item.module&&<strong>{item.module}</strong>}<code>{item.path}</code></td>
          <td data-label="Repository"><div>{item.repo}{item.state==='available'&&<>
            <Button className="build-folder" onClick={()=>inspect(item)}><Package/>Dateidetails</Button>
            <a className="build-folder" href={'#artifacts?'+params}><FolderOpen/>Zum Ordner</a></>}</div></td>
          <td data-label="Größe">{bytes(item.size)}</td>
          <td data-label="SHA-256 beim Build"><div className="build-hash"><code>{item.sha256}</code><CopyButton compact text={item.sha256} label="SHA-256 kopieren"/></div></td>
          <td data-label="Status heute">{item.state==='available'?<span className="tag"><CheckCircle2/>{availability.available}</span>:
            <span className="tag warning"><CircleAlert/>{availability[item.state]}</span>}</td>
        </tr>
      })}</tbody>
    </table>
  </>
}

function PromotionLog({entries}:{entries:Promotion[]}){
  return entries.length?<table className="build-promotions">
    <thead><tr><th>Ziel-Repository</th><th>Zeitpunkt</th><th>Freigegeben von</th><th>Ausgaben</th></tr></thead>
    <tbody>{entries.map((item,i)=><tr key={i}>
      <td><strong>{item.targetRepo}</strong></td>
      <td data-label="Zeitpunkt">{date(item.created)}</td>
      <td data-label="Freigegeben von">{item.actor}</td>
      <td data-label="Ausgaben">{count(item.count)} · {bytes(item.bytes)}</td>
    </tr>)}</tbody>
  </table>:<Empty icon={History} title="Keine sichtbaren Freigaben">
    <p>Hier erscheinen die Ziele, in die Jarbor die Ausgaben dieses Builds kopiert hat. Sichtbar sind nur Ziele mit Leserechten.</p>
  </Empty>
}

function PromotionDialog({detail,targets,workspace:{api},checks,close,done,denied}:{
  detail:Detail,targets:Repo[],workspace:Workspace,checks:ReturnType<typeof useChecks>,close:()=>void,done:(result:Promotion)=>void,denied:()=>void
}){
  const [targetRepo,choose]=useState('')
  const [preview,show]=useState<ActionPreview>()
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const cancel=useRef<HTMLButtonElement>(null)
  const destination=useRef<HTMLSelectElement>(null)
  const form=useRef<HTMLFormElement>(null)
  const {build,artifacts}=detail
  const sources=Array.from(new Set(artifacts.map(file=>file.repo)))
  const blocked=!checks.loading&&checks.data?.targets.includes(targetRepo)&&checks.data.status!=='passed'
  const allowed=targets.some(repo=>repo.key===targetRepo)&&!!checks.data&&!checks.loading&&!blocked
  useEffect(()=>{
    const active=preview?cancel.current:destination.current
    const dialog=form.current?.closest('dialog')
    if(!active||!dialog)return
    active.focus({preventScroll:true})
    dialog.scrollTo(0,0)
    const footer=active.closest('footer')?.getBoundingClientRect()
    const area=footer&&footer.height<=dialog.clientHeight?footer:active.getBoundingClientRect()
    const margin=Math.max(0,Math.min(10,(dialog.clientHeight-area.height)/2))
    dialog.scrollTop=Math.max(0,area.bottom-dialog.getBoundingClientRect().bottom+margin)
  },[preview,error])
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||!allowed) return
    wait(true)
    setError('')
    try{
      const path=buildPath(build.id)
      if(!preview) show(await api.send<ActionPreview>('POST',path+'/preview',{targetRepo}))
      else done(await api.send<Promotion>('POST',path+'/promote',{targetRepo,revision:preview.revision}))
    }catch(e){
      show(undefined)
      if(e instanceof RequestError&&(e.status===403||e.status===404)){denied();return}
      if(e instanceof RequestError&&e.status===409)checks.reload()
      setError(message(e))
    }finally{wait(false)}
  }
  return <Dialog wide title="Build freigeben" close={close} locked={busy}>
    <form className="stack build-release" ref={form} onSubmit={submit}>
      <div>
        <strong>{build.name} · #{build.number}</strong>
        <p className="hint">Quelle · {sources.join(', ')}</p>
      </div>
      {!preview?<div>
        <label htmlFor="promotion-target">Ziel-Repository</label>
        <select ref={destination} id="promotion-target" required disabled={busy} value={targetRepo} onChange={e=>{choose(e.target.value);setError('')}}>
          <option value="" disabled>Ziel wählen</option>
          {targets.map(r=><option key={r.key} value={r.key}>{r.key} · {checks.data?.targets.includes(r.key)?'Geschützt':policyNames[r.policy]}</option>)}
        </select>
      </div>:<div className="build-destination"><ArrowRight/><div><span className="hint">Ziel-Repository</span><strong>{targetRepo}</strong></div></div>}
      <GateNote checks={checks} target={targetRepo}/>
      {preview?<p>Die Pfade bleiben gleich. Bereits belegte Versionen und Dateien sind geschützt.</p>:
        <p>Jarbor kopiert alle Ausgaben dieses Builds mit unveränderten Pfaden. Die Quelldateien bleiben erhalten. Abhängigkeiten werden nicht kopiert und vorhandene Dateien nicht überschrieben.</p>}
      {preview&&<>
        {preview.warnings.map((w,i)=><p key={i} className="access-warning">{w}</p>)}
        <section className="affected">
          <h3>Vorschau · {count(preview.count)} · {bytes(preview.bytes)}</h3>
          <ul aria-label="Betroffene Artefakte" className="mono" tabIndex={0}>
            {preview.paths.map(path=><li key={path}>{path}</li>)}
          </ul>
        </section>
      </>}
      <ErrorNote text={error}/>
      <footer>
        <button ref={cancel} type="button" className="secondary" disabled={busy} onClick={close}>Abbrechen</button>
        {preview&&<Button className="secondary" disabled={busy} onClick={()=>show(undefined)}>Zurück</Button>}
        {blocked?<Button className="primary" onClick={()=>{close();checks.review()}}>Prüfung öffnen</Button>:
        <Button type="submit" className="primary" key={preview?'confirm':'preview'} disabled={!allowed} busy={busy}>
          {preview?'Freigabe bestätigen':'Vorschau'}
        </Button>}
      </footer>
    </form>
  </Dialog>
}

function BuildDetail({workspace,id,history,inspect}:{workspace:Workspace,id:string,history:(name:string)=>void,inspect:(file:File)=>void}){
  const {data,error,refresh}=useBuildData<Detail>(workspace,buildPath(id))
  const checks=useChecks(workspace,buildPath(id),!!data)
  const [section,select]=useState<keyof typeof tabs>('artifacts')
  const [promoting,release]=useState(false)
  const [notice,setNotice]=useState('')
  const {info,notify}=workspace
  const entered=useRef(false)
  useEffect(()=>{
    if(entered.current||(!data&&!error))return
    entered.current=true
    if(document.activeElement===document.body&&!document.querySelector('dialog[open]')){
      document.querySelector<HTMLElement>(data?'.build-detail h1':'.back-to-builds')?.focus({preventScroll:true})
    }
  },[data,error])
  const back=<a href="#builds" className="back-to-builds"><ArrowLeft/>Alle Builds</a>
  if(!data) return <>{back}<section className="panel">{error?<LoadError error={error} refresh={()=>{entered.current=false;refresh()}}/>:
    <Empty icon={Workflow} title="Build wird geladen …"/>}</section></>
  const {build,artifacts,dependencies,promotions,promotable}=data
  const sources=new Set(artifacts.map(file=>file.repo))
  const targets=info.repositories.filter(r=>r.type==='local'&&r.enabled&&r.policy!=='snapshot'&&!sources.has(r.key)
    &&(info.writable.includes(r.key)||info.releaseWritable?.includes(r.key))&&acceptsPaths(r,artifacts))
  const allowed=promotable&&targets.length>0
  const unavailable=artifacts.some(file=>file.state!=='available')
  const selected=section==='dependencies'?dependencies:artifacts
  const done=(result:Promotion)=>{
    release(false)
    setNotice('')
    select('promotions')
    notify(count(result.count)+' nach „'+result.targetRepo+'“ kopiert.')
    refresh()
    workspace.refresh()
  }
  function denied(){
    release(false)
    setNotice('Die Freigabe ist nicht mehr verfügbar. Bitte prüfe die aktuellen Rechte und Dateien.')
    refresh()
    workspace.refresh()
  }
  return <div className="build-detail">
    {back}
    <Heading title={build.name} subtitle={'#'+build.number+' · '+date(build.created)+' · '+build.actor}>
      {allowed&&<Button className="primary" onClick={()=>{checks.reload();release(true);setNotice('')}}><PackageCheck/>Build freigeben</Button>}
    </Heading>
    <ErrorNote text={notice}/>
    <div className="panel build-meta">
      <div><span className="hint">Ausgaben</span><strong>{count(build.artifacts)} · {bytes(build.bytes)}</strong></div>
      <div><span className="hint">Sichtbare Freigaben</span><strong>{number(build.promotions)}</strong></div>
      <Button className="secondary" onClick={()=>history(build.name)}><History/>Verlauf dieses Namens</Button>
    </div>
    {!allowed&&<p className={unavailable?'access-warning':'hint'}>{unavailable?
      'Mindestens eine Ausgabe fehlt oder hat sich geändert. Eine Freigabe ist nicht möglich.':
      !promotable?'Für Freigaben sind verfügbare lokale Release-Artefakte erforderlich.':
      'Für diese Ausgaben ist kein anderes lokales Release-Repository mit Schreibzugriff verfügbar.'}</p>}
    <Governance checks={checks} workspace={workspace}/>
    <section className="panel build-panel">
      <div className="build-tabs" role="group" aria-label="Build-Details">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key=><Button key={key} aria-pressed={section===key}
          aria-label={tabs[key]} onClick={()=>select(key)}>{tabs[key]}<span>{number(data[key].length)}</span></Button>)}
      </div>
      {section==='promotions'?<PromotionLog entries={promotions}/>:<Files key={section} dependency={section==='dependencies'} items={selected} inspect={inspect}/>}
    </section>
    {promoting&&allowed&&<PromotionDialog detail={data} workspace={workspace} checks={checks} targets={targets} close={()=>release(false)} done={done} denied={denied}/>}
  </div>
}

function selectedId(){
  const id=new URLSearchParams(location.hash.split('?')[1]).get('id')
  return id&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)?id:''
}

export function Builds(workspace:Workspace){
  const [id,select]=useState(selectedId)
  const [file,inspect]=useState<File>()
  const [filter,change]=useState<Filter>(emptyFilter)
  useEffect(()=>{
    const update=()=>{inspect(undefined);select(selectedId())}
    window.addEventListener('hashchange',update)
    return ()=>window.removeEventListener('hashchange',update)
  },[])
  return id?<><BuildDetail key={id} workspace={workspace} id={id} inspect={inspect} history={name=>{
    change({...emptyFilter,name})
    location.hash='builds'
  }}/>
    {file&&<ArtifactDialog item={file} workspace={workspace} expectedSha256={file.sha256} close={()=>inspect(undefined)}
      finished={()=>{inspect(undefined);workspace.refresh()}}/>}
  </>:<BuildHistory workspace={workspace} filter={filter} change={change}/>
}
