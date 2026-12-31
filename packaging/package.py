"""Build local, offline-capable archives from the verified JAR and pinned runtime downloads."""
import argparse
import hashlib
import os
import subprocess
import io
from pathlib import Path
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = '4.0.0'
NAME = 'Jarbor-' + VERSION
JRE = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/'
PG = 'https://repo.maven.apache.org/maven2/io/zonky/test/postgres/'
JRE_HASH = {
    'windows': 'e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1',
    'linux': '18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0',
}
PG_HASH = {
    'windows': 'bebadbe868ed53adb1c12033a381e41005915205ea9fedaa2349f5467fa7016b',
    'linux': '7a8951dc117490f2d4161600836c8b1055306aff86e0a472aad55457651e5cbd',
}

def verified(name, url, sha):
    path = args.cache / name
    if not path.exists():
        with urllib.request.urlopen(url, timeout=120) as response:
            path.write_bytes(response.read())
    if digest(path) != sha:
        raise ValueError(f'Checksum failed: {path}')
    return path

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def files(os):
    suffix = 'zip' if os == 'windows' else 'tar.gz'
    fname = f'OpenJDK21U-jre_x64_{os}_hotspot_21.0.13.1_2.{suffix}'
    jre = verified(fname, JRE+fname, JRE_HASH[os])
    pkg = f'embedded-postgres-binaries-{os}-amd64'
    pg = verified(os+'.jar',PG+f'{pkg}/17.12.0/{pkg}-17.12.0.jar',PG_HASH[os])
    with zipfile.ZipFile(pg) as jar:
        raw = jar.read(f'postgres-{os}-x86_64.txz')
    return jre, raw

def common():
    yield 'depot.jar', ROOT / 'target/depot.jar'
    yield 'LICENSE', ROOT / 'LICENSE'
    yield 'README.md', ROOT / 'README.md'
    yield 'licenses/Nimbus.txt', ROOT / 'packaging/Nimbus-LICENSE'
    yield 'docs/Wartung-API.md', ROOT / 'docs/Wartung-API.md'
    yield 'docs/Betriebsabnahme.md', ROOT / 'docs/Betriebsabnahme.md'
    for guide in ['CLI', 'Entwicklerportal', 'Abhaengigkeitsgraph', 'Erweiterte-Suche', 'Modul-Explorer', 'Maven-Suche-API', 'Moduldateien-API', 'Versionsvergleich-API']:
        yield f'docs/{guide}.md', ROOT / f'docs/{guide}.md'
    yield 'docs/OpenAPI-3.9.json', ROOT / 'docs/OpenAPI-3.9.json'
    yield 'docs/Monitoring-API.md', ROOT / 'docs/Monitoring-API.md'
    yield 'docs/Systemkonfiguration-API.md', ROOT / 'docs/Systemkonfiguration-API.md'
    yield 'docs/Teamfreigabe-API.md', ROOT / 'docs/Teamfreigabe-API.md'
    yield 'licenses/PostgreSQL.txt', ROOT / 'packaging/PostgreSQL-LICENSE'
    for lib in ['@fontsource-variable/inter','react','react-dom','scheduler','lucide-react']:
        yield 'licenses/'+lib.split('/')[-1]+'.txt', ROOT / 'web/node_modules' / lib / 'LICENSE'

def inventory(entries):
    return ''.join(f'{entries[path]}  {path}\n' for path in sorted(entries)).encode('utf-8')

def service_host():
    output = ROOT / 'target/DepotService.exe'
    src = ROOT / 'packaging/DepotService.cs'
    if os.name == 'nt':
        compiler = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
        subprocess.run([compiler, '/nologo', '/target:exe', '/platform:x64', '/optimize+',
                        '/r:System.ServiceProcess.dll', '/out:'+str(output), src], check=True)
    else:
        subprocess.run(['mcs','-target:exe','-platform:x64','-optimize+','-r:System.ServiceProcess',
                        '-out:'+str(output),src], check=True)
    return output

def windows():
    output = OUT / (NAME+'-windows-x64.zip')
    jre,pg=files('windows')
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for name,path in common():
            z.write(path,'Jarbor/'+name)
        for name in ['Depot.cmd','Jarbor-CLI.cmd','Setup.cmd','DepotService.ps1']:
            content=(ROOT/'packaging'/name).read_text(encoding='utf-8').replace('\n','\r\n')
            z.writestr('Jarbor/'+name,content)
            if name=='Depot.cmd':
                z.writestr('Jarbor/Jarbor.cmd',content)
        z.write(service_host(), 'Jarbor/DepotService.exe')
        with zipfile.ZipFile(jre) as j:
            for info in j.infolist():
                if not info.is_dir():
                    z.writestr('Jarbor/runtime/'+info.filename.split('/',1)[1],j.read(info))
        with tarfile.open(fileobj=io.BytesIO(pg),mode='r:xz') as t:
            for member in t:
                if member.isfile():
                    z.writestr('Jarbor/postgres/'+member.name,t.extractfile(member).read())
    with zipfile.ZipFile(output,'r') as z:
        sums = {name[7:]:hashlib.sha256(z.read(name)).hexdigest() for name in z.namelist()}
    with zipfile.ZipFile(output,'a',zipfile.ZIP_DEFLATED) as z:
        z.writestr('Jarbor/files.sha256',inventory(sums))
    with zipfile.ZipFile(output) as z:
        assert not z.testzip()
        assert z.read('Jarbor/Jarbor.cmd') == z.read('Jarbor/Depot.cmd')
        assert 'Jarbor/runtime/bin/java.exe' in z.namelist()
        assert 'Jarbor/postgres/bin/postgres.exe' in z.namelist()
    return output

def linux():
    output=OUT / (NAME+'-linux-x64.tar.gz')
    jre,pg=files('linux')
    sums={}
    with tarfile.open(output,'w:gz',compresslevel=5) as t:
        def add(member,fp):
            name=member.name[7:]
            if member.isfile():
                raw=fp.read()
                sums[name]=hashlib.sha256(raw).hexdigest()
                fp=io.BytesIO(raw)
            elif member.issym():
                sums[name]=hashlib.sha256(('link:'+member.linkname).encode()).hexdigest()
            elif not member.isdir():
                raise ValueError(f'Unsupported entry {name}')
            t.addfile(member,fp)
        for name,path in common():
            member=t.gettarinfo(str(path),'jarbor/'+name)
            member.mode=0o644
            member.uid=member.gid=0
            member.uname=member.gname=''
            with path.open('rb') as fp:
                add(member,fp)
        for name in ['jarbor','jarbor-cli','depot','depot.service','setup','service']:
            src='depot' if name=='jarbor' else name
            content=(ROOT/'packaging'/src).read_text(encoding='utf-8').encode()
            fi=tarfile.TarInfo('jarbor/'+name)
            fi.mode=0o755 if name!='depot.service' else 0o644
            fi.size=len(content)
            add(fi,io.BytesIO(content))
        for sub,src in [('postgres',io.BytesIO(pg)),('runtime',jre.open('rb'))]:
            with src,tarfile.open(fileobj=src) as incoming:
                for m in incoming:
                    rel=m.name.partition('/')[2] if sub=='runtime' else m.name
                    if not rel:
                        continue
                    fp=incoming.extractfile(m) if m.isfile() else None
                    m.name='jarbor/'+sub+'/'+rel
                    if not m.issym():
                        m.mode &= 0o755
                    m.uid=m.gid=0
                    m.uname=m.gname=''
                    add(m,fp)
        content=inventory(sums)
        fi=tarfile.TarInfo('jarbor/files.sha256')
        fi.mode=0o644
        fi.size=len(content)
        t.addfile(fi,io.BytesIO(content))
    with tarfile.open(output) as tar:
        assert tar.getmember('jarbor/depot.jar').mode == 0o644
        assert not any(m.mode & 0o022 for m in tar if not m.issym())
        for name in ['jarbor','jarbor-cli','depot','runtime/bin/java','postgres/bin/initdb','postgres/bin/pg_ctl','postgres/bin/postgres']:
            assert tar.getmember('jarbor/'+name).mode & 0o111, name
    return output

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,default=ROOT/'target/runtime')
    parser.add_argument('--out',type=Path,default=ROOT/'release',help='Use a separate directory for test packages')
    args=parser.parse_args()
    OUT=args.out.resolve()
    args.cache.mkdir(exist_ok=True,parents=True)
    OUT.mkdir(exist_ok=True)
    if os.path.lexists(OUT/'SHA256SUMS.txt.sig'):
        parser.error('Signierte Ausgabe zuerst mit Archiven, Prüfsummen und Signatur separat aufbewahren.')
    with zipfile.ZipFile(ROOT/'target/depot.jar') as jar:
        prefix = 'BOOT-INF/classes/static/'
        assets = [f for f in jar.infolist() if f.filename.startswith(prefix) and not f.is_dir()]
        dist = ROOT / 'web/dist'
        expected = {p.relative_to(dist).as_posix():p for p in dist.rglob('*') if p.is_file()}
        if (len(assets) != len(expected) or {f.filename[len(prefix):] for f in assets} != expected.keys()
                or any(jar.read(f) != expected[f.filename[len(prefix):]].read_bytes() for f in assets)):
            parser.error('Web assets differ from web/dist. Rebuild the UI and run mvn clean verify before packaging.')
        assert b'Jarbor' in jar.read('BOOT-INF/classes/static/index.html'), 'Build the UI first'
        # Only the main attributes identify the application. Reject duplicate values and version prefixes.
        main=jar.read('META-INF/MANIFEST.MF').decode('utf-8').replace('\r\n','\n').split('\n\n',1)[0]
        fields=main.replace('\n ','').splitlines()
        for key,value in [('Implementation-Version',VERSION),('Start-Class','dev.jarbor.Jarbor'),
                          ('Main-Class','org.springframework.boot.loader.launch.JarLauncher')]:
            matches=[line for line in fields if line.lower().startswith(key.lower()+':')]
            if matches!=[key+': '+value]:
                parser.error(f'Expected exactly one {key}: {value} in the JAR manifest.')
    paths=[windows(),linux()]
    sums=''.join(f'{digest(path)}  {path.name}\n' for path in paths)
    (OUT/'SHA256SUMS.txt').write_text(sums,encoding='ascii',newline='\n')
    print(sums)
