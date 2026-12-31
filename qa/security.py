"""Run Jarbor security contracts on disposable loopback instances, never on a configured server."""
import argparse
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import shutil
import subprocess as sp
import tempfile
import time

from benchmark import CURRENT, environment

SUITES = {
    "monitoring": ["monitoring"],
    "operations-ui": ["operations-browser"],
    "core": ["spring-security", "identity-jpa", "repository-jpa", "permissions", "access", "integrations"],
    "settings": ["settings"],
    "accounts": ["accounts"],
    "remote": ["remote"],
    "https": ["https"],
    "oidc": ["oidc"],
}


def certificate(data, client):
    tls = data / "tls"
    tls.mkdir(mode=0o700)
    password = tls / "password.txt"
    password.write_text(secrets.token_urlsafe(27), encoding="ascii")
    store = tls / "server.p12"
    cert = tls / "test.pem"
    common = ["-alias", "qa", "-keystore", store, "-storetype", "PKCS12", "-storepass:file", password]
    sp.run(["keytool", "-genkeypair", *common, "-keyalg", "RSA", "-keysize", "2048", "-validity", "2",
            "-dname", "CN=Jarbor QA", "-ext", "SAN=ip:127.0.0.1"], check=True, env=environment())
    sp.run(["keytool", "-exportcert", *common, "-rfc", "-file", cert], check=True, env=environment())
    client["NODE_EXTRA_CA_CERTS"] = str(cert)


def run(group, root):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    scheme = "https" if group == "https" else "http"
    url = f"{scheme}://127.0.0.1:{port}"
    data = root / "data"
    data.mkdir(mode=0o700)
    if port == 55438:
        raise RuntimeError("HTTP port overlaps embedded database")
    base = dict(environment(), DEPOT_DATA=str(data))
    app = dict(base, DEPOT_BIND="127.0.0.1", DEPOT_PORT=str(port), DEPOT_SERVICE="windows-service",
               DEPOT_PG_HOME=str(Path(os.environ["DEPOT_PG_HOME"]).resolve()))
    client = dict(base, DEPOT_QA_FIXTURE="1", DEPOT_URL=url,
                  DEPOT_USERNAME="settings-admin", DEPOT_PASSWORD=secrets.token_urlsafe(27))
    if group in ("oidc", "core", "remote"):
        app["DEPOT_PRIVATE_HOSTS"] = "localhost:18444"
    if group == "core":
        app["DEPOT_WEBHOOK_HOSTS"] = "localhost:18444"
    if group == "remote":
        app["DEPOT_HOSTS"] = "localhost:18444"
    if group == "https":
        app["DEPOT_TLS"] = "true"
        certificate(data, client)
    if group in ("operations-ui", "oidc") and os.getenv("NODE_PATH"):
        client["NODE_PATH"] = os.environ["NODE_PATH"]
    if group == "operations-ui" and os.getenv("DEPOT_BROWSER"):
        client["DEPOT_BROWSER"] = os.environ["DEPOT_BROWSER"]
    if group == "oidc":
        client["DEPOT_OIDC_SECRET"] = secrets.token_urlsafe(27)
        app.update(DEPOT_OIDC_ISSUER="https://localhost:18444/oidc", DEPOT_OIDC_ORIGIN=url,
                   DEPOT_OIDC_CLIENT_ID="jarbor-qa", DEPOT_OIDC_CERTIFICATE="oidc.pem",
                   DEPOT_OIDC_SECRET=client["DEPOT_OIDC_SECRET"], DEPOT_OIDC_GROUPS='{"engineering":"qa-oidc"}')
    log = root / "server.log"
    phases = ("prepare", "restart", "verify") if group == "settings" else (None,)
    for phase in phases:
        start(root, log, app, client, group, url, port, phase)


def start(root, log, app, client, group, url, port, phase):
    data = root / "data"
    with log.open("wb") as out:
        proc = sp.Popen(["java", "-jar", CURRENT.resolve()], stdin=sp.PIPE, stdout=out,
                        stderr=sp.STDOUT, env=app, cwd=root)
        try:
            deadline = time.monotonic() + 420
            while b"DEPOT_SERVICE_READY" not in log.read_bytes():
                if proc.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError(f"Check startup log {log}")
                time.sleep(.25)
            if group != "https" and phase in (None, "prepare"):  # https.mjs performs its own setup over verified TLS
                h = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
                try:
                    h.request("POST", "/api/v1/auth/setup",
                              json.dumps(dict(username=client["DEPOT_USERNAME"], password=client["DEPOT_PASSWORD"])),
                              {"Origin": url, "X-Depot-UI": "1", "Content-Type": "application/json"})
                    if h.getresponse().status != 204:
                        raise RuntimeError("Account setup failed")
                finally:
                    h.close()
            for name in SUITES[group]:
                sp.run(["node", f"qa/{name}.mjs", *([phase] if phase else [])], check=True, env=client, timeout=600)
        finally:
            if proc.poll() is None:
                proc.communicate(input=b"stop\n", timeout=420)
        if proc.returncode or (data / "postgres/postmaster.pid").exists():
            raise RuntimeError("Unclean shutdown")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("groups", nargs="+", choices=list(SUITES))
    for group in parser.parse_args().groups:
        print("Checking", group, flush=True)
        with socket.socket() as pg:
            pg.settimeout(1)
            if pg.connect_ex(("127.0.0.1", 55438)) == 0:
                raise RuntimeError("Port 55438 in use")
        folder = Path(tempfile.mkdtemp(prefix="jarbor-security-"))
        try:
            run(group, folder)
        except BaseException:
            print("Check disposable instance before removal:", folder)
            raise
        else:
            shutil.rmtree(folder)
