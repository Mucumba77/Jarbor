import { useState, type FormEvent } from 'react'
import { FolderInput, X } from 'lucide-react'
import { validPath } from './api'
import { Button, number } from './shared'
import './advanced-search.css'

const kinds={release:'Releases',snapshot:'Snapshots'}
const sources={local:'Lokale Repositories',remote:'Remote-Cache'}
const sorts={oldest:'Älteste zuerst',name:'Name (A–Z)'}
const units={Byte:1,KiB:1024,MiB:1024**2,GiB:1024**3}
type Unit=keyof typeof units
const unitNames=Object.keys(units) as Unit[]
const fields=['folder','fileName','kind','source','sort','storedFrom','storedTo','minBytes','maxBytes'] as const
type Field=typeof fields[number]
export type AdvancedQuery=Partial<Record<Field,string>>
type Change=(next?:AdvancedQuery)=>void
type Draft=AdvancedQuery & {unit:Unit}
type Errors=Partial<Record<Field,string>>

// Keep both bounds exact when opening a previously applied filter.
function draft(active:AdvancedQuery={}):Draft{
  const bounds=[active.minBytes,active.maxBytes].filter(Boolean).map(Number)
  const unit=bounds.some(n=>n>0)?[...unitNames].reverse().find(u=>bounds.every(n=>n%units[u]===0))!:'MiB'
  const result={...active,unit}
  if(active.minBytes)result.minBytes=String(Number(active.minBytes)/units[unit])
  if(active.maxBytes)result.maxBytes=String(Number(active.maxBytes)/units[unit])
  return result
}

function validate({unit,...values}:Draft,form:HTMLFormElement){
  const errors:Errors={}
  const query:AdvancedQuery={}
  for(const field of fields)if(values[field])query[field]=values[field]
  if(query.folder){
    query.folder=query.folder.replace(/\/$/,'')
    if(!validPath(query.folder))errors.folder='Gib einen relativen Ordner ohne führenden Schrägstrich, Leerzeichen oder Platzhalter an (max. 1.500 Zeichen).'
  }
  if(query.fileName&&!/^[a-zA-Z0-9_+@.~-]{1,512}$/.test(query.fileName))
    errors.fileName='Verwende bis zu 512 Zeichen aus A–Z, a–z, Ziffern und _ + @ . ~ - ohne Pfad oder Platzhalter.'
  for(const field of ['storedFrom','storedTo'] as const){
    const input=form.elements.namedItem(field) as HTMLInputElement
    // Native date controls expose an incomplete calendar date as an empty value.
    if(!input.validity.valid)errors[field]='Gib ein gültiges Datum mit dem Jahr 0001 bis 9999 ein.'
  }
  if(!errors.storedFrom&&!errors.storedTo&&query.storedFrom&&query.storedTo&&query.storedFrom>query.storedTo)
    errors.storedTo='Das Enddatum darf nicht vor dem Anfangsdatum liegen.'
  for(const field of ['minBytes','maxBytes'] as const){
    const value=query[field]
    if(!value)continue
    const bytes=Number(value)*units[unit]
    if(!/^[0-9]+$/.test(value)||!Number.isSafeInteger(bytes))
      errors[field]='Gib eine ganze Zahl von 0 bis '+number(Math.floor(Number.MAX_SAFE_INTEGER/units[unit]))+' '+unit+' ein.'
    else query[field]=String(bytes)
  }
  if(!errors.minBytes&&!errors.maxBytes&&Number(query.minBytes)>Number(query.maxBytes))
    errors.maxBytes='Das Maximum darf nicht kleiner als das Minimum sein.'
  return {query,errors}
}

export function AdvancedSearch({active,change,close,folder}:{
  active?:AdvancedQuery,change:Change,close:()=>void,folder:string
}){
  const [values,set]=useState(()=>draft(active))
  const [issues,report]=useState<Errors>({})
  const update=(name:Field|'unit',value:string)=>{
    set({...values,[name]:value})
    report({})
  }
  const attributes=(name:Field)=>({
    id:'advanced-'+name,name,value:values[name]??'',
    'aria-invalid':!!issues[name],
    'aria-describedby':issues[name]?'advanced-'+name+'-error':undefined
  })
  const feedback=(name:Field)=>issues[name]&&
    <small className="advanced-error" id={'advanced-'+name+'-error'} role="alert">{issues[name]}</small>
  const apply=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const {query,errors}=validate(values,e.currentTarget)
    report(errors)
    const first=fields.find(name=>errors[name])
    if(first)e.currentTarget.querySelector<HTMLInputElement>('#advanced-'+first)?.focus()
    else change(Object.keys(query).length?query:undefined)
  }
  const selection=(name:'kind'|'source'|'sort',label:string,empty:string,choices:Record<string,string>)=>
    <div>
      <label htmlFor={'advanced-'+name}>{label}</label>
      <select {...attributes(name)} onChange={e=>update(name,e.target.value)}>
        <option value="">{empty}</option>
        {Object.entries(choices).map(([key,text])=><option key={key} value={key}>{text}</option>)}
      </select>
    </div>
  return <form id="advanced-filter" className="advanced-filter" aria-label="Weitere Filter"
    autoComplete="off" noValidate onSubmit={apply} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close()}}}>
    <header><div>
      <h2>Weitere Filter</h2>
      <p className="hint">Nur Dateien, die alle aktiven Filter erfüllen, werden berücksichtigt.</p>
    </div></header>
    <div className="advanced-fields">
      <div className="advanced-folder">
        <label htmlFor="advanced-folder">Ordner</label>
        <div className="advanced-path">
          <input {...attributes('folder')} autoFocus spellCheck={false} autoCapitalize="none"
            placeholder="z. B. com/firma" onChange={e=>update('folder',e.target.value)}/>
          {!!folder&&<Button className="secondary" aria-label="Aktueller Ordner" title={'Aktueller Ordner · '+folder}
            onClick={()=>update('folder',folder)}><FolderInput aria-hidden="true"/><span>Aktueller Ordner</span></Button>}
        </div>
        {feedback('folder')}
      </div>
      <div className="advanced-name">
        <label htmlFor="advanced-fileName">Dateiname enthält</label>
        <input {...attributes('fileName')} spellCheck={false} autoCapitalize="none"
          placeholder="z. B. -sources.jar" onChange={e=>update('fileName',e.target.value)}/>
        {feedback('fileName')}
      </div>
      <div className="advanced-selects">
        {selection('kind','Versionstyp','Alle Dateien',kinds)}
        {selection('source','Herkunft','Alle Quellen',{local:'Lokal',remote:'Im Cache'})}
        {selection('sort','Reihenfolge','Neueste zuerst',sorts)}
      </div>
      <fieldset className="advanced-dates">
        <legend>Gespeichert (UTC)</legend>
        <div className="advanced-range">
          {(['storedFrom','storedTo'] as const).map(name=><div key={name}>
            <label htmlFor={'advanced-'+name}>{name==='storedFrom'?'Von':'Bis'}</label>
            <input {...attributes(name)} type="date" min="0001-01-01" max="9999-12-31"
              onChange={e=>update(name,e.target.value)}/>
            {feedback(name)}
          </div>)}
        </div>
      </fieldset>
      <fieldset className="advanced-sizes">
        <legend>Dateigröße</legend>
        <div className="advanced-range">
          {(['minBytes','maxBytes'] as const).map(name=><div key={name}>
            <label htmlFor={'advanced-'+name}>{name==='minBytes'?'Min.':'Max.'}</label>
            <input {...attributes(name)} inputMode="numeric" onChange={e=>update(name,e.target.value)}/>
            {feedback(name)}
          </div>)}
          <div>
            <label htmlFor="advanced-unit">Einheit</label>
            <select id="advanced-unit" value={values.unit} onChange={e=>update('unit',e.target.value)}>
              {unitNames.map(unit=><option key={unit}>{unit}</option>)}
            </select>
          </div>
        </div>
      </fieldset>
    </div>
    <footer>
      <p className="hint">Ordner schließen Unterordner ein. Datum und Größe gelten einschließlich beider Grenzen.</p>
      <div className="advanced-actions">
        <Button className="secondary" onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit">Filter anwenden</Button>
      </div>
    </footer>
  </form>
}

function criterion(name:Field,value:string){
  switch(name){
    case 'folder':return 'Ordner · '+value
    case 'fileName':return 'Dateiname enthält · '+value
    case 'kind':return kinds[value as keyof typeof kinds]
    case 'source':return sources[value as keyof typeof sources]
    case 'sort':return 'Sortierung · '+sorts[value as keyof typeof sorts]
    case 'storedFrom':
    case 'storedTo':return (name==='storedFrom'?'Ab ':'Bis ')+value.split('-').reverse().join('.')+' UTC'
    case 'minBytes':
    case 'maxBytes':{
      const {unit}=draft({[name]:value})
      return (name==='minBytes'?'Mindestens ':'Höchstens ')+number(Number(value)/units[unit])+' '+unit
    }
  }
}

export function AdvancedCriteria({active,change}:{active:AdvancedQuery,change:Change}){
  const remove=(name:Field)=>{
    const next={...active}
    delete next[name]
    change(Object.keys(next).length?next:undefined)
  }
  return <div className="property-applied advanced-applied" role="group" aria-label="Aktive weitere Filter">
    {fields.map(name=>{
      if(!active[name])return null
      const text=criterion(name,active[name])
      return <Button key={name} aria-label={text+' entfernen'} onClick={()=>remove(name)}>
        <span>{text}</span><X aria-hidden="true"/>
      </Button>
    })}
    <Button className="remove-advanced" onClick={()=>change()}>Weitere Filter entfernen</Button>
  </div>
}
