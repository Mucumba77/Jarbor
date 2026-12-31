"""Verify per-module JaCoCo reports from a clean coverage + postgres-it build."""
import os
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
# Minimum percentages (lines, branches). Review changes with the corresponding tests.
LIMITS = {
    "jarbor-artifact-model": (90, 67),
    "jarbor-cli": (60, 44),
    "jarbor-installer": (67, 49),
    "jarbor-server": (49, 38),
}


def evaluate(report, module):
    if module == "jarbor-server" and len(report.findall("sessioninfo")) < 2:
        raise ValueError("Missing second test session. Run with -Ppostgres-it,coverage")
    cells = []
    failures = []
    for metric, minimum in zip(("LINE", "BRANCH"), LIMITS[module]):
        counter = report.find(f"counter[@type='{metric}']")
        if counter is None:
            raise ValueError(f"Missing {metric} counter")
        covered = int(counter.attrib["covered"])
        missed = int(counter.attrib["missed"])
        total = covered + missed
        if total <= 0 or min(covered, missed) < 0:
            raise ValueError(f"Invalid {metric} counter")
        cells.append(f"{covered}/{total} ({100 * covered / total:.2f}%, min {minimum}%)")
        if 100 * covered < minimum * total:
            failures.append(f"{module} {metric} below {minimum}%")
    return f"| {module} | {' | '.join(cells)} |", failures


def main():
    rows = ["| Java module | Lines | Branches |", "| --- | ---: | ---: |"]
    failures = []
    for module in LIMITS:
        path = ROOT / module / "target/site/jacoco/jacoco.xml"
        try:
            if module == "jarbor-server":
                results = ET.parse(ROOT / module / "target/failsafe-reports/failsafe-summary.xml")
                if int(results.findtext("completed", "0")) <= int(results.findtext("skipped", "0")):
                    raise ValueError("No integration tests executed")
            row, errors = evaluate(ET.parse(path).getroot(), module)
        except (OSError, ET.ParseError, KeyError, ValueError) as exc:
            failures.append(f"{module}: {exc}")
            continue
        rows.append(row)
        failures.extend(errors)
    summary = "\n".join(rows)
    print(summary)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            print(summary, file=output)
    if failures:
        raise SystemExit("\n".join(failures))


if __name__ == "__main__":
    main()
