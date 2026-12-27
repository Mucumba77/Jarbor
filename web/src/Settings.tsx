import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowLeft,ArrowRight,Building2,Check,CheckCircle2,FileKey2,History,Info,LockKeyhole,Network,Plus,RotateCcw,ShieldCheck,X} from 'lucide-react'
import {message,RequestError} from './api'
import {useIntent} from './Guide'
import {Button,CopyButton,Dialog,Empty,ErrorNote,Heading,IconButton,date,type Workspace} from './shared'
import './settings.css'

type Certificate={name:string,managed:boolean,expires:string|null,subject:string,fingerprint:string}
type Values={values:Record<string,string>,hasSecret:boolean,certificates:Certificate[]}
type Entry={revision:string,time:string|null,actor:string,fields:string[]}
type Model={revision:string,pending:boolean,active:Values,saved:Values,locked:string[],https:boolean,
  tlsExpires:string|null,groups:string[],repositories:string[],history:Entry[]}
type Preview={ticket:string,pending:boolean,warnings:string[],changes:{field:string,before:string,after:string}[]}
type Mapping={external:string,local:string}
type Draft={inputs:Record<string,string>,add:Record<string,string>,remove:string[],enabled:boolean,secret?:string,mapping:Mapping[]}
const sections={
  network:{label:'Netzwerk',icon:Network,title:'Netzwerk und Quellen',
    text:'Lege fest, wo Jarbor erreichbar ist und welche Ziele der Server ansprechen darf.'},
  certificates:{label:'Zertifikate',icon:FileKey2,title:'Zertifikate',
    text:'Verwalte öffentliche Zertifikate für ausgehende HTTPS-Verbindungen. Du wählst das Profil später je Verbindung aus.'},
  oidc:{label:'Firmenanmeldung',icon:Building2,title:'Firmenanmeldung',
    text:'Verbinde Jarbor über OpenID Connect mit einem Anbieter. Die lokale Anmeldung bleibt verfügbar.'},
  release:{label:'Freigaben',icon:ShieldCheck,title:'Freigaben für Builds',
    text:'Schütze lokale Ziele vor direkten Uploads. Wer hier veröffentlichen will, braucht einen geprüften Build.'}
}
type Area=keyof typeof sections
const order=Object.keys(sections) as Area[]
const labels:Record<string,string>={
  DEPOT_BIND:'Bindeadresse',DEPOT_PORT:'Port',DEPOT_HOSTS:'Maven-Quellen',DEPOT_PRIVATE_GROUPS:'Interne Maven-Gruppen',
  DEPOT_PRIVATE_HOSTS:'Interne Ziele',DEPOT_PROXIES:'HTTP-Proxys',DEPOT_WEBHOOK_HOSTS:'Webhook-Ziele',
  DEPOT_RELEASE_REPOS:'Geschützte Repositories',DEPOT_DENIED_LICENSES:'Ausgeschlossene Lizenzen',DEPOT_SCAN_DAYS:'Gültigkeit in Tagen',
  DEPOT_OIDC_ISSUER:'Aussteller (Issuer)',DEPOT_OIDC_ORIGIN:'Öffentliche Jarbor-Adresse',DEPOT_OIDC_CLIENT_ID:'Client-ID',
  DEPOT_OIDC_CERTIFICATE:'Zertifikatsprofil',DEPOT_OIDC_GROUPS:'Gruppenzuordnung',DEPOT_OIDC_SECRET:'Client-Geheimnis'
}
const csv=(value:string)=>value.split(/[,\r\n]/).map(s=>s.trim()).filter(Boolean)
const lists=new Set(['HOSTS','PRIVATE_GROUPS','PRIVATE_HOSTS','PROXIES','WEBHOOK_HOSTS','DENIED_LICENSES'])
const label=(key:string)=>labels[key]??key
function areaOf(key:string):Area{
  if(key.startsWith('DEPOT_OIDC_'))return 'oidc'
  if(['DEPOT_RELEASE_REPOS','DEPOT_SCAN_DAYS','DEPOT_DENIED_LICENSES'].includes(key))return 'release'
  return key.endsWith('.pem')?'certificates':'network'
}
function initial(saved:Values):Draft{
  let mapping:Mapping[]=[]
  try{
    const groups:unknown=JSON.parse(saved.values.DEPOT_OIDC_GROUPS||'{}')
    if(groups&&typeof groups==='object'&&!Array.isArray(groups)){
      const entries=Object.entries(groups)
      if(entries.length<=100&&entries.every(([,local])=>typeof local==='string'))
        mapping=entries.map(([external,local])=>({external,local}))
    }
  }catch{/* An invalid externally provided mapping is reported by the server during the check. */}
  return {inputs:{},add:{},remove:[],mapping,enabled:!!saved.values.DEPOT_OIDC_ISSUER}
}
function display(key:string,value:string){
  if(key==='DEPOT_OIDC_GROUPS'&&value.startsWith('{')){
    try{return Object.entries(JSON.parse(value)).map(([from,to])=>from+' → '+to).join('\n')||'Keine Zuordnung'}catch{return value}
  }
  return value||'Nicht gesetzt'
}
function Note({title,children,tone}:{title:string,children?:ReactNode,tone?:'success'|'warning'}){
  return <div className="settings-note" data-tone={tone}>{tone==='success'?<CheckCircle2/>:<Info/>}
    <div><strong>{title}</strong>{children&&<p>{children}</p>}</div></div>
}

type FormProps={model:Model,draft:Draft,patch:(delta:Partial<Draft>)=>void}
function Field({field,form:{draft,patch,model},hint,placeholder,range,wide=false,children}:{
  field:string,form:FormProps,hint:string,placeholder?:string,range?:[number,number],wide?:boolean,children?:ReactNode
}){
  const key='DEPOT_'+field,locked=model.locked.includes(key),saved=model.saved.values[key]||'',active=model.active.values[key]||''
  const value=draft.inputs[key]??(lists.has(field)?csv(saved).join('\n'):saved)
  const props={id:key,value,disabled:locked,'aria-describedby':key+'-hint',spellCheck:false,autoComplete:'off',
    onChange:(e:{currentTarget:{value:string}})=>patch({inputs:{...draft.inputs,[key]:e.currentTarget.value}})}
  return <div className={'settings-field'+(wide?' settings-wide':'')}>
    <label htmlFor={key}>{label(key)}{locked&&<span className="settings-lock"><LockKeyhole/>Extern festgelegt</span>}</label>
    {children?<select {...props}>{children}</select>:lists.has(field)?
      <textarea {...props} placeholder={placeholder} rows={3}/>:
      <input {...props} placeholder={placeholder} type={range?'number':'text'} min={range?.[0]} max={range?.[1]}/>}
    <p className="hint" id={key+'-hint'}>{hint}{locked&&<> Vorgabe durch <code>{key}</code>.</>}
      {saved!==active&&<> Derzeit aktiv · <code>{display(key,active)}</code></>}</p>
  </div>
}
function NetworkFields({form}:{form:FormProps}){
  return <div className="settings-fields">
    <Field form={form} field="BIND" hint="IP-Adresse oder localhost. Mit 127.0.0.1 bleibt Jarbor nur lokal erreichbar."/>
    <Field form={form} field="PORT" range={[1,65535]} hint="Nach dem Neustart gilt die neue Adresse für Browser und Builds."/>
    <p className="hint settings-wide">Ein Eintrag pro Zeile. Gib Hosts ohne Pfad und Schema an, bei abweichendem Port mit Portnummer.</p>
    <Field form={form} field="HOSTS" placeholder="repo.maven.apache.org" hint="Zulässige HTTPS-Hosts für entfernte Repositories."/>
    <Field form={form} field="PRIVATE_GROUPS" placeholder="com.firma" hint="Jarbor fragt diese Maven-Gruppen nicht bei entfernten Quellen ab."/>
    <Field form={form} field="WEBHOOK_HOSTS" placeholder="ci.example.org" hint="Zulässige HTTPS-Empfänger für Webhooks."/>
    <Field form={form} field="PRIVATE_HOSTS" placeholder="repo.intern:8443" hint="Interne Adressen zusätzlich für Maven, Webhooks oder die Firmenanmeldung erlauben."/>
    <Field form={form} field="PROXIES" wide placeholder="http://proxy.intern:8080" hint="HTTP-Adresse mit Port und ohne Zugangsdaten. Die Zuordnung erfolgt je Repository."/>
  </div>
}
function ReleaseFields({form}:{form:FormProps}){
  const {model,draft,patch}=form,key='DEPOT_RELEASE_REPOS'
  const selected=csv(draft.inputs[key]??model.saved.values[key]??'')
  const options=Array.from(new Set([...model.repositories,...csv(model.saved.values[key]||'')]))
  const locked=model.locked.includes(key)
  return <>
    <div className="settings-field">
      <h3>Geschützte Repositories{locked&&<span className="settings-lock"><LockKeyhole/>Extern festgelegt</span>}</h3>
      <p className="hint">Lege die Dateien zuerst in einer separaten Quelle ab. Auch Kopieren, Verschieben und Wiederherstellen ins geschützte Ziel sind gesperrt.</p>
      {options.length?<div className="settings-choices" role="group" aria-label="Geschützte Repositories">
        {options.map(repo=><label key={repo}><input type="checkbox" checked={selected.includes(repo)} disabled={locked}
          onChange={e=>patch({inputs:{...draft.inputs,[key]:(e.target.checked?[...selected,repo]:selected.filter(r=>r!==repo)).join(',')}})}/>
          <span>{repo}{!model.repositories.includes(repo)&&' · nicht verfügbar'}</span></label>)}
      </div>:<p>Es gibt noch kein lokales Ziel. <a href="#repositories">Repositories öffnen</a></p>}
      {model.active.values[key]!==model.saved.values[key]&&<p className="hint">Derzeit geschützt · {model.active.values[key]||'Keine Ziele'}</p>}
    </div>
    <div className="settings-fields">
      <Field form={form} field="SCAN_DAYS" range={[1,365]} hint="1 bis 365 Tage ab Prüfung. Danach ist ein neuer Bericht erforderlich."/>
      <Field form={form} field="DENIED_LICENSES" placeholder="GPL-3.0-only" hint="Eine Lizenzkennung pro Zeile. Leere oder ungeklärte Lizenzangaben sperren die Freigabe immer."/>
    </div>
    <Note title="Für jede Build-Ausgabe gilt">Ein externer Prüfbericht zur SHA-256 ist erforderlich. Hohe, kritische oder unbekannte Schweregrade verhindern die Freigabe. Bereits veröffentlichte Dateien bleiben abrufbar.</Note>
  </>
}
function CertificateFields({form,reading}:{form:FormProps,reading:(active:boolean)=>void}){
  const {model,draft,patch}=form
  const [error,fail]=useState('')
  async function add(file:File){
    fail('')
    reading(true)
    try{
      if(file.size>32768||!file.size)throw Error('Wähle eine PEM-Datei mit höchstens 32 KiB.')
      if(!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,79}\.pem$/.test(file.name)||/^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(file.name))
        throw Error('Verwende einen gültigen Dateinamen mit bis zu 80 Buchstaben, Zahlen, Punkten, Bindestrichen oder Unterstrichen und der Endung .pem.')
      if(model.saved.certificates.filter(c=>c.managed).length-draft.remove.length+Object.keys(draft.add).length>=16)
        throw Error('Jarbor kann höchstens 16 Zertifikatsprofile verwalten.')
      if(model.saved.certificates.some(c=>c.name.toLowerCase()===file.name.toLowerCase())||
        Object.keys(draft.add).some(n=>n.toLowerCase()===file.name.toLowerCase()))
        throw Error('Der Profilname ist bereits belegt. Wähle einen anderen Dateinamen.')
      const pem=(await file.text()).trim()
      if(!/^-----BEGIN CERTIFICATE-----\s+[a-zA-Z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem))
        throw Error('Nur ein einzelnes öffentliches PEM-Zertifikat ist zulässig. Keine privaten Schlüssel hochladen.')
      patch({add:{...draft.add,[file.name]:pem}})
    }catch(e){fail(message(e))}
    finally{reading(false)}
  }
  return <>
    <Note title={model.https?'HTTPS für Jarbor aktiv':'Jarbor läuft über HTTP'}>
      {model.tlsExpires&&<>Serverzertifikat gültig bis {date(model.tlsExpires)}. </>}
      Das Serverzertifikat und den privaten Schlüssel verwaltest du auf dem Server. <a href="#operations?action=https">HTTPS einrichten</a>
    </Note>
    <div className="settings-field">
      <label htmlFor="settings-pem">Öffentliches Zertifikat hinzufügen</label>
      <input type="file" id="settings-pem" accept=".pem" aria-describedby="settings-pem-hint" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void add(file)
      }}/>
      <p className="hint" id="settings-pem-hint">Eine PEM-Datei bis 32 KiB, ohne privaten Schlüssel. Prüfe die Herkunft, bevor du das Profil verwendest.</p>
      <ErrorNote text={error}/>
    </div>
    <ul className="settings-certs">
      {Object.keys(draft.add).map(name=><li key={name}><div><h3>{name}</h3><p>Neu · noch nicht gespeichert</p></div>
        <Button className="secondary" onClick={()=>{const add={...draft.add};delete add[name];patch({add})}}>Verwerfen</Button></li>)}
      {model.saved.certificates.map(c=>{
        const removing=draft.remove.includes(c.name)
        return <li key={c.name}>
          <div><h3>{c.name}</h3><p>{c.subject}</p>
            <p>{removing?'Entfernung vorgemerkt':!c.managed?'Extern verwaltet':model.active.certificates.some(a=>a.name===c.name)?'Aktiv':'Nach Neustart verfügbar'}
            {c.expires&&' · Ablauf '+date(c.expires)}</p>{c.fingerprint&&<><p>SHA-256</p><code>{c.fingerprint}</code></>}
          </div>
          {c.managed&&<Button className="secondary" onClick={()=>patch({remove:removing?draft.remove.filter(n=>n!==c.name):[...draft.remove,c.name]})}>
            {removing?'Behalten':'Entfernen'}</Button>}
        </li>
      })}
    </ul>
    {model.active.certificates.filter(c=>!model.saved.certificates.some(s=>s.name===c.name)).map(c=>
      <p className="hint" key={c.name}>{c.name} ist noch bis zum Neustart aktiv.</p>)}
  </>
}

function OidcFields({form}:{form:FormProps}){
  const {model,draft,patch}=form
  const get=(field:string)=>draft.inputs[field]??model.saved.values[field]??''
  const locked=(field:string)=>model.locked.includes('DEPOT_OIDC_'+field)
  const profiles=model.saved.certificates.map(c=>c.name).filter(n=>!draft.remove.includes(n)).concat(Object.keys(draft.add))
  const selected=get('DEPOT_OIDC_CERTIFICATE')
  const origin=get('DEPOT_OIDC_ORIGIN').trim()
  const url=origin?origin+'/api/v1/auth/oidc/callback':''
  const setPair=(i:number,change:Partial<Mapping>)=>patch({mapping:draft.mapping.map((m,n)=>n===i?{...m,...change}:m)})
  const enabled=!!model.active.values.DEPOT_OIDC_ISSUER
  return <>
    <div className="settings-choices">
      <label><input type="checkbox" checked={draft.enabled} disabled={locked('ISSUER')}
        onChange={e=>patch({enabled:e.target.checked,secret:undefined})}/>
        <span>Firmenanmeldung aktivieren{locked('ISSUER')&&' · extern festgelegt'}</span>
      </label>
    </div>
    {!draft.enabled?
      <Note title={enabled?'Nach dem Neustart nur lokale Anmeldung':'Anmeldung mit Benutzername und Passwort'} tone={enabled?'warning':undefined}>
        {model.saved.values.DEPOT_OIDC_ISSUER?'Beim Speichern wird das von Jarbor verwaltete Client-Geheimnis entfernt. Prüfe deinen lokalen Zugang.':
        'Für die Firmenanmeldung brauchst du einen OpenID-Connect-Anbieter, einen Webclient und mindestens eine lokale Gruppe.'}
      </Note>:<>
      <div className="settings-fields">
        <Field form={form} field="OIDC_ISSUER" placeholder="https://login.example.org/realms/firma" hint="HTTPS-Adresse des Anbieters ohne abschließenden Schrägstrich."/>
        <Field form={form} field="OIDC_ORIGIN" placeholder="https://jarbor.example.org" hint="Adresse ohne Pfad. Leer lassen für die Serveradresse."/>
        <Field form={form} field="OIDC_CLIENT_ID" placeholder="jarbor" hint="Kennung des vertraulichen Webclients beim Anbieter."/>
        <div className="settings-field">
          <label htmlFor="settings-secret">Client-Geheimnis{locked('SECRET')&&<span className="settings-lock"><LockKeyhole/>Extern festgelegt</span>}</label>
          <input id="settings-secret" type="password" autoComplete="new-password" value={draft.secret??''} disabled={locked('SECRET')}
            onChange={e=>patch({secret:e.currentTarget.value||undefined})} aria-describedby="settings-secret-hint"/>
          <p className="hint" id="settings-secret-hint">{model.saved.hasSecret?'Hinterlegt. Bei einem Wechsel des Anbieters, der Client-ID oder des Zertifikatsprofils neu angeben.':'Trage das vom Anbieter erzeugte Geheimnis ein.'}</p>
        </div>
        <Field form={form} field="OIDC_CERTIFICATE" wide hint="Vertrauen für die HTTPS-Verbindung zum Anbieter. Interne Adressen zusätzlich im Netzwerk erlauben.">
          <option value="">Standard des Systems</option>
          {!!selected&&!profiles.includes(selected)&&<option value={selected}>{selected} · nicht verfügbar</option>}
          {profiles.map(name=><option key={name}>{name}</option>)}
        </Field>
      </div>
      <Note title="Rücksprungadresse des Webclients">
        {url?<><code>{url}</code> <CopyButton text={url} label="Rücksprungadresse kopieren" compact/></>:
          <>An die Serveradresse <code>/api/v1/auth/oidc/callback</code> anhängen. Trage für eine feste Adresse oben den öffentlichen Ursprung ein.</>}
      </Note>
      <div className="settings-field settings-wide">
        <h3>Gruppenzuordnung{locked('GROUPS')&&<span className="settings-lock"><LockKeyhole/>Extern festgelegt</span>}</h3>
        <p className="hint">Nur zugeordnete Gruppen erhalten Zugriff. Verwende den exakten Gruppennamen aus dem ID-Token.</p>
        {!model.groups.length&&<p>Lege zuerst eine <a href="#groups">lokale Gruppe</a> an.</p>}
        {draft.mapping.map((m,i)=><div className="settings-mapping" key={i}>
          <input aria-label={'Externe Gruppe '+(i+1)} placeholder="Externe Gruppe" disabled={locked('GROUPS')} spellCheck={false}
            value={m.external} onChange={e=>setPair(i,{external:e.currentTarget.value})}/>
          <select aria-label={'Jarbor-Gruppe '+(i+1)} value={m.local} onChange={e=>setPair(i,{local:e.currentTarget.value})} disabled={locked('GROUPS')}>
            <option value="">Jarbor-Gruppe wählen</option>
            {m.local&&!model.groups.includes(m.local)&&<option value={m.local}>{m.local} · fehlt</option>}
            {model.groups.map(name=><option key={name}>{name}</option>)}
          </select>
          {!locked('GROUPS')&&<IconButton label={'Zuordnung '+(i+1)+' entfernen'} onClick={()=>patch({mapping:draft.mapping.filter((_,n)=>n!==i)})}><X/></IconButton>}
        </div>)}
        {!locked('GROUPS')&&<Button className="secondary" disabled={!model.groups.length||draft.mapping.length>=100}
          onClick={()=>patch({mapping:[...draft.mapping,{external:'',local:''}]})}><Plus/>Gruppe zuordnen</Button>}
      </div>
    </>}
  </>
}

function changes(model:Model,draft:Draft){
  const patch:Record<string,string>={}
  for(const [key,value] of Object.entries(draft.inputs)){
    if(key.startsWith('DEPOT_OIDC_')&&!draft.enabled)continue
    patch[key]=lists.has(key.slice(6))?csv(value).join(','):value.trim()
  }
  if(!draft.enabled)patch.DEPOT_OIDC_ISSUER=''
  if(draft.enabled&&JSON.stringify(draft.mapping)!==JSON.stringify(initial(model.saved).mapping))
    patch.DEPOT_OIDC_GROUPS=JSON.stringify(Object.fromEntries(draft.mapping.map(m=>[m.external,m.local])))
  for(const key of Object.keys(patch))
    if(patch[key]===(model.saved.values[key]||'')||model.locked.includes(key))delete patch[key]
  return patch
}

const stamp=(item:Entry)=>item.time?date(item.time)+' · '+item.revision.slice(0,8):'Ausgangsstand'
function HistoryList({model,dirty,restore}:{model:Model,dirty:boolean,restore:(entry:Entry)=>void}){
  return <>
    <p>Frühere Stände kannst du vor der Übernahme prüfen. Die Rücknahme erzeugt einen neuen Eintrag.</p>
    {dirty&&<Note title="Ungespeicherte Eingaben" tone="warning">Speichere oder verwirf deine Eingaben vor der Rücknahme.</Note>}
    <ol className="settings-history">{model.history.map(item=><li key={item.revision}>
      <div id={'entry-'+item.revision}><h3>{stamp(item)} · {item.actor}</h3>
        <p>{item.fields.map(label).join(', ')}</p>
      </div>
      {item.revision===model.revision?<span className="tag">Gespeichert</span>:
        <Button className="secondary" aria-describedby={'entry-'+item.revision} disabled={dirty} onClick={()=>restore(item)}>Rücknahme prüfen</Button>}
    </li>)}</ol>
  </>
}
function Review({result,restore}:{result:Preview,restore?:Entry}){
  return <>
    {restore&&<p>Stand · {stamp(restore)} · {restore.actor}</p>}
    <Note tone="success" title={result.changes.length?'Konfiguration geprüft':'Keine Änderungen'}>
      {result.pending?'Der gespeicherte Stand wird erst nach einem Neustart des Dienstes aktiv.':
        result.changes.length?'Der neue Stand entspricht der laufenden Konfiguration.':'Die Eingaben stimmen mit dem gespeicherten Stand überein.'}
      {' '}Die Prüfung testet keine externen Verbindungen.
    </Note>
    {result.warnings.map((w,i)=><Note key={i} title={w} tone="warning"/>)}
    {!!result.changes.length&&<ul className="settings-diff">{result.changes.map(({field,before,after},i)=><li key={i}>
      <h3>{label(field)}</h3>
      <div className="settings-values">
        <div><span>Gespeichert</span><code>{display(field,before)}</code></div>
        <div><span>Vorgesehen</span><code>{display(field,after)}</code></div>
      </div>
    </li>)}</ul>}
  </>
}

type Stage='history'|'check'|'discard'|'reload'|'leave'|'done'
function Editor({initialModel,workspace}:{initialModel:Model,workspace:Workspace}){
  const {api,notify,refresh}=workspace
  const [model,install]=useState(initialModel)
  const [draft,edit]=useState(()=>initial(initialModel.saved))
  const [area,select]=useState<Area>('network')
  const [wizard,guide]=useState(false)
  const [stage,open]=useState<Stage>()
  const [preview,setPreview]=useState<Preview>()
  const [restore,setRestore]=useState<Entry>()
  const [error,fail]=useState('')
  const [stale,conflict]=useState(false)
  const [busy,wait]=useState(false)
  const [reading,read]=useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const lastInfo=useRef(workspace.info)
  const next=useRef('')
  const patch=changes(model,draft)
  const areas=new Set(Object.keys(patch).map(areaOf))
  if(Object.keys(draft.add).length||draft.remove.length)areas.add('certificates')
  if(draft.secret||draft.enabled!==!!model.saved.values.DEPOT_OIDC_ISSUER)areas.add('oidc')
  const dirty=areas.size>0
  const form:FormProps={model,draft,patch:delta=>edit(current=>({...current,...delta}))}
  const index=order.indexOf(area)
  const entry=model.history[0]

  useEffect(()=>{
    // The global refresh updates workspace.info. Never replace an open draft with a late response.
    if(lastInfo.current===workspace.info)return
    lastInfo.current=workspace.info
    if(dirty||stage||reading){
      if(dirty)notify('Deine Eingaben bleiben erhalten. Die Prüfung gleicht den gespeicherten Stand ab.')
      return
    }
    const request=new AbortController()
    api.get<Model>('/settings',request.signal)
      .then(data=>{
        if(!request.signal.aborted){install(data);edit(initial(data.saved))}
      })
      .catch(e=>{if(!request.signal.aborted)notify(message(e))})
    return ()=>request.abort()
  },[workspace.info,api,dirty,stage,reading,notify,draft])

  function show(nextArea:Area){
    select(nextArea)
    requestAnimationFrame(()=>heading.current?.focus())
  }
  function dialog(target?:Stage){fail('');conflict(false);open(target)}
  function mode(setup:boolean){guide(setup);show(setup?'network':area)}
  useIntent('settings',action=>{
    if(action==='setup')mode(true)
    if(action==='history')dialog('history')
    if(Object.hasOwn(sections,action)){guide(false);show(action as Area)}
  },!stage&&!busy&&!reading)
  useEffect(()=>{
    if(!dirty)return
    function confirm(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true}
    function navigate(e:MouseEvent){
      if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||!(e.target instanceof Element))return
      const href=e.target.closest('a')?.getAttribute('href')
      if(!href?.startsWith('#')||href.startsWith('#settings')||href==='#content')return
      e.preventDefault()
      if(!stage){next.current=href;dialog('leave')}
    }
    window.addEventListener('beforeunload',confirm)
    document.addEventListener('click',navigate,true)
    return ()=>{window.removeEventListener('beforeunload',confirm);document.removeEventListener('click',navigate,true)}
  },[dirty,stage])

  function finish(data:Model){
    install(data);edit(initial(data.saved));setPreview(undefined)
    if(wizard&&!restore){guide(false);dialog('done')}
    else{
      dialog()
      notify(data.pending?'Gespeichert. Jarbor für die Übernahme neu starten.':'Gespeicherter und aktiver Stand stimmen überein.')
    }
    refresh()
  }
  function failure(e:unknown){
    conflict(e instanceof RequestError&&e.status===409);fail(message(e))
  }
  async function check(item?:Entry){
    setRestore(item);setPreview(undefined);dialog('check')
    if(!item&&draft.enabled){
      const issuer=draft.inputs.DEPOT_OIDC_ISSUER??model.saved.values.DEPOT_OIDC_ISSUER
      if(!issuer?.trim()){fail('Firmenanmeldung · Gib die Adresse des Ausstellers an oder deaktiviere die Firmenanmeldung.');return}
      if(!draft.mapping.length||draft.mapping.some(m=>!m.external.trim()||!m.local)||new Set(draft.mapping.map(m=>m.external)).size!==draft.mapping.length){
        fail('Firmenanmeldung · Vervollständige die Gruppenzuordnung. Jeder externe Gruppenname darf nur einmal vorkommen.');return
      }
    }
    wait(true)
    try{
      const data=item?{restore:item.revision}:{changes:patch,secret:draft.enabled?draft.secret:undefined,addCertificates:draft.add,removeCertificates:draft.remove}
      setPreview(await api.send<Preview>('POST','/settings/preview',{revision:model.revision,...data}))
    }catch(e){failure(e)}
    finally{wait(false)}
  }
  async function submit(){
    if(!preview?.ticket||busy||error)return
    wait(true)
    try{finish(await api.send<Model>('POST','/settings/apply',{ticket:preview.ticket}))}
    catch(e){failure(e)}
    finally{wait(false)}
  }
  async function reload(){
    wait(true)
    try{
      const updated=await api.get<Model>('/settings')
      install(updated);edit(initial(updated.saved));dialog();show(area)
    }catch(e){fail(message(e))}
    finally{wait(false)}
  }
  const headingText=wizard?'Jarbor einrichten':'Einstellungen'
  const cancel=()=>dialog(stage==='check'&&restore?'history':undefined)
  return <>
    <Heading title={headingText} subtitle={wizard?'Prüfe die vier Bereiche. Du kannst alle Vorgaben beibehalten und später anpassen.':
      'Änderungen werden vor dem Speichern geprüft und beim nächsten Dienststart übernommen.'}>
      <Button className="secondary" disabled={reading} onClick={()=>mode(!wizard)}>
        {wizard?'Assistent verlassen':'Einrichtung starten'}
      </Button>
    </Heading>
    <div className="panel settings">
      <header className="settings-bar">
        <span className={'tag'+(model.pending?' warning':'')}>{model.pending?<RotateCcw/>:<CheckCircle2/>}
          {model.pending?'Neustart ausstehend':'Konfiguration aktiv'}</span>
        <span role="status">{dirty?'Ungespeicherte Eingaben':entry?.time?'Gespeichert am '+date(entry.time):'Ausgangsstand'}</span>
        <Button className="secondary" disabled={reading} onClick={()=>dialog('history')}><History/>Verlauf</Button>
      </header>
      <div className="settings-layout">
        {wizard?<ol className="settings-steps" aria-label="Einrichtung">
          {order.map((id,i)=><li key={id} aria-current={area===id?'step':undefined} data-done={i<index}>
            <Button disabled={reading} onClick={()=>show(id)}><span>{i<index?<Check/>:i+1}</span>{sections[id].label}</Button>
          </li>)}
        </ol>:<nav className="settings-nav" aria-label="Einstellungsbereiche">
          {order.map(id=>{
            const {icon:Icon,label}=sections[id]
            return <Button key={id} aria-current={area===id?true:undefined} disabled={reading} onClick={()=>show(id)}>
              <Icon/><span>{label}</span>{areas.has(id)&&<i className="settings-changed"><span className="sr-only">Geändert</span></i>}
            </Button>
          })}
        </nav>}
        <div className="settings-body">
          <section className="settings-section" aria-labelledby="settings-heading">
            <h2 tabIndex={-1} ref={heading} id="settings-heading">{sections[area].title}</h2>
            <p>{sections[area].text}</p>
            {area==='network'?<NetworkFields form={form}/>:area==='release'?<ReleaseFields form={form}/>:
              area==='oidc'?<OidcFields form={form}/>:<CertificateFields form={form} reading={read}/>}
          </section>
          <div className="settings-actions">
            {dirty&&<Button className="secondary" disabled={reading} onClick={()=>dialog('discard')}>Verwerfen</Button>}
            {wizard&&index>0&&<Button className="secondary" disabled={reading} onClick={()=>show(order[index-1])}><ArrowLeft/>Zurück</Button>}
            {wizard&&index<order.length-1?<Button className="primary" disabled={reading} onClick={()=>show(order[index+1])}>Weiter<ArrowRight/></Button>:
              <Button className="primary" disabled={reading} onClick={()=>check()}><ShieldCheck/>{wizard?'Einrichtung prüfen':'Änderungen prüfen'}</Button>}
          </div>
        </div>
      </div>
    </div>
    {stage==='history'&&<Dialog title="Konfigurationsverlauf" wide close={cancel}>
      <div className="settings-review"><HistoryList model={model} dirty={dirty} restore={check}/></div>
    </Dialog>}
    {stage==='check'&&<Dialog title={restore?'Rücknahme prüfen':'Konfiguration prüfen'} wide locked={busy} close={cancel}>
      <div className="settings-review">
        {preview&&<Review result={preview} restore={restore}/>}
        <ErrorNote text={error}/>
        <div className="settings-actions">
          <Button className="secondary" disabled={busy} onClick={cancel}>Zurück</Button>
          {stale?<Button className="primary" onClick={()=>dialog('reload')}>Neu laden</Button>:
            !error&&(preview?.ticket||busy)?<Button className="primary" busy={busy} onClick={submit}>
              {!preview?'Wird geprüft …':restore?'Stand übernehmen':'Speichern'}</Button>:
              !error&&wizard&&!restore&&<Button className="primary" onClick={()=>finish(model)}>Einrichtung abschließen</Button>}
        </div>
      </div>
    </Dialog>}
    {(stage==='discard'||stage==='reload'||stage==='leave')&&<Dialog title="Eingaben verwerfen?" close={cancel} locked={busy}>
      <div className="settings-review">
        <p>Alle ungespeicherten Eingaben in den Einstellungen gehen verloren.</p>
        <ErrorNote text={error}/>
        <div className="settings-actions">
          <Button className="secondary" disabled={busy} onClick={cancel}>Abbrechen</Button>
          <Button className="primary danger" busy={busy} onClick={()=>{
            if(stage==='reload'){void reload();return}
            edit(initial(model.saved));dialog()
            if(stage==='leave')location.hash=next.current
            else show(area)
          }}>{stage==='reload'?'Verwerfen und neu laden':'Eingaben verwerfen'}</Button>
        </div>
      </div>
    </Dialog>}
    {stage==='done'&&<Dialog title="Einrichtung abgeschlossen" close={cancel}>
      <div className="settings-review">
        {model.pending?<Note title="Dienst neu starten" tone="warning">Starte Jarbor auf dem Server neu und prüfe danach die aktive Konfiguration.</Note>:
          <Note title="Konfiguration aktiv" tone="success">Öffne die Repositories und verbinde dein erstes Maven- oder Gradle-Projekt.</Note>}
        <div className="settings-actions">
          <Button className="secondary" onClick={cancel}>Schließen</Button>
          <a className="primary" href={model.pending?'#operations':'#repositories'}>{model.pending?'Serverbetrieb öffnen':'Repositories öffnen'}<ArrowRight/></a>
        </div>
      </div>
    </Dialog>}
  </>
}

export function Settings(workspace:Workspace){
  const {api,info}=workspace
  const [model,load]=useState<Model>()
  const [error,fail]=useState('')
  const [round,retry]=useState(0)
  useEffect(()=>{
    if(info.role!=='admin')return
    const request=new AbortController()
    fail('')
    api.get<Model>('/settings',request.signal)
      .then(data=>{if(!request.signal.aborted)load(data)})
      .catch(e=>{if(!request.signal.aborted)fail(message(e))})
    return ()=>request.abort()
  },[api,info.role,round])
  if(model)return <Editor initialModel={model} workspace={workspace}/>
  return <>
    <Heading title="Einstellungen" subtitle="Konfiguration dieser Jarbor-Instanz"/>
    {error?<div className="panel empty"><ErrorNote text={error}/><Button className="secondary" onClick={()=>retry(n=>n+1)}>Erneut versuchen</Button></div>:
      <section className="panel"><Empty title="Konfiguration wird geladen …" icon={Network}/></section>}
  </>
}
