import {useCallback, useEffect, useRef, useState} from 'react'
import {ArrowDown, ArrowUp, ArrowRight, CornerDownLeft, Search, PackageSearch, Cable, KeyRound, type LucideIcon} from 'lucide-react'
import {Dialog, repoTypes} from './shared'
import type {Overview} from './api'

type Tip = [string,string,string]
export const guide = {
  dashboard:['Schnell einsteigen','Suche nach einer Datei oder öffne eine Aufgabe. Die Übersicht richtet sich nach deinen Rechten und den verfügbaren Quellen.','Zur Übersicht','Start Dashboard Aufgaben'],
  portal:['Projekt vorbereiten','Wähle ein Repository und eine JAR. Lade die Vorlagen für Maven oder Gradle in einen eigenen Ordner und setze das Passwort in der Build-Umgebung.','Entwicklerportal öffnen','Vorlagen Projekt verbinden Maven Gradle Kotlin settings.xml pom.xml build.gradle.kts einbinden JAR veröffentlichen'],
  connections:['Quellen verstehen','Wähle eine virtuelle Gruppe für die Reihenfolge ihrer Quellen. Ein Klick auf eine Quelle zeigt umgekehrt ihre Gruppen. Welche Datei tatsächlich Vorrang hat, siehst du in den Dateidetails.','Verbindungen ansehen','Diagramm Netzwerk Gruppen Reihenfolge Zuordnung Quellen'],
  dependencies:['Module erkunden','Öffne eine Projekt-POM. Unter „Direkt“ siehst du die Deklarationen. „Graph & Konflikte“ zeigt, welche Versionen Maven aus den verfügbaren POMs auswählt und über welche Pfade sie ins Projekt kommen.','Abhängigkeiten erkunden','Maven POM Graph Baum Bibliotheken Module Versionskonflikte Profile Scope'],
  repositories:['Projekt verbinden','Wähle ein virtuelles Repository für mehrere Quellen unter einer URL. Über „Projekt verbinden“ erhältst du die Konfiguration für Maven oder Gradle. Zum Veröffentlichen brauchst du ein lokales Repository mit Schreibzugriff.','Projekt verbinden','Maven Gradle settings.xml Spiegel Mirror URL einrichten'],
  artifacts:['Datei finden und einbinden','Suche nach einem Namen oder öffne den Maven-Filter. Im Treffer siehst du die Herkunft und kannst die Abhängigkeit kopieren. Unter „Weitere Versionen“ vergleichst du Dateien, Eigenschaften und direkte POM-Abhängigkeiten.','Artefakte durchsuchen','JAR POM Paket suchen finden artifactId groupId Version Classifier Download Papierkorb wiederherstellen Vergleich vergleichen Snapshots'],
  builds:['Vom Build zur Datei','Öffne eine Build-Nummer und wähle eine Ausgabe oder Abhängigkeit. Für neue Einträge muss deine Pipeline einen Build-Bericht an Jarbor senden.','Builds ansehen','CI Pipeline Build-Info freigeben Promotion'],
  activities:['Änderungen nachvollziehen','Durchsuche alle sichtbaren Änderungen. Grenze sie nach Aktion, Person, Repository, Pfad oder Zeitraum ein. Verlinkte Ziele öffnen den heutigen Bestand.','Aktivitäten ansehen','Verlauf Ereignisse Änderungen Protokoll Filter Zeitraum'],
  users:['Konten einrichten','Lege für jede Person ein Konto an. Die Rolle „Individuell“ startet ohne Freigaben. Über das Schild am Konto kannst du den tatsächlichen Zugriff prüfen.','Benutzer verwalten','Konto Rolle Person anlegen'],
  groups:['Ein Team zusammenstellen','Fasse Konten in einer Gruppe zusammen und erteile anschließend unter Berechtigungen eine gemeinsame Freigabe. Globale Rollen gelten weiterhin.','Gruppen verwalten','Team Mitglieder'],
  permissions:['Zugriff nachvollziehen','Wähle bei „Zugriff prüfen“ eine Person, ein Repository und bei Bedarf den Dateipfad. Die Auswertung zeigt, welche Rechte direkt oder über Gruppen gelten.','Berechtigungen öffnen','Freigabe erteilen Rechte Zugriff prüfen'],
  tokens:['Automatisierung anbinden','Verwende für die CI einen eigenen, befristeten Zugang. Kopiere den Wert direkt nach dem Erstellen in die Geheimnisverwaltung der Pipeline. Für die Weboberfläche genügt dein persönliches Konto.','Zugriffstokens verwalten','CI Zugang Token widerrufen erstellen'],
  storage:['Platz schaffen','Leere den Papierkorb erst, wenn du keine Dateien daraus mehr benötigst. Neu verwaiste Binärobjekte bleiben für die Haltefrist geschützt. Danach gibt die Bereinigung unter „Verwaiste Objekte“ Speicher frei.','Speicher prüfen','Bereinigung Quoten Limit Automatik verwaiste Objekte'],
  backups:['Eine Sicherung prüfen','Erstelle eine Sicherung und prüfe das Archiv im Verlauf. Die Wiederherstellung erzeugt einen separaten Datenordner. Der Wechsel auf diesen Stand erfolgt auf dem Server.','Sicherungen öffnen','Backup Restore Archiv Zeitplan Wiederherstellen'],
  maintenance:['Wartung planen','Vergleiche die nächsten Termine in Serverzeit. Plane Sicherungen, Integritätsprüfungen und Bereinigungen möglichst zu unterschiedlichen Zeiten. Im Verlauf kannst du nach Aufgabe, Status und Auslöser filtern.','Wartung öffnen','Wartungsaufgaben Zeitpläne Automatik Aufträge Verlauf Bereinigung'],
  monitoring:['Eine Störung eingrenzen','Öffne die aktive Meldung und prüfe den betroffenen Messwert. Quittieren bestätigt nur die Kenntnisnahme. Unter „Leistung“ siehst du den POM-Index und die Cachetreffer. Bei langsamen und fehlerhaften Maven-Abrufen führt „Abruf prüfen“ zur Anfrage-ID.','Monitoring öffnen','Fehler Alarm Meldung Status Diagnose Grenzwerte'],
  retrievals:['Eine Anfrage nachvollziehen','Suche nach der Anfrage-ID aus dem Antwortheader X-Request-Id. Öffne den Eintrag, um die damals geprüften Quellen und Regeln zu sehen. Der JSON-Bericht enthält Kontonamen und Pfade.','Abrufe ansehen','Anfrage-ID Fehler Diagnose Verlauf Cache Quelle Suchweg Protokoll JSON Bericht'],
  integrations:['Eine Pipeline benachrichtigen','Wähle ein lokales Repository und ein freigegebenes HTTPS-Ziel. Prüfe zuerst mit einem Testereignis, ob die Pipeline die Signatur akzeptiert. Im Verlauf kannst du einzelne Zustellungen wiederholen.','Webhooks öffnen','CI Pipeline Automation Webhook Signatur Ereignis Zustellung'],
  settings:['Jarbor einrichten','Prüfe Netzwerk, Zertifikate, Firmenanmeldung und Freigabeziele. Gespeicherte Änderungen gelten ab dem nächsten Dienststart. Frühere Einstellungen kannst du im Verlauf erneut prüfen und übernehmen.','Einstellungen öffnen','Systemkonfiguration OIDC Netzwerk Zertifikate Proxy Freigaben Verlauf'],
  operations:['Den Server vorbereiten','Prüfe die Paketsignatur mit einem separat bezogenen Setup. Vergleiche die Beispielpfade mit deiner Installation und halte die Anleitung vor einem Neustart offline bereit. Unter „Betriebsabnahme“ findest du die Prüfvorlage.','Serverbetrieb öffnen','Installation Dienst HTTPS Zertifikat Update Linux Windows Paketsignatur Betriebsabnahme']
} as const
type Page=keyof typeof guide
type Destination={id:Page,label:string,icon:LucideIcon}
const tasks:Partial<Record<Page,Tip[]>>={
  repositories:[['Repository anlegen','create','Neue lokale Ablage, Remote-Quelle oder virtuelle Gruppe']],
  users:[['Benutzer anlegen','create','Persönliches Konto mit Passwort einrichten']],
  groups:[['Gruppe anlegen','create','Mitglieder zu einem Team zusammenfassen']],
  permissions:[['Zugriff prüfen','check','Rechte für ein Konto und einen Pfad prüfen']],
  tokens:[['Token erstellen','create','Technischen Zugang für eine Pipeline erstellen']],
  backups:[['Sicherungsverlauf','archives','Archiv prüfen oder wiederherstellen'],['Zeitplan bearbeiten','schedule','Automatische Sicherung einrichten']],
  storage:[['Integritätsprüfung','integrity','Größe und SHA-256 prüfen, Zeitplan bearbeiten und JSON-Berichte aus dem Prüfverlauf laden'],['Repository-Quoten','quotas','Speicherlimit eines Repositories ändern'],['Haltefrist ändern','hold','Schutzdauer für verwaiste Binärobjekte und Automatik einstellen']],
  maintenance:[['Wartungszeiten vergleichen','plans','Nächste Termine und gleiche Startzeiten erkennen'],['Bereinigung planen','cleanup','Rhythmus, Aufbewahrung im Papierkorb und Haltefrist festlegen'],['Wartungsverlauf','history','Manuelle und geplante Läufe prüfen']],
  monitoring:[['Messverlauf','history','Spitzen und Messlücken der letzten 30 Tage prüfen'],['Prometheus','prometheus','Adresse und Konfigurationsvorlage kopieren'],['Leistung','performance','POM-Index pausieren oder fortsetzen, Cachetreffer und langsame Abrufe prüfen'],['Fehlerprotokoll','errors','Fehlgeschlagene Anfragen und IDs ansehen'],['Grenzwerte einstellen','thresholds','Wann soll Jarbor eine Meldung anzeigen?']],
  integrations:[['Webhook einrichten','create','Eine Pipeline bei Änderungen benachrichtigen']],
  settings:[['Einrichtung starten','setup','Jarbor Schritt für Schritt einrichten'],['Firmenanmeldung','oidc','Anbieter und Gruppen zuordnen'],['Konfigurationsverlauf','history','Einen früheren Stand prüfen und wiederherstellen']],
  operations:[['HTTPS einrichten','https','Anleitung zu Zertifikat und Verbindung'],['Jarbor aktualisieren','update','Paketsignatur prüfen und Update auf dem Server vorbereiten'],['Betriebsabnahme','acceptance','Vorlage für Dienststart, Rücksicherung, Wiederanlauf und Lasttest']]
}
const related:Record<Page,Page[]>={
  dashboard:['portal','repositories','artifacts','dependencies'],portal:['artifacts','repositories','dependencies'],connections:['repositories','artifacts'],dependencies:['artifacts','builds'],
  repositories:['portal','connections','artifacts','users'],artifacts:['portal','dependencies','repositories','builds'],builds:['artifacts','tokens'],
  activities:['artifacts','monitoring','retrievals'],users:['groups','permissions'],groups:['users','permissions'],
  permissions:['users','groups'],tokens:['users','permissions'],storage:['maintenance','artifacts','backups'],
  maintenance:['storage','backups','monitoring'],backups:['maintenance','storage','operations'],
  monitoring:['maintenance','retrievals','storage','operations'],operations:['settings','backups','monitoring'],settings:['operations','groups','repositories'],
  integrations:['builds','tokens','activities'],
  retrievals:['monitoring','activities','connections']
}

// Intents open a view or form only. Refreshing the page must never repeat an action.
export function useIntent(page:Page,open:(action:string)=>void,ready=true,accept?:(action:string)=>boolean){
  useEffect(()=>{
    function read(){
      if(!ready || location.hash.split('?')[0]!=='#'+page)return
      const params=new URLSearchParams(location.hash.split('?')[1])
      const action=params.get('action')
      if(!action||accept&&!accept(action))return
      params.delete('action')
      history.replaceState(history.state,'',location.hash.split('?')[0]+(params.size?'?'+params:''))
      open(action)
    }
    read()
    window.addEventListener('hashchange',read)
    return ()=>window.removeEventListener('hashchange',read)
  },[open,ready,page,accept])
}

const sections={
  maintenance:{plans:'Zeitpläne',history:'Verlauf'},
  storage:{cleanup:'Bereinigung',integrity:'Integritätsprüfung',quotas:'Repository-Quoten'},
  monitoring:{history:'Messverlauf',performance:'Leistung',traffic:'HTTP-Verlauf',usage:'Zugriffe je Repository',errors:'Fehlerprotokoll',prometheus:'Prometheus'},
  backups:{archives:'Sicherungsverlauf',jobs:'Aufträge'}
}

export function PageSections({page,only}:{page:keyof typeof sections,only?:string}){
  const [current,mark]=useState('')
  const nav=useRef<HTMLElement>(null)
  useEffect(()=>{
    // Keep the index in sync when polling changes the height of earlier sections.
    const root=nav.current?.parentElement
    if(!root)return
    let frame=0
    const measure=()=>{
      frame=0
      const visible=Object.keys(sections[page]).filter(id=>!only||only===id)
        .map(id=>document.getElementById(page+'-'+id)).filter((el):el is HTMLElement=>!!el)
      const edge=(nav.current?.offsetHeight||0)+48
      const atEnd=window.scrollY>0 && window.scrollY+innerHeight>=document.documentElement.scrollHeight-1
      const here=visible.filter(el=>el.getBoundingClientRect().top<=edge).at(-1)
      mark((atEnd?visible.at(-1):here)?.id||'')
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure)}
    const resize=new ResizeObserver(schedule)
    resize.observe(root)
    window.addEventListener('scroll',schedule,{passive:true})
    return ()=>{
      resize.disconnect()
      window.removeEventListener('scroll',schedule)
      cancelAnimationFrame(frame)
    }
  },[page,only])
  const show=useCallback((action:string)=>{
    const target=document.getElementById(page+'-'+action)
    if(!target)return
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  },[page])
  // Closing Help re-renders the page before hashchange. Keep the listener stable
  // so the shell handles navigation before we consume the section intent.
  const jump=useCallback((action:string)=>requestAnimationFrame(()=>{
    if(location.hash.split('?')[0]==='#'+page&&!document.querySelector('dialog[open]'))show(action)
  }),[page,show])
  const accepts=useCallback((action:string)=>Object.hasOwn(sections[page],action),[page])
  useIntent(page,jump,true,accepts)
  return <nav className="page-sections" aria-label="Auf dieser Seite" ref={nav}>
    {Object.entries(sections[page]).filter(([id])=>!only||only===id).map(([id,name])=>
      <button key={id} type="button" aria-current={current===page+'-'+id?'location':undefined} onClick={()=>show(id)}>{name}<ArrowDown/></button>)}
    <a href="#content" aria-label="Zum Seitenanfang" title="Zum Seitenanfang" onClick={e=>{
      e.preventDefault()
      document.querySelector<HTMLElement>('.page h1')?.focus({preventScroll:true})
      window.scrollTo(0,0)
    }}><ArrowUp/></a>
  </nav>
}

type Entry={name:string,description:string,icon:LucideIcon,target:string}
type GuideProps={mode:'find'|'help',page:Page,destinations:Destination[],info:Overview,close:()=>void,password:()=>void}
export function Guide({mode,page,destinations,info,close,password}:GuideProps){
  const [query,search]=useState('')
  const [index,select]=useState(0)
  const list=useRef<HTMLDivElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const help=mode==='help'
  const text=query.trim()
  const term=text.toLowerCase()
  const entries:Entry[]=[]
  const match=(s:string)=>term.split(/\s+/).every(word=>s.toLowerCase().includes(word))
  const canUpload=info.repositories.some(r=>r.enabled&&r.type==='local'&&info.writable.includes(r.key))
  const actions:Entry[]=[]
  const pages:Entry[]=[]
  for(const {id,label,icon} of destinations){
    const [,description,verb,tags]=guide[id]
    if(!help&&text&&info.role==='admin'&&id==='repositories'&&match('Auswirkungen prüfen Pfad Vorschau Suchweg')){
      pages.push({name:'Auswirkungen prüfen',description:'Repository bearbeiten und einen Maven-Pfad vergleichen',icon,target:'#repositories'})
    }else if(help?related[page].includes(id):match(label+' '+tags)){
      pages.push({name:help&&id==='repositories'?'Repositories ansehen':help?verb:label,description:help?description:guide[id][0],icon,target:'#'+id})
    }
    if(info.role!=='admin')continue
    for(const [name,action,detail] of tasks[id]||[]){
      if(help?id===page:match(name+' '+detail))actions.push({name,description:detail,icon,target:'#'+id+'?action='+action})
    }
  }
  if((help?['dashboard','repositories','artifacts'].includes(page):match('Projekt verbinden Maven Gradle Repository einbinden'))&&info.repositories.some(r=>r.enabled)){
    actions.unshift({name:'Projekt verbinden',description:'URL und Konfiguration für Maven oder Gradle',icon:Cable,target:'#repositories?action=connect'})
  }
  if(help?page==='artifacts':text&&match('Maven-Filter Koordinaten groupId artifactId Version Classifier Dateiendung vergleichen')){
    actions.push({name:'Maven-Filter öffnen',description:'Nach Koordinaten oder Teilen davon suchen',icon:PackageSearch,target:'#artifacts?filter=maven'})
  }
  if(help?page==='artifacts':text&&match('Weitere Filter Erweiterte Suche Ordner Dateiname Größe Zeitraum Remote-Cache Releases Snapshots Sortierung')){
    actions.push({name:'Weitere Filter öffnen',description:'Nach Ordner, Dateiname, Quelle, Zeitraum und Größe suchen',icon:PackageSearch,target:'#artifacts?filter=advanced'})
  }
  if(help?page==='artifacts':text&&match('Maven-Module Modul Explorer Versionen Quellen Repository')){
    actions.push({name:'Maven-Module öffnen',description:'Versionen und physische Repositories je Modul ansehen',icon:PackageSearch,target:'#artifacts?view=modules'})
  }
  if(canUpload && (help?['dashboard','repositories','artifacts'].includes(page):match('Datei hochladen veröffentlichen Upload Deploy'))){
    actions.push({name:'Datei hochladen',description:'Einzelne Datei in einem lokalen Repository ablegen',icon:PackageSearch,target:'#artifacts?upload=1'})
  }
  if(!help && !info.federated && match('Passwort ändern Konto')){
    actions.push({name:'Passwort ändern',description:'Eigenes Konto',icon:KeyRound,target:'password'})
  }
  if(help)entries.push(...actions,...pages.filter(p=>!actions.some(a=>a.name===p.name)))
  else {
    const repos=info.repositories.filter(r=>match(r.key+' '+r.description)).slice(0,6).map(r=>({
      name:r.key,description:repoTypes[r.type]+(r.enabled?' · Einbindung und Dateien':' · Deaktiviert'),icon:Cable,target:'#repositories?setup='+encodeURIComponent(r.key)
    }))
    if(!text)entries.push(...actions.slice(0,3),...pages)
    else {
      const searchAction={name:'In Artefakten suchen',description:text,icon:PackageSearch,target:'#artifacts?q='+encodeURIComponent(text)}
      const direct=[...pages,...repos,...actions].filter(entry=>match(entry.name))
        .sort((a,b)=>Number(b.name.toLowerCase()===term)-Number(a.name.toLowerCase()===term))
      entries.push(...direct,searchAction,...[...pages,...repos,...actions].filter(entry=>!direct.includes(entry)))
    }
  }
  const selected=Math.min(index,entries.length-1)
  useEffect(()=>{input.current?.focus()},[])
  useEffect(()=>{list.current?.children[selected]?.scrollIntoView({block:'nearest'})},[selected,text])
  function choose(entry:Entry){
    close()
    if(entry.target==='password')password()
    else if(location.hash!==entry.target)location.hash=entry.target
    else document.querySelector<HTMLElement>('.page h1')?.focus()
  }
  return <Dialog title={help?'Hilfe · '+destinations.find(d=>d.id===page)?.label:'Suchen und öffnen'} close={close} wide>
    {help?<div className="guide-tip"><h3>{guide[page][0]}</h3><p>{guide[page][1]}</p>
      {page==='artifacts'&&<p>Für die direkte Suche genügt etwa <code>org.slf4j:slf4j-api</code>. Unter „Weitere Filter“ grenzt du etwa den Ordner, die Dateigröße und den Speicherzeitraum ein. Unter „Maven-Module“ siehst du die Quellen je Version. Wähle zum Vergleichen die Basisdatei und öffne „Weitere Versionen“. Mit „Auswirkungen prüfen“ siehst du vor einer Änderung, welche Projekte die Version verwenden könnten. Wähle dazu bis zu sechs Projekt-POMs und bei Bedarf Maven-Profile aus.</p>}
      {page==='repositories'&&info.role==='admin'&&<p>Öffne „Bearbeiten“ und dann „Auswirkungen prüfen“. Gib einen Maven-Pfad ein, um die Quelle vor und nach deiner Änderung anhand des lokalen Bestands zu vergleichen.</p>}
      {page==='storage'&&info.role==='admin'&&<p>Plane die Integritätsprüfung täglich oder wöchentlich in Serverzeit. Im Verlauf bleiben die letzten 30 beendeten Prüfungen zum Lesen verfügbar. Eine Reparatur aus einer Sicherung ist nur aus dem aktuellen, vollständig abgeschlossenen Bericht möglich und gilt für alle Verweise auf das Objekt.</p>}
    </div>:
      <label className="search guide-search"><Search/><input ref={input} role="combobox" aria-label="Suchen und öffnen" aria-controls="jump-list"
        aria-activedescendant={'jump-'+selected} aria-expanded="true" aria-autocomplete="list" autoComplete="off" maxLength={511}
        placeholder="Seite oder Datei suchen" value={query} onChange={e=>{search(e.target.value);select(0)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault()
            select((selected+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length)
          }
          if(e.key==='Enter'){e.preventDefault();choose(entries[selected])}
        }}/></label>}
    <div className="jump-items" ref={list} id="jump-list" role={help?'group':'listbox'} aria-label={help?'Nächste Schritte':'Ziele'}>
      {entries.map(({name,description,icon:Icon,target},i)=><button type="button" key={target} id={'jump-'+i} role={help?undefined:'option'}
        aria-selected={help?undefined:i===selected} tabIndex={help?0:-1} onClick={()=>choose(entries[i])}>
        <Icon/><span><strong>{name}</strong>{description!==name&&<small>{description}</small>}</span>
        {!help&&i===selected?<CornerDownLeft/>:<ArrowRight/>}
      </button>)}
    </div>
    {!help&&<p className="hint jump-hint">↑ ↓ Auswählen · Eingabe Öffnen · Esc Schließen</p>}
  </Dialog>
}
