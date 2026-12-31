// Node 24. DEPOT_QA_FIXTURE=1 node qa/signed-update.mjs <trusted unpacked new Jarbor>
// DEPOT_QA_RELEASE overrides release/. DEPOT_QA_LEGACY_RELEASE optionally supplies the
// original 3.9.0 archives for a signed legacy-candidate rejection test.
// Uses only the local release archive. No service is started and no private key is written.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {appendFile,copyFile,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,dirname,isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const windows=process.platform==='win32'
const release=process.env.DEPOT_QA_RELEASE??fileURLToPath(new URL('../release/',import.meta.url))
export const version='4.0.0'
const archiveFor=v=>'Jarbor-'+v+(windows?'-windows-x64.zip':'-linux-x64.tar.gz')
const archiveName=archiveFor(version)
const publicPem=key=>key.export({type:'spki',format:'pem'})

async function signList(manifest,key,signature){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519')
  const options={mode:0o600,flag:'wx'}
  await writeFile(key,publicPem(publicKey),options)
  await writeFile(signature,sign(null,manifest,privateKey),options)
}

export async function signedFixture(work,packages=release,packageVersion=version){
  assert(process.env.DEPOT_QA_FIXTURE==='1' && (windows||process.platform==='linux'))
  assert([version,'3.9.0'].includes(packageVersion))
  const archiveName=archiveFor(packageVersion)
  assert(isAbsolute(packages),'Absoluten Pfad zum Releaseordner angeben.')
  assert.equal(await realpath(work),work)
  const dir=join(work,'Signierte Pakete'), archive=join(dir,archiveName)
  const list=join(dir,'SHA256SUMS.txt'), signature=list+'.sig'
  const key=join(work,'Pruefschluessel QA.pem'),other=join(work,'Anderer Schluessel.pem')
  await mkdir(dir,{mode:0o700})
  for(const name of [archiveName,'SHA256SUMS.txt']){
    const path=join(packages,name)
    assert((await lstat(path)).isFile())
    await copyFile(path,join(dir,name))
  }
  const manifest=await readFile(list), lines=manifest.toString().trimEnd().split(/\r?\n/)
  const hash=createHash('sha256')
  for await(const bytes of createReadStream(archive))hash.update(bytes)
  assert.equal(lines.length,2)
  assert(lines.includes(hash.digest('hex')+'  '+archiveName),'Archiv und Prüfsummenliste stimmen nicht überein.')
  await signList(manifest,key,signature)
  await writeFile(other,publicPem(generateKeyPairSync('ed25519').publicKey),{mode:0o600,flag:'wx'})
  return {dir,archive,list,signature,key,other,args:[dir,packageVersion,key]}
}

// Keep the trusted unpacked setup separate from the incoming signed archive and its target.
export async function verifiedJar(root){
  const inventory=await readFile(join(root,'files.sha256'),'utf8')
  const jar=inventory.match(/^([a-f0-9]{64})  depot\.jar$/m)
  assert(jar,'depot.jar fehlt im geprüften Paket')
  const postgres='postgres/bin/'+(windows?'postgres.exe':'postgres')
  assert(inventory.split(/\r?\n/).some(line=>line.slice(64)==='  '+postgres),'PostgreSQL fehlt im geprüften Paket')
  assert((await lstat(join(root,postgres))).isFile())
  return jar[1]
}

async function check(){
  assert(process.env.DEPOT_QA_FIXTURE==='1' && process.argv.length===3)
  const trusted=await realpath(process.argv[2])
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>
    !/^(DEPOT_|SPRING_|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)/i.test(name)))
  const setup=(...args)=>promisify(execFile)(
    windows?join(trusted,'runtime','bin','java.exe'):join(trusted,'setup'),
    windows?['-jar',join(trusted,'depot.jar'),'setup',...args]:args,
    {env,windowsHide:true,timeout:180000})
  await setup('verify')
  await verifiedJar(trusted)
  const parent=await realpath(tmpdir())
  const work=await mkdtemp(join(parent,'jarbor-signed-'))
  try{
    const {dir,archive,list,signature,key,other,args}=await signedFixture(work)
    const target=join(work,'Jarbor Server')
    const manifest=await readFile(list), sig=await readFile(signature)
    const verify=async(params=args)=>{
      const {stdout}=await setup('verify-release',...params)
      assert.match(stdout,/Signatur g.ltig/)
      assert(stdout.includes(archiveFor(params[1])))
    }
    let refusals=0
    const reject=async(pattern,...params)=>{
      const before=(await readdir(work)).sort()
      await assert.rejects(setup(...params),err=>err.code===1 && pattern.test(err.stderr))
      await assert.rejects(lstat(target),{code:'ENOENT'})
      assert.deepEqual((await readdir(work)).sort(),before,'Rückstände nach abgelehntem Setup')
      refusals++
    }
    await verify()
    if(process.env.DEPOT_QA_LEGACY_RELEASE!==undefined){
      const legacyWork=join(work,'Altbestand')
      await mkdir(legacyWork,{mode:0o700})
      const legacy=await signedFixture(legacyWork,process.env.DEPOT_QA_LEGACY_RELEASE,'3.9.0')
      assert(!manifest.equals(await readFile(legacy.list)),'Neues und altes Paket stimmen überein.')
      await verify(legacy.args)
      await reject(/Version des Programms.*Installer/,'install-signed',...legacy.args,target)
      console.log('Signiertes Altarchiv 3.9.0 geprüft und als Installationsziel abgelehnt.')
    }
    await reject(/Schl.ssel|Signatur/,'install-signed',dir,version,other,target)
    await reject(/Version/,'verify-release',dir,'3.8.0',key)
    const nested=join(dir,'Installation')
    await reject(/getrennt/,'install-signed',...args,nested)
    await assert.rejects(lstat(nested),{code:'ENOENT'})
    const untrusted=join(dir,'Schluessel.pem')
    await copyFile(key,untrusted)
    await reject(/Schl.ssel/,'install-signed',dir,version,untrusted,target)
    await rename(untrusted,join(work,'Kopie.pem'))
    const saved=join(work,'Original.sig')
    await rename(signature,saved)
    await reject(/Signatur/,'install-signed',...args,target)
    await rename(saved,signature)
    await writeFile(signature,sig.subarray(0,63))
    await reject(/Signatur/,'verify-release',...args)
    await writeFile(signature,sig)
    await appendFile(list,' ')
    await reject(/Signatur/,'install-signed',...args,target)
    await writeFile(list,manifest)
    const absent=join(work,'Paket fehlt')
    await rename(archive,absent)
    await reject(/Paket.*fehlt/,'verify-release',...args)
    await rename(absent,archive)
    await verify()
    // A valid QA signature for a deliberately incorrect label must not install
    // an archive whose internal Jarbor version differs from the signed version.
    const older='3.8.0', renamed=join(dir,archiveName.replace(version,older))
    const relabelled=Buffer.from(manifest.toString().replaceAll(version,older))
    const second=join(work,'Zweiter Testschluessel.pem')
    await rename(archive,renamed)
    await writeFile(list,relabelled)
    await rename(signature,saved)
    await signList(relabelled,second,signature)
    await reject(/Version des Programms/,'install-signed',dir,older,second,target)
    const current=join(work,'Bestehende Installation'), data=join(work,'Daten')
    await mkdir(current)
    await mkdir(data)
    await copyFile(join(trusted,'depot.jar'),join(current,'depot.jar'))
    await reject(/Version als die vorhandene/,'update-signed',dir,older,second,current,data)
    assert.deepEqual(await readdir(data),[])
    assert.deepEqual(await readdir(current),['depot.jar'])
    await rename(renamed,archive)
    await writeFile(list,manifest)
    await rename(signature,join(work,'Zweite Signatur'))
    await rename(saved,signature)
    await appendFile(archive,'!')
    await reject(/Pr.fsumme/,'install-signed',...args,target)
    console.log('Signiertes '+archiveName+' geprüft, '+refusals+' Abweisungen ohne Installation oder Rückstände.')
  }finally{
    assert(dirname(work)===parent && basename(work).startsWith('jarbor-signed-') && await realpath(work)===work)
    await rm(work,{recursive:true,maxRetries:3})
  }
}

if(import.meta.main)await check()
