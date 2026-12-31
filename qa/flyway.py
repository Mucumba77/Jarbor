"""Verify migration, logical restore, repository, identity, audit, artifact, Maven, build, analysis, webhook, configuration and operations JPA and retention with disposable PostgreSQL clusters."""
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
TESTS = ['configuration.FlywayMigration', 'operations.FlywayRestore', 'operations.OrphanRetention']


def verify():
    pg = Path(os.environ.get('DEPOT_PG_HOME') or os.environ.get('PGROOT') or '/usr/lib/postgresql/16')
    if not pg.is_absolute() or not (pg / 'bin' / ('initdb.exe' if os.name == 'nt' else 'initdb')).is_file():
        raise RuntimeError('Set DEPOT_PG_HOME to the PostgreSQL installation directory')
    env = dict(os.environ, DEPOT_QA_FIXTURE='1', DEPOT_PG_HOME=str(pg))
    with TemporaryDirectory(prefix='jarbor-flyway-') as work:
        lib = Path(work) / 'lib'
        lib.mkdir()
        # Use classes and Flyway resources from the very same packaged build as the libraries.
        # A concurrent Maven compilation must not change the classpath during long restore tests.
        with ZipFile(ROOT / 'target/depot.jar') as jar:
            for name in jar.namelist():
                if name.startswith('BOOT-INF/lib/') and name.endswith('.jar'):
                    (lib / Path(name).name).write_bytes(jar.read(name))
                elif name.startswith('BOOT-INF/classes/') and not name.startswith('BOOT-INF/classes/static/'):
                    jar.extract(name, work)
        cp = os.pathsep.join([str(Path(work) / 'BOOT-INF/classes'),
                              str(ROOT / 'jarbor-server/src/test/resources'), str(lib / '*'), work])
        files = [str(ROOT / 'qa' / (test.split('.')[-1] + '.java')) for test in TESTS]
        files.extend(str(ROOT / 'qa' / name) for name in (
            'RepositoryJpa.java', 'IdentityJpa.java', 'AuditJpa.java', 'ArtifactJpa.java',
            'RetrievalRetention.java', 'RetrievalMetrics.java', 'BuildJpa.java', 'AnalysisJpa.java', 'WebhookJpa.java',
            'ConfigurationJpa.java', 'SearchIndexesTest.java', 'BackupJpa.java', 'MonitoringJpa.java', 'IntegrityJpa.java'))
        run(['javac', '-encoding', 'UTF-8', '-cp', cp, '-d', work, *files], env=env, check=True)
        for test in TESTS:
            # The JVM owns the clusters outside the compiler directory. Its shutdown
            # checks must be able to leave a running cluster untouched on failure.
            run(['java', '-cp', cp, 'dev.jarbor.' + test],
                env=env, check=True)


if __name__ == '__main__':
    verify()
