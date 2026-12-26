import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, CodeXml, Download, GitCompareArrows, GitMerge, Link2, X } from 'lucide-react'
import { artifactUrl, message, type ArtifactDetail, type ArtifactLocation, type MavenCoordinates, type Session } from './api'
import { Button, CopyButton, ErrorNote, IconButton, SearchBox, date, number, repoTypes } from './shared'
import './maven.css'
import './compare.css'

export type MavenQuery=MavenCoordinates & {match:'contains'|'exact'}
const blank:MavenQuery={groupId:'',artifactId:'',version:'',classifier:'',extension:'',match:'contains'}
const labels={groupId:'groupId',artifactId:'artifactId',version:'Version',classifier:'Classifier',extension:'Dateiendung'}
const examples={groupId:'org.apache.maven',artifactId:'maven-model',version:'3.9',classifier:'sources',extension:'jar'}
const fields=Object.keys(labels) as (keyof MavenCoordinates)[]
const valid=/^[A-Za-z0-9_+@.~\-]{1,512}$/
const validate=(name:keyof MavenCoordinates,value:string)=>{
  if(value&&!valid.test(value)) return 'Verwende bis zu 512 Zeichen aus A–Z, a–z, Ziffern und _ + @ . ~ - ohne Platzhalter.'
  if(name==='extension'&&value.startsWith('.')) return 'Gib die Endung ohne führenden Punkt ein.'
  return ''
}

export function MavenFilter({active,change,close}:{active?:MavenQuery,change:(next:MavenQuery)=>void,close:()=>void}){
  const [values,set]=useState(active??blank)
  const [checked,check]=useState(false)
  const empty=!fields.some(name=>values[name])
  const exact=values.match==='exact'
  const apply=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    check(true)
    const issue=empty?'groupId':fields.find(name=>validate(name,values[name]))
    if(issue) e.currentTarget.querySelector<HTMLInputElement>('#maven-'+issue)?.focus()
    else change(values)
  }
  return <form className="maven-filter" id="maven-filter" aria-label="Maven-Filter" onSubmit={apply}
    onKeyDown={e=>{if(e.key==='Escape') close()}}>
    <header>
      <div>
        <h3>Maven-Koordinaten</h3>
        <p>Alle ausgefüllten Felder müssen passen. {exact?'Beachte Groß- und Kleinschreibung.':'Teile genügen. Groß- und Kleinschreibung spielt keine Rolle.'}</p>
      </div>
      <div className="segments" role="group" aria-label="Übereinstimmung">
        <Button aria-pressed={!exact} onClick={()=>set({...values,match:'contains'})}>Enthält</Button>
        <Button aria-pressed={exact} onClick={()=>set({...values,match:'exact'})}>Exakt</Button>
      </div>
    </header>
    <div className="maven-fields">
      {fields.map(name=>{
        const error=checked&&((empty&&name==='groupId'?'Fülle mindestens ein Feld aus.':'')||validate(name,values[name]))
        const id='maven-'+name
        return <div key={id}>
          <label htmlFor={id}>{labels[name]}</label>
          <input id={id} autoFocus={name==='groupId'} placeholder={examples[name]} value={values[name]} autoComplete="off"
            autoCapitalize="none" spellCheck={false} aria-invalid={!!error} aria-describedby={error?id+'-error':undefined}
            onChange={e=>set({...values,[name]:e.target.value})}/>
          {error&&<span className="property-help" id={id+'-error'} role="alert">{error}</span>}
        </div>
      })}
    </div>
    <footer>
      <p className="hint">Ohne Sternchen suchen. Dateiendungen ohne führenden Punkt angeben.<br/>Die Freitextsuche akzeptiert auch <code>groupId:artifactId:version:classifier:extension</code> mit Lücken.</p>
      <Button className="primary" type="submit">Maven-Filter anwenden</Button>
    </footer>
  </form>
}

export function MavenCriteria({active,change}:{active:MavenQuery,change:(next?:MavenQuery)=>void}){
  const remove=(name:keyof MavenCoordinates)=>{
    const next={...active,[name]:''}
    change(fields.some(key=>next[key])?next:undefined)
  }
  return <div className="property-applied maven-applied" role="group" aria-label="Aktive Maven-Filter">
    <strong>Maven · {active.match==='exact'?'Exakt':'Enthält'}</strong>
    {fields.map(name=>active[name]&&<Button key={name} aria-label={labels[name]+' entfernen'} onClick={()=>remove(name)}>
      <span>{labels[name]} · {active[name]}</span><X/>
    </Button>)}
    <Button className="remove-maven" onClick={()=>change()}>Maven-Filter entfernen</Button>
  </div>
}

export function Dependency({maven:m,repo}:{maven:MavenCoordinates,repo:string}){
  const [gradle,choose]=useState(false)
  const {groupId,artifactId,version,classifier,extension}=m
  const lines=[
    '<dependency>',
    '  <groupId>'+groupId+'</groupId>',
    '  <artifactId>'+artifactId+'</artifactId>',
    '  <version>'+version+'</version>',
    ...(extension!=='jar'?['  <type>'+extension+'</type>']:[]),
    ...(classifier?['  <classifier>'+classifier+'</classifier>']:[]),
    '</dependency>'
  ]
  const dependency=groupId+':'+artifactId+':'+version
  const snippet=gradle?'implementation("'+dependency+(classifier?':'+classifier:'')+(extension!=='jar'?'@'+extension:'')+'")':lines.join('\n')
  return <details className="maven-snippet dependency-guide">
    <summary><CodeXml/>Abhängigkeit einbinden</summary>
    <p>Prüfe zuerst, ob „{repo}“ in deinem Projekt als Quelle eingerichtet ist. <a href={'#repositories?setup='+encodeURIComponent(repo)+'&connect=1'}>Repository einrichten</a></p>
    <div className="segments" role="group" aria-label="Build-Werkzeug">
      <Button aria-pressed={!gradle} onClick={()=>choose(false)}>Maven</Button>
      <Button aria-pressed={gradle} onClick={()=>choose(true)}>Gradle</Button>
    </div>
    <p>{gradle?<>Füge die Zeile in <code>build.gradle.kts</code> unter <code>dependencies</code> ein.</>:
      <>Füge den Eintrag in <code>pom.xml</code> innerhalb von <code>&lt;dependencies&gt;</code> ein.</>}</p>
    <pre tabIndex={0}><code>{snippet}</code></pre>
    <CopyButton text={snippet} label={(gradle?'Gradle':'Maven')+'-Abhängigkeit kopieren'}/>
    <details>
      <summary>Koordinaten einzeln kopieren</summary>
      <dl>{fields.map(name=>m[name]&&<div key={name} className="pair">
        <dt>{labels[name]}</dt><dd className="row"><code>{m[name]}</code><CopyButton compact text={m[name]} label={labels[name]+' kopieren'}/></dd>
      </div>)}</dl>
    </details>
  </details>
}

const status={
  selected:{text:'Ausgewählte Datei',icon:CheckCircle2},
  identical:{text:'Gleicher Inhalt',icon:CheckCircle2},
  different:{text:'Anderer Inhalt',icon:AlertTriangle},
  unavailable:{text:'Im Katalog nicht verfügbar',icon:CircleHelp},
  merged:{text:'Zusammengeführte Metadaten',icon:GitMerge}
}
const roleNames={output:'Ausgabe',dependency:'Abhängigkeit',promotion:'Freigabe'}
function LocationRow({entry,path}:{entry:ArtifactLocation,path:string}){
  const {repo,type,source,state}=entry
  const {text,icon:Icon}=status[state]
  const url=artifactUrl(repo,path)
  return <li>
    <div className="location-repo"><strong>{repo}</strong>
      <span className={'tag'+(state==='different'||state==='unavailable'?' warning':'')}><Icon/>{text}</span>
    </div>
    <p className="hint">{type==='virtual'?(source?'Physische Quelle · '+source:'Virtuelles Repository'):repoTypes[type]}</p>
    {state==='different'&&<p className="location-warning">Unter dieser URL liegt eine andere Datei.</p>}
    <div className="row">
      {state==='unavailable'?<code>{url}</code>:
        <a href={url} download aria-label={'Datei aus '+repo+' herunterladen '+url}><Download/><code>{url}</code></a>}
      <CopyButton compact text={url} label={'URL von '+repo+' kopieren'}/>
    </div>
  </li>
}

export type VersionRef={repo:string,path:string,sha256:string}
export type CompareAction=(target:VersionRef,button:HTMLButtonElement)=>void
type VersionPage={total:number,items:{repo?:string,version:string,path:string,sha256:string,created:string}[]}
type VersionProps={api:Session,repo:string,path:string,compare:CompareAction,locked:boolean}

export function Versions(props:VersionProps & {initial?:boolean}){
  const [expanded,expand]=useState(!!props.initial)
  const summary=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(props.initial){
      summary.current?.focus({preventScroll:true})
      summary.current?.scrollIntoView({block:'start'})
    }
  },[props.initial])
  return <div className="file-related version-area">
    <details open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
      <summary ref={summary}><GitCompareArrows/><span>Weitere Versionen</span><small aria-hidden="true">Vergleichen</small></summary>
      {expanded&&<VersionList {...props}/>}
    </details>
  </div>
}

function VersionList({api,repo,path,compare,locked}:VersionProps){
  const [all,browse]=useState(false)
  const [query,search]=useState('')
  const [offset,move]=useState(0)
  const [result,display]=useState<VersionPage>()
  const [error,setError]=useState('')
  const [generation,retry]=useState(0)
  const summary=useRef<HTMLParagraphElement>(null)
  const paged=useRef(false)
  const limit=10
  const term=all?query.trim():''
  useEffect(()=>{
    const request=new AbortController()
    display(undefined)
    setError('')
    if(/[\x00-\x1f\x7f-\x9f]/.test(term)){
      setError('Entferne die Steuerzeichen aus dem Suchtext.')
      return
    }
    const params=new URLSearchParams({repo,path,offset:String(offset),limit:String(limit)})
    if(term)params.set('q',term)
    const endpoint=all?'/artifacts/variants?':'/artifacts/versions?'
    const timer=setTimeout(()=>{
      api.get<VersionPage>(endpoint+params,request.signal).then(result=>{
        if(request.signal.aborted)return
        if(offset>0&&offset>=result.total)move(Math.max(0,offset-limit))
        else display(result)
      }).catch(e=>{if(!request.signal.aborted)setError(message(e))})
    },term?200:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,path,repo,offset,generation,term,all])
  useEffect(()=>{
    if(!paged.current||!(result||error))return
    paged.current=false
    summary.current?.focus()
  },[result,error])
  const page=(next:number)=>{paged.current=true;move(next)}
  const mode=(expanded:boolean)=>{
    if(expanded===all)return
    paged.current=false
    browse(expanded)
    move(0)
  }
  return <>
    <div className="version-basis"><strong>Basis</strong><code>{repo} · {path.split('/').at(-1)}</code></div>
    <div className="version-mode">
      <div className="segments" role="group" aria-label="Versionsauswahl">
        <Button aria-pressed={!all} onClick={()=>mode(false)}>Dieses Repository</Button>
        <Button aria-pressed={all} onClick={()=>mode(true)}>Alle Quellen und Snapshots</Button>
      </div>
      {all&&<SearchBox label="Versionen durchsuchen" placeholder="Version, Quelle, Datei" maxLength={511} value={query}
        change={text=>{paged.current=false;search(text);move(0)}}/>}
    </div>
    <p className="hint">{all?'Alle sichtbaren Dateien einschließlich einzelner Snapshot-Stände.':'Je anderer Version die zuletzt gespeicherte Datei in „'+repo+'“.'} Dateiendung und Classifier stimmen mit der geöffneten Basisdatei überein.</p>
    <p className="hint" role="status" tabIndex={-1} ref={summary}>
      {error?'Versionen konnten nicht geladen werden.':!result?'Versionen werden geladen …':
        !result.total?all?'Keine passenden Dateien gefunden.':'Keine weiteren Versionen mit gleicher Dateiendung und gleichem Classifier. Prüfe auch „Alle Quellen und Snapshots“.':
        number(offset+1)+'–'+number(offset+result.items.length)+' von '+number(result.total)}
    </p>
    {error&&<><ErrorNote text={error}/><Button className="secondary" onClick={()=>{summary.current?.focus();retry(n=>n+1)}}>Erneut versuchen</Button></>}
    {result&&result.total>0&&<ul>{result.items.map(v=>{
      const source=v.repo??repo
      const url=artifactUrl(source,v.path)
      const label=all?'Version '+v.version+' aus '+source+' · '+v.path.split('/').at(-1):'Version '+v.version
      return <li key={source+'/'+v.path}>
        <div className="version-choice">
          <div><strong>{v.version}</strong> <span className="hint">{source} · {date(v.created)}</span></div>
          <Button className="secondary" disabled={locked} aria-label={'Vergleichen · '+label}
            onClick={e=>compare({repo:source,path:v.path,sha256:v.sha256},e.currentTarget)}>Vergleichen</Button>
        </div>
        <div className="row">
          <a href={url} download aria-label={label+' herunterladen '+url}><Download/><code>{url}</code></a>
          <CopyButton text={url} compact label={'URL der '+label+' kopieren'}/>
        </div>
      </li>
    })}</ul>}
    {result&&result.total>limit&&<div className="pagination">
      <IconButton label="Vorherige Versionen" disabled={offset===0} onClick={()=>page(offset-limit)}><ChevronLeft/></IconButton>
      <IconButton label="Nächste Versionen" disabled={offset+limit>=result.total} onClick={()=>page(offset+limit)}><ChevronRight/></IconButton>
    </div>}
  </>
}

export function RelatedArtifacts({data,close}:{data:ArtifactDetail,close:()=>void}){
  const {item,locations,buildLinks,pomPath}=data
  const pom=pomPath?artifactUrl(item.repo,pomPath):''
  const virtual=locations.filter(l=>l.type==='virtual')
  const other=locations.filter(l=>l.type!=='virtual'&&l.repo!==item.repo)
  const group=(title:string,entries:ArtifactLocation[])=><details className="location-group">
    <summary>{title} ({entries.length})</summary>
    {!entries.length?<p className="hint">Keine sichtbaren Einträge.</p>:<>
      <p className="hint">Stand im Katalog für diesen Pfad. Jarbor ruft dafür keine externen Quellen ab. Ein späterer Abruf kann abweichen.</p>
      <ul>{entries.map(entry=><LocationRow key={entry.repo} entry={entry} path={item.path}/>)}</ul>
    </>}
  </details>
  return <div className="file-related">
    {pom&&<div className="row pom-link">
      <a href={pom} download aria-label={'POM herunterladen '+pom}><Download/><span>POM herunterladen <code>{pom}</code></span></a>
      <CopyButton compact text={pom} label="POM-URL kopieren"/>
    </div>}
    {group('Virtuelle Zugriffe',virtual)}
    {group('Weitere Ablageorte',other)}
    <details className="build-links">
      <summary>Zugehörige Builds ({buildLinks.length})</summary>
      {!buildLinks.length?<p className="hint">Keine sichtbaren Builds zu dieser Datei.</p>:<>
        <p className="hint">Die letzten zehn sichtbaren Verweise auf diese Datei.</p>
        <ul>{buildLinks.map(b=><li key={b.id+'-'+b.role}>
          <a href={'#builds?id='+encodeURIComponent(b.id)} onClick={close}><Link2/>{b.name} · #{b.number}</a>
          <span className="hint">{roleNames[b.role]}</span>
        </li>)}</ul>
      </>}
    </details>
  </div>
}

