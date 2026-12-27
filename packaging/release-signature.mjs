// Run from a trusted checkout. The PEM keys are supplied separately from the release.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function readSmall(path,max){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.size>max)throw Error('Datei fehlt oder ist unzulässig.')
  return readFile(path)
}
async function checkFiles(dir,version,manifest){
  const lines=manifest.toString('utf8').split(/\r?\n/)
  if(lines.at(-1)==='')lines.pop()
  const names=['windows-x64.zip','linux-x64.tar.gz'].map(suffix=>'Jarbor-'+version+'-'+suffix)
  if(lines.length!==names.length)throw Error('Unerwartete Paketliste.')
  for(const name of names){
    const path=join(dir,name)
    const stat=await lstat(path)
    if(!stat.isFile()||!stat.size)throw Error('Ungültiges Paket.')
    const hash=createHash('sha256')
    for await(const data of createReadStream(path))hash.update(data)
    if(!lines.includes(hash.digest('hex')+'  '+name))throw Error('Prüfsumme oder Version stimmt nicht. '+name)
  }
}
async function main([action,dir,version,keyFile,...extra]){
  if(extra.length||!['sign','verify'].includes(action)||!keyFile||!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version))
    throw Error('Aufruf: node packaging/release-signature.mjs sign|verify <Ordner> <Version> <PEM-Datei>')
  const path=join(dir,'SHA256SUMS.txt'), sigPath=path+'.sig'
  const manifest=await readSmall(path,4096)
  const pem=await readSmall(keyFile,16384)
  if(action==='verify'&&!pem.toString().startsWith('-----BEGIN PUBLIC KEY-----'))
    throw Error('Öffentlicher Prüfschlüssel erforderlich.')
  const key=action==='verify'?createPublicKey(pem):createPrivateKey(pem)
  if(key.asymmetricKeyType!=='ed25519')throw Error('Ed25519-Schlüssel erforderlich.')
  if(action==='verify'&&!verify(null,manifest,key,await readSmall(sigPath,64)))
    throw Error('Signatur der Prüfsummen ungültig.')
  await checkFiles(dir,version,manifest)
  if(action==='sign')await writeFile(sigPath,sign(null,manifest,key),{flag:'wx'})
  console.log('Jarbor '+version+' · beide Pakete geprüft · Signatur '+(action==='sign'?'erstellt':'gültig'))
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
