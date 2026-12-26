import { lazy, Suspense, useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, CircleCheck, Cable, Clock3, ListFilter, Trash2, X } from 'lucide-react'
import { type Repo, type RepoType, type AccessToken, validPath, message } from './api'
import { Button, Dialog, IconButton, ErrorNote, RepoMark, repoTypes, type Workspace } from './shared'
import './repositories.css'

const RepoPreview=lazy(()=>import('./RepoPreview').catch(()=>({
  default:()=> <ErrorNote text="Die Pfadprüfung konnte nicht geladen werden. Prüfe die Verbindung und lade die Seite neu."/>
})))

type Props = {workspace:Workspace, original?:Repo, close:()=>void,previewPath?:string}
type Probe = {ok:boolean,status:number,elapsedMs:number,message:string}
const testPath='org/apache/maven/maven-model/3.9.9/maven-model-3.9.9.pom'
const typeNotes = {
  local:'Speichert eigene Veröffentlichungen.',
  remote:'Ruft Pakete ab und speichert sie zwischen.',
  virtual:'Verbindet mehrere Quellen unter einer URL.'
}
const timing = [
  ['metadataSeconds','Metadaten (Sekunden)',1,86400],
  ['snapshotSeconds','Snapshots (Sekunden)',1,86400],
  ['negativeSeconds','Fehlende Dateien (Sekunden)',0,3600],
  ['timeoutSeconds','Zeitlimit (Sekunden)',1,120],
  ['retries','Wiederholungen',0,3]
] as const
const defaults = {
  key:'',type:'local',policy:'release',description:'',enabled:true,members:[] as string[],
  url:'',auth:'none',username:'',proxy:'',certificate:'',offline:false,staleOnError:false,
  metadataSeconds:120,snapshotSeconds:120,negativeSeconds:30,timeoutSeconds:30,retries:1
} as const
function groups(text:string){
  return Array.from(new Set(text.trim().split(/[\s,;]+/).filter(Boolean)))
}

function Option({label,note,checked,change}:{label:string,note:string,checked:boolean,change:(value:boolean)=>void}){
  return <label className="repo-option">
    <input type="checkbox" aria-label={label} checked={checked} onChange={event=>change(event.target.checked)}/>
    <span><strong>{label}</strong><span className="hint">{note}</span></span>
  </label>
}

function Section({title,icon,hint,children}:{title:string,icon:ReactNode,hint:string,children:ReactNode}) {
  return <details className="repo-section">
    <summary>{icon}<strong>{title}</strong><span>{hint}</span><ChevronDown/></summary>
    <div className="stack">{children}</div>
  </details>
}

function OrderedMembers({repos,keys,change}:{repos:Repo[],keys:string[],change:(keys:string[])=>void}){
  const move=(i:number,delta:number)=>{
    const copy=keys.slice()
    copy.splice(i+delta,0,copy.splice(i,1)[0])
    change(copy)
  }
  const sources=repos.filter(r=>r.type!=='virtual'&&!keys.includes(r.key))
  return <section>
    <label htmlFor="members">Quellen in Suchreihenfolge</label>
    <p className="hint">Wähle 1 bis 32 lokale oder externe Repositories. Mit den Pfeilen änderst du die Reihenfolge.</p>
    <ol className="repo-sources">
      {keys.map((entry,i)=>{
        const member=repos.find(r=>r.key===entry)
        return <li key={entry}>
          <span className="position">{i+1}.</span>
          {member&&<RepoMark type={member.type}/>}
          <div className="source-key"><strong>{entry}</strong><span className="hint">{member?repoTypes[member.type]:'Fehlt'}{member&&!member.enabled?' · Deaktiviert':''}</span></div>
          <IconButton label={entry+' nach oben'} disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp/></IconButton>
          <IconButton label={entry+' nach unten'} disabled={i===keys.length-1} onClick={()=>move(i,1)}><ArrowDown/></IconButton>
          <IconButton label={entry+' entfernen'} onClick={()=>change(keys.filter(k=>k!==entry))}><X/></IconButton>
        </li>
      })}
    </ol>
    <select id="members" aria-label="Quelle hinzufügen" value="" disabled={keys.length>=32||!sources.length} onChange={e=>change([...keys,e.target.value])}>
      <option disabled value="">{keys.length>=32?'Maximal 32 Quellen':sources.length?'Quelle hinzufügen …':'Keine weitere Quelle'}</option>
      {sources.map(r=><option key={r.key} value={r.key}>{r.key} · {repoTypes[r.type]}{!r.enabled?' (deaktiviert)':''}</option>)}
    </select>
  </section>
}

function Remove({workspace:{api,refresh,notify},original,close,cancel}:Props & {original:Repo,cancel:()=>void}){
  const [confirm,setConfirm]=useState('')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const remove=async(event:FormEvent)=>{
    event.preventDefault()
    if(confirm!==original.key||busy) return
    wait(true)
    try{
      await api.send('DELETE','/repositories/'+original.key+'?revision='+original.revision)
      notify('Repository „'+original.key+'“ gelöscht.')
      refresh()
      close()
    } catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Repository löschen?" close={cancel} locked={busy}>
    <form className="stack" onSubmit={remove}>
      <p>Die Konfiguration von <strong>{original.key}</strong> wird dauerhaft gelöscht. Die URL steht danach nicht mehr zur Verfügung.</p>
      <label>Schlüssel zur Bestätigung
        <input required autoComplete="off" spellCheck={false} value={confirm} onChange={e=>setConfirm(e.target.value)}/>
      </label>
      <ErrorNote text={error}/>
      <footer><Button className="secondary" disabled={busy} onClick={cancel}>Abbrechen</Button>
        <Button className="primary danger" type="submit" disabled={confirm!==original.key} busy={busy}>Endgültig löschen</Button>
      </footer>
    </form>
  </Dialog>
}

export function RepoEditor(props:Props){
  const {workspace:{api,info,refresh,notify},original,close}=props
  const initial=original??defaults
  const [type,selectType]=useState<RepoType>(initial.type)
  const [key,setKey]=useState(initial.key)
  const [description,describe]=useState(initial.description)
  const [enabled,enable]=useState(initial.enabled)
  const [policy,setPolicy]=useState(initial.policy)
  const [members,choose]=useState(initial.members)
  const [allow,include]=useState(original?.includes.join('\n')||'')
  const [deny,exclude]=useState(original?.excludes.join('\n')||'')
  const [url,setUrl]=useState(initial.url)
  const [auth,setAuth]=useState<Repo['auth']>(initial.auth)
  const [username,setUsername]=useState(initial.username)
  const [secret,setSecret]=useState('')
  const [replace,setReplace]=useState(false)
  const [proxy,setProxy]=useState(initial.proxy)
  const [certificate,setCertificate]=useState(initial.certificate)
  const [offline,setOffline]=useState(initial.offline)
  const [stale,setStale]=useState(initial.staleOnError)
  const [times,setTimes]=useState(()=>({
    metadataSeconds:String(initial.metadataSeconds),snapshotSeconds:String(initial.snapshotSeconds??defaults.snapshotSeconds),
    negativeSeconds:String(initial.negativeSeconds),
    timeoutSeconds:String(initial.timeoutSeconds),retries:String(initial.retries)
  }))
  const [path,setPath]=useState(testPath)
  const [probe,setProbe]=useState<Probe|null>(null)
  const [editVersion,markEdit]=useState(0)
  const [error,setError]=useState('')
  const [busy,wait]=useState<'test'|'save'|null>(null)
  const [removing,remove]=useState(false)
  const [references,setReferences]=useState<string[]|null>(null)
  const form=useRef<HTMLFormElement>(null)
  const locked=!!original?.count
  const parents=info.repositories.filter(r=>original&&r.members.includes(original.key))
  const checkTokens=!!original&&!locked&&!parents.length&&original.type==='local'
  useEffect(()=>{
    if(!checkTokens) return
    const job=new AbortController()
    api.get<AccessToken[]>('/tokens',job.signal).then(tokens=>{
      if(!job.signal.aborted) setReferences(tokens.filter(t=>t.repo===initial.key&&t.role==='deploy'&&Date.parse(t.expires)>Date.now()).map(t=>t.name))
    }).catch(()=>{if(!job.signal.aborted) setReferences([])})
    return ()=>job.abort()
  },[api,initial.key,checkTokens])
  const block=locked?'Das Repository enthält noch Dateien.':parents.length?'Mitglied von '+parents.map(r=>r.key).join(', ')+'.':
    checkTokens&&!references?'Prüfe Schreibrechte …':references?.length?'Verwendet von Schreib-Token: '+references.join(', ')+'.':''
  const includes=groups(allow), excludes=groups(deny)
  const identityUnchanged=original?.url===url.trim() && original.auth===auth && (auth!=='basic'||original.username===username.trim())
  const reusable=auth!=='none'&&!!original?.hasSecret&&identityUnchanged
  const needSecret=auth!=='none'&&(!reusable||replace)
  const remote=type==='remote'
  const missingProxy=remote&&proxy!==''&&!info.proxies.includes(proxy)
  const missingCertificate=remote&&certificate!==''&&!info.certificates.includes(certificate)
  const missingProfile=missingProxy||missingCertificate
  useEffect(()=>{setProbe(null)},[info])
  const payload=()=>{
    const common={
      key,type,description:description.trim(),enabled,revision:original?.revision,
      policy:type==='local'?policy:'mixed',members:type==='virtual'?members:[],includes,excludes
    }
    if(!remote) return {...common,url:'',offline:false}
    return {...common,url:url.trim(),auth,username:auth==='basic'?username.trim():'',
      secret:needSecret?secret:'',proxy,certificate,offline,staleOnError:stale,
      metadataSeconds:Number(times.metadataSeconds),snapshotSeconds:Number(times.snapshotSeconds),
      negativeSeconds:Number(times.negativeSeconds),
      timeoutSeconds:Number(times.timeoutSeconds),retries:Number(times.retries)}
  }
  function validate(test:boolean){
    if(missingProfile||!form.current?.reportValidity()) return false
    if(!original&&(!/^[a-z][a-z0-9-]{0,62}$/.test(key)||['api','test'].includes(key))) throw Error('Nutze Kleinbuchstaben, Zahlen und Bindestriche. „api“ und „test“ sind reserviert.')
    if(!original&&info.repositories.some(r=>r.key===key)) throw Error('Dieser Schlüssel ist bereits vergeben.')
    if(type==='virtual'&&!members.length) throw Error('Wähle mindestens eine Quelle aus.')
    if(test&&!validPath(path)) throw Error('Gib einen relativen Maven-Pfad zu einer Datei ein.')
    const invalidGroup=[includes,excludes].findIndex(list=>list.length>32||list.some(value=>value.length>200||!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(value)))
    if(invalidGroup!==-1){
      const section=form.current.querySelector<HTMLDetailsElement>('.filters details')
      if(section) {section.open=true;section.querySelectorAll('textarea')[invalidGroup]?.focus()}
      throw Error('Je Liste sind bis zu 32 Gruppen in Punktnotation erlaubt, z. B. com.firma. Maximal 200 Zeichen je Gruppe.')
    }
    return true
  }
  async function submit(test=false){
    if(busy) return
    setError('')
    setProbe(null)
    try{
      if(!validate(test)) return
      wait(test?'test':'save')
      if(test){
        setProbe(await api.send<Probe>('POST','/repositories/test',{repository:payload(),path}))
        return
      }
      await api.send(original?'PUT':'POST','/repositories'+(original?'/'+key:''),payload())
      notify('Repository „'+key+'“ '+(original?'gespeichert.':'angelegt.'))
      refresh()
      close()
    } catch(e){
      if(test) setProbe({ok:false,status:0,elapsedMs:0,message:message(e)})
      else setError(message(e))
    } finally { wait(null) }
  }
  if(removing&&original) return <Remove {...props} original={original} cancel={()=>remove(false)}/>
  return <Dialog title={original?'Repository bearbeiten':'Repository anlegen'} close={close} locked={!!busy} wide>
    <form className="repo-editor" method="post" ref={form} onSubmit={e=>{e.preventDefault();void submit()}}
      onChange={()=>{setProbe(null);setError('');markEdit(version=>version+1)}} onInvalidCapture={event=>{
        const details=(event.target as HTMLElement).closest('details')
        if(details) details.open=true
      }}>
      <fieldset disabled={!!busy}>
        {original?<div className="identity editor-identity">
          <RepoMark type={type}/><div><strong>{key}</strong><p className="hint">{repoTypes[type]} · Revision {original.revision}</p></div>
          <span className={'tag'+(enabled?'':' warning')}>{enabled?'Aktiv':'Deaktiviert'}</span>
        </div>:<>
          <div>
            <div className="segments">
              {(Object.keys(typeNotes) as RepoType[]).map(t=><Button key={t} aria-pressed={t===type} onClick={()=>{selectType(t);setError('');setProbe(null)}}>{repoTypes[t]}</Button>)}
            </div>
            <p className="hint">{typeNotes[type]}</p>
          </div>
          <div><label htmlFor="repo-key">Repository-Schlüssel</label>
            <input id="repo-key" value={key} required maxLength={63} onChange={e=>setKey(e.target.value)} placeholder="z. B. team-libs"/>
            <p className="hint">Beginne mit einem Kleinbuchstaben. Zahlen und Bindestriche sind erlaubt.</p>
          </div>
        </>}
        <label>Beschreibung<input value={description} maxLength={240} placeholder="Optional" onChange={e=>describe(e.target.value)}/></label>
        {type==='local' && <div>
          <label htmlFor="repo-policy">Versionen</label>
          <select id="repo-policy" value={policy} onChange={e=>setPolicy(e.target.value as Repo['policy'])}>
            <option value="release">Nur Releases</option><option value="snapshot">Nur Snapshots</option><option value="mixed">Releases und Snapshots</option>
          </select>
        </div>}
        {type==='virtual'&&<OrderedMembers repos={info.repositories} keys={members} change={choose}/>}
        <Option label="Repository aktiv" note="Bei Deaktivierung bleibt der Inhalt erhalten. Abrufe und Uploads werden gesperrt." checked={enabled} change={enable}/>
        {remote&&<>
          <section className="stack connection">
            <h3><Cable size={17}/> Verbindung</h3>
            {locked&&<p className="hint">Der Cache enthält Dateien. Für eine andere Quelle, Anmeldeart oder ein anderes Konto lege ein neues Repository an. Zugangsdaten desselben Kontos kannst du ersetzen.</p>}
            <div>
              <label htmlFor="source-url">Quell-URL</label>
              <input id="source-url" type="url" required disabled={locked} placeholder="https://repo.maven.apache.org/maven2/" value={url}
                onChange={e=>{setUrl(e.target.value);setSecret('')}}/>
              <p className="hint">Nur HTTPS ohne Zugangsdaten. Freigegebene Hosts: {info.allowedHosts.join(', ')||'Keine'}</p>
            </div>
            <div className="repo-pair">
              <div>
                <label htmlFor="repo-auth">Authentifizierung</label>
                <select id="repo-auth" disabled={locked} value={auth} onChange={e=>{setAuth(e.target.value as Repo['auth']);setSecret('');setReplace(false)}}>
                  <option value="none">Keine</option><option value="basic">Benutzername und Passwort</option><option value="bearer">Bearer-Token</option>
                </select>
              </div>
              {auth==='basic'&&<label>Benutzername<input autoComplete="off" disabled={locked} maxLength={160} required value={username} onChange={e=>{setUsername(e.target.value);setSecret('')}}/></label>}
            </div>
            {reusable&&<div className="saved-secret">
              <span>{auth==='basic'?'Passwort':'Bearer-Token'} gespeichert</span>
              <Button className="secondary" onClick={()=>{setReplace(!replace);setSecret('');setProbe(null);markEdit(version=>version+1)}}>{replace?'Beibehalten':'Ersetzen'}</Button>
            </div>}
            {original?.hasSecret&&auth==='none'&&<p className="hint">Beim Speichern entfernst du die bisherigen Zugangsdaten.</p>}
            {needSecret&&<div>
              <label>{auth==='basic'?'Passwort':'Bearer-Token'}
                <input type="password" autoComplete="new-password" value={secret} onChange={e=>setSecret(e.target.value)} required/>
              </label>
              {original?.hasSecret&&!identityUnchanged&&<p className="hint">Für eine geänderte Quelle oder Anmeldung sind neue Zugangsdaten erforderlich.</p>}
            </div>}
            <div className="repo-pair">
              <div><label htmlFor="repo-proxy">Proxy</label>
                <select id="repo-proxy" value={proxy} onChange={e=>setProxy(e.target.value)}>
                  <option value="">Direkte Verbindung</option>
                  {missingProxy&&<option disabled value={proxy}>Nicht verfügbar · {proxy}</option>}
                  {info.proxies.map(value=><option key={value}>{value}</option>)}
                </select><p className="hint">Serverauswahl über <code>DEPOT_PROXIES</code>.</p>
              </div>
              <div><label htmlFor="repo-certificate">Zertifikatsprofil</label>
                <select id="repo-certificate" value={certificate} onChange={e=>setCertificate(e.target.value)}>
                  <option value="">Systemstandard</option>
                  {missingCertificate&&<option disabled value={certificate}>Nicht verfügbar · {certificate}</option>}
                  {info.certificates.map(value=><option key={value}>{value}</option>)}
                </select><p className="hint">Profile aus <code>certificates/*.pem</code>.</p>
              </div>
            </div>
            {missingProfile&&<ErrorNote text="Die gespeicherte Verbindung ist nicht mehr verfügbar. Wähle eine gültige Konfiguration für Proxy und Zertifikat oder stelle das Profil auf dem Server wieder her."/>}
            <div className="test-area">
              <label>Testpfad<input className="mono" spellCheck={false} value={path} maxLength={1500} onChange={e=>setPath(e.target.value)}/></label>
              <div className="probe-row">
                <Button className="secondary" disabled={missingProfile} busy={busy==='test'} onClick={()=>void submit(true)}>Verbindung testen</Button>
                <span className="hint">Ruft die Datei direkt ab, auch im Modus „Nur Cache“. Speichert keine Datei.</span>
              </div>
              {probe&&<div role="status" className={'probe-result '+(probe.ok?'success':'error')}>
                {probe.ok?<CircleCheck size={17}/>:<Cable size={17}/>}
                <div><strong>{probe.ok?'Verbindung erfolgreich':'Test fehlgeschlagen'}{probe.status>0?' · HTTP '+probe.status:''}{probe.elapsedMs>0?' · '+probe.elapsedMs+'\u00a0ms':''}</strong>
                  <div>{probe.message}</div></div>
              </div>}
            </div>
          </section>
          <Section title="Cache und Abrufe" icon={<Clock3/>} hint={offline?'Nur Cache':'Metadaten '+times.metadataSeconds+' s · Snapshots '+times.snapshotSeconds+' s · Fehler '+times.negativeSeconds+' s'}>
            <Option label="Nur Cache" note="Beantworte Anfragen ausschließlich aus dem vorhandenen Cache. Keine automatischen Abrufe bei der Quelle." checked={offline} change={setOffline}/>
            <div className="repo-pair repo-times">
              {timing.map(([field,label,min,max])=><div key={field}>
                <label htmlFor={field}>{label}</label>
                <input id={field} type="number" min={min} max={max} required value={times[field]} onChange={e=>setTimes({...times,[field]:e.target.value})}/>
                <p className="hint">{min} bis {max}{field==='negativeSeconds'?' · 0 deaktiviert':''}</p>
              </div>)}
            </div>
            <p className="hint">Die Snapshot-Frist gilt für Dateien in SNAPSHOT-Verzeichnissen. Für <code>maven-metadata.xml</code> gilt immer die Metadatenfrist.</p>
            <Option label="Bei Störungen ältere Daten nutzen" note="Erlaubt bei vorübergehenden Ausfällen die letzte gespeicherte Fassung." checked={stale} change={setStale}/>
          </Section>
        </>}
        <div className="filters">
          <Section title="Gruppenfilter" icon={<ListFilter/>} hint={!includes.length&&!excludes.length?'Keine Einschränkung':(includes.length?includes.length+' erlaubt':'Alle Gruppen')+' · '+excludes.length+' gesperrt'}>
            <p className="hint">Ein Maven-Gruppenpräfix je Zeile, jeweils mit Untergruppen. Maximal 32 Präfixe pro Liste. Ausschlüsse haben Vorrang.</p>
            <div className="repo-pair">
              <div><label>Erlaubte Gruppen<textarea rows={3} value={allow} placeholder="z. B. org.apache" onChange={e=>include(e.target.value)}/></label>
                <p className="hint">Leer lassen, um alle Gruppen zuzulassen.</p>
              </div>
              <label>Gesperrte Gruppen<textarea rows={3} value={deny} placeholder="z. B. org.apache.test" onChange={e=>exclude(e.target.value)}/></label>
            </div>
            {type!=='local'&&<p className="hint">Für interne Gruppen sind externe Abrufe generell gesperrt. Intern: {info.privateGroups.join(', ')}.</p>}
          </Section>
        </div>
        {info.role==='admin'&&<Suspense fallback={<p role="status">Pfadprüfung wird geladen …</p>}>
          <RepoPreview api={api} info={info} editVersion={editVersion} testPath={remote?path:undefined} initialPath={props.previewPath}
            repository={{key,type,revision:original?.revision,enabled,offline:remote&&offline,members:type==='virtual'?members:[],includes,excludes}}/>
        </Suspense>}
        {original&&<div className="delete-region">
          <Button className="secondary danger" disabled={!!block} onClick={()=>remove(true)}><Trash2/>Repository löschen</Button>
          <span className="hint">{block||'Nur für leere Repositories ohne Verweise.'}</span>
        </div>}
      </fieldset>
      <div className="editor-actions">
        <ErrorNote text={error}/>
        <footer><Button className="secondary" disabled={!!busy} onClick={close}>Abbrechen</Button>
          <Button className="primary" type="submit" disabled={!!busy||missingProfile} busy={busy==='save'}>{original?'Änderungen speichern':'Anlegen'}</Button>
        </footer>
      </div>
    </form>
  </Dialog>
}
