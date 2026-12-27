import {useState} from 'react'
import {ArrowRight, Box, Cable, ChevronRight, Upload} from 'lucide-react'
import {repoUrl,type Repo, type Overview} from './api'
import {Button, CopyButton, Dialog, RepoMark, repoTypes} from './shared'

import {canPublish, credentials, gradleRepositories, serverEntry, serverId} from './portalConfig'

const explanations={
  local:'Hier liegen eigene Veröffentlichungen.',
  remote:'Externe Pakete werden beim Abruf zwischengespeichert.',
  virtual:'Jarbor durchsucht die Quellen in der festgelegten Reihenfolge.'
}

function Snippet({name,text,label}:{name:string,text:string,label:string}){
  return <section className="snippet" aria-label={name}>
    <div className="row"><strong>{name}</strong><CopyButton text={text} label={label} compact/></div>
    <pre>{text}</pre>
  </section>
}

export function Integration({repo,info}:{repo:Repo,info:Overview}){
  const [maven,toggle]=useState(true)
  const [technical,token]=useState(false)
  const ci=!!info.federated||technical
  const [publish,deploy]=useState(false)
  const url=repoUrl(repo.key)
  const canWrite=canPublish(repo,info)
  const upload=publish&&canWrite
  const {user,secret}=credentials(info,ci?'ci':'account')
  const server=serverEntry(repo.key,user,secret)
  const gradle=gradleRepositories(url,user,secret)
  const tag=upload&&repo.policy==='snapshot'?'snapshotRepository':'repository'
  const pom='<'+tag+'>\n  <id>'+serverId(repo.key)+'</id>\n  <url>'+url+'</url>\n</'+tag+'>'
  return <div className="integration stack">
    <div className="segments" role="group" aria-label="Build-Werkzeug">
      <Button aria-pressed={maven} onClick={()=>toggle(true)}>Maven</Button>
      <Button aria-pressed={!maven} onClick={()=>toggle(false)}>Gradle Kotlin</Button>
    </div>
    <div className="connect-options">
      <label>Zugang<select value={ci?'ci':'account'} onChange={e=>token(e.target.value==='ci')}>
        {!info.federated&&<option value="account">Benutzername und Passwort</option>}<option value="ci">CI mit Token</option>
      </select></label>
      {canWrite&&<label>Aufgabe<select value={upload?'publish':'read'} onChange={e=>deploy(e.target.value==='publish')}>
        <option value="read">Pakete abrufen</option><option value="publish">Veröffentlichen</option>
      </select></label>}
    </div>
    <div className="guide-tip">
      <h3>1 · Zugang vorbereiten</h3>
      <p>Setze <code>{secret}</code> als Umgebungsvariable {ci?'in der Pipeline':'in deiner Build-Umgebung'} auf {ci?(upload?'ein Token mit Schreibrecht für das Ziel':'ein Lesetoken'):'dein Jarbor-Passwort'}. Halte den Wert aus dem Projektcode heraus.</p>
      {ci&&<p>Der Benutzername <code>depot</code> bleibt für bestehende Pipelines gültig. Die Rechte bestimmt das Token.</p>}
      {ci&&info.role==='admin'&&<a href="#tokens">Technische Zugänge verwalten</a>}
    </div>
    {maven?<><Snippet name="2 · settings.xml unter servers" text={server} label="Konfiguration kopieren"/>
      <Snippet name={'3 · pom.xml unter '+(upload?'distributionManagement':'repositories')} text={pom} label="POM-Eintrag kopieren"/>
      <p className="hint">{upload?'Veröffentliche mit mvn deploy. Einträge in distributionManagement gelten projektweit.':'Ergänze die Abhängigkeit in der pom.xml. Den passenden Eintrag findest du in den Dateidetails.'}</p>
    </>:<>
      <Snippet name={'2 · build.gradle.kts'+(upload?' unter publishing':'')} text={gradle} label="Konfiguration kopieren"/>
      {upload&&<p className="hint">Voraussetzung ist eine konfigurierte Veröffentlichung mit dem Plugin maven-publish.</p>}
    </>}
    <a href={'#portal?'+new URLSearchParams({repo:repo.key})}>Zum Entwicklerportal <ArrowRight size={16}/></a>
    {url.startsWith('http:')&&<p className="hint">Für Server im Netzwerk HTTPS verwenden. Gradle kann unsichere HTTP-Quellen blockieren.</p>}
  </div>
}

export function Connect({info,close}:{info:Overview,close:()=>void}){
  const list=info.repositories.filter(r=>r.enabled)
  const [key,choose]=useState('')
  const repo=list.find(r=>r.key===key)??list.find(r=>r.key==='maven-public'&&r.type==='virtual')??list.find(r=>r.type==='virtual')??list[0]
  return <Dialog title="Projekt verbinden" close={close} wide>
    {repo?<div className="connect stack">
      <label>Repository<select value={repo.key} onChange={e=>choose(e.target.value)}>
        {list.map(r=><option key={r.key} value={r.key}>{r.key} · {repoTypes[r.type]}</option>)}
      </select></label>
      <div className="identity"><RepoMark type={repo.type}/><div>
        <p>{explanations[repo.type]}</p>
        <code>{repoUrl(repo.key)}</code>
      </div><CopyButton text={repoUrl(repo.key)} label="URL kopieren" compact/></div>
      <Integration key={repo.key} repo={repo} info={info}/>
      <a href={'#artifacts?repo='+repo.key}>Dateien in {repo.key} ansehen <ArrowRight size={16}/></a>
    </div>:<p>Kein aktives Repository verfügbar.</p>}
  </Dialog>
}

export function FirstSteps({connect,canUpload}:{connect:()=>void,canUpload:boolean}){
  return <section className="first-steps" aria-label="Erste Schritte">
    <button type="button" onClick={connect}><Cable/><span><strong>Projekt verbinden</strong><small>Konfiguration für Maven oder Gradle kopieren</small></span><ChevronRight/></button>
    <a href={canUpload?'#artifacts?upload=1':'#artifacts'}>{canUpload?<Upload/>:<Box/>}
      <span><strong>{canUpload?'Erste Datei hochladen':'Dateien entdecken'}</strong><small>{canUpload?'Ein lokales Ziel und den Maven-Pfad wählen':'Nach Pfad oder Koordinaten suchen'}</small></span><ChevronRight/></a>
  </section>
}
