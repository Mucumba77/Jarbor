import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID, createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const url = new URL(process.env.DEPOT_URL ?? 'http://127.0.0.1:8181')
const token = process.env.DEPOT_TOKEN?.trim()
assert(token, 'DEPOT_TOKEN fehlt. Nur für eine isolierte Testinstanz ausführen.')
assert(!url.username && !url.password && url.pathname === '/' && !url.search && !url.hash)
assert(url.protocol === 'https:' || (url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)), 'HTTP nur auf Loopback zulässig')
const run = randomUUID().replaceAll('-', '').slice(0, 12)
const artifact = 'depot-probe-' + run
const prefix = 'com/firma/qa/' + artifact
const releases = 'libs-release-local'
const snapshots = 'libs-snapshot-local'
const basic = 'Basic ' + Buffer.from('admin:' + token).toString('base64')
const digest = (algo, body) => createHash(algo).update(body).digest('hex')

async function request(path, status = 200, options = {}) {
    const headers = { Authorization: 'Bearer ' + token, ...options.headers }
    const response = await fetch(url.origin + '/artifactory/' + path,
        { redirect: 'error', signal: AbortSignal.timeout(60000), ...options, headers })
    assert.equal(response.status, status, (options.method ?? 'GET') + ' ' + path + ' → ' + response.status)
    return response
}

async function verifyFile(path, original) {
    const virtual = 'maven-public/' + path
    const response = await request(virtual)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(digest('sha256', bytes), digest('sha256', original), virtual)
    const head = await request(virtual, 200, { method: 'HEAD' })
    assert.equal(head.headers.get('content-length'), String(bytes.length))
    assert.equal((await head.arrayBuffer()).byteLength, 0)
    for (const hash of ['sha1', 'md5']) {
        const sidecar = await request(virtual + '.' + hash)
        assert.equal((await sidecar.text()).trim().toLowerCase(), digest(hash, bytes))
    }
}

async function makeProject(folder, target, version) {
    await cp(join(root, folder), target, { recursive: true })
    for (const name of await readdir(target, { recursive: true, withFileTypes: true })) {
        if (!name.isFile()) continue
        const path = join(name.parentPath, name.name)
        const text = await readFile(path, 'utf8')
        await writeFile(path, text.replaceAll('@RUN@', run).replaceAll('@VERSION@', version))
    }
}

async function build(tool, cwd, env, goal='deploy') {
    const windows = process.platform === 'win32'
    const args = tool === 'mvn'
        ? ['-B', '-ntp', '-s', 'settings.xml', goal]
        : ['--no-daemon', '--console=plain', '-q', 'run']
    try {
        const result = await promisify(execFile)(
            windows ? 'cmd.exe' : tool,
            windows ? ['/d', '/c', tool === 'mvn' ? 'mvn.cmd' : 'gradle.bat', ...args] : args,
            { cwd, env, windowsHide: true, timeout: 420000, maxBuffer: 8 * 1024 * 1024 }
        )
        return result.stdout
    } catch (e) {
        const out = [e.message, e.stdout, e.stderr].join('\n')
        throw new Error(out.replaceAll(token, '<token>').replaceAll(basic, '<basic>').slice(-4000))
    }
}

await test('HTTP-Vertrag mit isolierten Testdaten', async t => {
    t.diagnostic('Artefakt ' + artifact)
    await t.test('Ping und verweigerter anonymer Schreibzugriff', async () => {
        assert.equal((await (await request('api/system/ping')).text()).trim(), 'OK')
        const path = releases + '/' + prefix + '/0.1/' + artifact + '-0.1.pom'
        const res = await fetch(url.origin + '/artifactory/' + path,
            { method: 'PUT', body: 'anonymous', redirect: 'error', signal: AbortSignal.timeout(10000) })
        assert([401, 403].includes(res.status), 'Anonymer Upload: ' + res.status)
    })
    const path = prefix + '/0.2/' + artifact + '-0.2.pom'
    const data = Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId>' +
        '<artifactId>' + artifact + '</artifactId><version>0.2</version></project>')
    const sha = digest('sha256', data)
    await t.test('Basic-Upload, Bearer-Download, Release unveränderlich', async () => {
        const local = releases + '/' + path
        await request(local, 201, { method: 'PUT', body: data, headers: {
            Authorization: basic, 'X-Checksum-Sha256': sha, 'Content-Type': 'application/xml'
        } })
        await request(local, 409, { method: 'PUT', body: data.toString().replace('</project>', '\n</project>') })
        await verifyFile(path, data)
    })
    await t.test('Storage-Details und Prüfsummensuche', async () => {
        const storage = 'api/storage/' + releases + '/' + path
        const details = await (await request(storage)).json()
        assert.equal(details.repo, releases)
        assert.equal(details.path, '/' + path)
        assert.equal(String(details.size), String(data.length))
        assert.equal(details.checksums.sha256, sha)
        const hits = await (await request('api/search/checksum?sha256=' + sha)).json()
        assert(hits.results.some(hit => hit.uri.endsWith('/' + storage)), 'Kein Storage-Verweis')
        const none = await (await request('api/search/checksum?sha256=' + digest('sha256', run))).json()
        assert.deepEqual(none.results, [])
    })
})

if (!process.argv.includes('--api-only')) {
    await test('Maven veröffentlicht, Gradle konsumiert', async t => {
        const work = await mkdtemp(join(tmpdir(), 'depot-qa-'))
        t.after(async () => {
            if (dirname(work) === tmpdir() && basename(work).startsWith('depot-qa-')) {
                await rm(work, { recursive: true, force: true, maxRetries: 4, retryDelay: 500 })
            }
        })
        const env = { ...process.env, DEPOT_URL: url.origin, DEPOT_TOKEN: token, DEPOT_M2: join(work, 'm2') }
        delete env.DEPOT_PASSWORD
        const release = '1.0.0'
        const snapshot = '1.0.1-SNAPSHOT'
        for (const version of [release, snapshot]) {
            await t.test('mvn deploy ' + version + ' und Metadaten', async () => {
                const producer = join(work, 'library-' + version)
                await makeProject('library', producer, version)
                await build('mvn', producer, env)
                const folder = prefix + '/' + version
                const base = await (await request('maven-public/' + prefix + '/maven-metadata.xml')).text()
                assert(base.includes('<version>' + release + '</version>'), 'Release fehlt')
                let resolved = version
                if (version === snapshot) {
                    assert(base.includes('<version>' + snapshot + '</version>'), 'Snapshot fehlt')
                    const meta = await (await request('maven-public/' + folder + '/maven-metadata.xml')).text()
                    resolved = meta.match(/<value>(1\.0\.1-\d{8}\.\d{6}-\d+)<\/value>/)?.[1]
                    assert(resolved, 'Zeitgestempelte Snapshot-Version fehlt')
                }
                const jar = artifact + '-' + resolved + '.jar'
                const bytes = await readFile(join(producer, 'target', artifact + '-' + version + '.jar'))
                await verifyFile(folder + '/' + jar, bytes)
                await request((version === release ? releases : snapshots) + '/' + folder + '/' + jar, 200, { method: 'HEAD' })
            })
        }
        await t.test('CI meldet Maven-Ausgaben und das verwendete Compiler-Plugin',async()=>{
            const module = 'com.firma.qa:' + artifact + ':' + release
            const artifacts = []
            for (const extension of ['jar','pom']) {
                const name = artifact + '-' + release + '.' + extension
                const bytes = await readFile(join(work,'library-' + release,extension==='pom'?'pom.xml':'target/' + name))
                artifacts.push({ name,sha256:digest('sha256',bytes) })
            }
            const plugin = 'org/apache/maven/plugins/maven-compiler-plugin/3.13.0/maven-compiler-plugin-3.13.0.jar'
            const sha256 = digest('sha256',await readFile(join(work,'m2',plugin)))
            const marker = randomUUID()
            const payload = {name:artifact,number:'1',properties:{'buildInfo.env.TEST':marker},
                modules:[{id:module,artifacts,dependencies:[{id:'org.apache.maven.plugins:maven-compiler-plugin:3.13.0',sha256}]}]}
            const upload = {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}
            await request('api/build',204,upload)
            await request('api/build',409,upload)
            const list = await (await request('api/build')).json()
            assert(list.builds.some(b=>b.uri==='/'+artifact))
            const runs = await (await request('api/build/'+artifact)).json()
            assert.equal(runs.buildsNumbers[0].uri,'/1')
            const info = await (await request('api/build/'+artifact+'/1')).json()
            assert(!JSON.stringify(info).includes(marker))
            const [reported] = info.buildInfo.modules
            assert.equal(reported.id,module)
            assert.equal(reported.artifacts.length,2)
            assert(reported.artifacts.every(f=>f.repo===releases && f.path===prefix+'/'+release+'/'+f.name))
            assert.deepEqual(reported.artifacts.map(({name,sha256})=>({name,sha256})),artifacts)
            assert.equal(reported.dependencies.length,1)
            assert.equal(reported.dependencies[0].repo,'central-proxy')
            assert.equal(reported.dependencies[0].path,plugin)
            assert.equal(reported.dependencies[0].sha256,sha256)
            await request('api/build/'+artifact+'/1?project=unsupported',400)
        })
        await t.test('Parent-POM, BOM, Plugin und Snapshot mit leerem Maven-Cache', async () => {
            const parent = 'parent-' + run
            const path = releases + '/com/firma/qa/' + parent + '/1.0/' + parent + '-1.0.pom'
            await request(path, 201, {method:'PUT',body:'<project><modelVersion>4.0.0</modelVersion>' +
                '<groupId>com.firma.qa</groupId><artifactId>' + parent + '</artifactId><version>1.0</version>' +
                '<packaging>pom</packaging><properties><maven.compiler.release>21</maven.compiler.release></properties></project>'})
            async function consume(attempt) {
                const consumer = join(work, 'mvn-consumer-' + attempt)
                await makeProject('consumer', consumer, snapshot)
                await cp(join(root,'library','settings.xml'), join(consumer, 'settings.xml'))
                await build('mvn', consumer, {...env, DEPOT_M2:join(work,'empty-m2-' + attempt)}, 'compile')
                assert((await readFile(join(consumer,'target','classes','Consumer.class'))).length>0)
                for(const path of [
                    'com/firma/qa/' + parent + '/1.0/' + parent + '-1.0.pom',
                    'org/slf4j/slf4j-bom/2.0.17/slf4j-bom-2.0.17.pom',
                    'org/apache/maven/plugins/maven-compiler-plugin/3.13.0/maven-compiler-plugin-3.13.0.jar',
                    prefix + '/' + snapshot + '/' + artifact + '-' + snapshot + '.jar'
                ]) assert((await readFile(join(work,'empty-m2-' + attempt,path))).length>0, path)
            }
            await consume(1)
            if (process.argv.includes('--offline-rebuild')) {
                assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname))
                const {DEPOT_USERNAME:user,DEPOT_PASSWORD:pwd}=process.env
                assert(user && pwd && process.env.DEPOT_QA_FIXTURE==='1', 'Nur für isolierte Testserver')
                const api=async (path,patch)=>{
                    const answer=await fetch(url.origin+'/api/v1/'+path,{method:patch?'PATCH':'GET',redirect:'error',
                        headers:{Authorization:'Basic '+Buffer.from(user+':'+pwd).toString('base64'),'Content-Type':'application/json'},
                        body:JSON.stringify(patch)})
                    assert.equal(answer.status,200)
                    return answer.json()
                }
                const repos=(await api('overview')).repositories
                const proxy=repos.find(r=>r.key==='central-proxy')
                const group=repos.find(r=>r.key==='maven-public')
                assert.deepEqual(group.members,[releases,snapshots,proxy.key])
                assert.equal(proxy.offline,false)
                const switchMode=(revision,offline)=>api('repositories/central-proxy',{revision,offline})
                const stopped=await switchMode(proxy.revision,true)
                try {
                    assert.equal(stopped.offline,true)
                    await consume(2)
                    t.diagnostic('Identischer Maven-Build bei abgeschalteter Quelle und erneut leerem Client-Cache erfolgreich.')
                } finally {
                    assert.equal((await switchMode(stopped.revision,false)).offline,false)
                }
            }
        })
        for (const [i, version] of [release, release, snapshot].entries()) {
            await t.test('Gradle mit leerem Client-Cache ' + (i + 1) + ' · ' + version, async () => {
                const consumer = join(work, 'consumer-' + i)
                await makeProject('consumer', consumer, version)
                const output = await build('gradle', consumer,
                    { ...env, GRADLE_USER_HOME: join(work, 'gradle-' + i) })
                assert(output.includes('DEPOT_OK ' + version + ' org.slf4j.Logger'))
            })
        }
    })
}
