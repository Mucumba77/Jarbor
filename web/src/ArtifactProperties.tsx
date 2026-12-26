import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { FileBox, Pencil, Plus, Tags, Trash2, X } from 'lucide-react'
import { type ArtifactDetail, RequestError, message } from './api'
import { Button, CopyButton, ErrorNote, IconButton, type Workspace } from './shared'
import './properties.css'

const keyError=(value:string)=>!value?'Gib einen Schlüssel ein.':
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(value)?'':'Verwende 1–64 Zeichen aus A–Z, a–z, Ziffern, Punkt, Unterstrich und Bindestrich. Beginne mit einem Buchstaben oder einer Ziffer.'
const valueError=(value:string)=>!value?'Gib einen Wert ein.':
  value.length>256?'Ein Wert darf höchstens 256 Zeichen lang sein.':
  value!==value.trim()||/\p{Cc}/u.test(value)?'Entferne äußere Leerzeichen und Steuerzeichen.':''

export type PropertyQuery={property:string,value:string}

export function PropertyFilter({active,change,close}:{active?:PropertyQuery,change:(next:PropertyQuery)=>void,close:()=>void}){
  const [property,setKey]=useState(active?.property??'')
  const [value,setValue]=useState(active?.value??'')
  const [checked,check]=useState(false)
  const keyIssue=checked?keyError(property):''
  const valueIssue=checked&&value?valueError(value):''
  const apply=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    check(true)
    if(keyError(property)) e.currentTarget.querySelector('input')?.focus()
    else if(value&&valueError(value)) e.currentTarget.querySelectorAll('input')[1].focus()
    else change({property,value})
  }
  return <form className="property-filter" id="property-filter" aria-label="Eigenschaften filtern" onSubmit={apply}
    onKeyDown={e=>{if(e.key==='Escape') close()}}>
    <label>Schlüssel
      <input autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} value={property} onChange={e=>setKey(e.target.value)}
        placeholder="z. B. status" aria-invalid={!!keyIssue} aria-describedby={keyIssue?'key-error':undefined}/>
      {keyIssue&&<span className="property-help" id="key-error">{keyIssue}</span>}
    </label>
    <label>Wert (optional)
      <input autoComplete="off" autoCapitalize="none" spellCheck={false} value={value} onChange={e=>setValue(e.target.value)}
        placeholder="Exakter Wert" aria-invalid={!!valueIssue} aria-describedby="filter-help"/>
      <span className={valueIssue?'property-help':'hint'} id="filter-help">{valueIssue||'Ohne Wert findest du alle Dateien mit diesem Schlüssel.'}</span>
    </label>
    <Button className="primary" type="submit">Filter anwenden</Button>
  </form>
}

export function PropertyList({data,edit,disabled,returning}:{data:ArtifactDetail,edit:()=>void,disabled:boolean,returning:boolean}){
  const entries=Object.entries(data.properties)
  const ref=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(returning){
      ref.current?.focus({preventScroll:true})
      ref.current?.scrollIntoView({block:'nearest'})
    }
  },[returning])
  return <section className="property-list" aria-label="Eigenschaften" ref={ref} tabIndex={-1}>
    <header>
      <h3><Tags/>Eigenschaften</h3>
      {data.canAnnotate&&<Button className="secondary" disabled={disabled} onClick={edit} aria-label="Eigenschaften bearbeiten"><Pencil/>Bearbeiten</Button>}
    </header>
    {!entries.length?<p className="hint">Keine Eigenschaften hinterlegt.</p>:
      <div className="property-values" role="group" aria-label="Schlüssel und Werte" tabIndex={0}>
      {entries.map(([name,values])=><div key={name}>
        <strong>{name}</strong>
        <ul>{values.map((value,i)=><li key={value}>
          <span>{value}</span><CopyButton text={value} compact label={name+' · Wert '+(i+1)+' kopieren'}/>
        </li>)}</ul>
      </div>)}</div>}
  </section>
}

type Row={id:number,name:string,values:{id:number,text:string}[]}
function firstIssue(rows:Row[]){
  const keys=new Set<string>()
  for(const row of rows){
    const keyMessage=keyError(row.name)||(keys.has(row.name)?'Dieser Schlüssel ist bereits vorhanden. Ergänze stattdessen einen Wert.':'')
    if(keyMessage) return {id:row.id,message:keyMessage}
    keys.add(row.name)
    const values=new Set<string>()
    for(const value of row.values){
      const warning=valueError(value.text)||(values.has(value.text)?'Dieser Wert ist für den Schlüssel bereits vorhanden.':'')
      if(warning) return {id:value.id,message:warning}
      values.add(value.text)
    }
  }
}

export function PropertyEditor({workspace:{api,notify},data,exit,locked,setLock}:{
  workspace:Workspace,data:ArtifactDetail,exit:(reload:boolean)=>void,locked:boolean,setLock:(value:boolean)=>void
}){
  const sequence=useRef(0)
  const form=useRef<HTMLFormElement>(null)
  const newValue=(text='')=>({id:++sequence.current,text})
  const newRow=(name='',values=['']):Row=>({id:++sequence.current,name,values:values.map(newValue)})
  const [rows,update]=useState<Row[]>(()=>{
    const entries=Object.entries(data.properties)
    return entries.length?entries.map(([key,values])=>newRow(key,values)):[newRow()]
  })
  const [checked,check]=useState(false)
  const [conflict,stale]=useState(false)
  const [error,setError]=useState('')
  const invalid=firstIssue(rows)
  const issue=checked?invalid:undefined
  const {item}=data
  const pendingFocus=useRef<number|'add'|null>(null)
  useLayoutEffect(()=>{
    const target=pendingFocus.current
    if(target===null)return
    pendingFocus.current=null
    form.current?.querySelector<HTMLElement>(target==='add'?'.property-add':'#prop-'+target)?.focus()
  },[rows])
  useEffect(()=>{
    form.current?.closest('dialog')?.scrollTo(0,0)
    form.current?.querySelector('input')?.focus({preventScroll:true})
  },[])
  useEffect(()=>{
    if(error||conflict) form.current?.querySelector('.error')?.scrollIntoView({block:'nearest'})
  },[error,conflict])
  const patch=(row:Row,change:Partial<Row>)=>{
    update(rows.map(current=>current===row?{...row,...change}:current))
    setError('')
  }
  const submit=async(e:FormEvent)=>{
    e.preventDefault()
    if(locked||conflict) return
    check(true)
    if(invalid){form.current?.querySelector<HTMLInputElement>('#prop-'+invalid.id)?.focus();return}
    const properties=Object.fromEntries(rows.map(row=>[row.name,row.values.map(value=>value.text)]))
    setLock(true)
    setError('')
    try{
      await api.send('PUT','/artifacts/properties',{repo:item.repo,path:item.path,revision:data.propertyRevision,properties})
      notify('Eigenschaften gespeichert.')
      exit(true)
    }catch(error){
      if(error instanceof RequestError&&error.status===409) stale(true)
      else if(error instanceof RequestError&&(error.status===403||error.status===404)){
        notify(message(error))
        exit(true)
      }else setError(message(error))
    }finally{setLock(false)}
  }
  const field=(id:number,label:string,value:string,change:(v:string)=>void)=>{
    const failed=issue?.id===id
    return <div>
      <label htmlFor={'prop-'+id}>{label}</label>
      <input id={'prop-'+id} value={value} onChange={e=>change(e.target.value)} disabled={locked} readOnly={conflict}
        autoComplete="off" autoCapitalize="none" spellCheck={false}
        aria-invalid={failed} aria-describedby={failed?'property-issue':undefined}/>
      {failed&&<span id="property-issue" className="property-help" role="alert">{issue.message}</span>}
    </div>
  }
  return <form className="property-edit" ref={form} onSubmit={submit}>
    <div className="file-location"><FileBox/><div><strong>Artefakt</strong><code>{item.repo}/{item.path}</code></div></div>
    <p className="hint">Bis zu 32 Schlüssel mit je 16 unterschiedlichen Werten à 256 Zeichen. Verwende ein Feld pro Wert, auch wenn dieser ein Komma enthält. Alle Personen mit Leserechten können die Eigenschaften sehen.</p>
    {rows.map((row,i)=><section key={row.id} aria-label={'Eigenschaft '+(i+1)}>
      <div className="property-field">
        {field(row.id,'Schlüssel',row.name,name=>patch(row,{name}))}
        <IconButton className="icon-btn danger" label={'Eigenschaft '+(row.name||i+1)+' entfernen'} disabled={locked||conflict} onClick={()=>{
          pendingFocus.current=rows[i+1]?.id??rows[i-1]?.id??'add'
          update(rows.filter(r=>r!==row))
          setError('')
        }}><Trash2/></IconButton>
      </div>
      {row.values.map((v,j)=><div className="property-field" key={v.id}>
        {field(v.id,'Wert '+(j+1),v.text,text=>patch(row,{values:row.values.map(other=>other===v?{...v,text}:other)}))}
        {row.values.length>1&&<IconButton label={'Wert '+(j+1)+' entfernen'} disabled={locked||conflict} onClick={()=>{
          pendingFocus.current=row.values[j+1]?.id??row.values[j-1]?.id
          patch(row,{values:row.values.filter(value=>value!==v)})
        }}><X/></IconButton>}
      </div>)}
      <Button className="add-value" disabled={locked||conflict||row.values.length>=16} onClick={()=>{
        const value=newValue()
        pendingFocus.current=value.id
        patch(row,{values:[...row.values,value]})
      }}><Plus/>Wert hinzufügen</Button>
    </section>)}
    {!rows.length&&<p className="access-warning">Beim Speichern werden alle Eigenschaften dieses Artefakts entfernt.</p>}
    <Button className="secondary property-add" disabled={locked||conflict||rows.length>=32} onClick={()=>{
      const row=newRow()
      pendingFocus.current=row.id
      update([...rows,row])
      setError('')
    }}><Plus/>Eigenschaft hinzufügen</Button>
    <ErrorNote text={conflict?'Das Artefakt oder seine Eigenschaften wurden zwischenzeitlich geändert. Dein Entwurf ist nicht gespeichert. Beim Neuladen geht er verloren.':error}/>
    <footer>
      {conflict?<Button className="secondary" onClick={()=>exit(true)}>Entwurf verwerfen und neu laden</Button>:<>
        <Button className="secondary" disabled={locked} onClick={()=>exit(false)}>Abbrechen</Button>
        <Button className="primary" type="submit" busy={locked}>Eigenschaften speichern</Button>
      </>}
    </footer>
  </form>
}

