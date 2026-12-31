"""Check the profile matrix and export counters without credentials, raw SQL or event payloads."""
import argparse
import json
from pathlib import Path


def require(test, message):
    if not test:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def database(folder, kind, phase):
    data = read(folder/(kind+".json"))
    # Each probe creates these files around its own client phase. Reject a
    # swapped result even when request counts in adjacent arms are identical.
    start = (folder/(kind+".json.ready")).stat().st_mtime_ns // 1_000_000
    end = (folder/(kind+".json.stop")).stat().st_mtime_ns // 1_000_000
    saved = (folder/(kind+".json")).stat().st_mtime_ns // 1_000_000
    require(start <= phase["startedAtMs"] <= phase["endedAtMs"] <= end <= saved,
            "PostgreSQL phase markers do not enclose the client window")
    require(data["polls"] > 0 and -2 <= data["elapsedMs"] - phase["elapsedMs"] <= 1000
            and abs(data["elapsedMs"] - (end-start)) <= 1000 and saved-end <= 1000,
            "Inconsistent database window")
    rows = data["queries"]
    require(sum(q["calls"] for q in rows) == data["totals"]["calls"], "Call count mismatch")
    result = {k: data[k] for k in ("elapsedMs", "polls", "totals", "activeBackendSamples")}
    hot = "insert into retrievals" if kind == "get" else "from repos where"
    item, = [q for q in rows if hot in q["shape"] and
             (kind == "get" or "for update" in q["shape"])]
    result.update(label=kind, readyMs=start, stopMs=end, savedMs=saved)
    result["focus"] = item
    result["focusSamples"] = data["samplesByQuery"].get(item["id"], {})
    result["frequent"] = [{k: q[k] for k in ("shape", "calls", "execMs", "planMs")}
                          for q in rows if q["calls"] >= 500]
    return result


def recording(metrics):
    result = {k: metrics[k] for k in ("count", "weight", "ExecutionSample.nearest",
              "ObjectAllocationSample.nearest", "ObjectAllocationSample.direct", "SocketRead.direct")}
    for key in ("orm.first", "orm.caller"):
        if key in metrics:
            result[key] = dict(list(metrics[key].items())[:8])
    return result


def collect(root, baseline=None):
    output = {}
    versions = {}
    jvm = None
    profiles = read(root/"jfr/summary.json")
    modes = ["control", "jfr", "db", "locks", "locks-db"]
    if baseline and (root/"reverse").exists():
        modes.append("reverse")
    for mode in modes:
        runs = []
        order = ["3.9.0", "4.0.0"]
        if baseline:
            order[0] = "4.0.0"
        if mode in ("jfr", "control", "reverse"):
            order += order[::-1]
        multi = mode.startswith("locks")
        for i, version in enumerate(order):
            folder = root/mode/str(i)
            run = read(folder/"run.json")
            require(run["version"] == version and run["mode"] == ("control" if mode == "reverse" else mode), "Run order")
            first = i in (0, 3)
            if mode == "reverse":
                first = not first
            slot = ("before" if first else "after") if baseline else version
            require(versions.setdefault(slot, run["jar"]) == run["jar"], "Jar change")
            require(run["scaleCount"] == 20000 and run["verifiedFiles"] == (4634 if multi else 2330),
                    "Unexpected fixture")
            jvm = jvm or run["jvm"]
            require(jvm == run["jvm"], "JVM settings")
            expected = ([("repos-"+str(n), 8, 1024) for n in (1,8,8,1)] if multi else
                        [("hot",16,16384), ("put",8,2048)])
            for j, (p, spec) in enumerate(zip(run["phases"], expected, strict=True)):
                require((p["name"], p["workers"], p["n"]) == spec, "Unexpected window")
                require(not p["resources"]["sparse"] and p["endedAtMs"] > p["startedAtMs"], "Probe gap")
                if mode == "jfr":
                    sample = profiles[i]["phases"][j].copy()
                    details = sample.pop("jfr")
                    require(sample == p and profiles[i]["jar"] == run["jar"], "Wrong recording window")
                    p["jfr"] = recording(details)
                if mode in ("db", "locks-db"):
                    label = f"arm{j}" if multi else ("get","put")[j]
                    p["postgres"] = database(folder, label, p)
                    require(p["postgres"]["focus"]["calls"] == p["n"], "Incomplete database sample")
                    if mode == "db" and (baseline or i == 1):
                        orm = read(folder/"hibernate"/(label+"-end.json"))
                        require(orm["epochMs"] >= p["endedAtMs"] and
                                orm["epochMs"] - orm["elapsedMs"] <= p["startedAtMs"], "ORM window")
                        if baseline and label == "put":
                            require(orm["committedGuards"] == p["n"], "Incomplete guard timings")
                        p["hibernate"] = {k:v for k,v in orm.items() if k != "byQuery"}
            record = {k:run[k] for k in ("version","verifiedFiles","phases")}
            if baseline:
                record["build"] = slot
            runs.append(record)
        output[mode] = runs
    if baseline:
        import hashlib
        require(versions["before"] == hashlib.sha256(baseline.read_bytes()).hexdigest(), "Baseline mismatch")
        current = Path("target/depot.jar")
        require(versions["after"] == hashlib.sha256(current.read_bytes()).hexdigest(), "Candidate mismatch")
    require(len(set(versions.values())) == 2, "Same binary")
    return dict(jars=versions, jvm=jvm, catalog=20000, measurements=output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--baseline-jar", type=Path)
    args = parser.parse_args()
    evidence = collect(args.root, args.baseline_jar)
    with args.output.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(evidence, f, indent=2)
        f.write("\n")
