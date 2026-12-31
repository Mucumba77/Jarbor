"""Condense JFR recordings after the measured runs. No raw event values in the output."""
import argparse
import json
from pathlib import Path
import subprocess as sp
import tempfile

HERE = Path(__file__).resolve().parent


def summarize(root, classes):
    runs = []
    for i in range(4):
        folder = root/str(i)
        run = json.loads((folder/'run.json').read_text('utf8'))
        for key in ('repo', 'scaleRepo'):
            del run[key]
        for phase in run['phases']:
            metrics = {}
            rows = sp.check_output(['java', '-cp', classes, 'Window', folder/'server.jfr',
                                    str(phase['startedAtMs']), str(phase['endedAtMs'])], text=True)
            for row in rows.splitlines():
                metric, name, value = row.split('\t')
                metrics.setdefault(metric, {})[name] = int(value)
            if any(metrics['count'].get(key, 0) < 1 for key in ('ExecutionSample', 'ObjectAllocationSample')):
                raise ValueError('Missing samples')
            phase['jfr'] = metrics
        runs.append(run)
    hashes = [run['jar'] for run in runs]
    if hashes != hashes[::-1] or len(set(hashes)) != 2:
        raise ValueError('Expected paired runs')
    return runs


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as classes:
        sp.run(['javac', '-d', classes, HERE/'Window.java'], check=True)
        result = summarize(args.input, classes)
        (args.input/'summary.json').write_text(json.dumps(result, indent=2), encoding='utf8')
