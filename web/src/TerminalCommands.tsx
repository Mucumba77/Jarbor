import { validPath, type ArtifactDetail, type Overview, type Repo } from './api'
import { canPublish, credentials } from './portalConfig'
import { Button, CopyButton, ErrorNote } from './shared'

// Keep pasted arguments literal in PowerShell, the Windows .cmd wrapper and POSIX shells.
// In particular, never interpolate a raw search term, fragment, or credentials into a command.
function serverUrl(){
  const {protocol,hostname,origin}=window.location
  if(!/^(?:[a-z0-9._-]+|\[[a-f0-9:]+\])$/i.test(hostname))return
  if(protocol==='https:'||protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(hostname))return origin
}

function downloadName(path:string){
  const file=path.split('/').at(-1)!
  // Avoid hidden files, Windows device names and excessively long local paths.
  return /^[a-z0-9_][a-z0-9_+@.~-]{0,150}\.jar$/i.test(file)&&!/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(file)
    ?file:'jarbor-download.jar'
}

type Props={
  repo:Repo,info:Overview,access:'account'|'ci',detail?:ArtifactDetail,upload:boolean,
  linux:boolean,setLinux:(value:boolean)=>void
}

export function TerminalCommands({repo,info,access,detail,upload,linux,setLinux}:Props){
  const url=serverUrl()
  if(!url)return <ErrorNote text="Öffne Jarbor über HTTPS. Die CLI unterstützt HTTP nur für lokale Verbindungen."/>
  const {user,secret}=credentials(info,access)
  if(!/^[a-z][a-z0-9-]{0,62}$/.test(repo.key)||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(user))
    return <ErrorNote text="Repository oder Konto ist für diese Befehle ungeeignet."/>
  if(upload&&!canPublish(repo,info))return <ErrorNote text="Für dieses Ziel ist kein direkter Upload möglich."/>
  if(detail&&(!validPath(detail.item.path)||!/^[a-f0-9]{64}$/.test(detail.item.sha256)))
    return <ErrorNote text="Pfad oder Prüfsumme ist für diese Befehle ungeeignet."/>

  const executable=linux?'./jarbor-cli':'.\\Jarbor-CLI.cmd'
  const options=' --url '+url+(secret==='DEPOT_TOKEN'?' --token':' --user '+user)
  const home=(file:string)=>'"$HOME'+(linux?'/':'\\')+file+'"'
  function step(label:string,verb:string,args='',hint=''){
    const tail=(args?' '+args:'')+options
    const command=executable+' '+verb+tail
    return <li>
      <h3>{label}</h3>
      {hint&&<p className="hint">{hint}</p>}
      <div>
        <code>{executable} <b>{verb}</b>{tail.split(/(?<= )(--\w+)/g).map((part,i)=>
          i%2?<span key={i}>{part}</span>:part)}</code>
        <CopyButton key={command} text={command} label={label+' · Befehl kopieren'} compact/>
      </div>
    </li>
  }
  const m=detail?.maven
  const search=m&&repo.type!=='virtual'&&[m.groupId,m.artifactId].every(v=>/^[a-zA-Z0-9_][\w+@.~-]*$/.test(v))
  const target=detail?repo.key+'/'+detail.item.path:''
  const source=repo.type==='virtual'?detail?.locations.find(l=>l.repo===repo.key)?.source:null
  const version=repo.policy==='release'?'1.0.0':'1.0.0-SNAPSHOT'
  const example='jarbor-demo-'+version+'.jar'
  return <>
    <p className="hint">Öffne ein Terminal im entpackten Jarbor-Ordner. Setze <code>{secret}</code> als
      Umgebungsvariable für {secret==='DEPOT_TOKEN'?'ein Token mit passenden Rechten':'dein Passwort'}.</p>
    <div className="segments portal39-platform" role="group" aria-label="Plattform">
      <Button aria-pressed={!linux} onClick={()=>setLinux(false)}>PowerShell</Button>
      <Button aria-pressed={linux} onClick={()=>setLinux(true)}>Linux</Button>
    </div>
    <ol className="portal39-steps">
      {!detail&&step('Verbindung prüfen','ping')}
      {upload?step('Einzelne Datei hochladen','upload',
        home(example)+' '+repo.key+'/com/example/jarbor-demo/'+version+'/'+example,
        'Dieser Befehl lädt eine Datei ins Repository. Ersetze beide Beispielpfade vor dem Ausführen. Nutze für ein vollständiges Projekt Maven oder Gradle.'):
        !detail?step('Repositories anzeigen','repos','','Wähle im Portal eine JAR aus, um die passenden Befehle für den Download zu erhalten.'):
        <>
          {step('Dateiinformationen abrufen','info',target,
            source?'Die Gruppe '+repo.key+' liefert aktuell die Datei aus '+source+'.':'')}
          {step('JAR herunterladen','download',target+' '+home(downloadName(detail.item.path))+' --sha256 '+detail.item.sha256,
            'Die CLI prüft die SHA-256-Summe und speichert die Datei in deinem Benutzerordner. Bereits vorhandene Dateien bleiben unverändert.')}
          {search&&step('Weitere Versionen suchen','search','--group '+m.groupId+' --artifact '+m.artifactId+' --repos '+repo.key)}
        </>}
    </ol>
  </>
}
