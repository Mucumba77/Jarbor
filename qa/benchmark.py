"""Isolated comparison. Set DEPOT_PG_HOME and use JDK 21. DEPOT_BENCH_POOL=1 enables Hikari timings."""
import argparse
import csv
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess as sp
import tempfile
import time
import zipfile
from contextlib import contextmanager

ARCHIVE = Path("release/Jarbor-3.9.0-windows-x64.zip")
LEGACY_SHA = "8d1b4ad8aca06bf400e00a9b1ebb31eb7d5358960b27c40a524fb0f147043183"
CURRENT = Path("target/depot.jar")
JVM = ["-Xms256m", "-Xmx768m", "-XX:ActiveProcessorCount=4", "-XX:+UseG1GC",
       "-Dspring.datasource.hikari.maximum-pool-size=10", "-Dspring.datasource.hikari.minimum-idle=10",
       "-Dspring.datasource.hikari.register-mbeans=true"]


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def prepare(root):
    if sha(ARCHIVE) != LEGACY_SHA:
        raise ValueError("Unexpected 3.9.0 archive")
    jars = {"3.9": root/"old.jar", "4.0-dev": root/"new.jar"}
    with zipfile.ZipFile(ARCHIVE) as z:
        jars["3.9"].write_bytes(z.read("Jarbor/depot.jar"))
    shutil.copyfile(CURRENT, jars["4.0-dev"])
    for version, main in [("3.9", "dev.depot.Depot"), ("4.0-dev", "dev.jarbor.Jarbor")]:
        with zipfile.ZipFile(jars[version]) as z:
            if "Start-Class: "+main not in z.read("META-INF/MANIFEST.MF").decode().splitlines():
                raise ValueError("Wrong main class in "+version)
    return jars


def environment():
    return {k: v for k, v in os.environ.items() if not k.upper().startswith(
        ("DEPOT_", "SPRING_", "SERVER_", "JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS",
         "NODE_", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "PG", "HIBERNATE_"))}


@contextmanager
def server(jar, data, password, probe=None, *, jvm_args=(), initializer=None):
    with socket.socket() as pg:
        pg.settimeout(1)
        if pg.connect_ex(("127.0.0.1", 55438)) == 0:
            raise RuntimeError("Embedded PostgreSQL port 55438 already in use")
    port = 55438
    while port == 55438:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    base = environment()
    app = dict(base, DEPOT_DATA=str(data), DEPOT_BIND="127.0.0.1", DEPOT_PORT=str(port),
               DEPOT_PG_HOME=str(Path(os.environ["DEPOT_PG_HOME"]).resolve()), DEPOT_SERVICE="windows-service")
    client = dict(base, DEPOT_DATA=str(data), DEPOT_URL=url, DEPOT_QA_FIXTURE="1",
                  DEPOT_USERNAME="bench-admin", DEPOT_PASSWORD=password)
    cmd = ["java", *JVM, *jvm_args]
    launch = ["-jar", jar]
    if initializer:
        launch = [f"-Dloader.path={initializer}", "-cp", jar,
                  "org.springframework.boot.loader.launch.PropertiesLauncher"]
    if probe:
        cmd.append(f"-javaagent:{jar.parent/'probe.jar'}={probe}")
        if os.getenv("DEPOT_BENCH_POOL") == "1":
            # The tracker needs Boot's application class loader to see the bundled Hikari version.
            launch = ["-Djarbor.qa.pool=true", "-Dloader.path=pool.jar", "-cp", jar,
                      "org.springframework.boot.loader.launch.PropertiesLauncher"]
    start = time.monotonic()
    log = data.with_suffix(".log")
    with log.open("wb") as out:
        p = sp.Popen([*cmd, *launch], stdin=sp.PIPE, stdout=out, stderr=sp.STDOUT, env=app, cwd=jar.parent)
        try:
            while b"DEPOT_SERVICE_READY" not in log.read_bytes():
                if p.poll() is not None or time.monotonic()-start > 420:
                    raise RuntimeError(f"Startup failed: {log}")
                time.sleep(.1)
            elapsed = round(time.monotonic()-start, 3)
            print(jar.name, "ready", elapsed, flush=True)
            yield client, elapsed
        finally:
            if p.poll() is None:
                try:
                    p.communicate(input=b"stop\n", timeout=420)
                except sp.TimeoutExpired as e:
                    raise RuntimeError(f"Check PID {p.pid} and test data {data}") from e
            if p.returncode or (data/"postgres/postmaster.pid").exists():
                raise RuntimeError(f"Unclean stop: {log}")


def node(name, env):
    return sp.check_output(["node", f"qa/{name}.mjs"], env=env, timeout=1800, encoding="utf-8")


def seed(jar, data, password, count):
    with server(jar, data, password) as (client, _):
        url = client["DEPOT_URL"]
        h = http.client.HTTPConnection("127.0.0.1", int(url.split(":")[-1]), timeout=60)
        try:
            h.request("POST", "/api/v1/auth/setup",
                      json.dumps(dict(username=client["DEPOT_USERNAME"], password=password)),
                      {"Origin": url, "X-Depot-UI": "1", "Content-Type": "application/json"})
            if h.getresponse().status != 204:
                raise RuntimeError("Account setup failed")
        finally:
            h.close()
        output = node("scale", dict(client, DEPOT_SCALE_COUNT=str(count)))
        print(next(line for line in output.splitlines() if "uploads in" in line), flush=True)
        return output.split()[0].split("=")[1]


def compile_agent(root):
    (root/"manifest").write_text("Premain-Class: BenchmarkProbe\n", encoding="ascii")
    for cmd in [["javac", "-d", root, "qa/BenchmarkProbe.java"],
                ["jar", "--create", "--file", root/"probe.jar", "--manifest", root/"manifest",
                 "-C", root, "BenchmarkProbe.class"]]:
        sp.run(cmd, check=True, env=environment())
    if os.getenv("DEPOT_BENCH_POOL") == "1":
        with zipfile.ZipFile(CURRENT) as z:
            for name in z.namelist():
                if name.startswith(tuple("BOOT-INF/lib/"+prefix for prefix in
                                         ("HikariCP-", "spring-core-", "spring-beans-", "spring-context-", "spring-tx-"))) and name.endswith(".jar"):
                    z.extract(name, root)
        classes = root/"pool-classes"
        (classes/"META-INF").mkdir(parents=True, exist_ok=True)
        (classes/"META-INF/spring.factories").write_text(
            "org.springframework.context.ApplicationContextInitializer=BenchmarkPool\n", encoding="ascii")
        cp = os.pathsep.join(map(str, [root/"probe.jar", root/"BOOT-INF/lib/*"]))
        sp.run(["javac", "-proc:none", "-cp", cp, "-d", classes, "qa/BenchmarkPool.java"],
               check=True, env=environment())
        sp.run(["jar", "--create", "--file", root/"pool.jar", "-C", classes, "."], check=True, env=environment())


def resources(probe, start, end):
    with probe.open() as f:
        samples = [{k: int(v) for k, v in row.items()} for row in csv.DictReader(f)
                   if start <= int(row["epochMs"]) <= end]
    if len(samples) < 2 or any(s["pools"] != 1 or s["total"] != 10 or s["processCpuNs"] < 0 for s in samples):
        raise RuntimeError(f"Check probe/pool: {probe}")
    def delta(key):
        return samples[-1][key]-samples[0][key]
    ticks = [start, *[s["epochMs"] for s in samples], end]
    gap = max(b-a for a, b in zip(ticks, ticks[1:]))
    if (delta("epochMs") <= 0 or any(b < a for a, b in zip(ticks, ticks[1:]))
            or any(samples[0][key] < 0 or delta(key) < 0 for key in ("gcCount", "gcTimeMs", "processCpuNs"))):
        raise RuntimeError(f"Invalid probe counters: {probe}")
    stats = dict(samples=len(samples), maxGapMs=gap, sparse=gap > 500 or len(samples)*100 < .9*(end-start),
                activeMax=max(s["active"] for s in samples), waitingMax=max(s["waiting"] for s in samples),
                waitingSamples=sum(s["waiting"] > 0 for s in samples),
                heapUsedMaxMiB=round(max(s["heapUsedBytes"] for s in samples)/1048576, 1),
                gcCount=delta("gcCount"), gcMs=delta("gcTimeMs"),
                cpuSeconds=round(delta("processCpuNs")/1e9, 3),
                cores=round(delta("processCpuNs")/1e6/delta("epochMs"), 2))
    if os.getenv("DEPOT_BENCH_POOL") == "1":
        times = {key: delta(key) for key in ("acquires", "acquireNs", "returns", "usageMs", "timeouts", "transactions", "transactionNs")}
        if min(times.values()) < 0 or not times["acquires"] or not times["returns"] or not times["transactions"]:
            raise RuntimeError(f"No valid pool timings: {probe}")
        stats["poolTimings"] = dict(**times, windowMs=delta("epochMs"),
                                    meanTransactionMs=round(times["transactionNs"]/times["transactions"]/1e6, 3),
                                    meanAcquireUs=round(times["acquireNs"]/times["acquires"]/1000, 3),
                                    meanUsageMs=round(times["usageMs"]/times["returns"], 3))
    return stats


def trial(jar, data, password, repo, count, seconds):
    probe = data.with_suffix(".csv")
    with server(jar, data, password, probe) as (client, ready):
        test = dict(client, DEPOT_SCALE_REPO=repo, DEPOT_SCALE_COUNT=str(count), DEPOT_BENCH_ROUNDS="2")
        bench = json.loads(node("benchmark-http", test))
        print("verified", bench["verifiedFiles"], "files", flush=True)
        phases = [p for p in bench["phases"] if p["round"] == 2]
        fixed = resources(probe, phases[0]["startedAtMs"], phases[-1]["endedAtMs"])
        load = json.loads(node("load", dict(client, DEPOT_LOAD_SECONDS=str(seconds),
                                          DEPOT_LOAD_WORKERS="16")).splitlines()[0])
        sustained = resources(probe, load["startedAtMs"], load["endedAtMs"])
        print("load", load["requestsPerSecond"], "req/s", flush=True)
        print(node("concurrent-publish", client).strip(), flush=True)
    for p in phases:
        for k in ("round", "startedAtMs", "endedAtMs"):
            del p[k]
    return dict(readySeconds=ready, verifiedFiles=bench["verifiedFiles"], phases=phases,
                fixedResources=fixed, loadResources=sustained,
                load={k: load[k] for k in ("seconds", "workers", "peak", "limited", "requests",
                      "errors", "requestsPerSecond", "payloadMiBPerSecond", "latencyMs",
                      "byOperationMs", "readyAfter")}, concurrentPublish=True)


def comparison(root, jars, password, repo, count, seconds, output):
    compile_agent(root)
    result = dict(archiveSha256=LEGACY_SHA, jars={v: sha(p) for v, p in jars.items()},
                  jvm=JVM, catalog=count, loadSeconds=seconds, runs=[])
    for idx, version in enumerate([*jars, *reversed(jars)]):
        data = root/f"run{idx}"
        shutil.copytree(root/"seed", data)
        run = trial(jars[version], data, password, repo, count, seconds)
        result["runs"].append(dict(version=version, **run))
        output.write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
        shutil.rmtree(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-jar", type=Path,
                        help="Use a previous Jarbor 4.0 build as reference. Seed with the original 3.9.")
    parser.add_argument("--include-release", action="store_true",
                        help="Also measure 3.9 when comparing two development builds")
    parser.add_argument("--count", type=int, default=20000)
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not (2000 <= args.count <= 250000 and args.count % 2 == 0 and 10 <= args.seconds <= 300):
        parser.error("Use an even count 2000..250000 and 10..300 seconds")
    with args.output.open("x"):
        pass
    root = Path(tempfile.mkdtemp(prefix="jarbor-benchmark-"))
    try:
        jars = prepare(root)
        legacy = jars["3.9"]
        if args.baseline_jar:
            previous = root/"before.jar"
            shutil.copyfile(args.baseline_jar, previous)
            with zipfile.ZipFile(previous) as z:
                if "Start-Class: dev.jarbor.Jarbor" not in z.read("META-INF/MANIFEST.MF").decode().splitlines():
                    raise ValueError("Expected a Jarbor 4.0 baseline")
            if sha(previous) == sha(jars["4.0-dev"]):
                raise ValueError("Baseline and candidate are identical")
            references = {"3.9": legacy} if args.include_release else {}
            jars = {**references, "4.0-before": previous, "4.0-dev": jars["4.0-dev"]}
        password = secrets.token_urlsafe(27)
        repo = seed(legacy, root/"seed", password, args.count)
        comparison(root, jars, password, repo, args.count, args.seconds, args.output)
    except BaseException:
        print("Aborted. Check disposable instance before removing", root)
        raise
    else:
        shutil.rmtree(root)


if __name__ == "__main__":
    main()
