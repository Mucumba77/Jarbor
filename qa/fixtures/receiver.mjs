// Node 24 + JDK 21, nur auf einer entbehrlichen lokalen Testinstanz ohne weitere Clients.
// DEPOT_QA_FIXTURE=1, DEPOT_URL, DEPOT_DATA, DEPOT_USERNAME und DEPOT_PASSWORD setzen.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {randomUUID,X509Certificate} from 'node:crypto'
import {once} from 'node:events'
import {lstat,mkdtemp,readFile,rmdir,unlink,writeFile} from 'node:fs/promises'
import {createServer} from 'node:https'
import {tmpdir} from 'node:os'
import {isAbsolute,join} from 'node:path'
import {promisify} from 'node:util'

export async function withReceiver({data,certificate,port,receive},test){
  const env=process.env
  assert(env.DEPOT_QA_FIXTURE==='1' && isAbsolute(data))
  assert(/^[a-z0-9-]+\.pem$/.test(certificate) && [18444,18445].includes(port))
  const profile=join(data,'certificates',certificate)
  assert((await lstat(join(data,'certificates'))).isDirectory())
  const temp=await mkdtemp(join(tmpdir(),'jarbor-ci-')),pfx=join(temp,'local.p12'),passphrase=randomUUID()
  const keytool=env.JAVA_HOME?join(env.JAVA_HOME,'bin',process.platform==='win32'?'keytool.exe':'keytool'):'keytool'
  const run=args=>promisify(execFile)(keytool,[...args,'-alias','fixture','-keystore',pfx,
    '-storetype','PKCS12','-storepass:env','QA_PFX_PASS'],{env:{...env,QA_PFX_PASS:passphrase},windowsHide:true})
  let ownProfile,server
  try{
    await run(['-genkeypair','-keyalg','RSA','-keysize','2048','-validity','1','-dname','CN=localhost',
      '-ext','SAN=dns:localhost','-noprompt'])
    const {stdout}=await run(['-exportcert','-rfc'])
    const pem=new X509Certificate(stdout).toString()
    await writeFile(profile,pem,{flag:'wx',mode:0o600})
    ownProfile=pem
    server=createServer({pfx:await readFile(pfx),passphrase},receive)
    server.listen(port,'127.0.0.1')
    await once(server,'listening')
    return await test()
  }finally{
    server?.close()
    server?.closeAllConnections()
    if(ownProfile&&(await readFile(profile,'utf8'))===ownProfile)await unlink(profile)
    await unlink(pfx).catch(error=>{if(error.code!=='ENOENT')throw error})
    await rmdir(temp)
  }
}
