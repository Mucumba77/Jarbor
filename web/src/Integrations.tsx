import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, ChevronDown, CircleAlert, Clock3, LoaderCircle, Pause, Play, Plus, RefreshCw, RotateCcw, Send, Trash2, Webhook } from 'lucide-react'
import { message, watchVisible } from './api'
import { useIntent } from './Guide'
import { Button, CopyButton, Dialog, Empty, ErrorNote, Heading, IconButton, date, type Workspace } from './shared'
import './integrations.css'

type Delivery = {
  id:string,type:'artifact.deployed'|'webhook.test',path:string,created:string,
  state:'pending'|'sending'|'delivered'|'failed',attempts:number,nextAttempt:string|null,status:number|null,error:string
}
type Hook = {id:string,name:string,repo:string,url:string,certificate:string,enabled:boolean,deliveries:Delivery[]}
type Settings = {hosts:string[],certificates:string[],hooks:Hook[]}
type Action = {type:'create'} | {type:'delete'|'test'|'pause'|'enable',hook:Hook} | {type:'retry',hook:Hook,event:Delivery}
const commands = {create:'Webhook einrichten',test:'Test senden',pause:'Pausieren',enable:'Aktivieren',delete:'Webhook löschen',retry:'Erneut senden'}
const states = {
  pending:{label:'Wartet',icon:Clock3},sending:{label:'Wird gesendet',icon:LoaderCircle},
  delivered:{label:'Zugestellt',icon:CheckCircle2},failed:{label:'Fehlgeschlagen',icon:CircleAlert}
}
const finished=(event:Delivery)=>event.state==='delivered'||event.state==='failed'
const localRepos=(info:Workspace['info'])=>info.repositories.filter(r=>r.type==='local'&&r.enabled)
// The server allowlist compares the literal HTTPS authority, including an explicit :443.
const receiverHost=(hook:Hook)=>hook.url.split('/')[2]

function HookDialog({action,api,info,settings,close,done}:{
  action:Action, api:Workspace['api'], info:Workspace['info'], settings:Settings,
  close:()=>void,done:(id:string,text:string)=>void
}){
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const notice=useRef<HTMLDivElement>(null)
  const form=useRef<HTMLFormElement>(null)
  const title=commands[action.type]
  useLayoutEffect(()=>{form.current?.querySelector<HTMLElement>('input[name=name],footer .secondary')?.focus()},[])
  useEffect(()=>{if(error)notice.current?.focus()},[error])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    fail('')
    wait(true)
    try {
      if(action.type==='create'){
        const fields=new FormData(e.currentTarget)
        const {name,url,repo,certificate,secret}=Object.fromEntries(fields) as Record<string,string>
        if(!name.trim())return fail('Gib dem Webhook einen Namen.')
        if(!URL.canParse(url.trim()))return fail('Gib eine vollständige HTTPS-Adresse ein.')
        const target=new URL(url.trim())
        if(target.protocol!=='https:'||target.username||target.password||/[?#]/.test(url))
          return fail('Verwende eine HTTPS-Adresse ohne Zugangsdaten, Abfrage oder Fragment.')
        const created=await api.send<Hook>('POST','/webhooks',{name:name.trim(),url:url.trim(),repo,certificate,secret})
        done(created.id,'Webhook eingerichtet. Sende einen Test, um den Empfang zu prüfen.')
        return
      }
      const {id}=action.hook
      const path='/webhooks/'+encodeURIComponent(id)
      if(action.type==='delete'){
        await api.send('DELETE',path)
        done('','Webhook und Zustellprotokoll gelöscht.')
      }else if(action.type==='test'||action.type==='retry'){
        await api.send('POST',path+(action.type==='retry'?'/retry/'+encodeURIComponent(action.event.id):'/test'),{})
        done(id,action.type==='test'?'Test eingeplant.':'Erneute Zustellung eingeplant.')
      }else{
        const enabled=action.type==='enable'
        await api.send('PUT',path,{enabled})
        done(id,enabled?'Webhook aktiviert.':'Webhook pausiert.')
      }
    }catch(err){fail(message(err))}
    finally{wait(false)}
  }
  return <Dialog title={title} close={close} locked={busy}>
    <form className="stack hook-form" ref={form} onSubmit={submit} autoComplete="off">
      {action.type==='create'?<>
        <label>Name<input name="name" required maxLength={64} placeholder="z. B. Release-Pipeline"/></label>
        <label>Repository<select name="repo" required defaultValue="">
          <option value="" disabled>Lokales Repository wählen</option>
          {localRepos(info).map(r=><option key={r.key}>{r.key}</option>)}
        </select></label>
        <p className="hint">Jede neue oder geänderte Datei per PUT löst eine Nachricht mit Repository, Pfad, Größe und SHA-256 aus. Maven-Metadaten und Prüfsummendateien sind ausgenommen.</p>
        <label>Empfänger-URL<input name="url" type="url" required maxLength={2048} spellCheck={false} aria-describedby="hook-hosts" placeholder="https://ci.example.org/jarbor"/></label>
        <p className="hint" id="hook-hosts">Freigegeben sind <code>{settings.hosts.join(', ')}</code>. Nutze HTTPS ohne Abfrage oder Fragment. Alle Admins sehen die URL, auch den Pfad. Trage dort keine Geheimnisse ein.</p>
        {settings.certificates.length>0?<label>Zertifikatsprofil<select name="certificate">
          <option value="">Systemstandard</option>
          {settings.certificates.map(c=><option key={c}>{c}</option>)}
        </select></label>:<input type="hidden" name="certificate" value=""/>}
        <label>Signaturschlüssel<input name="secret" type="password" autoComplete="new-password" required
          pattern="[!-~]{32,128}" maxLength={128} minLength={32} aria-describedby="hook-key"/></label>
        <p className="hint" id="hook-key">Hinterlege denselben Zufallsschlüssel beim Empfänger. Verwende 32 bis 128 druckbare ASCII-Zeichen ohne Leerzeichen. Der Schlüssel ist später nicht abrufbar.</p>
      </>:<>
        <p><strong>{action.hook.name}</strong><br/><code>{action.hook.url}</code></p>
        {action.type==='test'&&<p>Jarbor sendet das signierte Ereignis <code>webhook.test</code> ohne Datei an diesen Empfänger. Prüfe danach den Status im Zustellprotokoll.</p>}
        {action.type==='retry'&&<p>Der Empfänger erhält denselben Inhalt mit der Ereignis-ID <code>{action.event.id}</code> erneut. Das kann die Pipeline ein weiteres Mal starten. Die Zählung der Versuche beginnt von vorn.</p>}
        {action.type==='pause'&&<p>Die Zustellung wartet, bis du den Webhook wieder aktivierst. Neue Ereignisse werden während der Pause nicht erfasst. Laufende Anfragen können noch ankommen.</p>}
        {action.type==='enable'&&<p>Jarbor sendet wartende und neue Ereignisse an diesen Empfänger. Während der Pause entstandene Änderungen werden nicht nachgeholt.</p>}
        {action.type==='delete'&&<p>Der Webhook für <strong>{action.hook.repo}</strong> und sein Zustellprotokoll werden dauerhaft gelöscht. Laufende Anfragen können noch ankommen.</p>}
      </>}
      {error&&<div ref={notice} tabIndex={-1}><ErrorNote text={error}/></div>}
      <footer>
        <Button className="secondary" disabled={busy} onClick={close}>Abbrechen</Button>
        <Button type="submit" className={'primary'+(action.type==='delete'?' danger':'')} busy={busy}>{title}</Button>
      </footer>
    </form>
  </Dialog>
}

function Receipt({event:e,active,retry}:{event:Delivery,active:boolean,retry?:()=>void}){
  const {label,icon:Icon}=states[e.state]
  return <details className="hook-event">
    <summary>
      <span className={'hook-state state-'+e.state}><Icon aria-hidden="true"/>{label}</span>
      <span className="hook-path"><strong>{e.type==='webhook.test'?'Testnachricht':e.path.split('/').at(-1)}</strong><time dateTime={e.created}>{date(e.created)}</time></span>
      <span className="hook-attempt">{e.status?'HTTP '+e.status+' · ':''}{e.attempts===1?'1 Versuch':e.attempts+' Versuche'}</span>
      <ChevronDown aria-hidden="true"/>
    </summary>
    <div className="hook-info">
      <dl>
        <dt>Ereignis-ID</dt><dd><code>{e.id}</code><CopyButton compact text={e.id} label="Ereignis-ID kopieren"/></dd>
        <dt>Typ</dt><dd><code>{e.type}</code></dd>
        {e.path&&<><dt>Dateipfad</dt><dd><code>{e.path}</code></dd></>}
        {e.error&&<><dt>Letzter Fehler</dt><dd>{e.error}</dd></>}
        {e.state==='pending'&&<><dt>Nächster Versuch</dt><dd>{!active?'Pausiert':e.nextAttempt?date(e.nextAttempt):'In Kürze'}</dd></>}
      </dl>
      {finished(e)&&active&&<Button className="secondary" disabled={!retry} onClick={retry}><RotateCcw/><span>Erneut senden</span></Button>}
    </div>
  </details>
}

function Help(){
  return <details className="hook-help">
    <summary>Signatur prüfen und CI anbinden</summary>
    <div>
      <h3>Nachrichten empfangen</h3>
      <p>Jarbor sendet JSON per HTTPS-POST. Unterscheide <code>artifact.deployed</code> und <code>webhook.test</code>. Verarbeite jede Ereignis-ID nur einmal und antworte bei Erfolg mit HTTP 2xx.</p>
      <dl>
        <dt><code>X-Jarbor-Event-Id</code></dt><dd>Eindeutige ID, auch bei erneutem Versand unverändert.</dd>
        <dt><code>X-Jarbor-Timestamp</code></dt><dd>Unix-Zeit in Sekunden. Lehne veraltete Anfragen ab.</dd>
        <dt><code>X-Jarbor-Signature</code></dt><dd>Berechne mit dem gemeinsamen Schlüssel HMAC-SHA256 über <code>timestamp + "." + id + "." + rawBody</code>. Nutze die Headerwerte und die unveränderten Bytes der Nachricht. Vergleiche <code>sha256=</code> gefolgt vom Hexwert in Kleinbuchstaben in konstanter Zeit.</dd>
      </dl>
      <p>Bei Verbindungsfehlern oder HTTP 408, 429 und 5xx versucht Jarbor es nach 5 und dann nach 30 Sekunden erneut. Weiterleitungen werden nicht verfolgt.</p>
      <h3>Aus der Pipeline auf Jarbor zugreifen</h3>
      <p>Nutze einen eigenen <a href="#tokens">CI-Zugang</a> mit passenden Rechten. Beispiele für Bash und PowerShell findest du unter <a href="#builds">Builds</a> über „CI einrichten“.</p>
      <dl>
        <dt>Erreichbarkeit</dt><dd><code>GET /artifactory/api/system/ping</code></dd>
        <dt>Datei</dt><dd><code>GET, HEAD, PUT /artifactory/{'{repo}/{path}'}</code></dd>
        <dt>Metadaten</dt><dd><code>GET /artifactory/api/storage/{'{repo}/{path}'}</code></dd>
        <dt>Prüfsummensuche</dt><dd><code>GET /artifactory/api/search/checksum?sha256={'{hash}'}&amp;repos={'{repo}'}</code></dd>
      </dl>
      <p>Setze bei PUT <code>X-Checksum-Sha256</code> auf die Prüfsumme der Datei. Für die Veröffentlichung über eine vorhandene Prüfsumme verwende zusätzlich <code>X-Checksum-Deploy: true</code>.</p>
    </div>
  </details>
}

export function Integrations({api,info,notify}:Workspace){
  const [settings,setSettings]=useState<Settings>()
  const [selected,select]=useState('')
  const [action,ask]=useState<Action>()
  const [revision,reload]=useState(0)
  const [loading,wait]=useState(true)
  const [error,fail]=useState('')
  const desk=useRef<HTMLDivElement>(null)
  const update=()=>{wait(true);reload(n=>n+1)}
  useEffect(()=>{
    // Keep an open form or confirmation bound to the receiver that was selected.
    if(action)return
    return watchVisible(async signal=>{
      try{
        const next=await api.get<Settings>('/webhooks',signal)
        if(!signal.aborted){fail('');setSettings(next)}
        return next.hooks.some(h=>h.enabled&&h.deliveries.some(e=>!finished(e)))?2000:30000
      }catch(err){
        if(!signal.aborted)fail(message(err))
        return 30000
      }finally{if(!signal.aborted)wait(false)}
    })
  },[api,info,revision,action])
  const hooks=settings?.hooks??[]
  const hook=hooks.find(h=>h.id===selected)??hooks[0]
  const label=(h:Hook)=>hooks.some(other=>other.id!==h.id&&other.name===h.name&&other.repo===h.repo)
    ? h.name+' · '+h.id.slice(0,8) : h.name
  const canCreate=!!settings?.hosts.length&&localRepos(info).length>0&&hooks.length<20
  const blocked=!hook?'':!localRepos(info).some(r=>r.key===hook.repo)?'Das lokale Repository ist nicht aktiv.':
    !settings?.hosts.includes(receiverHost(hook))?'Der Zielhost ist nicht mehr freigegeben.':
    hook.certificate&&!settings.certificates.includes(hook.certificate)?'Das Zertifikatsprofil fehlt.':''
  function choose(id:string){
    select(id)
    if(desk.current&&desk.current.getBoundingClientRect().top<0)desk.current.scrollIntoView({block:'start'})
  }
  useIntent('integrations',intent=>{if(intent==='create'&&canCreate&&!action)ask({type:'create'})},!!settings)
  function done(id:string,text:string){
    ask(undefined)
    select(id)
    notify(text)
    update()
  }
  return <section className="integrations">
    <Heading title="Webhooks" subtitle="Benachrichtige deine CI-Pipeline, wenn Dateien in lokalen Repositories veröffentlicht werden.">
      <Button className="primary" disabled={!canCreate||loading||!!error} onClick={()=>ask({type:'create'})}><Plus/><span>Webhook einrichten</span></Button>
    </Heading>
    <Help/>
    {error&&<div className="panel hook-setup"><ErrorNote text={error}/><Button className="secondary" busy={loading} onClick={update}>Erneut versuchen</Button></div>}
    {!settings&&!error&&<p role="status">Webhooks werden geladen …</p>}
    {settings&&!error&&!canCreate&&<section className="panel hook-setup">
      {!settings.hosts.length?<><h2>Empfänger freigeben</h2>
        <p>Trage den Zielhost mit optionalem Port in <code>DEPOT_WEBHOOK_HOSTS</code> auf dem Server ein und starte Jarbor neu. Für private Adressen braucht der Host zusätzlich eine Freigabe in <code>DEPOT_PRIVATE_HOSTS</code>.</p>
      </>:!localRepos(info).length?<><h2>Lokales Repository erforderlich</h2>
        <p>Lege unter <a href="#repositories">Repositories</a> ein lokales Repository an oder aktiviere ein vorhandenes.</p>
      </>:<><h2>20 Webhooks eingerichtet</h2><p>Lösche einen nicht mehr benötigten Webhook, bevor du einen weiteren einrichtest.</p></>}
    </section>}
    {settings&&!error&&!hook&&canCreate&&<div className="panel">
      <Empty icon={Webhook} title="Noch keine Webhooks">
        <p>Verbinde ein lokales Repository mit einem HTTPS-Empfänger. Sende danach eine Testnachricht und prüfe hier, ob sie ankommt.</p>
      </Empty>
    </div>}
    {hook&&!error&&<div className="panel hook-desk" ref={desk}>
      <div className="hook-picker">
        <h2>Empfänger ({hooks.length})</h2>
        {hooks.map(h=><button type="button" className="hook-pick" key={h.id} aria-pressed={hook.id===h.id} onClick={()=>choose(h.id)}>
          <strong>{label(h)}</strong><span>{receiverHost(h)} · {h.repo}</span>
          <small className={h.enabled?'hook-on':'hook-paused'}>{h.enabled?'Aktiv':'Pausiert'}</small>
        </button>)}
      </div>
      <label className="hook-switch">Webhook auswählen<select value={hook.id} onChange={e=>select(e.target.value)}>
        {hooks.map(h=><option key={h.id} value={h.id}>{label(h)}{hooks.some(other=>other.id!==h.id&&other.name===h.name)&&' · '+h.repo}</option>)}
      </select></label>
      <section className="hook-detail" key={hook.id} aria-label={hook.name}>
        <header className="hook-head">
          <div><h2>{hook.name}</h2><span className={'tag'+(hook.enabled?'':' warning')}>{hook.enabled?'Aktiv':'Pausiert'}</span></div>
          <code>{hook.url}</code>
          <p>Repository <strong>{hook.repo}</strong>{hook.certificate&&<> · Zertifikat {hook.certificate}</>}</p>
          {!hook.enabled&&<p>Während der Pause werden neue Ereignisse nicht erfasst.</p>}
          {blocked&&<p><strong>{blocked}</strong> Prüfe die Konfiguration, bevor du weitere Nachrichten sendest.</p>}
        </header>
        <div className="hook-actions">
          <Button className="primary" onClick={()=>ask({type:'test',hook})} disabled={!hook.enabled||loading||!!blocked}><Send/><span>Test senden</span></Button>
          <Button className="secondary" disabled={loading||(!hook.enabled&&!!blocked)} onClick={()=>ask({type:hook.enabled?'pause':'enable',hook})}>
            {hook.enabled?<><Pause/>Pausieren</>:<><Play/>Aktivieren</>}
          </Button>
          <IconButton label="Webhook löschen" disabled={loading} onClick={()=>ask({type:'delete',hook})}><Trash2/></IconButton>
        </div>
        <section className="hook-history">
          <header><h3>Zustellungen</h3><span>Letzte 30 Tage · bis zu 50 Ereignisse</span>
            <IconButton label="Zustellungen aktualisieren" disabled={loading} onClick={update}><RefreshCw className={loading?'spin':''}/></IconButton>
          </header>
          {!hook.deliveries.length?<p className="hook-empty">Noch keine Zustellungen.{hook.enabled&&!blocked?' Sende einen Test, um den Empfang zu prüfen.':''}</p>:
            hook.deliveries.map(e=><Receipt key={e.id} event={e} active={hook.enabled}
              retry={loading||blocked?undefined:()=>ask({type:'retry',hook,event:e})}/>)}
        </section>
      </section>
    </div>}
    {action&&settings&&<HookDialog action={action} api={api} info={info} settings={settings} close={()=>ask(undefined)} done={done}/>}
  </section>
}
