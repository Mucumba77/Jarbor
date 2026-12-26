import {useIntent} from './Guide'
import { useState, useEffect, type FormEvent } from 'react'
import { KeyRound, Plus } from 'lucide-react'
import { type AccessToken, type User, validPath, message } from './api'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, date, roleNames, type Workspace } from './shared'

export { Activities } from './Activities'

function NewToken({workspace:{api,info,refresh},close}:{workspace:Workspace,close:()=>void}){
  const [name,setName]=useState('')
  const [role,setRole]=useState('read')
  const [owner,setOwner]=useState('')
  const [users,setUsers]=useState<User[]|null>(null)
  const [repo,setRepo]=useState('')
  const [prefix,setPrefix]=useState('')
  const [days,setDays]=useState('30')
  const [busy,wait]=useState(false)
  const [error,setError]=useState('')
  const [secret,setSecret]=useState('')
  useEffect(()=>{
    const request=new AbortController()
    api.get<User[]>('/users',request.signal)
      .then(users=>{if(!request.signal.aborted) setUsers(users.filter(u=>u.role==='scoped'))})
      .catch(e=>{if(!request.signal.aborted) setError(message(e))})
    return ()=>request.abort()
  },[api])
  const submit=async(e:FormEvent)=>{
    e.preventDefault()
    if(busy||!users) return
    if(!name.trim()) return setError('Bitte gib einen Namen ein.')
    if(role==='deploy' && prefix && !validPath(prefix)) return setError('Bitte gib einen gültigen Pfad ohne führenden oder abschließenden Schrägstrich ein.')
    wait(true)
    setError('')
    try{
      const data=await api.send<{token:string}>('POST','/tokens',{
        name:name.trim(),owner,role,repo:role==='read'?'':repo,prefix:role==='read'?'':prefix,days:Number(days)
      })
      setSecret(data.token)
      refresh()
    } catch(e){setError(message(e))}
    finally{wait(false)}
  }
  return <Dialog title={secret?'Token erstellt':'Zugriffstoken erstellen'} close={close} locked={busy||!!secret}>
    {secret?<section className="stack">
      <p>Speichere das Token für <strong>{name}</strong> jetzt sicher. Es wird nur einmal angezeigt.</p>
      <textarea className="mono" aria-label="Neues Token" spellCheck={false} rows={3} readOnly onFocus={e=>e.target.select()} value={secret}/>
      <footer><CopyButton text={secret} label="Token kopieren"/><Button className="primary" onClick={close}>Fertig</Button></footer>
    </section>:
    <form className="stack" onSubmit={submit}>
      <label>Name<input type="text" required maxLength={64} value={name} onChange={e=>setName(e.target.value)} placeholder="z. B. Build-Server"/></label>
      <div>
        <label htmlFor="owner">Benutzerbindung</label>
        <select id="owner" disabled={!users} value={owner} onChange={e=>setOwner(e.target.value)}>
          <option value="">{users?'Ohne Bindung · globaler Lesezugriff':'Konten werden geladen …'}</option>
          {users?.map(user=><option key={user.username}>{user.username}</option>)}
        </select>
      </div>
      <label>Berechtigung<select value={role} onChange={e=>setRole(e.target.value)}>
        <option value="read">Nur lesen</option><option value="deploy">Lesen und veröffentlichen</option>
      </select></label>
      <p className={owner?'hint':'access-warning'}>{owner?
        'Die Freigaben von '+owner+' begrenzen den Zugriff zusätzlich. Ein Rollenwechsel oder das Löschen des Kontos widerruft das Token.':
        'Ohne Bindung kann das Token alle Repositories lesen. Nur Konten mit individuellen Freigaben können ausgewählt werden.'}
        {role==='deploy'?' Schreibziel und Pfadpräfix schränken nur die Veröffentlichung ein.':''}</p>
      {role==='deploy'&&<>
        <label>Schreibziel<select value={repo} onChange={e=>setRepo(e.target.value)}>
          <option value="">Alle lokalen Repositories</option>
          {info.repositories.filter(r=>r.type==='local').map(r=><option key={r.key}>{r.key}</option>)}
        </select></label>
        <label>Pfadpräfix (optional)<input maxLength={1500} placeholder="com/firma" value={prefix} onChange={e=>setPrefix(e.target.value)}/>
          <span className="hint">Leer lassen, um alle Pfade im Schreibziel freizugeben.</span>
        </label>
      </>}
      <label>Gültigkeit in Tagen<input type="number" min={1} max={365} value={days} required onChange={e=>setDays(e.target.value)}/></label>
      <ErrorNote text={error}/>
      <footer><Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button type="submit" className="primary" busy={busy} disabled={!users}>Token erstellen</Button></footer>
    </form>}
  </Dialog>
}

export function Tokens(workspace:Workspace){
  const {api,info,refresh,notify}=workspace
  const [list,setList]=useState<AccessToken[]|null>(null)
  const [creating,create]=useState(false)
  useIntent('tokens',action=>{if(action==='create')create(true)})
  const [selected,select]=useState<AccessToken|null>(null)
  const [error,setError]=useState('')
  const [failure,setFailure]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{
    const job=new AbortController()
    setError('')
    api.get<AccessToken[]>('/tokens',job.signal).then(result=>{
      if(!job.signal.aborted) setList(result)
    }).catch(e=>{if(!job.signal.aborted) setError(message(e))})
    return ()=>job.abort()
  },[api,info])
  const revoke=async()=>{
    if(!selected || busy) return
    wait(true)
    try{
      await api.send('DELETE','/tokens/'+encodeURIComponent(selected.id))
      select(null)
      notify('Token widerrufen.')
      refresh()
    }catch(e){setFailure(message(e))}
    finally{wait(false)}
  }
  return <>
    <Heading title="Zugriffstokens" subtitle="Zeitlich begrenzte Zugänge für automatisierte Builds.">
      <Button className="primary" onClick={()=>create(true)}><Plus/>Token erstellen</Button>
    </Heading>
    <section className="panel">
      {error?<div className="empty"><ErrorNote text={error}/><Button className="secondary" onClick={refresh}>Erneut versuchen</Button></div>:
       !list?.length?<Empty icon={KeyRound} title={list?'Noch keine Zugriffstokens':'Tokens werden geladen …'}>
        {list&&<p>Für die Anmeldung genügt dein Passwort. Lege für jede Pipeline bei Bedarf einen eigenen Zugang an.</p>}
      </Empty>:
      <table className="tokens"><thead><tr><th>Name</th><th>Berechtigung</th><th>Schreibziel</th><th>Gültig bis</th><th aria-label="Aktionen"/></tr></thead>
        <tbody>{list.map(t=><tr key={t.id}>
          <td><strong>{t.name}</strong><div className="hint">{t.owner?'Gebunden an '+t.owner:'Globaler Lesezugriff'}</div></td><td data-label="Berechtigung">{roleNames[t.role]}</td>
          <td data-label="Schreibziel" className="mono">{t.role==='read'?'–':(t.repo||'*')+'/'+(t.prefix?t.prefix+'/':'')+'*'}</td>
          <td data-label="Gültig bis">{new Date(t.expires).valueOf()<Date.now()?'Abgelaufen':date(t.expires)}</td>
          <td className="actions"><Button className="secondary danger" onClick={()=>{select(t);setFailure('')}}>Widerrufen</Button></td>
        </tr>)}</tbody>
      </table>}
    </section>
    {creating&&<NewToken workspace={workspace} close={()=>create(false)}/>}
    {selected&&<Dialog title="Token widerrufen?" close={()=>select(null)} locked={busy}>
      <p>Der Zugang für <strong>{selected.name}</strong> endet sofort. Anwendungen mit diesem Token verlieren ihren Zugriff.</p>
      <ErrorNote text={failure}/>
      <footer><Button className="secondary" disabled={busy} onClick={()=>select(null)}>Abbrechen</Button>
        <Button className="primary danger" onClick={revoke} busy={busy}>Zugang widerrufen</Button></footer>
    </Dialog>}
  </>
}
