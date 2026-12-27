import {repoUrl, type ArtifactDetail, type MavenCoordinates, type Overview, type Repo} from './api'

type FileExample = {name:string,text:string,hint:string}
type Example = {files:FileExample[],command:string,notes:string[],error?:string}
type Access = 'account'|'ci'

export function canPublish(repo:Repo,info:Overview):boolean {
  return repo.enabled && repo.type==='local' && info.writable.includes(repo.key)
    && !info.releaseProtected?.includes(repo.key)
}

export function portalJar(detail:ArtifactDetail,repo:Repo,sha256:string):string|undefined {
  if(detail.item.sha256!==sha256) return 'Die Datei wurde geändert. Bitte suche die JAR erneut.'
  if(detail.maven?.extension!=='jar') return 'Wähle eine JAR mit Maven-Koordinaten aus.'
  const location=detail.locations.find(l=>l.repo===repo.key)
  if(location?.state==='different') return 'Über dieses Repository wird eine andere Datei mit denselben Koordinaten ausgeliefert. Wähle die vorrangige Quelle oder wechsle das Repository.'
  if(!location||!['selected','identical'].includes(location.state)||location.sha256!==sha256)
    return 'Die ausgewählte Datei ist über dieses Repository im Katalog nicht verfügbar.'
}

export function credentials(info:Overview,access:Access) {
  const technical=access==='ci'||!!info.federated
  return {user:technical?'depot':info.name,secret:technical?'DEPOT_TOKEN':'DEPOT_PASSWORD'}
}
// Avoid binding Jarbor credentials to Maven's default Central repository.
export const serverId=(key:string)=>key==='central'?'jarbor-central':key

function indent(s:string,n=2){
  return s.split('\n').map(line=>' '.repeat(n)+line).join('\n')
}

export function mavenDependency(m:MavenCoordinates){
  return ['<dependency>',
    '  <groupId>'+m.groupId+'</groupId>',
    '  <artifactId>'+m.artifactId+'</artifactId>',
    '  <version>'+m.version+'</version>',
    ...(m.extension!=='jar'?['  <type>'+m.extension+'</type>']:[]),
    ...(m.classifier?['  <classifier>'+m.classifier+'</classifier>']:[]),
    '</dependency>'].join('\n')
}

export function kotlinDependency(m:MavenCoordinates){
  return 'implementation("'+m.groupId+':'+m.artifactId+':'+m.version+(m.classifier?':'+m.classifier:'')+
    (m.extension!=='jar'?'@'+m.extension:'')+'")'
}

export function serverEntry(key:string,user:string,secret:string){
  return '<server>\n  <id>'+serverId(key)+'</id>\n  <username>'+user+'</username>\n  <password>${env.'+secret+'}</password>\n</server>'
}

export function gradleRepositories(url:string,user:string,secret:string){
  return 'repositories {\n  maven {\n    url = uri("'+url+'")\n    credentials {\n      username = "'+user+
    '"\n      password = System.getenv("'+secret+'")\n    }\n  }\n}'
}

function mavenFiles(repo:Repo,url:string,user:string,secret:string,publish:boolean,version:string,m?:MavenCoordinates):FileExample[]{
  const settings=['<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">',
    '  <servers>',indent(serverEntry(repo.key,user,secret),4),'  </servers>','</settings>',''].join('\n')
  const target=(tag:string)=>['<'+tag+'>','  <id>'+serverId(repo.key)+'</id>','  <url>'+url+'</url>',
    ...(!publish?['  <releases><enabled>'+(repo.policy!=='snapshot')+'</enabled></releases>',
      '  <snapshots><enabled>'+(repo.policy!=='release')+'</enabled></snapshots>']:[]),
    '</'+tag+'>'].join('\n')
  const pom=['<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>',
    '  <groupId>com.example</groupId>','  <artifactId>jarbor-demo</artifactId>',
    '  <version>'+version+'</version>','',
    ...(publish?['  <distributionManagement>',
      ...(repo.policy==='snapshot'?[]:[indent(target('repository'),4)]),
      ...(repo.policy==='release'?[]:[indent(target('snapshotRepository'),4)]),
      '  </distributionManagement>']:['  <repositories>',indent(target('repository'),4),'  </repositories>']),
    ...(m?['','  <dependencies>',indent(mavenDependency(m),4),'  </dependencies>']:[]),
    '</project>',''].join('\n')
  return [{name:'settings.xml',text:settings,hint:'Neben pom.xml speichern. Für bestehende Settings nur den server-Eintrag übernehmen.'},
    {name:'pom.xml',text:pom,hint:publish?'Vor dem Deploy die Beispielkoordinaten ersetzen.':'Im selben Projektordner wie settings.xml speichern.'}]
}

function gradleFile(url:string,user:string,secret:string,publish:boolean,version:string,m?:MavenCoordinates):FileExample{
  const repo=gradleRepositories(url,user,secret)
  const text=['plugins {','  java',...(publish?['  `maven-publish`']:[]),'}','',
    'group = "com.example"','version = "'+version+'"','',
    ...(publish?['publishing {','  publications {','    create<MavenPublication>("jarbor") {',
      '      artifactId = "jarbor-demo"','      from(components["java"])','    }','  }',indent(repo),'}']:[repo]),
    ...(m?['','dependencies {',indent(kotlinDependency(m)),'}','',
      'val jarborClasspath = configurations.compileClasspath.get()',
      'tasks.register("resolveJarbor") {','  doLast {','    jarborClasspath.resolve().forEach { println(it.name) }','  }','}']:[]),
    ''].join('\n')
  return {name:'build.gradle.kts',text,hint:publish?'Vor der Veröffentlichung Gruppe, Modul und Version anpassen.':'In einem eigenen Gradle-Projektordner speichern.'}
}

export function portalConfig(repo:Repo,info:Overview,tool:'maven'|'gradle',task:'read'|'publish',
                             access:Access,maven?:MavenCoordinates):Example {
  const invalid=(error:string):Example=>({files:[],command:'',notes:[],error})
  const publish=task==='publish'
  if(!repo.enabled||!info.repositories.some(r=>r.key===repo.key&&r.enabled))
    return invalid('Das Repository ist nicht verfügbar.')
  if(publish&&!canPublish(repo,info)) return invalid('Für dieses Ziel ist keine direkte Veröffentlichung möglich.')
  const {user,secret}=credentials(info,access)
  const m=publish?undefined:maven
  // Only render literals accepted by the server, never arbitrary XML or Kotlin expressions.
  if(!/^[a-z][a-z0-9-]{0,62}$/.test(repo.key)||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(user))
    return invalid('Repository oder Konto ist für diese Vorlage ungeeignet.')
  if(m&&(m.extension!=='jar'||![m.groupId,m.artifactId,m.version,m.classifier||'_'].every(v=>/^[\w+@.~-]+$/.test(v))))
    return invalid('Die Datei hat keine geeigneten Maven-Koordinaten.')
  if(m&&tool==='gradle'&&([m.groupId,m.artifactId,m.version,m.classifier].some(v=>v.includes('@'))||m.version.endsWith('+')||m.version.startsWith('latest.')))
    return invalid('Diese Koordinaten sind in der Gradle-Kurzschreibweise nicht eindeutig.')
  const url=repoUrl(repo.key)
  const version=publish&&repo.policy!=='release'?'1.0.0-SNAPSHOT':'1.0.0'
  const notes=['Setze '+secret+' als Umgebungsvariable für '+(secret==='DEPOT_TOKEN'?'ein Token mit passenden Rechten.':'dein Jarbor-Passwort.')]
  if(url.startsWith('http:')) notes.push('Im Netzwerk HTTPS verwenden.'+(tool==='gradle'?' Gradle kann HTTP-Quellen blockieren.':''))
  if(publish) notes.push('Dieser Befehl veröffentlicht das Projekt. Prüfe eigene Koordinaten, Pfadrechte und Versionsrichtlinie.')
  else if(!m) notes.push('Ohne JAR prüft der Befehl nur die Projektkonfiguration. Wähle eine JAR, um die Auflösung zu testen.')
  else if(m.version.endsWith('-SNAPSHOT')) notes.push('SNAPSHOT verweist auf eine veränderliche Version. Der Build kann eine neuere Datei beziehen.')
  if(tool==='maven'&&m) notes.push('Maven kann weitere Quellen wie Central verwenden. Ein erfolgreicher Build belegt die Herkunft nicht.')
  return tool==='maven'
    ? {files:mavenFiles(repo,url,user,secret,publish,version,m),command:'mvn -s settings.xml '+(publish?'deploy':m?'dependency:resolve':'validate'),notes}
    : {files:[gradleFile(url,user,secret,publish,version,m)],command:'gradle '+(publish?'publish':m?'resolveJarbor':'help'),notes}
}
