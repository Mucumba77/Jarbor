import {useIntent} from './Guide'
import { useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { CircleCheck, CircleX, Pencil, Plus, ShieldCheck, UserRound, UsersRound } from 'lucide-react'
import { type User, type Group, type Grant, type Decision, message, validPath } from './api'
import { Button, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, repoTypes, roleNames, type Workspace } from './shared'
import './permissions.css'

type Directory = { users: User[], groups: Group[], grants: Grant[] }
type Props = { workspace: Workspace, close: () => void }

function useDirectory({api,info}:Workspace) {
  const [data,setData] = useState<Directory>()
  const [error,setError] = useState('')
  useEffect(()=>{
    const request=new AbortController()
    setError('')
    Promise.all([
      api.get<User[]>('/users',request.signal),
      api.get<Group[]>('/groups',request.signal),
      api.get<Grant[]>('/permissions',request.signal)
    ]).then(([users,groups,grants])=>{
      if(!request.signal.aborted) setData({users,groups,grants})
    }).catch(e=>{if(!request.signal.aborted) {setError(message(e));setData(undefined)}})
    return ()=>request.abort()
  },[api,info])
  return {data,error}
}

function DirectoryPanel({error,refresh,query,search,label,empty,children}:{
  error:string, refresh:()=>void, query:string, search:(value:string)=>void,
  label:string, empty?:string, children:ReactNode
}) {
  return <section className="panel">
    <div className="tools"><SearchBox label={label+' durchsuchen'} value={query} change={search}/></div>
    {error?<div className="empty"><ErrorNote text={error}/><Button className="secondary" onClick={refresh}>Erneut versuchen</Button></div>:
      !children?<Empty icon={label==='Gruppen'?UsersRound:ShieldCheck} title={empty||'Keine Treffer'}>
        {query&&<Button className="secondary" onClick={()=>search('')}>Suche zurücksetzen</Button>}
      </Empty>:children}
  </section>
}

function useChange({workspace,close}:Props) {
  const [error,setError] = useState('')
  const [busy,wait] = useState(false)
  const save = async(method:'POST'|'PUT'|'DELETE',url:string,success:string,body?:unknown)=>{
    if(busy) return
    setError('')
    wait(true)
    try{
      await workspace.api.send(method,url,body)
      workspace.notify(success)
      close()
      workspace.refresh()
    } catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return {busy,error,save}
}

function Confirm(props:Props & {target:string,action:string,success:string,children:ReactNode}) {
  const {busy,error,save}=useChange(props)
  return <Dialog title={props.action+'?'} locked={busy} close={props.close}>
    {props.children}
    <ErrorNote text={error}/>
    <footer>
      <Button className="secondary" autoFocus disabled={busy} onClick={props.close}>Abbrechen</Button>
      <Button className="primary danger" busy={busy} onClick={()=>save('DELETE',props.target,props.success)}>{props.action}</Button>
    </footer>
  </Dialog>
}

function GroupEditor(props:Props & {users:User[],group?:Group}) {
  const {group,users,close}=props
  const {busy,error,save}=useChange(props)
  const [name,setName]=useState(group?.name||'')
  const [description,describe]=useState(group?.description||'')
  const [members,select]=useState(group?.members||[])
  const [query,search]=useState('')
  const visible=users.filter(u=>u.username.toLowerCase().includes(query.trim().toLowerCase()))
  function submit(e:FormEvent){
    e.preventDefault()
    const body={name,description,members}
    if(group) void save('PUT','/groups/'+encodeURIComponent(group.name),'Gruppe „'+name+'“ aktualisiert.',{...body,revision:group.revision})
    else void save('POST','/groups','Gruppe „'+name+'“ angelegt.',body)
  }
  return <Dialog title={group?'Gruppe bearbeiten':'Gruppe anlegen'} close={close} locked={busy} wide>
    <form className="stack access-form" onSubmit={submit}>
      <div>
        <label htmlFor="group-name">Gruppenname</label>
        <input id="group-name" autoFocus={!group} required value={name} onChange={e=>setName(e.target.value)}
          disabled={!!group} aria-describedby="name-help" maxLength={40} pattern={"[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,39}"}/>
        <p id="name-help" className="hint">{group?'Der Gruppenname bleibt unverändert.':'3–40 Zeichen. Beginne mit einem Buchstaben (A–Z) oder einer Ziffer. Danach sind auch Punkt, Bindestrich und Unterstrich erlaubt.'}</p>
      </div>
      <label>Beschreibung<input value={description} maxLength={240} onChange={e=>describe(e.target.value)}/></label>
      <div className="group-picker">
        <div className="row"><strong>Mitglieder</strong><span className="hint" aria-live="polite">{members.length} von 500 gewählt</span></div>
        <p className="hint">Nur Konten mit individuellen Freigaben erhalten Rechte über diese Gruppe. Globale Rollen bleiben unverändert.</p>
        <SearchBox label="Mitglieder suchen" value={query} change={search}/>
        <div role="group" aria-label="Mitglieder" className="member-list">
          {visible.map(({username,role})=>{
            const checked=members.includes(username)
            return <label key={username}>
              <input type="checkbox" aria-label={username} checked={checked} disabled={!checked&&members.length>=500}
                onChange={()=>select(checked?members.filter(m=>m!==username):[...members,username])}/>
              <span>{username}</span><small>{roleNames[role]}</small>
            </label>
          })}
          {!visible.length&&<p className="hint">Keine Treffer</p>}
        </div>
      </div>
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit" busy={busy}>{group?'Speichern':'Anlegen'}</Button>
      </footer>
    </form>
  </Dialog>
}

export function Groups(workspace:Workspace){
  const {data,error}=useDirectory(workspace)
  const [query,search]=useState('')
  const [creating,create]=useState(false)
  const [editing,edit]=useState<Group>()
  const [deleting,remove]=useState<Group>()
  useIntent('groups',action=>{if(action==='create')create(true)},!!data)
  const visible=data?.groups.filter(g=>[g.name,g.description,...g.members].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())))
  const grants=(name:string)=>data?.grants.filter(g=>g.subjectType==='group'&&g.subject===name).length
  return <>
    <Heading title="Gruppen" subtitle="Verwalte Mitgliedschaften und vergib gemeinsame Rechte unter Berechtigungen.">
      <Button className="primary" disabled={!data} onClick={()=>create(true)}><Plus/>Gruppe anlegen</Button>
    </Heading>
    <div className="next-step"><span>Mitglieder brauchen ein eigenes Konto.</span> <a href="#users?action=create">Konto anlegen</a><a href="#permissions">Gruppenrechte verwalten</a></div>
    <DirectoryPanel label="Gruppen" query={query} search={search} refresh={workspace.refresh} error={error}
      empty={!data?'Gruppen werden geladen …':!data.groups.length?'Noch keine Gruppen':undefined}>
      {!!visible?.length&&<table className="groups">
        <thead><tr><th>Gruppe</th><th>Mitglieder</th><th>Freigaben</th><th aria-label="Aktionen"/></tr></thead>
        <tbody>{visible.map(group=><tr key={group.name}>
          <td><div className="identity"><UsersRound/><strong>{group.name}</strong></div><div className="hint">{group.description}</div></td>
          <td data-label="Mitglieder">{group.members.length}</td>
          <td data-label="Freigaben">{grants(group.name)}</td>
          <td className="actions">
            <IconButton label={group.name+' bearbeiten'} onClick={()=>edit(group)}><Pencil/></IconButton>
            <Button className="secondary danger" onClick={()=>remove(group)}>Löschen</Button>
          </td>
        </tr>)}</tbody>
      </table>}
    </DirectoryPanel>
    {(creating||editing)&&data&&<GroupEditor group={editing} users={data.users} workspace={workspace} close={()=>{create(false);edit(undefined)}}/>}
    {deleting&&<Confirm workspace={workspace} close={()=>remove(undefined)} target={'/groups/'+encodeURIComponent(deleting.name)+'?revision='+deleting.revision}
      action="Gruppe löschen" success={'Gruppe „'+deleting.name+'“ gelöscht.'}>
      <p>Die Gruppe <strong>{deleting.name}</strong> wird samt allen Freigaben ({grants(deleting.name)}) gelöscht. Die Benutzerkonten bleiben erhalten.</p>
    </Confirm>}
  </>
}

const levels={read:'Lesen',deploy:'Veröffentlichen',overwrite:'Snapshots ersetzen',remove:'Löschen und wiederherstellen'}
const levelHints={
  read:'Erlaubt den Lesezugriff auf Artefakte und Metadaten.',
  deploy:'Erlaubt Lesen, neue Dateien veröffentlichen und Metadaten aktualisieren.',
  overwrite:'Erlaubt zusätzlich zum Veröffentlichen das Ersetzen bestehender Snapshots. Releases bleiben unveränderlich.',
  remove:'Erlaubt persönlichen Konten Lesen, Löschen und Wiederherstellen. Diese separate Freigabe gilt nicht für technische Tokens und erlaubt keine Veröffentlichung.'
}

function SelectRepository({workspace,value,choose}:{workspace:Workspace,value:string,choose:(key:string)=>void}){
  return <div>
    <label htmlFor="repo-key">Repository</label>
    <select id="repo-key" value={value} required onChange={e=>choose(e.target.value)}>
      <option value="" disabled>Repository wählen</option>
      {workspace.info.repositories.map(r=><option key={r.key} value={r.key}>{r.key} · {repoTypes[r.type]}{r.enabled?'':' · Deaktiviert'}</option>)}
    </select>
  </div>
}

function PathField({value,change,prefix=false}:{value:string,change:(value:string)=>void,prefix?:boolean}){
  const invalid=!!value&&!validPath(value)
  return <div>
    <label htmlFor="grant-path">{prefix?'Pfadpräfix':'Dateipfad'}</label>
    <input id="grant-path" className="mono" value={value} autoCapitalize="none" spellCheck={false}
      aria-invalid={invalid} aria-describedby="path-help" maxLength={1500} required={!prefix}
      placeholder={prefix?'com/firma':'com/firma/demo/1.0/demo-1.0.jar'} onChange={e=>change(e.target.value)}/>
    <p id="path-help" className={'hint'+(invalid?' field-invalid':'')}>
      {invalid?'Verwende einen relativen Pfad ohne Leerzeichen, leere Abschnitte, „.“ oder „..“.':
        prefix?value?'Gilt für dieses Verzeichnis und alle Unterverzeichnisse.':'Leer lassen für das gesamte Repository.':
        'Vollständiger Pfad ab dem Stamm des Repositorys, einschließlich Dateiname.'}
    </p>
  </div>
}

function GrantEditor(props:Props & {data:Directory}){
  const {workspace,close,data}=props
  const {busy,error,save}=useChange(props)
  const users=data.users.filter(u=>u.role==='scoped').map(u=>u.username)
  const groups=data.groups.map(g=>g.name)
  const [subjectType,setType]=useState<Grant['subjectType']>(users.length?'user':'group')
  const [subject,pick]=useState('')
  const [repo,choose]=useState('')
  const [prefix,setPrefix]=useState('')
  const [level,setLevel]=useState<Grant['level']>('read')
  const options=subjectType==='user'?users:groups
  const type=workspace.info.repositories.find(r=>r.key===repo)?.type
  function submit(e:FormEvent){
    e.preventDefault()
    if(prefix&&!validPath(prefix)) return
    void save('POST','/permissions','Freigabe für „'+subject+'“ erteilt.',{subjectType,subject,repo,prefix,level})
  }
  return <Dialog title="Freigabe erteilen" close={close} locked={busy} wide>
    <form className="stack access-form" onSubmit={submit}>
      <div>
        <div className="access-fields">
          <div>
            <label htmlFor="subject-type">Empfängertyp</label>
            <select id="subject-type" value={subjectType} onChange={e=>{setType(e.target.value as Grant['subjectType']);pick('')}}>
              <option value="user">Benutzer</option><option value="group">Gruppe</option>
            </select>
          </div>
          <div>
            <label htmlFor="subject">Empfänger</label>
            <select id="subject" required value={subject} onChange={e=>pick(e.target.value)}>
              <option value="" disabled>{options.length?'Empfänger wählen':'Keine Empfänger'}</option>
              {options.map(name=><option key={name}>{name}</option>)}
            </select>
          </div>
        </div>
        <p className="hint">{subjectType==='user'?'Nur Benutzer mit individuellen Rechten können direkte Freigaben erhalten.':'Die Freigabe gilt für alle Gruppenmitglieder mit individuellen Rechten.'}</p>
      </div>
      <SelectRepository workspace={workspace} value={repo} choose={key=>{choose(key);setLevel('read')}}/>
      <PathField prefix value={prefix} change={setPrefix}/>
      <div>
        <label htmlFor="grant-level">Zugriff</label>
        <select id="grant-level" value={level} onChange={e=>setLevel(e.target.value as Grant['level'])} aria-describedby="grant-hint">
          <option value="read">{levels.read}</option>
          {type==='local'&&<><option value="deploy">{levels.deploy}</option><option value="overwrite">{levels.overwrite}</option><option value="remove">{levels.remove}</option></>}
        </select>
        <p className="hint" id="grant-hint">{levelHints[level]} {type==='virtual'&&'Zusätzlich ist Leserecht für die liefernde Quelle erforderlich.'}</p>
      </div>
      {repo&&!prefix&&<p className="access-warning">Die Freigabe gilt für das gesamte Repository <strong>{repo}</strong>.</p>}
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button className="primary" type="submit" disabled={!options.length||!!prefix&&!validPath(prefix)} busy={busy}>Erteilen</Button>
      </footer>
    </form>
  </Dialog>
}

const actions={...levels,manage:'Verwalten'}
export function CheckAccess({workspace,users,initial,close}:Props & {users:User[],initial?:string}){
  const [username,select]=useState(initial||'')
  const [repo,choose]=useState('')
  const [path,setPath]=useState('')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const [decision,show]=useState<Decision>()
  const result=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(decision) result.current?.scrollIntoView({block:'nearest'})
  },[decision])
  const labels=workspace.info.releaseProtected?.includes(repo)
    ?{...actions,deploy:'Über Builds freigeben',remove:'Löschen'}:actions
  const virtual=workspace.info.repositories.some(r=>r.key===repo&&r.type==='virtual')
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy||!validPath(path)) return
    show(undefined)
    setError('')
    wait(true)
    try{
      show(await workspace.api.send<Decision>('POST','/permissions/check',{username,repo,path}))
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Zugriff prüfen" close={close} locked={busy} wide>
    <form className="stack access-form" onSubmit={submit} onChange={()=>{show(undefined);setError('')}}>
      <fieldset className="stack" disabled={busy}>
        <div className="access-fields">
          <div>
            <label htmlFor="check-user">Benutzer</label>
            <select id="check-user" value={username} required onChange={e=>select(e.target.value)}>
              <option value="" disabled>Benutzer wählen</option>
              {users.map(user=><option key={user.username} value={user.username}>{user.username} · {roleNames[user.role]}</option>)}
            </select>
          </div>
          <SelectRepository workspace={workspace} value={repo} choose={choose}/>
        </div>
        <PathField value={path} change={setPath}/>
      </fieldset>
      <p className="hint">Jarbor prüft die Rechte ohne Abruf. Ob die Datei vorhanden ist, bleibt offen. Releases sind unveränderlich.</p>
      <ErrorNote text={error}/>
      {decision&&<div className="access-result" ref={result} role="status">
        {(Object.keys(actions) as (keyof typeof actions)[]).map(key=><div key={key} className="row">
          <span>{labels[key]}</span>
          {decision[key]?<span className="allowed"><CircleCheck/>Erlaubt</span>:<span className="denied"><CircleX/>Verweigert</span>}
        </div>)}
        {decision.reasons.length>0&&<div className="reasons">
          <strong>Begründung</strong>
          {decision.reasons.map((reason,i)=><p key={i}>{reason}</p>)}
        </div>}
        {virtual&&<p className="hint">Zulässige Quellen · {decision.sources.join(', ')||'Keine'}</p>}
      </div>}
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Fertig</Button>
        <Button className="primary" type="submit" disabled={!!path&&!validPath(path)} busy={busy}>Prüfen</Button>
      </footer>
    </form>
  </Dialog>
}

export function Permissions(workspace:Workspace){
  const {data,error}=useDirectory(workspace)
  const [query,search]=useState('')
  const [creating,create]=useState(false)
  const [checking,check]=useState(false)
  const [revoking,revoke]=useState<Grant>()
  const visible=data?.grants.filter(g=>[g.subject,g.repo,g.prefix,levels[g.level]].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())))
  const noTargets=!workspace.info.repositories.length
  useIntent('permissions',action=>{if(action==='check'&&!noTargets)check(true)},!!data)
  const noSubjects=data&&!data.groups.length&&!data.users.some(u=>u.role==='scoped')
  return <>
    <Heading title="Berechtigungen" subtitle="Direkte und über Gruppen erteilte Freigaben ergänzen sich.">
      <div className="access-actions">
        <Button className="secondary" disabled={!data||noTargets} onClick={()=>check(true)}><ShieldCheck/>Zugriff prüfen</Button>
        <Button className="primary" disabled={!data||noTargets||noSubjects} onClick={()=>create(true)}><Plus/>Freigabe erteilen</Button>
      </div>
    </Heading>
    {(noTargets||noSubjects)&&<p className="access-warning access-help">{noTargets?
      <>Lege zuerst ein <a href="#repositories">Repository</a> an.</>:
      <>Lege zuerst eine <a href="#groups?action=create">Gruppe</a> oder einen <a href="#users?action=create">Benutzer</a> mit individuellen Rechten an.</>}</p>}
    <DirectoryPanel label="Freigaben" query={query} search={search} refresh={workspace.refresh} error={error}
      empty={!data?'Freigaben werden geladen …':!data.grants.length?'Noch keine Freigaben':undefined}>
      {!!visible?.length&&<table className="permissions">
        <thead><tr><th>Empfänger</th><th>Repository</th><th>Pfadpräfix</th><th>Zugriff</th><th aria-label="Aktionen"/></tr></thead>
        <tbody>{visible.map(g=><tr key={g.id}>
          <td><div className="identity">{g.subjectType==='group'?<UsersRound/>:<UserRound/>}
            <div><strong>{g.subject}</strong><div className="hint">{g.subjectType==='group'?'Gruppe':'Benutzer'}</div></div></div></td>
          <td data-label="Repository"><span className="mono">{g.repo}</span></td>
          <td data-label="Pfadpräfix">{g.prefix?<span className="mono">{g.prefix}</span>:'Gesamtes Repository'}</td>
          <td data-label="Zugriff">{levels[g.level]}</td>
          <td className="actions"><Button className="secondary danger" onClick={()=>revoke(g)}>Widerrufen</Button></td>
        </tr>)}</tbody>
      </table>}
    </DirectoryPanel>
    {creating&&data&&<GrantEditor data={data} workspace={workspace} close={()=>create(false)}/>}
    {checking&&data&&<CheckAccess workspace={workspace} users={data.users} close={()=>check(false)}/>}
    {revoking&&<Confirm workspace={workspace} close={()=>revoke(undefined)} target={'/permissions/'+encodeURIComponent(revoking.id)}
      action="Freigabe widerrufen" success={'Freigabe für „'+revoking.subject+'“ widerrufen.'}>
      <p>Die Freigabe „{levels[revoking.level]}“ für {revoking.subjectType==='group'?'die Gruppe':'den Benutzer'} <strong>{revoking.subject}</strong> unter <strong className="mono">{revoking.repo}/{revoking.prefix}</strong> wird entfernt. Andere Freigaben bleiben wirksam.</p>
    </Confirm>}
  </>
}
