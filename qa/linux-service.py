"""Read-only local check for the packaged systemd service. Requires Python 3 and /proc access."""
import argparse
import http.client
import json
import os
from pathlib import Path
import pwd
import subprocess
import uuid


def require(condition, reason):
    if not condition:
        raise SystemExit(reason)


def service():
    fields = 'MainPID,ActiveState,UnitFileState,User,NRestarts'
    output = subprocess.check_output(
        ['systemctl', 'show', 'depot.service', '--property=' + fields], text=True, timeout=20)
    return dict(line.split('=', 1) for line in output.splitlines())


def owns_listener(proc, port):
    sockets = set()
    for fd in (proc / 'fd').iterdir():
        try:
            sockets.add(os.readlink(fd))
        except FileNotFoundError:
            continue
    for table in ('tcp', 'tcp6'):
        path = proc / 'net' / table
        if not path.exists():
            continue
        for line in path.read_text().splitlines()[1:]:
            row = line.split()
            ip, number = row[1].split(':')
            if (row[3] == '0A' and int(number, 16) == port and
                    ip in ('0100007F', '00000000', '0' * 32, '0000000000000000FFFF00000100007F') and
                    'socket:[' + row[9] + ']' in sockets):
                return True
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8181)
    parser.add_argument('--https', action='store_true')
    parser.add_argument('--previous-boot', type=uuid.UUID)
    args = parser.parse_args()
    require(0 < args.port <= 65535, 'Ungültiger Port.')
    boot = uuid.UUID(Path('/proc/sys/kernel/random/boot_id').read_text().strip())
    require(args.previous_boot != boot, 'Kein neuer Systemstart festgestellt.')
    state = service()
    require(state['UnitFileState'] == 'enabled' and state['ActiveState'] == 'active'
            and state['User'] == 'depot' and int(state['MainPID']) > 1,
            'Startart, Konto oder Dienstzustand unerwartet.')
    proc = Path('/proc') / state['MainPID']
    require(proc.stat().st_uid == pwd.getpwnam('depot').pw_uid and
            (proc / 'exe').samefile('/opt/depot/runtime/bin/java'),
            'Dienstprozess gehört nicht zur erwarteten Installation.')
    require(owns_listener(proc, args.port), 'Dienst lauscht nicht auf dem erwarteten lokalen Port.')
    connection = (http.client.HTTPSConnection if args.https else http.client.HTTPConnection)(
        '127.0.0.1', args.port, timeout=20)
    try:
        connection.request('GET', '/api/v1/health/ready')
        response = connection.getresponse()
        require(response.status == 200 and json.loads(response.read(4096))['status'] == 'up',
                'Dienst ist nicht bereit.')
    finally:
        connection.close()
    require(service() == state, 'Dienstzustand während der Prüfung geändert.')
    print(json.dumps(dict(state, bootId=str(boot), port=args.port, status='up')), flush=True)
    require(state['NRestarts'] == '0', 'Dienst erreichbar, Abnahme wegen automatischem Neustart nicht bestanden.')


if __name__ == '__main__':
    main()
