import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { artifactUrl, message, RequestError } from './api'
import { ArtifactDialog } from './ArtifactActions'
import { Button, CopyButton, Dialog, Empty, ErrorNote, IconButton, SearchBox, bytes, date, number, type Workspace } from './shared'
import './module-files.css'

type Reference={repo:string,path:string,sha256:string}
type ModuleFile=Reference & {created:string,size:number,classifier:string,extension:string}
type Page={items:ModuleFile[],total:number}
type Props={pom:Reference,workspace:Workspace,close:()=>void,finished?:()=>void}
const limit=10
const key=({repo,path}:Reference)=>repo+'/'+path
const filename=({path}:Reference)=>path.split('/').at(-1)!

function failure(error:unknown){
  if(error instanceof RequestError){
    switch(error.status){
      case 403:case 404:return 'Die Ausgangsdatei ist nicht mehr verfügbar. Wähle eine andere Datei.'
      case 409:return 'Die Ausgangsdatei hat sich seit der Auswahl geändert. Aktualisiere die Ansicht und wähle sie erneut aus.'
      case 503:return 'Die Quelle ist derzeit nicht verfügbar. Versuche es später erneut.'
    }
  }
  return message(error)
}

export function ModuleFiles({pom,workspace,close,finished}:Props){
  const {api}=workspace
  const [all,browse]=useState(false)
  const [query,search]=useState('')
  const [offset,move]=useState(0)
  const [attempt,retry]=useState(0)
  const [selected,select]=useState<ModuleFile>()
  const [response,set]=useState<{url:string,attempt:number,page?:Page,error?:string,status?:number}>()
  const ref=useRef<HTMLDivElement>(null)
  const summary=useRef<HTMLSpanElement>(null)
  const refresh=useRef<HTMLButtonElement>(null)
  const focus=useRef<string|null>(null)
  const q=query.trim()
  const url='/artifacts/module-files?'+new URLSearchParams({
    repo:pom.repo,path:pom.path,sha256:pom.sha256,scope:all?'all':'build',q,offset:String(offset),limit:String(limit)
  })
  const invalid=/[\x00-\x1f\x7f-\x9f]/.test(query)
  const current=response?.url===url&&response.attempt===attempt?response:undefined
  const page=current?.page
  const error=invalid?'Entferne die Steuerzeichen aus der Suche.':current?.error
  const unavailable=current?.status===403||current?.status===404
  const changed=current?.status===409
  const reload=()=>{
    if(finished)finished()
    else {close();workspace.refresh()}
  }
  useEffect(()=>{
    if(selected||invalid)return
    set(undefined)
    const request=new AbortController()
    const timer=setTimeout(()=>{
      api.get<Page>(url,request.signal).then(result=>{
        if(request.signal.aborted)return
        if(offset>0&&offset>=result.total)move(Math.max(0,offset-limit))
        else set({url,attempt,page:result})
      }).catch(e=>{
        if(!request.signal.aborted)set({url,attempt,error:failure(e),status:e instanceof RequestError?e.status:undefined})
      })
    },q?180:0)
    return ()=>{clearTimeout(timer);request.abort()}
  },[api,url,q,offset,attempt,selected,invalid])
  useLayoutEffect(()=>{
    if(unavailable||changed){
      refresh.current?.focus()
      focus.current=null
      return
    }
    if(selected||focus.current===null||!(page||error))return
    const row=page?.items.findIndex(file=>key(file)===focus.current)??-1
    const target=row<0?summary.current:ref.current?.querySelectorAll<HTMLButtonElement>('.module-list .name-btn')[row]
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:'nearest'})
    focus.current=null
  },[selected,page,error,unavailable,changed])
  const filter=(value:string)=>{
    focus.current=null
    search(value)
    move(0)
  }
  const go=(next:number)=>{
    focus.current=''
    move(next)
  }
  if(selected)return <ArtifactDialog item={selected} expectedSha256={selected.sha256} workspace={workspace}
    backLabel="Zurück zu Moduldateien" returnToGraph={close} finished={reload} close={()=>{
      focus.current=key(selected)
      retry(n=>n+1)
      select(undefined)
    }}/>
  if((unavailable||changed)&&error)return <Dialog wide title="Moduldateien" close={close}>
    <div className="module-files stack">
      <ErrorNote text={error}/>
      <footer>
        <button type="button" ref={refresh} className="primary" onClick={reload}>Ansicht aktualisieren</button>
      </footer>
    </div>
  </Dialog>
  return <Dialog wide title="Moduldateien" close={close}>
    <div className="module-files" ref={ref}>
      <div className="module-origin">
        <strong>{filename(pom)}</strong><span>{pom.repo}</span>
        <details><summary>Pfad und SHA-256</summary><code>{pom.path}</code><code>{pom.sha256}</code></details>
      </div>
      <div className="segments" role="group" aria-label="Quellenauswahl">
        <Button aria-pressed={!all} onClick={()=>{if(all){browse(false);move(0)}}}>Dieser Build</Button>
        <Button aria-pressed={all} onClick={()=>{if(!all){browse(true);move(0)}}}>Alle Quellen</Button>
      </div>
      <p className="hint">{all?'Dieselbe Gruppe, Artefakt-ID und Version in allen lesbaren Quellen, einschließlich anderer Snapshot-Stände.':
        'Dateien aus derselben Quelle und demselben Build. Bei Snapshots zählt der genaue Zeitstempel.'}</p>
      <div className="module-tools">
        <SearchBox label="Moduldateien durchsuchen" placeholder="Datei oder Quelle" value={query} change={filter} maxLength={511}/>
        <span role="status" aria-atomic="true" tabIndex={-1} ref={summary}>
          {error?'Suche nicht möglich':!page?'Dateien werden geladen …':number(page.total)+(page.total===1?' Datei':' Dateien')}
        </span>
      </div>
      {error?<><ErrorNote text={error}/>
        {!invalid&&<Button className="secondary" onClick={()=>{focus.current='';retry(n=>n+1)}}>Erneut versuchen</Button>}
      </>:page&&(!page.total?<Empty icon={Search} title={q?'Keine passenden Dateien':'Keine sichtbaren Moduldateien'}>
        {q?<Button className="secondary" onClick={()=>{filter('');ref.current?.querySelector('input')?.focus()}}>Suche zurücksetzen</Button>:
          <p>Jarbor durchsucht die gespeicherten Dateien ohne externe Abrufe.</p>}
      </Empty>:<>
        <ul className="module-list">
          {page.items.map(file=>{
            const origin=key(file)===key(pom)
            return <li key={key(file)} aria-current={origin?'true':undefined}>
              <div className="module-identity">
                <Button className="name-btn" onClick={()=>select(file)}>{filename(file)}</Button>
                <span>{origin&&'Ausgangsdatei · '}{file.extension}{file.classifier&&' · Classifier '+file.classifier}</span>
                <code>{file.repo}</code>
              </div>
              <div className="module-facts"><span>{bytes(file.size)}</span><time dateTime={file.created}>{date(file.created)}</time></div>
              <CopyButton compact text={artifactUrl(file.repo,file.path)} label={'URL kopieren · '+filename(file)+' aus '+file.repo}/>
            </li>
          })}
        </ul>
        {page.total>limit&&<div className="pagination">
          <span>{number(offset+1)}–{number(offset+page.items.length)} von {number(page.total)}</span>
          <IconButton label="Vorherige Seite" onClick={()=>go(offset-limit)} disabled={offset===0}><ChevronLeft/></IconButton>
          <IconButton label="Nächste Seite" onClick={()=>go(offset+limit)} disabled={offset+limit>=page.total}><ChevronRight/></IconButton>
        </div>}
      </>)}
    </div>
  </Dialog>
}
