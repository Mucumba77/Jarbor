import {useIntent} from './Guide'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpCircle, CheckCircle2, CircleAlert, ClipboardList, Database, Download, HardDrive, LockKeyhole, RefreshCw, Server, Terminal, type LucideIcon } from 'lucide-react'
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
  update:{label:'Jarbor aktualisieren',icon:ArrowUpCircle},
  acceptance:{label:'Betriebsabnahme',icon:ClipboardList}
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
      <span className={'tag'+(r.ready?'':' warning')}>{r.ready?<CheckCircle2/>:<CircleAlert/>}Datenbank und Speicher · <span>{r.ready?'Bereit':'Nicht bereit'}</span></span>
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
const release='3.8.0'
const signedArgs={
  windows:"'C:\\Jarbor\\Pakete' "+release+" 'C:\\Jarbor\\Schluessel\\release.pem'",
  linux:'/srv/jarbor/packages '+release+' /etc/jarbor/release.pem'
}
type PackageProps={platform:Platform,signed:boolean}

function Verify({platform,signed}:PackageProps){
  const windows=platform==='windows'
  const setup=windows?'.\\Setup.cmd':'./setup'
  if(!signed)return <Step title="Testpaket prüfen">
    <p>Verwende nur einen eigenen vertrauenswürdigen Testbuild in einer isolierten Umgebung. Entpacke ihn separat und prüfe die Dateiliste im entpackten Ordner. Diese Prüfung bestätigt keine Herkunft.</p>
    <Example code={setup+' verify'} label="Dateiprüfung"/>
  </Step>
  return <Step title="Paketsignatur prüfen">
    <p>Lege <code>Jarbor-{release}-{windows?'windows-x64.zip':'linux-x64.tar.gz'}</code>, <code>SHA256SUMS.txt</code> und <code>SHA256SUMS.txt.sig</code> im Paketordner ab. Lass das Archiv gepackt.</p>
    <p>Beziehe den öffentlichen Ed25519-Schlüssel im PEM-Format und das Setup {release} über einen unabhängigen, vertrauenswürdigen Weg. Halte Paket-, Setup-, Programm- und Datenordner getrennt. Lege den Schlüssel außerhalb dieser Ordner ab und starte die Prüfung aus dem separaten Setup-Ordner.</p>
    <Example code={setup+' verify-release '+signedArgs[platform]} label="Signaturprüfung"/>
    <p>Fahre nur bei gültiger Signatur und passender Prüfsumme fort. Die folgenden Setup-Befehle verwendest du im selben vertrauenswürdigen Ordner.</p>
  </Step>
}

function deployment({platform,signed}:PackageProps,action:'install'|'update'){
  const windows=platform==='windows'
  const setup=windows?'.\\Setup.cmd':'sudo ./setup'
  const target=windows?"'"+programs.windows+"'":programs.linux
  const folder=windows?"'"+data.windows+"'":data.linux
  return setup+' '+action+(signed?'-signed '+signedArgs[platform]:'')+' '+target+(action==='update'?' '+folder:'')
}

function Check({children}:{children:ReactNode}){
  return <Step title="Ergebnis prüfen">
    <p>{children} Kontrolliere anschließend den lokalen Bereitschaftstest über <code>GET /api/v1/health/ready</code> und den <a href="#monitoring">Systemzustand im Monitoring</a>.</p>
  </Step>
}

function Install({platform,signed}:PackageProps){
  const windows=platform==='windows'
  return <ol>
    <Verify platform={platform} signed={signed}/>
    <Step title="Neuen Datenbestand vorbereiten">
      <p>Der Dienst startet mit eigenen Daten in <code>{data[platform]}</code>. Daten und Konten aus der Konsole übernimmt er nicht automatisch.
        Prüfe vorab, dass dieser Ordner für die Neuinstallation frei ist. Sichere vorhandene Daten und beende die laufende Konsole, damit die Ports frei sind.</p>
    </Step>
    <Step title="Programm installieren">
      <p>Der neue Programmordner darf noch nicht existieren. Führe diesen Befehl {windows?'in einer PowerShell mit Administratorrechten':'mit sudo'} aus.</p>
      <Example code={deployment({platform,signed},'install')} label="Installationsbefehl"/>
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

function Update({platform,report:r,signed}:PackageProps&{report:Report}){
  const windows=platform==='windows'
  if(r.externalDatabase) return <><p className="access-warning" role="status">Dieser Server nutzt externes PostgreSQL. Der Update-Assistent unterstützt nur eingebettetes PostgreSQL 17.
    Sichere Datenbank und Datenordner gemeinsam im gestoppten Zustand und plane das Update mit der Datenbankadministration.</p>
    <ol><Verify platform={platform} signed={signed}/></ol></>
  return <ol>
    <Verify platform={platform} signed={signed}/>
    <Step title="Sicherung erstellen und prüfen">
      <p>Setup {release} unterstützt die veröffentlichten Versionen von Depot 0.9.0 bis 2.5.0 und Jarbor 2.6.0 bis {release} mit eingebettetem PostgreSQL 17. Beende laufende Jobs und unterbrich Schreibzugriffe.
        Erstelle und prüfe eine aktuelle Sicherung unter <a href="#backups">Sicherungen</a>. Für das Update muss sie lokal im Standardordner <code>backups</code> des Datenordners liegen.</p>
      <p>Bewahre ZIP, zugehörige JSON-Datei und die Betriebskonfiguration zusätzlich getrennt und geschützt auf. Die Sicherung enthält Zugangsdaten.</p>
      {platform!==r.platform?<p className="access-warning">Prüfe die Sicherung vor dem Update auf dem {platforms[platform]}-Zielserver. Der Link „Sicherungen“ zeigt die laufende Instanz.</p>:
        (!r.backupAt||!r.backupVerified)&&<p className="access-warning">Für diesen Server ist keine verifizierte letzte Sicherung ausgewiesen. Schließe die Prüfung vor dem Update ab.</p>}
    </Step>
    <Step title="Jarbor und die lokale Datenbank stoppen">
      <p>Bei Konsolenbetrieb beendest du die Anwendung direkt. Prüfe, dass auch das zugehörige PostgreSQL beendet ist. Sichere den vollständigen gestoppten Datenordner für die Rückkehr.</p>
      <Example code={windows?'Stop-Service Depot':'sudo systemctl stop depot'} label="Stoppbefehl"/>
    </Step>
    <Step title="Programmstand wechseln">
      <p>Verwende den bisherigen Programmordner und den zugehörigen Datenordner.
        Der Assistent prüft die Sicherung und behält den alten Programmordner als benachbartes Verzeichnis.</p>
      <Example code={deployment({platform,signed},'update')} label="Update-Befehl"/>
    </Step>
    {!windows&&<Step title="Optional · systemd-Unit aktualisieren">
      <p>Nach erfolgreichem Wechsel auf Jarbor 3.8 kannst du vor dem Start die unveränderte Standard-Unit aktualisieren. Damit erkennt systemd einen regulären Java-Stopp als erfolgreich. Der Befehl startet keinen Dienst und lehnt angepasste Units ab.</p>
      <Example code="sudo /opt/depot/service refresh" label="Befehl zur Aktualisierung der Unit"/>
    </Step>}
    <Step title="Neuen Stand starten">
      <p>Starte den Dienst erst nach erfolgreichem Update. Für den Konsolenbetrieb starte <code>{windows?'Jarbor.cmd':'./jarbor'}</code> mit der bisherigen Datenkonfiguration aus dem aktualisierten Programmordner.</p>
      <Example code={windows?'Start-Service Depot':'sudo systemctl start depot'} label="Startbefehl"/>
      <p><strong>Rückweg</strong> · Stoppe bei Problemen Jarbor und die lokale Datenbank. Verwende den alten Programmordner nur zusammen mit dem passenden gesicherten Datenstand vor dem Update.</p>
    </Step>
    <Check>Vergleiche Version, Port und Datenpfad und rufe ein bekanntes Artefakt ab, bevor du Schreibzugriffe wieder zulässt. Bewahre den bisherigen Stand bis zur erfolgreichen Prüfung auf.</Check>
  </ol>
}

type Checkpoint={title:string,task:string,finding:string,link?:[string,string]}

function Acceptance({platform,report:r}:{platform:Platform,report:Report}){
  const same=r.platform===platform
  const service=platform==='windows'?'Windows-Dienst Depot mit dem Konto LocalService':'systemd-Dienst depot.service mit dem Konto depot'
  const checks:Checkpoint[]=[
    {title:'Signiertes Update',task:'Prüfe Signatur und Prüfsumme vor dem Stoppen. Teste das Update und den Rückweg mit dem passenden Datenstand. Notiere Zielversion und Prüfnachweis.',
      finding:'Die Signatur ist am laufenden Server nicht ablesbar.',link:['#operations?action=update','Update vorbereiten']},
    {title:'Automatischer Dienststart',task:'Kontrolliere den '+service+'. Vergleiche die Systemstartzeit vor und nach einem Rechnerneustart. Prüfe, ob der Dienst selbständig startet.',
      finding:'Gemeldete Startart · '+modes[r.mode]},
    {title:'Maven über HTTPS',task:'Starte im Zielnetz einen Build mit eingeschränkten Rechten, leerem Cache und aktiver Zertifikatsprüfung. Vergleiche die Prüfsumme eines bekannten Artefakts.',
      finding:r.https?'HTTPS am Jarbor-Listener aktiv':'HTTP am Jarbor-Listener',link:['#operations?action=https','HTTPS einrichten']},
    {title:'Rücksicherung und Wiederanlauf',task:'Stelle eine geprüfte Sicherung getrennt wieder her. Miss die Zeit vom Ausfall bis zum ersten erfolgreichen Abruf und die Zeitspanne der verlorenen Daten. Vergleiche beide mit den Zielen für Wiederanlauf (RTO) und Datenverlust (RPO).',
      finding:!r.backupAt?'Keine Sicherung':r.backupVerified?'Letzte Sicherung verifiziert':'Letzte Sicherung nicht verifiziert',link:['#backups','Sicherungen öffnen']},
    {title:'Spitzen- und Dauerlast',task:'Teste separat mit repräsentativen Daten und Anfragen über mehrere Stunden. Vergleiche Antwortzeiten, Fehlerrate und freien Speicher mit den Betriebszielen.',
      finding:'Datenbank und Speicher · '+(r.ready?'bereit':'nicht bereit'),link:['#monitoring?action=history','Messverlauf öffnen']}
  ]
  function download(){
    const text=[
      'Jarbor · Betriebsabnahme · '+platforms[platform],
      'Vorlage · Keine automatische Prüfung oder Freigabe',
      'Testsystem / Datum / Verantwortliche: ____________________',
      'Ziele vor dem Test festlegen. Keine Zugangsdaten eintragen.',
      ...checks.flatMap(({title,task})=>['',title,task,'Ziel: __________','Messwert / Ergebnis: __________','Nachweis: __________'])
    ].join('\r\n')
    const a=document.createElement('a')
    a.download='Jarbor-Betriebsabnahme-'+platform+'.txt'
    a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
    a.click()
    window.setTimeout(()=>URL.revokeObjectURL(a.href),60_000)
  }
  return <section className="ops-acceptance" aria-label="Prüfschritte">
    <header>
      <div>
        <h3>Prüfprotokoll für {platforms[platform]}</h3>
        <p>Lege die Betriebsziele vorab fest. Teste auf einem isolierten System. Die Vorlage enthält keine Serverdaten.</p>
        <p>{same?'Die Angaben zeigen den aktuellen Serverstand. Die Abnahme und Freigabe erfolgen separat.':
          'Diese Instanz läuft auf einem anderen System. Prüfe die Befunde auf dem Zielserver.'}</p>
      </div>
      <Button className="secondary" onClick={download}><Download/>Vorlage herunterladen</Button>
    </header>
    <ul className="ops-checks">
      {checks.map(({title,task,finding,link})=><li key={title}>
        <div><h3>{title}</h3><p>{task}</p></div>
        <div className="ops-finding">
          <span>{same?finding:'Am Zielsystem prüfen'}</span>
          {link&&(same||link[0].startsWith('#operations'))&&<a href={link[0]}>{link[1]}</a>}
        </div>
      </li>)}
    </ul>
  </section>
}

function useGuide(){
  const [guide,setGuide]=useState<Guide>('service')
  const [choice,setChoice]=useState<Platform>()
  const [signed,setSigned]=useState(true)
  function select(id:Guide){setSigned(true);setGuide(id)}
  function choose(id:Platform){setSigned(true);setChoice(id)}
  return {guide,select,choice,choose,signed,setSigned}
}

function GuidePanel({report,check,settings}:{report:Report,check:()=>void,settings:ReturnType<typeof useGuide>}){
  const {guide,select,choice,choose,signed,setSigned}=settings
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
        <h2>{guide==='acceptance'?'Betriebsabnahme vorbereiten':'Schritte auf dem Server'}</h2>
        <p>{guide==='acceptance'?'Der Browser startet keine Tests.':'Die Befehle sind Beispiele. Der Browser führt keine Änderungen aus.'}</p>
      </div>
      <div className="segments" role="group" aria-label="Beispielplattform">
        {(['windows','linux'] as const).map(id=>
          <Button key={id} aria-pressed={id===platform} onClick={()=>choose(id)}>{platforms[id]}</Button>)}
      </div>
    </div>
    {!platform?<p className="access-warning">Wähle die Plattform für die Anleitung aus.</p>:<>
      {guide==='acceptance'?<Acceptance platform={platform} report={report}/>:<>
      {guide!=='https'&&<div className="ops-package">
        <h3>Paket für Jarbor {release}</h3>
        <div className="segments" role="group" aria-label="Paketart">
          <Button aria-pressed={signed} onClick={()=>setSigned(true)}>Signiertes Paket</Button>
          <Button aria-pressed={!signed} onClick={()=>setSigned(false)}>Unsignierter Test</Button>
        </div>
        {signed?<p>Die Signatur prüfst du vor der Installation auf dem Server. Verwende dafür ein separat bezogenes, vertrauenswürdiges Setup.</p>:
          <p className="access-warning" role="status">Nur für isolierte Tests. Diese Befehle prüfen keine Signatur und sind für den Produktivbetrieb ungeeignet.</p>}
      </div>}
      <div className="ops-examples">
        <h3><Terminal/>{platform==='windows'?'PowerShell als Administrator':'Linux-Terminal'} · Standardpfade</h3>
        <div><HardDrive/><span>Programm</span><code>{programs[platform]}</code></div>
        <div><Database/><span>Daten</span><code>{data[platform]}</code></div>
        <p>Damit bestehende Installationen weiterlaufen, behält Jarbor den Dienstnamen <code>{platform==='windows'?'Depot':'depot'}</code>, die Standardpfade und die Umgebungsvariablen <code>DEPOT_*</code> bei.</p>
        <p>Prüfe Programm- und Datenordner vor dem Ausführen. Passe abweichende Pfade an, insbesondere bei Konsolendaten.
          Halte die Anleitung offline bereit. Während eines Stopps ist die Oberfläche nicht erreichbar.</p>
        {(guide==='https'||!signed)&&<p>Mit <code>{platform==='windows'?'.\\Setup.cmd':'./setup'}</code> ohne Argumente öffnest du den Assistenten im Terminal.</p>}
      </div>
      {guide==='service'?<Install platform={platform} signed={signed}/>:guide==='https'?<Https platform={platform}/>:<Update platform={platform} report={report} signed={signed}/>}
      </>}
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
    if(action==='https'||action==='update'||action==='acceptance'){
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

