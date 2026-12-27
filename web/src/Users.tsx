import {useIntent} from './Guide'
import { useState, useEffect, type FormEvent } from 'react'
import { Eye, EyeOff, LockKeyhole, Plus, UserRound, UsersRound, Pencil, ShieldCheck } from 'lucide-react'
import { type User, type Group, type Role, message } from './api'
import { CheckAccess } from './Permissions'
import { Button, Dialog, Empty, ErrorNote, Heading, IconButton, SearchBox, roleNames, type Workspace } from './shared'

export function Username({create=false,focus=true}:{create?:boolean,focus?:boolean}){
  return <div className="credential">
    <label htmlFor="username">Benutzername</label>
    <div className="password">
      <UserRound size={17}/>
      <input id="username" name="username" type="text" autoFocus={focus} autoComplete="username"
        autoCapitalize="none" spellCheck={false} required aria-describedby={create?'user-hint':undefined}/>
    </div>
    {create && <span id="user-hint" className="hint">3–40 Zeichen. Beginne mit einem Buchstaben (A–Z) oder einer Ziffer. Danach sind auch Punkt, Bindestrich und Unterstrich erlaubt.</span>}
  </div>
}

export function Password({id='password',label='Passwort',fresh=false}:{id?:string,label?:string,fresh?:boolean}){
  const [visible,show] = useState(false)
  const hint = fresh && id!=='confirm'
  return <div className="credential">
    <label htmlFor={id}>{label}</label>
    <div className="password">
      <LockKeyhole size={17}/>
      <input id={id} type={visible?'text':'password'} name={id} required spellCheck={false}
        autoComplete={fresh?'new-password':'current-password'} autoCapitalize="none"
        aria-describedby={hint?'password-hint':undefined}/>
      <IconButton label={label+(visible?' verbergen':' anzeigen')} aria-controls={id} onClick={()=>show(!visible)}>{visible?<EyeOff/>:<Eye/>}</IconButton>
    </div>
    {hint && <span id="password-hint" className="hint">12–128 Zeichen</span>}
  </div>
}

export function NewPassword({change=false}:{change?:boolean}){
  return <>
    <Password fresh label={change?'Neues Passwort':'Passwort'}/>
    <Password fresh label="Passwort wiederholen" id="confirm"/>
  </>
}

// Read the submitted values, including credentials filled by a password manager.
export function credentials(form:HTMLFormElement,create:boolean,change=false) {
  function invalid(name:string,text:string):never {
    const field = form.elements.namedItem(name) as HTMLInputElement
    field.focus()
    throw Error(text)
  }
  const input = new FormData(form)
  const username = String(input.get('username')).trim()
  const password = String(input.get('password'))
  if(create) {
    if(!change && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(username)) invalid('username','Bitte prüfe Länge und Zeichen des Benutzernamens.')
    if(password.length<12 || password.length>128) invalid('password','Das Passwort muss 12–128 Zeichen enthalten.')
    if(password!==input.get('confirm')) invalid('confirm','Die Passwörter stimmen nicht überein.')
  }
  return {username,password}
}

type AccountProps = {workspace:Workspace,close:()=>void}
const descriptions = {
  scoped:'Nur direkte Freigaben und Gruppenrechte. Neue Konten starten ohne Zugriff.',
  read:'Globaler Lesezugriff auf alle Repositories. Gruppenrechte wirken nur in der individuellen Rolle.',
  deploy:'Kann alle Repositories lesen und in allen lokalen Zielen veröffentlichen.',
  admin:'Vollzugriff auf alle Repositories, Benutzer, Gruppen, Freigaben und Zugriffstokens.'
}

export function UserEditor({workspace:{api,info,refresh,notify},close,change=false,user}:AccountProps & {change?:boolean,user?:User}){
  const [role,setRole]=useState<Role>(user?.role??'scoped')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    if(busy) return
    setError('')
    try{
      wait(true)
      if(user){
        await api.send('PUT','/users/'+encodeURIComponent(user.username),{role,previousRole:user.role})
        notify('Rolle für „'+user.username+'“ geändert.')
      } else {
        const data=credentials(e.currentTarget,true,change)
        if(change) {
          const currentPassword=new FormData(e.currentTarget).get('currentPassword')
          await api.send('POST','/auth/password',{currentPassword,newPassword:data.password})
          notify('Passwort geändert. Du bleibst angemeldet.')
        } else {
          await api.send('POST','/users',{...data,role})
          notify('Benutzer „'+data.username+'“ angelegt.')
        }
      }
      refresh()
      close()
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title={change?'Passwort ändern':user?'Rolle ändern':'Benutzer anlegen'} close={close} locked={busy}>
    <form className="stack" method="post" onSubmit={submit}>
      {user?<p>Benutzer <strong>{user.username}</strong> · Aktuell {roleNames[user.role]}</p>:change?<>
        <p>Angemeldet als <strong>{info.name}</strong></p>
        <input type="hidden" name="username" autoComplete="username" value={info.name}/>
        <Password id="currentPassword" label="Aktuelles Passwort"/>
      </>:<Username create/>}
      {!user&&<NewPassword change={change}/>}
      {!change&&<div>
        <label htmlFor="role">Rolle</label>
        <select id="role" value={role} aria-describedby="role-hint" onChange={e=>setRole(e.target.value as Role)}>
          <option value="scoped">Individuelle Freigaben</option>
          <option value="read">Lesezugriff · global</option>
          <option value="deploy">Schreibzugriff · global</option>
          <option value="admin">Administrator · global</option>
        </select>
        <p className="hint" id="role-hint">{descriptions[role]}</p>
      </div>}
      {user&&role!==user.role&&<p className="access-warning">
        Der Rollenwechsel beendet aktive Sitzungen.
        {user.role==='scoped'?' Direkte Freigaben werden entfernt und gebundene Tokens widerrufen. Gruppenmitgliedschaften bleiben erhalten.':''}
        {role==='scoped'?' Bestehende Gruppenfreigaben werden wirksam.':''}
      </p>}
      <ErrorNote text={error}/>
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button type="submit" className="primary" busy={busy} disabled={user?.role===role}>{change||user?'Speichern':'Anlegen'}</Button>
      </footer>
    </form>
  </Dialog>
}

function ConfirmDeletion({workspace:{api,notify,refresh},user,close}:AccountProps & {user:User}){
  const [error,setError]=useState('')
  const [busy,wait]=useState(false)
  const remove=async()=>{
    if(busy) return
    wait(true)
    try{
      await api.send('DELETE','/users/'+encodeURIComponent(user.username))
      notify('Benutzer „'+user.username+'“ gelöscht.')
      refresh()
      close()
    }catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title="Benutzer löschen?" close={close} locked={busy}>
    <p>Das Konto <strong>{user.username}</strong> wird dauerhaft gelöscht. Die Person verliert den Zugang zu Jarbor. Mitgliedschaften, direkte Freigaben und gebundene Tokens werden entfernt.</p>
    <ErrorNote text={error}/>
    <footer>
      <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
      <Button className="primary danger" busy={busy} onClick={remove}>Benutzer löschen</Button>
    </footer>
  </Dialog>
}

export function Users(workspace:Workspace) {
  const {api,info,refresh}=workspace
  const [list,setList]=useState<User[]|null>(null)
  const [groups,setGroups]=useState<Group[]>([])
  const [editing,edit]=useState<User|null>(null)
  const [checking,check]=useState<User|null>(null)
  const [creating,create]=useState(false)
  const [selected,select]=useState<User|null>(null)
  const [query,search]=useState('')
  const [error,setError]=useState('')
  useEffect(()=>{
    const request=new AbortController()
    setError('')
    Promise.all([api.get<User[]>('/users',request.signal),api.get<Group[]>('/groups',request.signal)])
      .then(([users,groups])=>{if(!request.signal.aborted){setList(users);setGroups(groups)}})
      .catch(e=>{if(!request.signal.aborted) setError(message(e))})
    return ()=>request.abort()
  },[api,info])
  useIntent('users',action=>{if(action==='create')create(true)})
  const visible=list?.filter(user=>user.username.toLowerCase().includes(query.toLowerCase().trim()))
  return <>
    <Heading title="Benutzer" subtitle="Konten anlegen, Rollen wählen und den tatsächlichen Zugriff prüfen.">
      <Button className="primary" onClick={()=>create(true)}><Plus/>Benutzer anlegen</Button>
    </Heading>
    <div className="next-step"><span>Für ein Team dieselben Rechte vergeben?</span> <a href="#groups">Gruppen verwalten</a><a href="#permissions">Freigaben ansehen</a></div>
    <section className="panel">
      <div className="tools"><SearchBox label="Benutzer durchsuchen" value={query} change={search}/></div>
      {error?<div className="empty"><ErrorNote text={error}/><Button className="secondary" onClick={refresh}>Erneut versuchen</Button></div>
        :!visible?.length?<Empty icon={UsersRound} title={list?'Keine Treffer':'Benutzer werden geladen …'}>
          {query&&<Button className="secondary" onClick={()=>search('')}>Suche zurücksetzen</Button>}
        </Empty>:
        <table className="users"><thead><tr><th>Benutzername</th><th>Rolle</th><th>Gruppen</th><th aria-label="Aktionen"/></tr></thead>
          <tbody>{visible.map(user=><tr key={user.username}>
            <td><div className="identity"><UserRound/><strong>{user.username}</strong>{user.username===info.name&&<span className="tag">Du</span>}</div></td>
            <td data-label="Rolle">{roleNames[user.role]}{user.role!=='scoped'?' · global':''}</td>
            <td data-label="Gruppen">{groups.filter(group=>group.members.includes(user.username)).map(group=>group.name).join(', ')||'–'}</td>
            <td className="actions">
              <IconButton label={'Zugriff prüfen für '+user.username} onClick={()=>check(user)}><ShieldCheck/></IconButton>
              {user.username!==info.name&&<>
                <IconButton label={user.username+' bearbeiten'} onClick={()=>edit(user)}><Pencil/></IconButton>
                <Button className="secondary danger" onClick={()=>select(user)}>Löschen</Button>
              </>}
            </td>
          </tr>)}</tbody>
        </table>}
    </section>
    {creating&&<UserEditor workspace={workspace} close={()=>create(false)}/>}
    {editing&&<UserEditor workspace={workspace} user={editing} close={()=>edit(null)}/>}
    {checking&&list&&<CheckAccess workspace={workspace} users={list} initial={checking.username} close={()=>check(null)}/>}
    {selected&&<ConfirmDeletion workspace={workspace} user={selected} close={()=>select(null)}/>}
  </>
}
