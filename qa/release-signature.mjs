// An isolated copy of the archives and one-use test keys. No key is distributed.
import { generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, copyFile, writeFile, rm, appendFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'jarbor-sign-test-'))
const tool=fileURLToPath(new URL('../packaging/release-signature.mjs',import.meta.url))
const version='4.0.1', win='Jarbor-'+version+'-windows-x64.zip'
const release=process.env.DEPOT_QA_RELEASE??fileURLToPath(new URL('../release/',import.meta.url))
assert(isAbsolute(release),'Absoluten Pfad zum Releaseordner angeben.')
const run=(action,name,release=version)=>execFileSync(process.execPath,[tool,action,dir,release,join(dir,name)],{stdio:'pipe'})
try{
  for(const name of ['SHA256SUMS.txt',win,'Jarbor-'+version+'-linux-x64.tar.gz'])
    await copyFile(join(release,name),join(dir,name))
  const {publicKey,privateKey}=generateKeyPairSync('ed25519')
  const other=generateKeyPairSync('ed25519').publicKey
  for(const [name,key,type] of [['secret',privateKey,'pkcs8'],['public',publicKey,'spki'],['other',other,'spki']])
    await writeFile(join(dir,name),key.export({format:'pem',type}),{mode:0o600,flag:'wx'})
  assert.throws(()=>run('verify','public'))
  assert.throws(()=>run('sign','secret','03.9.0'),/Aufruf/)
  const list=join(dir,'SHA256SUMS.txt'), canonical=await readFile(list)
  await appendFile(list,'\n')
  assert.throws(()=>run('sign','secret'),/Paketliste/)
  await writeFile(list,canonical)
  run('sign','secret')
  assert.throws(()=>run('sign','secret'))
  run('verify','public')
  assert.throws(()=>run('verify','other'),/Signatur der Prüfsummen ungültig/)
  assert.throws(()=>run('verify','public','2.7.0'))
  const manifest=join(dir,'SHA256SUMS.txt'), original=await readFile(manifest)
  await appendFile(manifest,' ')
  assert.throws(()=>run('verify','public'),/Signatur der Prüfsummen ungültig/)
  await writeFile(manifest,original)
  await appendFile(join(dir,win),'!')
  assert.throws(()=>run('verify','public'),/Prüfsumme oder Version/)
  console.log('Ed25519 · signieren, prüfen, fehlende/doppelte Signatur, falscher Schlüssel, andere Version, geänderte Liste und geändertes Archiv OK')
}finally{
  await rm(dir,{recursive:true,maxRetries:3})
}
