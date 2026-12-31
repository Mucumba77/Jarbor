export type RepoType = 'local' | 'remote' | 'virtual'
export const retrievalOutcomes = {
  LOCAL:'Lokaler Bestand', CACHE:'Cache-Treffer', OFFLINE:'Nur Cache', REMOTE:'Remote-Abruf',
  STALE:'Veralteter Cache', MERGED:'Metadaten kombiniert', MISS:'Nicht gefunden', DENIED:'Abgelehnt', ERROR:'Fehler'
}
export type Role = 'admin' | 'deploy' | 'read' | 'scoped'
export type User = {username:string,role:Role}
export type Group = {name:string,description:string,members:string[],revision:number}
export type Grant = {
  id:string
  subjectType:'user'|'group'
  subject:string
  repo:string
  prefix:string
  level:'read'|'deploy'|'overwrite'|'remove'
}
export type Decision = {
  read:boolean
  deploy:boolean
  overwrite:boolean
  remove:boolean
  manage:boolean
  reasons:string[]
  sources:string[]
}
export type AuthStatus = {setup:boolean,authenticated:boolean,local:boolean,oidc?:boolean}

export type Repo = {
  key: string
  type: RepoType
  policy: 'release' | 'snapshot' | 'mixed'
  url: string
  members: string[]
  offline: boolean
  count: number
  bytes: number
  enabled: boolean
  revision: number
  description: string
  includes: string[]
  excludes: string[]
  auth: 'none' | 'basic' | 'bearer'
  username: string
  hasSecret: boolean
  proxy: string
  certificate: string
  metadataSeconds: number
  snapshotSeconds: number
  negativeSeconds: number
  timeoutSeconds: number
  retries: number
  staleOnError: boolean
}

export type Activity = {time:string, actor:string, action:string, repo:string, path:string}
export type Overview = {
  role: Role
  name: string
  privateGroups: string[]
  repositories: Repo[]
  repositoryIds?: Record<string,string>
  writable: string[]
  releaseProtected?: string[]
  releaseWritable?: string[]
  federated?: boolean
  removable: string[]
  events: Activity[]
  allowedHosts: string[]
  proxies: string[]
  certificates: string[]
}

export type Artifact = {
  repo: string
  path: string
  size: number
  sha256: string
  sha512: string
  sha1: string
  md5: string
  created: string
}
export type ArtifactPage = {total:number, items:Artifact[]}
export type TreeEntry = {name:string,path:string,folder:boolean,item:Artifact|null}
export type TreePage = {total:number,items:TreeEntry[]}
export type MavenCoordinates={groupId:string,artifactId:string,version:string,classifier:string,extension:string}
export type ArtifactLocation={
  repo:string,type:RepoType,source:string|null,sha256:string|null,
  state:'selected'|'identical'|'different'|'unavailable'|'merged'
}
export type ArtifactDetail = {
  item:Artifact,actor:string,action:string,canCopy:boolean,canRemove:boolean,
  versionPath:string,versionOnly:boolean,coordinates:string,
  properties:Record<string,string[]>,propertyRevision:string,canAnnotate:boolean,
  maven:MavenCoordinates|null,locations:ArtifactLocation[],pomPath:string|null,pomSha256:string|null,
  buildLinks:{id:string,name:string,number:string,role:'output'|'dependency'|'promotion'}[]
}
export type ArtifactAction = 'copy'|'move'|'delete'
export type UsagePom=Pick<Artifact,'repo'|'path'|'sha256'> & Pick<MavenCoordinates,'groupId'|'artifactId'|'version'>
export type UsageStep=UsagePom & {
  scope:string,optional:boolean,extension:string,classifier:string
}
export type MavenResolution={
  status:'selected'|'different'|'absent'|'incomplete',
  selectedVersion:string|null,scope:string|null,steps:UsageStep[],activeProfiles:string[],
  issues:string[],dependencyCount:number,omittedVersions:string[],sources:UsagePom[],
  dependencies:(MavenCoordinates & {scope:string,optional:boolean})[]
}
export type ArtifactUsage = {
  buildCount:number,pomCount:number,transitiveCount:number,truncated:boolean,
  coverage:{total:number,pending:number,failed:number,partial:number},
  builds:{id:string,name:string,number:string,created:string,actor:string}[],
  poms:(UsagePom & {scopes:string[]})[],
  transitive:{steps:UsageStep[]}[]
}
export type ImpactProject=Pick<UsagePom,'repo'|'path'|'sha256'>
export type ImpactResult=Pick<MavenResolution,'selectedVersion'|'scope'|'steps'|'activeProfiles'|'issues'> & {
  project:ImpactProject,status:MavenResolution['status']|'model'
}
export type ImpactReport=Pick<ArtifactUsage,'buildCount'|'builds'|'coverage'> & {
  results:ImpactResult[],matchCount:number,openCount:number,restricted:boolean
}
export type ActionPreview = {revision:string,count:number,bytes:number,paths:string[],warnings:string[]}
export type TrashEntry = {
  id:string,repo:string,path:string,actor:string,deleted:string,count:number,bytes:number,
  action:'move'|'delete',paths:string[]
}
export type TrashPage = {total:number,items:TrashEntry[]}

export type AccessToken = {
  id: string
  name: string
  role: 'read' | 'deploy'
  owner: string
  repo: string
  prefix: string
  expires: string
}

export function validPath(path:string) {
  return path.length <= 1500 && path.split('/').every(
    segment => /^[A-Za-z0-9_+@.~-]+$/.test(segment) && !['.', '..'].includes(segment)
  )
}

export const repoUrl = (key:string) => window.location.origin + '/artifactory/' + encodeURIComponent(key)
export function artifactUrl(key:string, path:string) {
  if (!validPath(path)) throw Error('Ungültiger Artefaktpfad.')
  return repoUrl(key) + '/' + path.split('/').map(encodeURIComponent).join('/')
}

const errors:Record<number,string> = {
  400:'Die Eingaben sind ungültig.',
  401:'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.',
  403:'Dazu fehlen die nötigen Rechte.',
  404:'Eintrag nicht gefunden.',
  409:'Konflikt mit einem vorhandenen Eintrag.',
  413:'Die Datei überschreitet das Größenlimit.',
  429:'Zu viele Anfragen. Bitte später erneut versuchen.'
}
export class RequestError extends Error {
  constructor(readonly status:number,text:string){super(text)}
}

// Schedule the next poll only after its predecessor completed. Hidden tabs must not renew a session.
export function watchVisible(task:(signal:AbortSignal)=>Promise<number>){
  let request:AbortController|undefined
  let timer:number
  function pause(){
    window.clearTimeout(timer)
    request?.abort()
  }
  async function poll(){
    pause()
    if(document.hidden) return
    const active=new AbortController()
    request=active
    const interval=await task(active.signal)
    if(!active.signal.aborted) timer=window.setTimeout(poll,interval)
  }
  void poll()
  document.addEventListener('visibilitychange',poll)
  return ()=>{pause();document.removeEventListener('visibilitychange',poll)}
}

export class Session {
  private csrf?: string
  private pendingStatus?: Promise<Response>
  constructor(private unauthorized?:()=>void) {}

  async request(url:string, options:RequestInit = {}) {
    const headers = new Headers(options.headers)
    const status = url === '/api/v1/auth/status'
    const write = options.method && options.method !== 'GET' && options.method !== 'HEAD'
    if(status) headers.set('X-Depot-CSRF','fetch')
    if(write){
      headers.set('X-Depot-UI','1')
      if(!this.csrf){
        this.pendingStatus ??= this.request('/api/v1/auth/status').finally(()=>{ this.pendingStatus=undefined })
        await this.pendingStatus
      }
      if(this.csrf) headers.set('X-CSRF-TOKEN',this.csrf)
    }
    const result = await fetch(url,{...options, headers, credentials:'same-origin', cache:'no-store', mode:'same-origin', redirect:'error'})
    if (!result.ok) {
      if (result.status===401 && url==='/api/v1/auth/login') throw Error('Benutzername oder Passwort ist falsch.')
      if (result.status===429) throw new RequestError(429,errors[429])
      if (result.status === 401) this.unauthorized?.()
      const info = await result.json().catch(()=>null)
      throw new RequestError(result.status,info?.message || errors[result.status] || 'Anfrage fehlgeschlagen (HTTP ' + result.status + ').')
    }
    if(status) this.csrf = result.headers.get('X-CSRF-TOKEN') ?? undefined
    if(write && url.startsWith('/api/v1/auth/')) this.csrf = undefined
    return result
  }

  async get<T>(path:string, signal?:AbortSignal):Promise<T> {
    return (await this.request('/api/v1'+path, {signal})).json()
  }

  async send<T = void>(method:'POST'|'PUT'|'PATCH'|'DELETE', path:string, data?:unknown):Promise<T> {
    const result = await this.request('/api/v1'+path, {
      method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
    })
    const body = await result.text()
    return (body && result.headers.get('content-type')?.includes('json') ? JSON.parse(body) : undefined) as T
  }

  async upload(key:string, path:string, file:File, signal:AbortSignal, expectedSha256?:string) {
    await this.request(artifactUrl(key,path),{
      method:'PUT', body:file, signal,
      headers:{'Content-Type':'application/octet-stream',...(expectedSha256&&{'X-Depot-Expected-Sha256':expectedSha256})}
    })
  }

  async download(item:Artifact, signal:AbortSignal) {
    const result = await this.request(artifactUrl(item.repo,item.path), {signal})
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await result.blob())
    link.download = item.path.split('/').at(-1)!
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(()=>URL.revokeObjectURL(link.href),60_000)
  }
}

export function message(e:unknown) {
  if (e instanceof TypeError) return 'Jarbor ist nicht erreichbar. Bitte Verbindung prüfen.'
  return e instanceof Error ? e.message : 'Ein unerwarteter Fehler ist aufgetreten.'
}
