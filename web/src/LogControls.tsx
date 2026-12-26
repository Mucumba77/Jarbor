import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, X } from 'lucide-react'
import { message, RequestError } from './api'
import { Button, number, type Workspace } from './shared'
import './activities.css'

export const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
export const day=(value:string)=>new Date(value+'T00:00:00')


// The inclusive end date ends at the next local midnight, also on 23/25-hour days.
export function parameters(filters:Record<string,string>) {
  const params=new URLSearchParams()
  for(const field of Object.keys(filters)) {
    if(field!=='from'&&field!=='to'&&filters[field])params.set(field,filters[field])
  }
  if(filters.from&&day(filters.from).getUTCFullYear()>0)params.set('from',day(filters.from).toISOString())
  if(filters.to){
    const until=day(filters.to)
    until.setDate(until.getDate()+1)
    if(until.getUTCFullYear()<=9999)params.set('to',until.toISOString())
  }
  return params.toString()
}


export function ExportButton({api,url,filename,label,ariaLabel,disabled=false,error,primary=false,expectedJson}:Pick<Workspace,'api'>&{
  url:string,filename:string,label:string,ariaLabel?:string,primary?:boolean,disabled?:boolean,expectedJson?:unknown,error:(text:string,status?:number)=>void
}){
  const [busy,wait]=useState(false)
  const pending=useRef<AbortController|null>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  const download=async()=>{
    const job=new AbortController()
    pending.current=job
    wait(true)
    error('')
    try{
      const response=await api.request('/api/v1/'+url,{signal:job.signal})
      const blob=await response.blob()
      if(expectedJson!==undefined){
        const actual=JSON.parse(await blob.text())
        if(JSON.stringify(actual)!==JSON.stringify(expectedJson))
          throw new RequestError(409,'Der Vergleich hat sich geändert. Lade ihn erneut, bevor du den JSON-Bericht speicherst.')
      }
      if(job.signal.aborted)return
      const link=document.createElement('a')
      link.href=URL.createObjectURL(blob)
      link.download=filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(()=>URL.revokeObjectURL(link.href),60_000)
    }catch(e){
      if(!job.signal.aborted)error(filename.endsWith('.csv')&&e instanceof RequestError&&e.status===413?
        'Mehr als 10.000 Einträge. Grenze die Suche oder den Zeitraum für den CSV-Export weiter ein.':message(e),
        e instanceof RequestError?e.status:undefined)
    }finally{
      if(!job.signal.aborted)wait(false)
    }
  }
  return <Button className={primary?'primary':'secondary'} aria-label={ariaLabel} disabled={disabled} busy={busy} onClick={download}>
    {!busy&&<Download/>}{label}
  </Button>
}


export function AppliedFilters<T extends string>({active,labels,updated,drop,describe,reset}:{
  active:T[],labels:Record<T,string>,updated:boolean,drop:(key:T)=>void,describe:(key:T)=>string,reset:()=>void
}){
  if(!active.length&&!updated)return null
  return <div className="activity-active">
    {active.map(key=><Button key={key} title={'Filter entfernen · '+labels[key]} onClick={()=>drop(key)}>
      <span>{labels[key]} · {describe(key)}</span><X/>
    </Button>)}
    <Button className="reset" onClick={reset}>Zurücksetzen</Button>
  </div>
}

export function LogPages({cursors,next,go}:{cursors:string[],next?:string|null,go:(stack:string[])=>void}){
  if(!cursors.length&&!next)return null
  return <div className="activity-page">
    <Button className="secondary" disabled={!cursors.length} onClick={()=>go(cursors.slice(0,-1))}><ArrowLeft/>Vorherige Seite</Button>
    <span>Seite {number(cursors.length+1)}</span>
    <Button className="secondary" disabled={!next} onClick={()=>next&&go([...cursors,next])}>Nächste Seite<ArrowRight/></Button>
  </div>
}
