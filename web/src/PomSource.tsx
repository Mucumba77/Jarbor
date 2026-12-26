import { useState, useMemo, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Copy, Search, WrapText } from 'lucide-react'
import { RequestError, message, type Session } from './api'
import { Button, ErrorNote, IconButton, bytes, number } from './shared'

type Pom={repo:string,path:string,sha256:string}
type Source=Pom & {size:number,encoding:string,text:string}
export type SourceProps={api:Session,pom:Pom,close:()=>void}

const errors:Record<number,string>={
  404:'Diese POM ist im sichtbaren Bestand nicht mehr verfügbar.',
  409:'Die POM hat sich seit der Auswahl geändert. Aktualisiere die Ausgangsansicht und öffne die POM erneut.',
  413:'Die POM ist größer als 2 MiB. Jarbor kann sie nicht als Quelltext anzeigen.',
  415:'Jarbor kann die POM nicht als Text lesen. Prüfe Dateiformat und Zeichenkodierung.',
  503:'Die Quelle ist derzeit nicht verfügbar. Versuche es später erneut.'
}

// Dense matches in a single large file must not create one DOM node or object per match.
function matches(text:string,query:string){
  if(!query)return new Uint32Array()
  const positions=new Uint32Array(Math.floor(text.length/query.length))
  const pattern=new RegExp(query.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&'),'giu')
  let count=0
  while(pattern.test(text))positions[count++]=pattern.lastIndex-query.length
  return positions.subarray(0,count)
}

function firstAt(hits:Uint32Array,offset:number){
  let low=0,high=hits.length
  while(low<high){
    const mid=(low+high)>>>1
    if(hits[mid]<offset)low=mid+1
    else high=mid
  }
  return low
}

function paginate(text:string,hits:Uint32Array,length:number){
  const pages:{start:number,end:number,line:number}[]=[]
  let start=0,line=1
  do{
    let end=Math.min(text.length,start+20000)
    if(end<text.length){
      // A hard break inside a long line must not split a surrogate pair or a search hit.
      if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
      const last=firstAt(hits,end)-1
      if(last>=0&&hits[last]+length>end)end=hits[last]
    }
    let breaks=0
    for(let i=start;i<end;i++)if(text[i]==='\n'&&++breaks===180)end=i+1
    pages.push({start,end,line})
    line+=breaks
    start=end
  }while(start<text.length)
  return pages
}

type Token={start:number,end:number,style:'pom-tag'|'pom-comment'}

// Only locate text ranges. Never parse markup or resolve entities in a supplied POM.
function syntax(text:string){
  const tokens:Token[]=[]
  const opening=/<(?:!--|!\[CDATA\[|\?|!|\/?([\p{L}_:][\p{L}\p{N}_.:-]*))/gu
  for(let match; (match=opening.exec(text));){
    // Fall back to plain text for very dense files or unsupported declarations such as DTDs.
    if(tokens.length>=65536||match[0]==='<!')return []
    if(match[1]){
      tokens.push({start:opening.lastIndex-match[1].length,end:opening.lastIndex,style:'pom-tag'})
    }else{
      const marker=match[0]==='<!--'?'-->':match[0]==='<?'?'?>':']]>'
      const close=text.indexOf(marker,opening.lastIndex)
      opening.lastIndex=close<0?text.length:close+marker.length
      if(marker==='-->')tokens.push({start:match.index,end:opening.lastIndex,style:'pom-comment'})
    }
  }
  return tokens
}

function colored(text:string,start:number,end:number,tokens:Token[]){
  const parts:ReactNode[]=[]
  let pos=start
  for(const token of tokens){
    if(token.start>=end||pos===end)break
    if(token.end<=pos)continue
    if(pos<token.start)parts.push(text.slice(pos,token.start))
    const stop=Math.min(end,token.end)
    parts.push(<span key={token.start} className={token.style}>{text.slice(Math.max(pos,token.start),stop)}</span>)
    pos=stop
  }
  if(pos<end)parts.push(text.slice(pos,end))
  return parts
}

function Reader({source}:{source:Source}){
  const input=useRef<HTMLInputElement>(null)
  const code=useRef<HTMLDivElement>(null)
  const [query,search]=useState('')
  const [index,select]=useState(0)
  const [manual,pageTo]=useState(0)
  const [wrap,setWrap]=useState(true)
  const text=useMemo(()=>source.text.replace(/\r\n?/g,'\n'),[source.text])
  const hits=useMemo(()=>matches(text,query),[text,query])
  const pages=useMemo(()=>paginate(text,hits,query.length),[text,hits,query.length])
  const position=hits[index]??-1
  const page=position<0?manual:pages.findIndex(p=>position<p.end)
  const {start,end,line}=pages[page]
  const tokens=useMemo(()=>syntax(text),[text])
  const visible=useMemo(()=>{
    // At most 320 ranges plus splits at line breaks and the active search hit.
    const ranges:Token[]=[]
    for(const token of tokens){
      if(token.start>=end)break
      if(token.end<=start)continue
      if(ranges.length>=320)return []
      ranges.push(token)
    }
    return ranges
  },[tokens,start,end])
  const lines=text.slice(start,end).replace(/\n$/,'').split('\n')
  const lastLine=line+lines.length-1
  const split=(start>0&&text[start-1]!=='\n')||(end<text.length&&text[end-1]!=='\n')
  const step=(direction:number)=>{
    if(!hits.length)return
    const next=position>=0?index+direction:firstAt(hits,start)+(direction<0?-1:0)
    select((next+hits.length)%hits.length)
  }
  const go=(next:number)=>{
    const target=pages[next]
    if(!target)return
    const hit=firstAt(hits,target.start)
    select(hits[hit]<target.end?hit:-1)
    pageTo(next)
    code.current?.focus({preventScroll:true})
  }
  useEffect(()=>{
    const dialog=input.current?.closest('dialog')
    const find=(event:KeyboardEvent)=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f'&&!event.altKey&&!event.shiftKey){
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    dialog?.addEventListener('keydown',find)
    return ()=>dialog?.removeEventListener('keydown',find)
  },[])
  useLayoutEffect(()=>{
    const area=code.current!
    const marked=area.querySelector('mark')
    if(!marked){area.scrollTo(0,0);return}
    // Scroll the source only. The search field must stay visible while typing.
    const align=()=>{
      const box=area.getBoundingClientRect()
      const gutter=area.querySelector('.pom-line > span')?.getBoundingClientRect().width??0
      const hit=marked.getBoundingClientRect()
      area.scrollTop+=hit.top-box.top-Math.max(8,(area.clientHeight-hit.height)/2)
      area.scrollLeft+=hit.left-box.left-Math.max(gutter+8,(area.clientWidth+gutter-hit.width)/2)
    }
    align()
    const resize=new ResizeObserver(align)
    resize.observe(area)
    return ()=>resize.disconnect()
  },[page,position,query,wrap])
  let offset=start
  return <>
    <div className="pom-tools">
      <label className="search"><Search/><input ref={input} type="search" aria-label="Im Quelltext suchen" placeholder="Im Quelltext suchen"
        maxLength={511} value={query} onChange={event=>{search(event.target.value);select(0);pageTo(0)}}
        onKeyDown={event=>{
          if(event.key==='Enter'&&!event.nativeEvent.isComposing){
            event.preventDefault()
            step(event.shiftKey?-1:1)
          }
        }}/></label>
      <span role="status">{!query?'':!hits.length?'Keine Treffer':position<0?number(hits.length)+' Treffer':
        number(index+1)+' von '+number(hits.length)}</span>
      <IconButton label="Vorheriger Treffer" disabled={!hits.length} onClick={()=>step(-1)}><ChevronUp/></IconButton>
      <IconButton label="Nächster Treffer" disabled={!hits.length} onClick={()=>step(1)}><ChevronDown/></IconButton>
      <Button className="secondary" aria-label="Zeilenumbruch" title="Zeilenumbruch" aria-pressed={wrap} onClick={()=>setWrap(!wrap)}>
        <WrapText/><span>Zeilenumbruch</span>
      </Button>
    </div>
    <div className="pom-code" role="region" aria-label="POM-Quelltext" tabIndex={0} ref={code} data-wrap={wrap}
      style={{'--pom-digits':Math.max(2,String(lastLine).length)} as CSSProperties}>
      {lines.map((content,i)=>{
        const from=offset,to=from+content.length
        offset=to+1
        return <div key={line+i} className="pom-line" data-line={line+i}>
          <span aria-hidden="true">{line+i}</span>
          <code>{position>=from&&position<to?
            <>{colored(text,from,position,visible)}<mark aria-current="true">{text.slice(position,position+query.length)}</mark>{colored(text,position+query.length,to,visible)}</>:
            content?colored(text,from,to,visible):'\u00a0'}</code>
        </div>
      })}
    </div>
    <div className="pagination">
      {pages.length===1?<span role="status">{lines.length===1?'1 Zeile':number(lines.length)+' Zeilen'}</span>:<>
        <span role="status">Seite {number(page+1)} von {number(pages.length)} · {line===lastLine?'Zeile '+number(line):'Zeilen '+number(line)+'–'+number(lastLine)}</span>
        <IconButton label="Vorherige Seite" disabled={!page} onClick={()=>go(page-1)}><ArrowLeft/></IconButton>
        <IconButton label="Nächste Seite" disabled={page+1>=pages.length} onClick={()=>go(page+1)}><ArrowRight/></IconButton>
      </>}
    </div>
    <p className="hint">{split&&'Eine lange Zeile läuft über mehrere Seiten. '}Suche auf allen Seiten · Eingabe für den nächsten Treffer, Umschalt + Eingabe für den vorherigen.</p>
  </>
}

export default function PomSource({api,pom:{repo,path,sha256},close}:SourceProps){
  const back=useRef<HTMLButtonElement>(null)
  const [source,show]=useState<Source>()
  const [error,setError]=useState('')
  const [copied,confirm]=useState<boolean>()
  // The parent dialog first calls showModal in its layout effect.
  useEffect(()=>{
    const dialog=back.current?.closest('dialog')
    dialog?.scrollTo(0,0)
    back.current?.focus({preventScroll:true})
  },[])
  useLayoutEffect(()=>{
    const dialog=back.current?.closest('dialog')
    const exit=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!event.isComposing&&!event.defaultPrevented){
        event.preventDefault()
        close()
      }
    }
    dialog?.addEventListener('keydown',exit)
    return ()=>dialog?.removeEventListener('keydown',exit)
  },[close])
  useEffect(()=>{
    const request=new AbortController()
    api.get<Source>('/artifacts/pom-source?'+new URLSearchParams({repo,path,sha256}),request.signal)
      .then(data=>{
        if(request.signal.aborted)return
        if(data.repo!==repo||data.path!==path||data.sha256!==sha256)setError(errors[409])
        else show(data)
      })
      .catch(e=>{
        if(!request.signal.aborted)setError(e instanceof RequestError?errors[e.status]||message(e):message(e))
      })
    return ()=>request.abort()
  },[api,repo,path,sha256])
  const copy=async()=>{
    if(!source)return
    try{await navigator.clipboard.writeText(source.text);confirm(true)}
    catch{confirm(false)}
  }
  return <div className="pom-source">
    <div className="pom-origin">
      <button type="button" ref={back} className="secondary" aria-label="Zurück" title="Zurück" onClick={close}><ArrowLeft/><span>Zurück</span></button>
      <div><strong>{path.split('/').at(-1)}</strong><span>{repo}{source&&' · '+bytes(source.size)+' · '+source.encoding}</span></div>
      {source&&<Button className="secondary" aria-label="Quelltext kopieren" title="Quelltext kopieren" onClick={copy}><Copy/><span>Quelltext kopieren</span></Button>}
    </div>
    {copied===true&&<p role="status" className="pom-feedback hint">Vollständiger Quelltext kopiert.</p>}
    {copied===false&&<ErrorNote text="Kopieren nicht möglich. Prüfe die Berechtigung für die Zwischenablage."/>}
    <details className="pom-meta"><summary>Pfad und SHA-256</summary><code>{path}</code><code>{sha256}</code></details>
    {error?<ErrorNote text={error}/>:source?<Reader source={source}/>:<p role="status">POM wird geladen …</p>}
  </div>
}
