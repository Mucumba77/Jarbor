import { useState, useRef, useEffect, useLayoutEffect, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { AlertCircle, Check, Cloud, Copy, HardDrive, Layers, LoaderCircle, Search, X, type LucideIcon } from 'lucide-react'
import type {Overview, RepoType, Session} from './api'

export type Workspace = {
  api: Session
  info: Overview
  refresh: () => void
  notify: (text:string) => void
}
export const repoTypes = {local:'Lokal', remote:'Remote', virtual:'Virtuell'}
export const policyNames = {release:'Releases', snapshot:'Snapshots', mixed:'Gemischt'}
export const roleNames = {admin:'Administrator', deploy:'Schreibzugriff', read:'Lesezugriff', scoped:'Individuell'}
export const repoIcons = {local:HardDrive, remote:Cloud, virtual:Layers}
export const number = (n:number) => n.toLocaleString('de-DE')
export function bytes(value:number) {
  const idx = value > 0 ? Math.min(5,Math.floor(Math.log(value)/Math.log(1024))) : 0
  return (value/1024**idx).toLocaleString('de-DE',{maximumFractionDigits:1}) + ' ' + ['B','KiB','MiB','GiB','TiB','PiB'][idx]
}
const stamp = new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'medium'})
export const date = (value:string) => value ? stamp.format(new Date(value)) : '–'

export function RepoMark({type}:{type:RepoType}) {
  const Icon = repoIcons[type]
  return <span className={'mark '+type}><Icon size={18}/></span>
}
export function Button({busy=false,children,disabled,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{busy?:boolean}) {
  return <button type="button" disabled={busy || disabled} {...props}>
    {busy && <LoaderCircle className="spin"/>}{children}
  </button>
}
export function IconButton({label,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}) {
  return <button type="button" aria-label={label} title={label} className="icon-btn" {...props}/>
}
export function CopyButton({text,label='Kopieren',compact=false}:{text:string,label?:string,compact?:boolean}) {
  const [copied, setCopied] = useState(false)
  const [failed,setFailed] = useState(false)
  useEffect(()=>{
    if (!copied) return
    const id = setTimeout(()=>setCopied(false),1800)
    return ()=>clearTimeout(id)
  },[copied])
  const copy = async ()=>{
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch { setFailed(true) }
  }
  return <>
    <button type="button" title={copied?'Kopiert':label} aria-label={copied?'Kopiert':label} onClick={copy} className={(compact?'icon-btn':'secondary')+(copied?' copied':'')}>
      {copied?<Check/>:<Copy/>}{!compact && (copied?'Kopiert':label)}
    </button>
    {failed && <Dialog title="Manuell kopieren" close={()=>setFailed(false)}>
      <p>Der Browser erlaubt keinen Zugriff auf die Zwischenablage. Den markierten Inhalt kannst du mit der Tastatur kopieren.</p>
      <textarea className="mono" aria-label="Inhalt" readOnly rows={5} value={text} autoFocus onFocus={e=>e.target.select()}/>
    </Dialog>}
  </>
}
export function ErrorNote({text}:{text:string}) {
  return text ? <div className="error" role="alert"><AlertCircle size={17}/><span>{text}</span></div> : null
}
export function Dialog({title,close,children,wide=false,locked=false}:{
  title:string, close:()=>void, children:ReactNode, wide?:boolean, locked?:boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close while mounted so the browser can restore focus to the opener.
  useLayoutEffect(()=>{
    const dialog = ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-label={title} className={wide?'wide':''} onCancel={e=>{e.preventDefault(); if(!locked) close()}}
    onClick={e=>{if(e.target===ref.current && !locked) close()}}>
    <div className="dialog-inner">
      <header className="row"><h2>{title}</h2><IconButton label="Schließen" onClick={close} disabled={locked}><X/></IconButton></header>
      {children}
    </div>
  </dialog>
}
export function SearchBox({value,change,label,placeholder=label,maxLength}:{value:string,change:(value:string)=>void,label:string,placeholder?:string,maxLength?:number}) {
  return <label className="search"><Search/><input type="search" aria-label={label} placeholder={placeholder} maxLength={maxLength} value={value} onChange={e=>change(e.target.value)}/></label>
}
export function Empty({icon:Icon,title,children}:{icon:LucideIcon,title:string,children?:ReactNode}) {
  return <div className="empty"><Icon size={28}/><h3>{title}</h3>{children}</div>
}
export function Heading({title,subtitle,children}:{title:string,subtitle:string,children?:ReactNode}) {
  const heading=useRef<HTMLHeadingElement>(null)
  useLayoutEffect(()=>{
    // The navigation effect may have run while Suspense was still showing the loader.
    const active=document.activeElement
    if(!document.querySelector('dialog[open]') && (active===document.body || active?.closest('#navigation')))
      heading.current?.focus({preventScroll:true})
  },[])
  return <header className="page-heading"><div><h1 ref={heading} tabIndex={-1}>{title}</h1><p>{subtitle}</p></div>{children}</header>
}
