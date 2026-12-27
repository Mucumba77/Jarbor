import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Ban, CheckCircle2, ChevronDown, CircleAlert, Info, RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { message, RequestError } from './api'
import { Button, CopyButton, Dialog, ErrorNote, date, number, type Workspace } from './shared'
import './governance.css'

const result={
  passed:{state:'pass',text:'Bestanden',Icon:CheckCircle2,rank:3},
  blocked:{state:'block',text:'Gesperrt',Icon:Ban,rank:0},
  expired:{state:'warn',text:'Bericht abgelaufen',Icon:CircleAlert,rank:1},
  missing:{state:'warn',text:'Bericht fehlt',Icon:CircleAlert,rank:2}
}
const severity={critical:'Kritisch',high:'Hoch',unknown:'Unbekannt',medium:'Mittel',low:'Niedrig'}
type Status=keyof typeof result
type Finding={id:string,severity:keyof typeof severity}
type Report={scanner:string,scannedAt:string,licenses:string[],vulnerabilities:Finding[]}
type Output={repo:string,path:string,sha256:string,status:Status,reason:string,revision:string,report:Report|null,blockReason:string}
type Assessment={targets:string[],maxAgeDays:number,deniedLicenses:string[],status:Status,files:Output[]}
type Change={file:Output,action:'import'|'block'|'unblock'}

export function useChecks({api}:Workspace,path:string,ready:boolean){
  const [data,show]=useState<Assessment>()
  const [error,fail]=useState('')
  const [loading,wait]=useState(true)
  const [revision,load]=useState(0)
  const [open,expand]=useState(false)
  const panel=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(!ready){show(undefined);return}
    const request=new AbortController()
    fail('')
    wait(true)
    api.get<Assessment>(path+'/checks',request.signal)
      .then(value=>{if(!request.signal.aborted) show(value)})
      .catch(e=>{if(!request.signal.aborted){show(undefined);fail(message(e))}})
      .finally(()=>{if(!request.signal.aborted)wait(false)})
    return ()=>request.abort()
  },[api,path,ready,revision])
  function review(){
    expand(true)
    requestAnimationFrame(()=>{
      const first=panel.current?.querySelector<HTMLDetailsElement>('.gate-file')
      if(!first)return
      first.open=true
      first.querySelector('summary')?.focus({preventScroll:true})
      first.scrollIntoView({block:'start'})
    })
  }
  return {path,data,error,loading,show,open,expand,panel,review,reload:()=>{wait(true);load(r=>r+1)}}
}
type Checks=ReturnType<typeof useChecks>

export function GateNote({checks:{data,loading,error,reload},target}:{checks:Checks,target:string}){
  if(loading)return <p role="status" className="hint">Freigaberegeln werden geladen …</p>
  if(!data)return <div><ErrorNote text={error}/><Button className="secondary" onClick={reload}>Regeln neu laden</Button></div>
  if(!target)return null
  const guarded=data.targets.includes(target)
  const {state,Icon}=guarded?result[data.status]:{state:'none',Icon:Info}
  const reason=data.files.find(file=>file.status===data.status)?.reason||result[data.status].text
  return <p className="gate-note" data-state={state} role="status">
    <Icon/><span>{!guarded?'Für dieses Ziel ist kein Scannerbericht vorgeschrieben.':
      data.status==='passed'?'Scannerprüfung bestanden. Jarbor prüft die Freigabe beim Bestätigen erneut.':
      'Freigabe gesperrt. '+reason+'.'}</span>
  </p>
}

const maxSize=2*1024*1024
function parseReport(text:string,hash:string):Report{
  if(new TextEncoder().encode(text).length>maxSize)throw Error('Der Bericht darf höchstens 2 MiB groß sein.')
  let obj
  try{obj=JSON.parse(text)}catch{throw Error('Der Bericht enthält kein gültiges JSON.')}
  if(typeof obj?.sha256!=='string'||obj.sha256.toLowerCase()!==hash)
    throw Error('Die SHA-256 im Bericht fehlt oder gehört zu einer anderen Datei. Prüfe die ausgewählte Ausgabe.')
  const {scanner,scannedAt,licenses,vulnerabilities}=obj
  if(typeof scanner!=='string'||!scanner.trim()||scanner.trim().length>80||/\p{Cc}/u.test(scanner.trim())||
    typeof scannedAt!=='string'||!/(Z|[+-]\d\d:\d\d)$/i.test(scannedAt)||!Number.isFinite(Date.parse(scannedAt)))
    throw Error('Scannername und Prüfzeitpunkt im ISO-Format angeben.')
  if(!Array.isArray(licenses)||licenses.length>100||licenses.some(s=>typeof s!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9.+-]{0,99}$/.test(s)))
    throw Error('Unter licenses bis zu 100 SPDX-Bezeichner als Liste angeben.')
  if(!Array.isArray(vulnerabilities)||vulnerabilities.length>1000||vulnerabilities.some(v=>
    typeof v?.id!=='string'||!/^[!-~]{1,128}$/.test(v.id)||typeof v.severity!=='string'||!Object.hasOwn(severity,v.severity)||Object.keys(v).length!==2))
    throw Error('Unter vulnerabilities bis zu 1.000 Befunde mit id und severity angeben.')
  if(Object.keys(obj).length!==5)throw Error('Der Bericht enthält zusätzliche Felder. Verwende nur die Felder des Importformats.')
  // JSON.parse silently keeps the last value of duplicate keys. Once the shape
  // is known, count property tokens to reject ambiguous scan evidence.
  let fields=0
  for(const token of text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g))if(token[1])fields++
  if(fields!==5+2*vulnerabilities.length)throw Error('Doppelte Feldnamen im JSON-Bericht sind nicht erlaubt.')
  if(new Set(licenses).size!==licenses.length||new Set(vulnerabilities.map(v=>v.id)).size!==vulnerabilities.length)
    throw Error('Jede Lizenz und jede Befund-ID darf im Bericht nur einmal vorkommen.')
  return {scanner,scannedAt,licenses,vulnerabilities}
}

function Hash({value}:{value:string}){
  return <div className="gate-hash"><code>{value}</code><CopyButton compact text={value} label="SHA-256 kopieren"/></div>
}
function Evidence({report}:{report:Report}){
  const items=report.vulnerabilities
  return <>
    <dl className="gate-facts">
      <dt>Scanner</dt><dd>{report.scanner}</dd>
      <dt>Geprüft am</dt><dd>{date(report.scannedAt)}</dd>
      <dt>Lizenzen{report.licenses.length>4&&' ('+number(report.licenses.length)+')'}</dt>
      <dd className="gate-licenses" tabIndex={report.licenses.length>4?0:undefined}>{report.licenses.join(', ')||'Keine gemeldet'}</dd>
      <dt>Schwachstellen</dt><dd>{items.length?number(items.length):'Keine gemeldet'}</dd>
    </dl>
    {items.length>0&&<div className="gate-findings" tabIndex={0} role="region" aria-label="Gemeldete Schwachstellen">
      {items.map(({id,severity:level})=><span className="gate-state" key={id}
        data-state={level==='low'?'none':level==='medium'?'warn':'block'}>{severity[level]} · {id}</span>)}
    </div>}
  </>
}

function ChangeDialog({change:{action,file},checks,workspace,close}:{
  change:Change,checks:Checks,workspace:Workspace,close:()=>void
}){
  const [raw,edit]=useState('')
  const [report,preview]=useState<Report>()
  const [reason,explain]=useState('')
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [stale,conflict]=useState(false)
  const alert=useRef<HTMLDivElement>(null)
  const context=useRef<HTMLDivElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const description=useRef<HTMLTextAreaElement>(null)
  const importing=action==='import',blocking=action==='block'
  const title=importing?'Scannerbericht importieren':blocking?'Freigabe sperren':'Sperre aufheben'
  useEffect(()=>{
    const target=error?alert.current:report||action==='unblock'?context.current:action==='block'?description.current:input.current
    target?.focus({preventScroll:true})
    if(error||target===input.current||target===description.current)target?.scrollIntoView({block:'nearest'})
    else target?.closest('dialog')?.scrollTo(0,0)
  },[error,action,report])
  async function read(file:File){
    wait(true)
    fail('')
    edit('')
    try{
      if(file.size>maxSize)throw Error('Der Bericht darf höchstens 2 MiB groß sein.')
      edit(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))
    }catch(e){fail(e instanceof TypeError?'Verwende eine UTF-8-Datei mit gültigem JSON.':message(e))}
    finally{wait(false)}
  }
  async function submit(event:FormEvent){
    event.preventDefault()
    if(busy||stale)return
    fail('')
    try{
      if(importing&&!report){preview(parseReport(raw,file.sha256));return}
      if(blocking&&!reason.trim())throw Error('Gib einen Grund für die Sperre an.')
      if(blocking&&/\p{Cc}/u.test(reason.trim()))throw Error('Formuliere den Sperrgrund in einer Zeile.')
      wait(true)
      const body={sha256:file.sha256,revision:file.revision,...(importing?{report}:{blockReason:reason.trim()})}
      const data=await workspace.api.send<Assessment>('POST',checks.path+(importing?'/checks':'/decision'),body)
      checks.show(data)
      close()
      workspace.notify(importing?'Scannerbericht übernommen.':blocking?'Freigabesperre gesetzt.':'Manuelle Sperre aufgehoben.')
    }catch(e){
      if(e instanceof RequestError&&[403,404,409].includes(e.status))conflict(true)
      fail(message(e))
    }finally{wait(false)}
  }
  return <Dialog wide title={title} close={close} locked={busy}>
    <form className="stack gate-form" onSubmit={submit}>
      <div ref={context} tabIndex={-1}><strong>{file.path.split('/').at(-1)}</strong><p className="hint">SHA-256 der Build-Ausgabe</p>
        <Hash value={file.sha256}/></div>
      {importing?!report?<><p>Wähle einen Bericht aus deinem Scanner oder füge den JSON-Inhalt ein. Die Prüfsumme muss exakt zu dieser Datei passen.</p>
        <details>
          <summary>Importformat ansehen</summary>
          <p className="hint">Der Prüfzeitpunkt muss die Zeitzone enthalten. Für severity sind critical, high, medium, low und unknown möglich.</p>
          <pre tabIndex={0}><code>{JSON.stringify({sha256:'…',scanner:'Name des Scanners',scannedAt:'2026-01-01T10:00:00Z',
            licenses:['Apache-2.0'],vulnerabilities:[{id:'CVE-…',severity:'high'}]},null,2)}</code></pre>
        </details>
        <label>JSON-Datei<input ref={input} type="file" accept=".json,application/json" disabled={busy}
          onChange={event=>{
            const selected=event.currentTarget.files?.[0]
            event.currentTarget.value=''
            if(selected)void read(selected)
          }}/></label>
        <label>Bericht als JSON<textarea className="mono" rows={6} spellCheck={false} required disabled={busy}
          value={raw} onChange={e=>{edit(e.target.value);fail('')}}/></label>
      </>:<><Evidence report={report}/>
        <p>Der Bericht gilt für alle Build-Ausgaben mit dieser SHA-256. Er ersetzt den bisherigen Bericht. Eine manuelle Sperre bleibt bestehen.</p>
      </>:<>
        <p>{blocking?'Die Sperre verhindert neue Freigaben an geschützte Ziele.':'Nach dem Aufheben gelten weiterhin die Scannerregeln.'} Das betrifft alle Build-Ausgaben mit dieser SHA-256. Bereits freigegebene Dateien bleiben abrufbar.</p>
        {blocking?<label>Grund der Sperre<textarea ref={description} rows={3} required maxLength={240} disabled={busy}
          value={reason} onChange={e=>explain(e.target.value)}/></label>:<div><strong>Grund der Sperre</strong><p>{file.blockReason}</p></div>}
      </>}
      {error&&<div tabIndex={-1} ref={alert}><ErrorNote text={error}/></div>}
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        {stale?<Button className="primary" onClick={()=>{close();checks.reload()}}>Prüfung neu laden</Button>:<>
          {report&&<Button className="secondary" disabled={busy} onClick={()=>{preview(undefined);fail('')}}>Zurück</Button>}
          <Button type="submit" className={'primary'+(blocking?' danger':'')} busy={busy}>
            {importing?report?'Bericht übernehmen':'Bericht prüfen':title}
          </Button>
        </>}
      </footer>
    </form>
  </Dialog>
}

function FileEvidence({file,change,loading}:{file:Output,change?:(c:Change)=>void,loading:boolean}){
  const [open,expand]=useState(false)
  const {state,Icon,text}=result[file.status]
  return <details className="gate-file" data-state={state} onToggle={event=>expand(event.currentTarget.open)}>
    <summary>
      <Icon/><span><strong>{file.path.split('/').at(-1)}</strong><span>{file.repo}</span></span>
      <span className="gate-state">{text}</span><ChevronDown/>
    </summary>
    {open&&<div className="gate-file-detail">
      <dl className="gate-facts">
        {file.blockReason&&<><dt>Manuelle Sperre</dt><dd>{file.blockReason}</dd></>}
        {!file.blockReason&&file.reason&&<><dt>Bewertung</dt><dd>{file.reason}</dd></>}
        <dt>Pfad</dt><dd><code>{file.path}</code></dd>
        <dt>SHA-256</dt><dd><Hash value={file.sha256}/></dd>
      </dl>
      {file.report?<Evidence report={file.report}/>:<p className="hint">Für diese Prüfsumme liegt noch kein Scannerbericht vor.</p>}
      {change&&<div className="gate-actions">
        <Button className="secondary" disabled={loading} onClick={()=>change({file,action:'import'})}>
          <Upload/>Scannerbericht importieren
        </Button>
        <Button className="secondary" disabled={loading} onClick={()=>change({file,action:file.blockReason?'unblock':'block'})}>
          {file.blockReason?<><ShieldCheck/>Sperre aufheben</>:<><Ban/>Freigabe sperren</>}
        </Button>
      </div>}
    </div>}
  </details>
}

export function Governance({checks,workspace}:{checks:Checks,workspace:Workspace}){
  const {data,loading,error,reload,open,expand,panel}=checks
  const [action,change]=useState<Change>()
  if(!data)return <section className="panel gate" data-state="none">
    <header className="gate-summary">
      <Info/><div><h2>Scannerprüfung</h2>{error?<ErrorNote text={error}/>:<p className="hint" role="status">Prüfung wird geladen …</p>}</div>
      {error&&<Button className="secondary" disabled={loading} onClick={reload}>Prüfung neu laden</Button>}
    </header>
  </section>
  const {files,status,targets,deniedLicenses,maxAgeDays}=data
  const admin=workspace.info.role==='admin'
  const passed=files.filter(f=>f.status==='passed').length
  const {state,Icon}=targets.length?result[status]:{state:'none',Icon:Info}
  const scope=targets.length===1?'Geschütztes Ziel „'+targets[0]+'“':number(targets.length)+' geschützte Ziele'
  const summary=!targets.length?'Keine geschützten Ziele sichtbar':status==='passed'?'Scannerprüfung bestanden':
    status==='blocked'?'Freigabe für geschützte Ziele gesperrt':'Scannerprüfung unvollständig'
  const sorted=open?[...files].sort((a,b)=>result[a.status].rank-result[b.status].rank):[]
  return <section ref={panel} className="panel gate" data-state={state} aria-label="Scannerprüfung">
    <header className="gate-summary">
      <Icon/><div><h2>{summary}</h2><p className="hint" role="status">
        {targets.length>0&&<>{scope} · </>}{number(passed)} von {number(files.length)} {files.length===1?'Ausgabe':'Ausgaben'} bestanden
      </p></div>
      <Button className="secondary" aria-expanded={open} aria-controls="build-checks" onClick={()=>expand(!open)}>
        {open?'Prüfung ausblenden':'Prüfung ansehen'}
      </Button>
    </header>
    <div id="build-checks" className="gate-body" hidden={!open}>
      <div className="gate-tools">
        <div><h3>Regeln für geschützte Ziele</h3>
          <p>Jede Ausgabe benötigt einen Scannerbericht, der jünger als {maxAgeDays===1?'ein Tag':number(maxAgeDays)+' Tage'} ist. Kritische, hohe oder unbekannte Schweregrade und ungeklärte Lizenzen sperren die Freigabe.</p>
          {deniedLicenses.length>0&&<p>Ausgeschlossene Lizenzen · {deniedLicenses.join(', ')}</p>}
          {targets.length>1&&<p>Geschützte Ziele · {targets.join(', ')}</p>}
          {!targets.length&&<p>{admin?<>Unter <a href="#settings?action=release">Einstellungen → Freigaben</a> kannst du lokale Ziele schützen.</>:'Für sichtbare ungeschützte Ziele ist diese Prüfung optional.'}</p>}
        </div>
        <Button className="secondary" busy={loading} onClick={reload}><RefreshCw/>Aktualisieren</Button>
      </div>
      {sorted.map(file=><FileEvidence key={file.repo+'/'+file.path} file={file} loading={loading} change={admin?change:undefined}/>)}
    </div>
    {action&&admin&&<ChangeDialog change={action} checks={checks} workspace={workspace} close={()=>change(undefined)}/>}
  </section>
}
