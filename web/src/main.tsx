import { Fragment, lazy, Suspense, useState, useEffect, useRef, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { LayoutDashboard, Network, GitFork, Activity, ArrowRight, Search, CircleHelp, UsersRound, UserRound, ShieldCheck, KeyRound, Layers, LogOut, Menu, Package, RefreshCw, X, HardDrive, Archive, ChartNoAxesCombined, Workflow, Server, Route } from 'lucide-react'
import '@fontsource-variable/inter/wght.css'
import './styles.css'
import { message, Session, type Overview, type AuthStatus } from './api'
import { Button, ErrorNote, IconButton, roleNames } from './shared'
import { Repositories } from './Repositories'
import { Artifacts } from './Artifacts'
import { Activities, Tokens } from './Access'
import { JarborBrand as Brand, JarborScene } from './JarborBrand'
import { CodeXml, PanelLeftClose, PanelLeftOpen, ChevronRight, Webhook, Building2, Settings2, CalendarClock } from 'lucide-react'

import { Users, UserEditor, Username, Password, NewPassword, credentials } from './Users'
import { Groups, Permissions } from './Permissions'
import { Backups } from './Backups'
import { NotificationBell, useMonitoringSummary, type MonitoringSummary } from './NotificationBell'
import { Operations } from './Operations'
import { Dashboard } from './Dashboard'
import { RepositoryMap } from './RepositoryMap'
import { Dependencies } from './Dependencies'
import { Guide } from './Guide'
import './experience.css'
import './guidance.css'
import './desk.css'
import './flows.css'
import './governance.css'

const Portal38=lazy(async()=>{
  try{return {default:(await import('./Portal38')).Portal38}}
  catch{return {default:()=> <ViewUnavailable title="Entwicklerportal"/>}}
})
const Maintenance=lazy(async()=>{
  try{return {default:(await import('./Maintenance')).Maintenance}}
  catch{return {default:()=> <ViewUnavailable title="Wartung"/>}}
})
const Monitoring=lazy(async()=>{
  try{return {default:(await import('./Monitoring')).Monitoring}}
  catch{return {default:()=> <ViewUnavailable title="Monitoring"/>}}
})
const Settings=lazy(async()=>{
  try{return {default:(await import('./Settings')).Settings}}
  catch{return {default:()=> <ViewUnavailable title="Einstellungen"/>}}
})
const Builds=lazy(async()=>{
  try{return {default:(await import('./Builds')).Builds}}
  catch{return {default:()=> <ViewUnavailable title="Builds"/>}}
})
const Storage=lazy(async()=>{
  try{return {default:(await import('./Storage')).Storage}}
  catch{return {default:()=> <ViewUnavailable title="Speicher"/>}}
})
const Integrations=lazy(async()=>{
  try{return {default:(await import('./Integrations')).Integrations}}
  catch{return {default:()=> <ViewUnavailable title="Webhooks"/>}}
})
const Retrievals=lazy(async()=>{
  try{return {default:(await import('./Retrievals')).Retrievals}}
  catch{return {default:()=> <ViewUnavailable title="Abrufe"/>}}
})
function ViewUnavailable({title}:{title:string}){
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>heading.current?.focus(),[])
  return <section className="stack">
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    <ErrorNote text="Die Ansicht konnte nicht geladen werden. Prüfe die Verbindung und lade die Seite neu."/>
    <Button className="secondary" onClick={()=>location.reload()}>Seite neu laden</Button>
  </section>
}
const views = {
  dashboard: {label:'Übersicht',icon:LayoutDashboard,content:Dashboard},
  artifacts: {label:'Artefakte',icon:Package,content:Artifacts},
  portal: {label:'Entwicklerportal',icon:CodeXml,content:Portal38},
  repositories: {label:'Repositories',icon:Layers,content:Repositories},
  connections: {label:'Verbindungen',icon:Network,content:RepositoryMap},
  dependencies: {label:'Abhängigkeiten',icon:GitFork,content:Dependencies},
  builds: {label:'Builds',icon:Workflow,content:Builds},
  activities: {label:'Aktivitäten',icon:Activity,content:Activities},
  users: {label:'Benutzer',icon:UserRound,content:Users},
  groups: {label:'Gruppen',icon:UsersRound,content:Groups},
  permissions: {label:'Berechtigungen',icon:ShieldCheck,content:Permissions},
  tokens: {label:'Zugriffstokens',icon:KeyRound,content:Tokens},
  storage: {label:'Speicher',icon:HardDrive,content:Storage},
  backups: {label:'Sicherungen',icon:Archive,content:Backups},
  maintenance: {label:'Wartung',icon:CalendarClock,content:Maintenance},
  monitoring: {label:'Monitoring',icon:ChartNoAxesCombined,content:Monitoring},
  retrievals: {label:'Abrufe',icon:Route,content:Retrievals},
  integrations: {label:'Webhooks',icon:Webhook,content:Integrations},
  operations: {label:'Serverbetrieb',icon:Server,content:Operations},
  settings: {label:'Einstellungen',icon:Settings2,content:Settings}
}
type Page = keyof typeof views
const sections:Record<string,string> = {dashboard:'Arbeitsbereich',users:'Zugriff',storage:'Betrieb'}
function area(page:Page){
  let title=sections.dashboard
  for(const key of Object.keys(views)){
    if(sections[key])title=sections[key]
    if(page===key)return title
  }
}
function getPage(): Page {
  const page = location.hash.slice(1).split('?')[0]
  if(!page)return 'dashboard'
  return Object.hasOwn(views,page) ? page as Page : 'repositories'
}

function Login({status,login,error,setError,busy,retry}:{
  status:AuthStatus|null,login:(data:{username:string,password:string})=>void,error:string,
  setError:(text:string)=>void,busy:boolean,retry:()=>void
}) {
  const create = !!status?.setup
  const submit = (event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    if(busy) return
    try { login(credentials(event.currentTarget,create)) }
    catch (e) { setError(message(e)) }
  }
  return <main className="login">
    <section className="illustration">
      <Brand/>
      <JarborScene/>
      <p>Maven Repository Manager</p>
    </section>
    <section className="auth">
      {!status || (create&&!status.local)?
        <div className="stack gate">
          <h1>{create?'Jarbor einrichten':busy?'Jarbor wird geladen …':'Jarbor nicht erreichbar'}</h1>
          {create&&<p>Lege das erste Administratorkonto direkt auf dem Jarbor-Server an. Öffne dort die Oberfläche über localhost und melde dich danach hier an.</p>}
          <ErrorNote text={error}/>
          {(!busy || create)&&<Button className="secondary" onClick={retry} busy={busy}>Erneut versuchen</Button>}
        </div>:
        <form key={create?'setup':'login'} method="post" onSubmit={submit}>
          <h1>{create?'Jarbor einrichten':'Bei Jarbor anmelden'}</h1>
          <p>{create?'Lege das erste Administratorkonto an.':'Verwalte deine Maven-Repositories und Artefakte.'}</p>
          {!create && status.oidc && <div className="corporate-access">
            <a className="secondary" href="/api/v1/auth/oidc/start"><Building2/>Mit Firmenkonto anmelden</a>
            <span>oder mit lokalem Konto</span>
          </div>}
          <div className="stack">
            <Username create={create} focus={create||!status.oidc}/>
            {create?<NewPassword/>:<Password/>}
            <ErrorNote text={error}/>
            <Button type="submit" className="primary" busy={busy}>{create?'Administratorkonto anlegen':'Anmelden'} {!busy && <ArrowRight/>}</Button>
          </div>
        </form>}
    </section>
  </main>
}

function App(){
  const [session,setSession] = useState<{api:Session, info:Overview}|null>(null)
  const [status,setStatus] = useState<AuthStatus|null>(null)
  const [busy,wait] = useState(true)
  const [error,setError] = useState('')
  const [page,setPage] = useState(getPage)
  const [portalRoute,setPortalRoute]=useState(0)
  const [tool,showTool]=useState<'find'|'help'>()
  const [nav,openNav] = useState(false)
  const [compact,compactNav] = useState(false)
  const [notice,notify] = useState('')
  const [updating,update] = useState(false)
  const [changing,change] = useState(false)
  const summary=useMonitoringSummary(session)
  const [dashboard,setDashboard] = useState<MonitoringSummary>()
  const navButton = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLElement>(null)
  const current = useRef(0)
  const clear = (reason='')=>{
    ++current.current
    setSession(null)
    setDashboard(undefined)
    showTool(undefined)
    setStatus(old=>({local:false,authenticated:false,setup:false,oidc:old?.oidc}))
    openNav(false)
    change(false)
    wait(false)
    update(false)
    notify('')
    setError(reason)
  }
  const logout = async ()=>{
    if(!session||busy) return
    wait(true)
    try{
      await session.api.send('POST','/auth/logout',{})
      clear()
    } catch (e){
      openNav(false)
      setError(message(e))
    } finally { wait(false) }
  }
  const connect = async (data?:{username:string,password:string})=>{
    const generation = ++current.current
    wait(true)
    setError('')
    let signedIn = false
    const api = new Session(()=>{
      if(generation===current.current) clear('Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.')
    })
    try {
      if(data) await api.send('POST',status?.setup?'/auth/setup':'/auth/login',data)
      else {
        const state = await api.get<AuthStatus>('/auth/status')
        if(generation!==current.current) return
        setStatus(state)
        if(new URLSearchParams(location.search).get('oidc')==='error'){
          history.replaceState(null,'',location.pathname+location.hash)
          setError('Firmenanmeldung fehlgeschlagen. Prüfe deinen Zugang und die Gruppenzuordnung.')
        }
        if(!state.authenticated) {
          return
        }
      }
      signedIn = true
      const info = await api.get<Overview>('/overview')
      if(generation!==current.current)return
      if(data&&status?.setup&&info.role==='admin'){
        history.replaceState(null,'','#settings?action=setup')
        setPage('settings')
      }
      setSession({api,info})
    } catch (e) {
      if(generation===current.current) {
        if(signedIn) setStatus(null)
        setError(message(e))
      }
    } finally { if(generation===current.current) wait(false) }
  }
  useEffect(()=>{
    void connect()
    const changed = (event:HashChangeEvent)=>{
      setPage(getPage())
      if(getPage()==='portal')setPortalRoute(n=>n+1)
      showTool(undefined)
      openNav(false)
      // The target may have consumed ?action= before this event was delivered.
      const hash=new URL(event.newURL).hash
      const [destination,query]=hash.split('?')
      const samePage=destination===new URL(event.oldURL).hash.split('?')[0]
      const action=new URLSearchParams(query).get('action')
      if(!samePage || !action || !document.getElementById(destination.slice(1)+'-'+action))window.scrollTo(0,0)
    }
    window.addEventListener('hashchange',changed)
    return ()=>window.removeEventListener('hashchange',changed)
  },[])
  const refresh = async ()=>{
    if(!session) return
    const generation = current.current
    update(true)
    setError('')
    try {
      const info = await session.api.get<Overview>('/overview')
      if(generation===current.current) setSession({api:session.api, info})
    } catch (e) {
      if(generation===current.current) setError(message(e))
    } finally { if(generation===current.current) update(false) }
  }
  useEffect(()=>{
    if(!notice) return
    const id = setTimeout(()=>notify(''),3600)
    return ()=>clearTimeout(id)
  },[notice])
  function closeMenu() {
    openNav(false)
    requestAnimationFrame(()=>navButton.current?.focus())
  }
  useEffect(()=>{
    if(!nav) return
    const escape = (e:KeyboardEvent)=>{
      if(e.key==='Tab'&&menu.current){
        const items=menu.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]')
        const first=items[0],last=items[items.length-1]
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
      if(e.key==='Escape') closeMenu()
    }
    const desktop = window.matchMedia('(min-width:1051px)')
    const onResize = ()=>{ if(desktop.matches) openNav(false) }
    desktop.addEventListener('change',onResize)
    menu.current?.querySelector<HTMLAnchorElement>('a[aria-current]')?.focus()
    document.addEventListener('keydown',escape)
    return ()=>{
      document.removeEventListener('keydown',escape)
      desktop.removeEventListener('change',onResize)
    }
  },[nav])
  const accessible = (p:Page)=>['dashboard','repositories','connections','artifacts','portal','dependencies','builds','activities'].includes(p)||session?.info.role==='admin'
  const active = accessible(page)?page:'repositories'
  useEffect(()=>{
    document.title = (session?views[active].label:status?.setup?'Einrichten':'Anmelden')+' · Jarbor'
  },[active,session,status])

  const jumpToPage=()=>document.querySelector<HTMLElement>('.page h1')?.focus({preventScroll:true})
  const apiSession=session?.api
  useEffect(()=>{
    if(!apiSession)return
    if(active!==page || (location.hash&&!Object.hasOwn(views,location.hash.slice(1).split('?')[0]))){
      history.replaceState(null,'','#repositories')
      notify('Diese Ansicht ist für dein Konto nicht verfügbar.')
      setPage('repositories')
    }
    const a=menu.current?.querySelector<HTMLAnchorElement>('a[aria-current]')
    if(a?.offsetParent)a.scrollIntoView({block:'nearest'})
    if(!document.querySelector('dialog[open]'))jumpToPage()
  },[active,page,apiSession])
  useEffect(()=>{
    if(!apiSession||nav)return
    const keys=(event:KeyboardEvent)=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!event.altKey&&!document.querySelector('dialog[open]')){
        event.preventDefault()
        showTool('find')
      }
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  },[nav,apiSession])
  if(!session) return <Login status={status} login={connect} retry={()=>connect()} error={error} setError={setError} busy={busy}/>
  const {info,api} = session
  const View = views[active].content
  return <div className={'shell'+(compact?' compact':'')}>
    {!nav&&<a className="skip-link" href="#content" onClick={e=>{e.preventDefault();window.scrollTo(0,0);jumpToPage()}}>Zum Inhalt</a>}
    {nav && <div className="backdrop" onClick={closeMenu}/>}
    <aside id="navigation" className={'sidebar'+(nav?' open':'')} ref={menu}>
      <div className="row"><a className="home-link" aria-label="Jarbor – Übersicht" href="#dashboard" onClick={()=>openNav(false)}><Brand/></a><IconButton className="icon-btn mobile" label="Menü schließen" onClick={closeMenu}><X/></IconButton></div>
      <nav aria-label="Hauptnavigation">
        {(Object.keys(views) as Page[]).filter(accessible).map(p=>{
          const {icon:Icon,label} = views[p]
          return <Fragment key={p}>
            {sections[p]&&<span className="nav-heading">{sections[p]}</span>}
            <a href={'#'+p} title={compact?label:undefined} aria-label={label} aria-current={p===active?'page':undefined} onClick={()=>{openNav(false);if(p===active)requestAnimationFrame(jumpToPage)}}><Icon/><span>{label}</span></a>
          </Fragment>
        })}
      </nav>
      <div className="account">
        <div className="avatar" aria-hidden="true">{info.name.slice(0,1).toUpperCase()}</div>
        <div className="profile">
          <strong title={info.name}>{info.name}</strong><span>{roleNames[info.role]}</span>
          {info.federated?<span>Firmenkonto</span>:<button type="button" className="account-link" aria-label="Passwort ändern" title="Passwort ändern" onClick={()=>{openNav(false);change(true)}}><KeyRound/><span>Passwort ändern</span></button>}
        </div>
        <IconButton label="Abmelden" disabled={busy} onClick={logout}><LogOut/></IconButton>
      </div>
    </aside>
    <main className="workspace" inert={nav}>
      <header className="topline">
        <IconButton className="icon-btn rail-control" label={compact?'Navigation erweitern':'Navigation verkleinern'} aria-controls="navigation" onClick={()=>compactNav(!compact)}>
          {compact?<PanelLeftOpen/>:<PanelLeftClose/>}
        </IconButton>
        <button type="button" className="icon-btn mobile" ref={navButton} aria-controls="navigation" aria-expanded={nav} aria-label="Menü öffnen" onClick={()=>openNav(true)}><Menu/></button>
        <div className="location" aria-hidden="true">{area(active)}<ChevronRight/><strong>{views[active].label}</strong></div>
        <button type="button" className="quick-open" aria-label="Suchen und öffnen" aria-keyshortcuts="Control+k Meta+k" onClick={()=>showTool('find')}>
          <Search/><span>Suchen und öffnen</span>
        </button>
        <IconButton label="Hilfe" onClick={()=>showTool('help')}><CircleHelp/></IconButton>
        {info.role==='admin'&&<NotificationBell summary={summary} dashboard={active==='monitoring'?dashboard:undefined}/>}
        <IconButton label="Aktualisieren" disabled={updating} onClick={refresh}><RefreshCw className={updating?'spin':''}/></IconButton>
      </header>
      <div className="page" id="content">
        <ErrorNote text={error}/>
        <Suspense fallback={<p role="status">Ansicht wird geladen …</p>}>
          <View key={active==='portal'?portalRoute:active} api={api} info={info} refresh={refresh} notify={notify} publishSummary={setDashboard} summary={summary}/>
        </Suspense>
      </div>
      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
    {tool&&<Guide mode={tool} page={active} info={info} destinations={(Object.keys(views) as Page[]).filter(accessible).map(id=>({id,...views[id]}))}
      close={()=>showTool(undefined)} password={()=>change(true)}/>}
    {changing&&<UserEditor workspace={{api,info,refresh,notify}} change close={()=>{change(false);if(navButton.current?.offsetParent)requestAnimationFrame(()=>navButton.current?.focus())}}/>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
