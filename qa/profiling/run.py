"""Run from the repository root with the JDK, Node and local PG17 as for qa/benchmark.py."""
from pathlib import Path
import argparse
import json
import os
import secrets
import shutil
import subprocess as sp
import sys
import tempfile
import time
from threading import Timer
import zipfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import benchmark as b


def configure(jar, data, out, args, orm_enabled):
    with (data/'postgres/postgresql.auto.conf').open('a', encoding='ascii') as f:
        f.write("\nshared_preload_libraries='pg_stat_statements'\npg_stat_statements.track='top'\n"
                "pg_stat_statements.track_planning=on\ntrack_io_timing=on\n")
    root = data.parent
    if not orm_enabled or jar.name == 'old.jar':
        return None, None
    orm = out/'hibernate'
    orm.mkdir()
    args.append(f'-Djarbor.qa.hibernate={orm}')
    return root/'orm.jar', orm


def compile_db(root):
    with zipfile.ZipFile(b.CURRENT) as jar:
        for path in jar.namelist():
            if path.startswith('BOOT-INF/lib/') and path.endswith('.jar'):
                jar.extract(path, root)
    classes = root/'orm'
    (classes/'META-INF').mkdir(parents=True)
    (classes/'META-INF/spring.factories').write_text(
        'org.springframework.context.ApplicationContextInitializer=BenchmarkHibernate\n', encoding='ascii')
    sp.run(['javac', '-proc:none', '-cp', root/'BOOT-INF/lib/*', '-d', classes,
            HERE/'BenchmarkHibernate.java'], check=True, env=b.environment())
    sp.run(['jar', '--create', '--file', root/'orm.jar', '-C', classes, '.'], check=True, env=b.environment())
    sp.run(['javac', '-d', root, HERE/'Profile.java'], check=True, env=b.environment())


def boundary(worker, label, data, out, orm):
    timeout = Timer(300, worker.kill)
    timeout.start()
    try:
        actual = worker.stdout.readline().strip()
    finally:
        timeout.cancel()
        timeout.join()
    if actual != label:
        raise RuntimeError(f'Client failed before {label}')
    print(out.name, label, flush=True)
    if orm:
        (orm/f'{label}.request').touch(exist_ok=False)
        end = time.monotonic() + 30
        while not (orm/f'{label}.json').exists():
            if (orm/'probe.error').exists() or time.monotonic() > end:
                raise RuntimeError('No Hibernate snapshot')
            time.sleep(.02)


def release(worker, label):
    worker.stdin.write(label+'\n')
    worker.stdin.flush()


def measure(worker, data, out, orm, mode, kind):
    start, stop = kind+'-start', kind+'-end'
    boundary(worker, start, data, out, orm)
    proc = None
    dest = out/f'{kind}.json'
    try:
        if mode in ('db','locks-db'):
            root = data.parent
            driver, = (root/'BOOT-INF/lib').glob('postgresql-*.jar')
            cp = os.pathsep.join(map(str, (root, driver)))
            proc = sp.Popen(['java', '-cp', cp, 'Profile', data, '55438', dest], env=b.environment())
            end = time.monotonic() + 45
            while not Path(str(dest)+'.ready').exists():
                if proc.poll() is not None or time.monotonic() > end:
                    raise RuntimeError('PostgreSQL probe unavailable')
                time.sleep(.02)
        release(worker, start)
        boundary(worker, stop, data, out, orm)
    finally:
        if proc:
            Path(str(dest)+'.stop').touch(exist_ok=False)
            try:
                if proc.wait(timeout=45):
                    raise RuntimeError('PostgreSQL probe failed')
            except sp.TimeoutExpired:
                proc.kill()
                proc.wait()
                raise
    release(worker, stop)


def profile(jar, data, password, repo, out, mode):
    args = []
    probe = out/'probe.csv'
    initializer = None
    orm = None
    if mode == 'jfr':
        args = ['-XX:FlightRecorderOptions=stackdepth=128',
                f'-XX:StartFlightRecording=settings={HERE/"profile.jfc"},dumponexit=true,filename={out/"server.jfr"}']
    if mode in ('db','locks-db'):
        initializer, orm = configure(jar, data, out, args, mode == 'db')
    with b.server(jar, data, password, probe, jvm_args=args, initializer=initializer) as (client, ready):
        locks = mode.startswith('locks')
        env = dict(client, DEPOT_PROFILE='locks' if locks else '1', DEPOT_SCALE_REPO=repo, DEPOT_SCALE_COUNT='20000')
        with sp.Popen(['node', 'qa/benchmark-http.mjs'], stdin=sp.PIPE, stdout=sp.PIPE,
                      text=True, encoding='utf8', env=env) as worker:
            try:
                kinds = ('arm0','arm1','arm2','arm3') if locks else ('get','put')
                for kind in kinds:
                    measure(worker, data, out, orm, mode, kind)
                result = json.loads(worker.communicate(timeout=300)[0])
                if worker.returncode or result['verifiedFiles'] != (4634 if locks else 2330):
                    raise RuntimeError('Client verification failed')
            finally:
                if worker.poll() is None:
                    worker.kill()
    if [p['n'] for p in result['phases']] != ([1024]*4 if locks else [16384, 2048]):
        raise RuntimeError('Unexpected phase size')
    for p in result['phases']:
        p['resources'] = b.resources(probe, p['startedAtMs'], p['endedAtMs'])
    result.update(jar=b.sha(jar), jvm=b.JVM, mode=mode)
    (out/'run.json').write_text(json.dumps(result, indent=2), encoding='utf8')
    print(out.name, 'verified', result['verifiedFiles'], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['jfr','db','control','locks','locks-db'])
    parser.add_argument('output', type=Path)
    parser.add_argument('--baseline-jar', type=Path,
                        help='Compare two Jarbor 4.0 builds using the same 3.9 catalog fixture')
    parser.add_argument('--reverse-control', action='store_true',
                        help='Repeat the control profile in reverse order, candidate first')
    opt = parser.parse_args()
    if opt.reverse_control and opt.mode != 'control':
        parser.error('--reverse-control requires control')
    out = opt.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    if os.getenv('DEPOT_BENCH_POOL') == '1':
        raise ValueError('Run without the additional Hikari tracker')
    root = Path(tempfile.mkdtemp(prefix='jarbor-step18-'))
    try:
        jars = b.prepare(root)
        seed_jar = jars['3.9']
        if opt.baseline_jar:
            previous = root/'before.jar'
            shutil.copyfile(opt.baseline_jar, previous)
            with zipfile.ZipFile(previous) as archive:
                if 'Start-Class: dev.jarbor.Jarbor' not in archive.read('META-INF/MANIFEST.MF').decode().splitlines():
                    raise ValueError('Expected a Jarbor 4.0 baseline')
            if b.sha(previous) == b.sha(jars['4.0-dev']):
                raise ValueError('Identical builds')
            jars = {'before': previous, 'after': jars['4.0-dev']}
        b.compile_agent(root)
        if opt.mode in ('db','locks-db'):
            compile_db(root)
        password = secrets.token_urlsafe(27)
        repo = b.seed(seed_jar, root/'seed', password, 20000)
        order = list(jars.values())
        if opt.reverse_control:
            order.reverse()
        if opt.mode in ('control','jfr'):
            order += order[::-1]
        for i, jar in enumerate(order):
            dest = out/str(i)
            dest.mkdir()
            data = root/f'trial{i}'
            shutil.copytree(root/'seed', data)
            profile(jar, data, password, repo, dest, opt.mode)
            shutil.rmtree(data)
    except BaseException:
        print('Inspect isolated directory', root)
        raise
    else:
        shutil.rmtree(root)


if __name__ == '__main__':
    main()
