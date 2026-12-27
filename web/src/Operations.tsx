import {useIntent} from './Guide'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpCircle, CheckCircle2, CircleAlert, Database, HardDrive, LockKeyhole, RefreshCw, Server, Terminal, type LucideIcon } from 'lucide-react'
import { Button, CopyButton, Empty, ErrorNote, Heading, type Workspace } from './shared'
import { message } from './api'
import './operations.css'

type Platform='windows'|'linux'
type Report={
  time:string,version:string,platform:Platform|'other',mode:'console'|'windows-service'|'systemd',
  javaVersion:string,bind:string,port:number,https:boolean,certificateExpires:string|null,
  dataPath:string,programPath:string,externalDatabase:boolean,ready:boolean,
  backupAt:string|null,backupVerified:boolean
}
const platforms={windows:'Windows',linux:'Linux',other:'Sonstiges System'}
const modes={console:'Konsole','windows-service':'Windows-Dienst',systemd:'systemd'}
const guides={
  service:{label:'Dienst installieren',icon:Server},
  https:{label:'HTTPS einrichten',icon:LockKeyhole},
  update:{label:'Jarbor aktualisieren',icon:ArrowUpCircle}
}
type Guide=keyof typeof guides
const clock=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'medium',timeZone:'UTC'})
const stamp=(time:string)=>clock.format(new Date(time))+' UTC'

function Group({icon:Icon,title,children}:{icon:LucideIcon,title:string,children:ReactNode}){
  return <section><h3><Icon/>{title}</h3><dl>{children}</dl></section>
}

function Current({report:r}:{report:Report}){
  const expires=r.certificateExpires
  const expired=!!expires&&Date.parse(expires)<=Date.parse(r.time)
  return <section className="panel ops-current" aria-label="Aktueller Serverstand">
    <header>
      <h2>Aktueller Serverstand</h2>
      <span className={'tag'+(r.ready?'':' warning')}>{r.ready?<CheckCircle2/>:<CircleAlert/>}{r.ready?'Bereit':'Nicht bereit'}</span>
      <time dateTime={r.time}>{stamp(r.time)}</time>
    </header>
    <div className="ops-values">
      <Group title="Laufzeit" icon={Server}>
        <dt>Jarbor</dt><dd>{r.version}</dd>
        <dt>System</dt><dd>{platforms[r.platform]}</dd>
        <dt>Startart</dt><dd>{modes[r.mode]}</dd>
        <dt>Java</dt><dd>{r.javaVersion}</dd>
      </Group>
      <Group title="Verbindung" icon={LockKeyhole}>
        <dt>Bindung</dt><dd>{r.bind}</dd>
        <dt>Port</dt><dd>{r.port}</dd>
        <dt>Protokoll</dt><dd>{r.https?'HTTPS':'HTTP'}</dd>
        <dt>Zertifikat</dt><dd>{!r.https?'HTTPS aus':!expires?'Ablauf unbekannt':
          <span className={expired?'danger':''}>{expired?'Abgelaufen am ':'Gültig bis '}{stamp(expires)}</span>}</dd>
      </Group>
      <Group title="Daten" icon={Database}>
        <dt>PostgreSQL</dt><dd>{r.externalDatabase?'Extern':'Eingebettet'}</dd>
        <dt>Letzte Sicherung</dt><dd>{r.backupAt?stamp(r.backupAt):'Keine Sicherung'}</dd>
        {r.backupAt&&<>
          <dt>Prüfung</dt><dd>{r.backupVerified?'Verifiziert':'Nicht verifiziert'}</dd>
          <dd className="hint ops-backup">Gespeicherter Prüfstatus der letzten verfügbaren Sicherung. <a href="#backups">Zu den Sicherungen</a></dd>
        </>}
      </Group>
    </div>
    <dl className="ops-paths">
      <dt>Programmordner</dt><dd><code>{r.programPath}</code></dd>
      <dt>Datenordner</dt><dd><code>{r.dataPath}</code></dd>
    </dl>
  </section>
}

function Step({title,children}:{title:string,children:ReactNode}){
  return <li><div><h3>{title}</h3>{children}</div></li>
}

function Example({code,label='Befehl'}:{code:string,label?:string}){
  return <div className="ops-command"><pre><code>{code}</code></pre>
    <CopyButton text={code} label={label+' kopieren'} compact/>
  </div>
}

const programs={windows:'C:\\Program Files\\Depot',linux:'/opt/depot'}
const data={windows:'C:\\ProgramData\\Depot\\data',linux:'/var/lib/depot'}
function Check({children}:{children:ReactNode}){
  return <Step title="Ergebnis prüfen">
    <p>{children} Kontrolliere anschließend den lokalen Bereitschaftstest über <code>GET /api/v1/health/ready</code> und den <a href="#monitoring">Systemzustand im Monitoring</a>.</p>
  </Step>
}

function Install({platform}:{platform:Platform}){
  const windows=platform==='windows'
  return <ol>
    <Step title="Neuen Datenbestand vorbereiten">
      <p>Der Dienst startet mit eigenen Daten in <code>{data[platform]}</code>. Daten und Konten aus der Konsole übernimmt er nicht automatisch.
        Prüfe vorab, dass dieser Ordner für die Neuinstallation frei ist. Sichere vorhandene Daten und beende die laufende Konsole, damit die Ports frei sind.</p>
    </Step>
    <Step title="Programm installieren">
      <p>Entpacke das vertrauenswürdige Paket separat. Der neue Programmordner darf noch nicht existieren. Führe diesen Befehl im entpackten Ordner {windows?'in einer PowerShell mit Administratorrechten':'mit sudo'} aus.</p>
      <Example code={windows?".\\Setup.cmd install 'C:\\Program Files\\Depot'":'sudo ./setup install /opt/depot'}/>
    </Step>
    <Step title="Dienst registrieren und starten">
      <p>Wechsle in den installierten Programmordner. Die Installation aktiviert und startet den Dienst automatisch.
        {windows?' Die Ausführung des PowerShell-Skripts muss lokal zugelassen sein.':' Jarbor läuft danach unter dem Dienstkonto depot.'}</p>
      <Example code={windows?"Set-Location -LiteralPath 'C:\\Program Files\\Depot'\n.\\DepotService.ps1 -Action Install":'cd /opt/depot\nsudo ./service install'} label="Dienstinstallation"/>
    </Step>
    <Check>Öffne am Server <code>http://127.0.0.1:8181</code> und richte das erste Administratorkonto ein. Prüfe als Startart „{windows?'Windows-Dienst':'systemd'}“ und den neuen Datenordner.</Check>
  </ol>
}

function Https({platform}:{platform:Platform}){
  const windows=platform==='windows'
  return <ol>
    <Step title="Zertifikat und Kennwort schützen">
      <p>Lege im Datenordner unter <code>tls/server.p12</code> einen PKCS12-Speicher mit genau einem privaten Schlüssel und der Zertifikatskette ab.
        Speichere das Kennwort einzeilig in <code>tls/password.txt</code>. {windows?'Beschränke den Lesezugriff auf Dienstkonto und Administratoren.':'Beide Dateien müssen dem Dienstkonto gehören und dürfen nur für den Eigentümer zugänglich sein (0600).'}</p>
    </Step>
    <Step title="Lokalen HTTPS-Zugang konfigurieren">
      <p>Sichere die bestehende Konfiguration. Setze diese Werte in <code>server.properties</code> im Datenordner. Speichere die Datei als UTF-8 ohne BOM.
        Das Beispiel bindet den Dienst ausschließlich an die lokale Adresse. Prüfe unter <a href="#settings?action=network">Einstellungen → Netzwerk</a> auch vorgemerkte Werte. Sie haben Vorrang vor den Werten in dieser Datei.</p>
      <Example code={'bind=127.0.0.1\nport=8443\ntls=true'} label="Konfiguration"/>
    </Step>
    <Step title="Konfiguration vorab prüfen">
      <p>Führe die Prüfung im installierten Programmordner mit denselben Umgebungswerten wie beim Start aus.
        <code> DEPOT_BIND</code>, <code>DEPOT_PORT</code> und <code>DEPOT_TLS</code> haben Vorrang. Behebe gemeldete Fehler vor dem Neustart.</p>
      <Example code={windows?".\\Setup.cmd check 'C:\\ProgramData\\Depot\\data'":'sudo -u depot ./setup check /var/lib/depot'} label="Prüfbefehl"/>
    </Step>
    <Step title="Dienst neu starten">
      <p>Bei einem Konsolenstart beendest du stattdessen die Anwendung und startest sie erneut mit demselben Datenordner.</p>
      <Example code={windows?'Restart-Service Depot':'sudo systemctl restart depot'} label="Neustartbefehl"/>
    </Step>
    <Check>Öffne die neue HTTPS-Adresse mit einem zum Zertifikat passenden Hostnamen und Port. Prüfe die Vertrauenskette im Browser und im Maven-Client. Passe die Repository-URLs an.</Check>
  </ol>
}

function Update({platform,report:r}:{platform:Platform,report:Report}){
  const windows=platform==='windows'
  if(r.externalDatabase) return <p className="access-warning" role="status">Dieser Server nutzt externes PostgreSQL. Der Update-Assistent unterstützt nur eingebettetes PostgreSQL 17.
    Sichere Datenbank und Datenordner gemeinsam im gestoppten Zustand und plane das Update mit der Datenbankadministration.</p>
  return <ol>
    <Step title="Sicherung erstellen und prüfen">
      <p>Setup {r.version} unterstützt die veröffentlichten Versionen von Depot 0.9.0 bis 2.5.0 und Jarbor 2.6.0 bis 3.3.0 mit eingebettetem PostgreSQL 17. Beende laufende Jobs und unterbrich Schreibzugriffe.
        Erstelle und prüfe eine aktuelle Sicherung unter <a href="#backups">Sicherungen</a>. Für das Update muss sie lokal im Standardordner <code>backups</code> des Datenordners liegen.</p>
      <p>Bewahre ZIP, zugehörige JSON-Datei und die Betriebskonfiguration zusätzlich getrennt und geschützt auf. Die Sicherung enthält Zugangsdaten.</p>
      {(!r.backupAt||!r.backupVerified)&&<p className="access-warning">Für diesen Server ist keine verifizierte letzte Sicherung ausgewiesen. Schließe die Prüfung vor dem Update ab.</p>}
    </Step>
    <Step title="Jarbor und die lokale Datenbank stoppen">
      <p>Bei Konsolenbetrieb beendest du die Anwendung direkt. Prüfe, dass auch das zugehörige PostgreSQL beendet ist. Sichere den vollständigen gestoppten Datenordner für die Rückkehr.</p>
      <Example code={windows?'Stop-Service Depot':'sudo systemctl stop depot'} label="Stoppbefehl"/>
    </Step>
    <Step title="Programmstand wechseln">
      <p>Entpacke das neue Paket separat. Führe diesen Befehl aus dem neuen Paket mit dem bisherigen Programmordner und dem zugehörigen Datenordner aus.
        Der Assistent prüft die Sicherung und behält den alten Programmordner als benachbartes Verzeichnis.</p>
      <Example code={windows?".\\Setup.cmd update 'C:\\Program Files\\Depot' 'C:\\ProgramData\\Depot\\data'":'sudo ./setup update /opt/depot /var/lib/depot'} label="Update-Befehl"/>
    </Step>
    <Step title="Neuen Stand starten">
      <p>Starte den Dienst erst nach erfolgreichem Update. Für den Konsolenbetrieb starte <code>{windows?'Jarbor.cmd':'./jarbor'}</code> mit der bisherigen Datenkonfiguration aus dem aktualisierten Programmordner.</p>
      <Example code={windows?'Start-Service Depot':'sudo systemctl start depot'} label="Startbefehl"/>
      <p><strong>Rückweg</strong> · Stoppe bei Problemen Jarbor und die lokale Datenbank. Verwende den alten Programmordner nur zusammen mit dem passenden gesicherten Datenstand vor dem Update.</p>
    </Step>
    <Check>Vergleiche Version, Port und Datenpfad und rufe ein bekanntes Artefakt ab, bevor du Schreibzugriffe wieder zulässt. Bewahre den bisherigen Stand bis zur erfolgreichen Prüfung auf.</Check>
  </ol>
}

function useGuide(){
  const [guide,select]=useState<Guide>('service')
  const [choice,choose]=useState<Platform>()
  return {guide,select,choice,choose}
}

function GuidePanel({report,check,settings}:{report:Report,check:()=>void,settings:ReturnType<typeof useGuide>}){
  const {guide,select,choice,choose}=settings
  const platform=choice??(report.platform==='other'?undefined:report.platform)
  return <section className="panel ops-guide" aria-label="Anleitungen">
    <div role="group" aria-label="Anleitung" className="ops-tabs">
      {(Object.keys(guides) as Guide[]).map(id=>{
        const {icon:Icon,label}=guides[id]
        return <Button key={id} aria-pressed={id===guide} onClick={()=>select(id)}><Icon/>{label}</Button>
      })}
    </div>
    <div className="ops-intro">
      <div>
        <h2>Schritte auf dem Server</h2>
        <p>Die Befehle sind Beispiele. Der Browser führt keine Änderungen aus.</p>
      </div>
      <div className="segments" role="group" aria-label="Beispielplattform">
        {(['windows','linux'] as const).map(id=>
          <Button key={id} aria-pressed={id===platform} onClick={()=>choose(id)}>{platforms[id]}</Button>)}
      </div>
    </div>
    {!platform?<p className="access-warning">Wähle die Plattform für die Anleitung aus.</p>:<>
      <div className="ops-examples">
        <h3><Terminal/>{platform==='windows'?'PowerShell als Administrator':'Linux-Terminal'} · Standardpfade</h3>
        <div><HardDrive/><span>Programm</span><code>{programs[platform]}</code></div>
        <div><Database/><span>Daten</span><code>{data[platform]}</code></div>
        <p>Damit bestehende Installationen weiterlaufen, behält Jarbor den Dienstnamen <code>{platform==='windows'?'Depot':'depot'}</code>, die Standardpfade und die Umgebungsvariablen <code>DEPOT_*</code> bei.</p>
        <p>Prüfe Programm- und Datenordner vor dem Ausführen. Passe abweichende Pfade an, insbesondere bei Konsolendaten.
          Halte die Anleitung offline bereit. Während eines Stopps ist die Oberfläche nicht erreichbar.</p>
        <p>Mit <code>{platform==='windows'?'.\\Setup.cmd':'./setup'}</code> ohne Argumente öffnest du den Assistenten im Terminal.</p>
      </div>
      {guide==='service'?<Install platform={platform}/>:guide==='https'?<Https platform={platform}/>:<Update platform={platform} report={report}/>}
      <Button className="secondary" onClick={check}><RefreshCw/>Serverstand prüfen</Button>
    </>}
  </section>
}

export function Operations({api,info}:Workspace){
  const settings=useGuide()
  const [report,setReport]=useState<Report>()
  const [error,setError]=useState('')
  const [revision,retry]=useState(0)
  const region=useRef<HTMLDivElement>(null)
  useIntent('operations',action=>{
    if(action==='https'||action==='update'){
      settings.select(action)
      requestAnimationFrame(()=>region.current?.querySelector<HTMLButtonElement>('.ops-tabs [aria-pressed=true]')?.focus())
    }
  },!!report)
  useEffect(()=>{
    const request=new AbortController()
    setReport(undefined)
    setError('')
    if(info.role==='admin'){
      api.get<Report>('/operations',request.signal)
        .then(result=>{if(!request.signal.aborted) setReport(result)})
        .catch(e=>{if(!request.signal.aborted) setError(message(e))})
    }
    return ()=>request.abort()
  },[api,info,revision])
  function check(){
    region.current?.focus({preventScroll:true})
    window.scrollTo(0,0)
    retry(n=>n+1)
  }
  return <div className="operations" ref={region} tabIndex={-1}>
    <Heading title="Serverbetrieb" subtitle="Prüfe die laufende Instanz und bereite Änderungen auf dem Server vor."><a className="secondary" href="#settings">Einstellungen öffnen</a></Heading>
    {error?<div className="panel empty"><ErrorNote text={error}/><Button className="secondary" onClick={check}>Erneut versuchen</Button></div>:
      !report?<section className="panel"><Empty icon={Server} title="Serverstand wird geladen …"/></section>:
      <><Current report={report}/><GuidePanel report={report} check={check} settings={settings}/></>}
  </div>
}

