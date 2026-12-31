"""Short local comparison without sustained load, Java agent or resource sampling."""
import argparse
import json
from pathlib import Path
import secrets
import shutil
import tempfile

import benchmark as b


def trial(jar, data, password, repo, count):
    with b.server(jar, data, password) as (client, ready):
        test = dict(client, DEPOT_SCALE_REPO=repo, DEPOT_SCALE_COUNT=str(count), DEPOT_BENCH_ROUNDS="2")
        result = json.loads(b.node("benchmark-http", test))
        phases = [p for p in result["phases"] if p["round"] == 2]
        if (result["verifiedFiles"] != 394 or len(phases) != 10 or
                sum(p["n"] for p in phases) != 2872 or result["scaleCount"] != count):
            raise ValueError("Incomplete fixed profile")
    return dict(readySeconds=ready, verifiedFiles=result["verifiedFiles"], phases=phases)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=100000)
    parser.add_argument("--output", type=Path, required=True)
    opt = parser.parse_args()
    if not 2000 <= opt.count <= 250000 or opt.count % 2:
        parser.error("Expected an even count from 2000 to 250000")
    if opt.output.exists() or not opt.output.parent.is_dir():
        parser.error("Choose a new file in an existing directory")
    with tempfile.TemporaryDirectory(prefix="jarbor-fixed-") as directory:
        root = Path(directory)
        jars = b.prepare(root)
        password = secrets.token_urlsafe(27)
        repo = b.seed(jars["3.9"], root/"seed", password, opt.count)
        result = dict(jars={k:b.sha(v) for k,v in jars.items()}, jvm=b.JVM, catalog=opt.count, runs=[])
        for i, key in enumerate([*jars, *reversed(jars)]):
            data = root/f"trial{i}"
            shutil.copytree(root/"seed", data)
            run = trial(jars[key], data, password, repo, opt.count)
            result["runs"].append(dict(version=key, **run))
            shutil.rmtree(data)
        with opt.output.open("x", encoding="utf-8") as f:
            json.dump(result, f, indent=2)


if __name__ == "__main__":
    main()
