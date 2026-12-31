"""Verify the assembled Maven reactor and the pre-4.0 launcher contract. Python 3.11+, JDK 21."""
from graphlib import CycleError, TopologicalSorter
from io import BytesIO
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from zipfile import ZipFile, ZIP_STORED
import os
import re

ROOT = Path(__file__).resolve().parents[1]
JAR = ROOT / 'target/depot.jar'
LIBRARIES = {
    'jarbor-artifact-model': 'artifactmodel',
    'jarbor-cli': 'cli',
    'jarbor-installer': 'setup',
}
FEATURES = {'analysis', 'artifacts', 'audit', 'builds', 'configuration', 'identity',
            'maven', 'operations', 'repositories', 'webhooks'}

SERVER_PACKAGES = FEATURES | {'infrastructure', 'shared'}


def server_edges(dependencies):
    """Collapse each feature's implementation packages into its public boundary."""
    def boundary(package):
        if package == 'dev.jarbor':
            return 'application'
        if package.startswith('dev.jarbor.'):
            name = package.split('.')[2]
            if name in SERVER_PACKAGES:
                return name
            assert name in LIBRARIES.values(), ('Unknown Jarbor package', package)
        return None

    edges = set()
    for source, target in dependencies:
        assert not target.startswith('dev.depot'), ('Legacy launcher reference', source, target)
        a, b = boundary(source), boundary(target)
        if a and b and a != b:
            edges.add((a, b))
    return edges


def verify_acyclic(edges):
    graph = TopologicalSorter()
    for source, target in sorted(edges):
        graph.add(source, target)
    try:
        graph.prepare()
    except CycleError as error:
        raise AssertionError('Server package cycle: ' + ' -> '.join(error.args[1][::-1])) from error
    forbidden = {edge for edge in edges if edge[0] == 'shared' or edge[1] == 'application'}
    assert not forbidden, ('Reversed server boundary', forbidden)


def verify_server():
    classes = ROOT / 'jarbor-server/target/classes'
    refs = check_output(['jdeps', '-verbose:package', '-filter:none', str(classes)]).decode(errors='replace')
    dependencies = re.findall(r'^\s*(dev\.jarbor[\w.]*)\s+->\s+([\w.]+)', refs, re.M)
    classes_ref = check_output(['jdeps', '-verbose:class', '-filter:none', str(classes)]).decode(errors='replace')
    refs_by_class = {}
    for source, target in re.findall(r'^\s*(dev\.jarbor[\w.$]*)\s+->\s+([\w.$]+)', classes_ref, re.M):
        refs_by_class.setdefault(source, set()).add(target)

    def fragment_store(package):
        # Match the Spring Data interface to its own EntityManager-backed fragment.
        for store, targets in refs_by_class.items():
            if store.rpartition('.')[0] != package or 'org.springframework.data.repository.Repository' not in targets:
                continue
            for fragment in targets:
                if fragment.rpartition('.')[0] == package:
                    impl = refs_by_class.get(fragment + 'Impl', set())
                    if {fragment, 'jakarta.persistence.EntityManager'} <= impl:
                        return True
        return False

    # Entities, native queries and locking stay inside each migrated feature.
    for name in sorted(FEATURES):
        feature = 'dev.jarbor.' + name
        persistence = feature + '.internal.persistence'
        assert (persistence, 'jakarta.persistence') in dependencies, persistence
        assert (persistence, 'org.springframework.data.jpa.repository') in dependencies or fragment_store(persistence), persistence
        for source, target in dependencies:
            if source == feature or source.startswith(feature + '.'):
                assert not target.startswith(('java.sql', 'javax.sql', 'org.springframework.jdbc', 'org.postgresql')), (source, target)
                if target.startswith(('jakarta.persistence', 'org.hibernate', 'org.springframework.data.jpa')):
                    assert source == persistence, (source, target)
            elif target == feature + '.internal' or target.startswith(feature + '.internal.'):
                raise AssertionError(('Internal persistence access', source, target))
    # Archive COPY, Flyway bootstrap and concurrent index management are technical boundaries.
    bootstrap = 'dev.jarbor.infrastructure.'
    # The compatibility entry point must delegate directly to the real application.
    launcher = set(re.findall(r'^\s*dev\.depot\.Depot\s+->\s+(\S+)', classes_ref, re.M))
    assert {name for name in launcher if not name.startswith('java.lang.')} == {'dev.jarbor.Jarbor'}, launcher
    callers = set()
    for source, target in re.findall(r'^\s*(dev\.jarbor[\w.$]*)\s+->\s+(dev\.jarbor[\w.$]+)', classes_ref, re.M):
        if source.startswith(bootstrap) and not target.startswith(bootstrap):
            assert (source, target) in {
                (bootstrap + 'database.DatabaseMigrations', 'dev.jarbor.configuration.InstanceConfig'),
                (bootstrap + 'BackupData', 'dev.jarbor.configuration.LocalDatabase'),
            }, (source, target)
        if target.startswith(bootstrap) and not source.startswith(bootstrap):
            callers.add((source, target))
    archive = 'dev.jarbor.operations.BackupArchive'
    assert callers == {
        ('dev.jarbor.operations.ServerChecks', bootstrap + 'UpdateDatabase'),
        (archive, bootstrap + 'BackupData'),
        (archive, bootstrap + 'BackupData$Contents'),
        (archive, bootstrap + 'BackupData$Snapshot'),
        (archive + '$Manifest', bootstrap + 'BackupData'),
        (archive + '$Manifest', bootstrap + 'BackupData$Contents'),
    }, callers
    edges = server_edges(dependencies)
    assert {node for edge in edges for node in edge} == SERVER_PACKAGES | {'application'}, edges
    verify_acyclic(edges)
    direct = sum(a in FEATURES and b in FEATURES for a, b in edges)
    print(f'Server packages: {direct} feature dependencies, {len(edges)} total, no cycles')


def verify_library(module, package, data):
    with ZipFile(BytesIO(data)) as archive:
        classes = [n for n in archive.namelist() if n.endswith('.class')]
        assert classes and all(n.startswith(f'dev/jarbor/{package}/') for n in classes), module
        assert 'Main-Class: org.springframework.boot.loader' not in archive.read('META-INF/MANIFEST.MF').decode()
    # Check actual bytecode, including references in method bodies and signatures.
    with TemporaryDirectory() as work:
        path = Path(work) / (module + '.jar')
        path.write_bytes(data)
        refs = check_output(['jdeps', '-verbose:class', '-filter:none', str(path)]).decode(errors='replace')
        allowed = ['java.', f'dev.jarbor.{package}.']
        if module != 'jarbor-artifact-model':
            allowed.append('dev.jarbor.artifactmodel.')
        if module == 'jarbor-cli':
            allowed.extend(('tools.jackson.', 'javax.net.ssl.'))
        targets = re.findall(r'^\s+dev\.jarbor\.\S+\s+->\s+(\S+)', refs, re.M)
        assert targets, module
        unexpected = {ref for ref in targets if not ref.startswith(tuple(allowed))}
        assert not unexpected, (module, unexpected)


def verify():
    pom = ElementTree.parse(ROOT / 'pom.xml')
    version = pom.findtext('{*}version')
    boot = pom.findtext('{*}parent/{*}version')
    modules = {m.text for m in pom.findall('{*}modules/{*}module')}
    assert modules == set(LIBRARIES) | {'jarbor-server', 'web'}
    verify_server()
    with ZipFile(JAR) as jar:
        assert jar.testzip() is None
        manifest = jar.read('META-INF/MANIFEST.MF').decode().splitlines()
        assert 'Main-Class: org.springframework.boot.loader.launch.JarLauncher' in manifest
        assert 'Start-Class: dev.jarbor.Jarbor' in manifest
        assert f'Implementation-Version: {version}' in manifest
        assert f'Spring-Boot-Version: {boot}' in manifest
        names = jar.namelist()
        assert f'BOOT-INF/lib/spring-boot-{boot}.jar' in names
        for component in ('hibernate-core', 'spring-data-jpa', 'spring-security-web', 'spring-security-config',
                          'spring-security-oauth2-client', 'spring-security-oauth2-jose',
                          'spring-boot-actuator-autoconfigure', 'spring-boot-micrometer-metrics',
                          'micrometer-core', 'jakarta.validation-api', 'hibernate-validator'):
            assert len([n for n in names if n.startswith(f'BOOT-INF/lib/{component}-')]) == 1
        test_only = ('spring-security-test-', 'spring-modulith-', 'archunit-', 'spring-boot-test',
                     'testcontainers-', 'docker-java-')
        leaked = [n for n in names if n.startswith('BOOT-INF/lib/') and Path(n).name.startswith(test_only)]
        assert not leaked, ('Test dependencies in server JAR', leaked)
        # Jackson 3 retains the com.fasterxml.jackson annotations from the 2.x line.
        for component in ('jackson-core', 'jackson-databind'):
            jars = [n for n in names if n.startswith(f'BOOT-INF/lib/{component}-')]
            assert len(jars) == 1 and jars[0].startswith(f'BOOT-INF/lib/{component}-3.'), jars
        classes = 'BOOT-INF/classes/'
        assert classes + 'schema.sql' not in names
        assert not any(n.startswith(classes + 'legacy/') for n in names)
        resources = ROOT / 'jarbor-server/src/main/resources/db'
        db = {classes + 'db/' + p.relative_to(resources).as_posix(): p
              for p in resources.rglob('*') if p.is_file()}
        assert classes + 'db/compatibility/schema-3.9.txt' in db
        assert classes + 'db/compatibility/structure.sql' in db
        assert len(list((resources / 'migration').glob('V*.sql'))) >= 2
        assert db.keys() == {n for n in names if n.startswith(classes + 'db/') and not n.endswith('/')}
        assert all(jar.read(n) == p.read_bytes() for n, p in db.items())
        assert any(n.startswith('BOOT-INF/lib/flyway-database-postgresql-') for n in names)
        legacy = [n for n in names if n.startswith(classes + 'dev/depot/') and n.endswith('.class')]
        assert legacy == [classes + 'dev/depot/Depot.class']
        assert classes + 'dev/jarbor/Jarbor.class' in names
        packages = {n.split('/')[4] for n in names if n.startswith(classes + 'dev/jarbor/')
                    and n.endswith('.class') and n.count('/') >= 5}
        assert packages == SERVER_PACKAGES, packages
        infrastructure = classes + 'dev/jarbor/infrastructure/'
        assert {n.removeprefix(infrastructure) for n in names
                if n.startswith(infrastructure) and n.endswith('.class')} == {
            'database/DatabaseMigrations.class', 'database/SearchIndexes.class', 'UpdateDatabase.class',
            'BackupData.class', 'BackupData$Contents.class', 'BackupData$Snapshot.class'}
        for module, package in LIBRARIES.items():
            entry = jar.getinfo(f'BOOT-INF/lib/{module}-{version}.jar')
            assert entry.compress_type == ZIP_STORED
            verify_library(module, package, jar.read(entry))
        web = ROOT / 'web/dist'
        assets = {classes + 'static/' + p.relative_to(web).as_posix(): p for p in web.rglob('*') if p.is_file()}
        assert classes + 'static/index.html' in assets
        assert assets.keys() == {n for n in names if n.startswith(classes + 'static/') and not n.endswith('/')}
        assert all(jar.read(n) == p.read_bytes() for n, p in assets.items())
    # No server process, PostgreSQL, existing data or working directory should be required.
    with TemporaryDirectory() as work:
        env = {k: v for k, v in os.environ.items() if not k.startswith(('DEPOT_', 'SPRING_', 'JARBOR_'))}
        out = check_output(['java', '-jar', str(JAR), 'cli', '--version'], cwd=work, env=env, timeout=30)
        assert out.decode().strip() == f'Jarbor CLI {version}'
        assert not (Path(work) / 'data').exists()
    print(f'Jarbor {version}: {len(modules)} modules, {len(FEATURES)} features + shared + database infrastructure, {len(assets)} web assets, CLI OK')


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Assertions must be enabled')
    verify()
