# Jarbor CLI 4.0.1

## Mit einem Repository arbeiten

Öffne in der Weboberfläche **Entwicklerportal → Jarbor CLI**. Wähle dein Repository, eine JAR und die Plattform. Du kannst jeden Befehl einzeln kopieren. Der Downloadbefehl bindet die gewählte Datei über ihre SHA-256-Summe an die Auswahl. Das Portal führt die Befehle nicht aus.

Öffne PowerShell oder ein Linux-Terminal im entpackten Jarbor-Ordner. Die Startskripte verwenden die mitgelieferte Java-Laufzeit. Du brauchst weder eine eigene Serverinstallation noch einen laufenden Dienst auf dem Client. Die CLI startet keine Datenbank. Lokale Dateinamen beziehen sich auf das aktuelle Arbeitsverzeichnis.

### PowerShell

```powershell
$env:DEPOT_URL = 'https://jarbor.example.org'
$env:DEPOT_USERNAME = 'anna'
$env:DEPOT_PASSWORD = (Get-Credential -UserName $env:DEPOT_USERNAME -Message 'Jarbor').GetNetworkCredential().Password
try {
    .\Jarbor-CLI.cmd ping
    .\Jarbor-CLI.cmd repos
    .\Jarbor-CLI.cmd search --group com.example --artifact demo --repos libs-release-local
} finally {
    Remove-Item Env:DEPOT_PASSWORD -ErrorAction SilentlyContinue
}
```

### Linux mit Bash

```bash
export DEPOT_URL=https://jarbor.example.org
export DEPOT_USERNAME=anna
read -rs -p 'Jarbor-Passwort: ' DEPOT_PASSWORD
echo
export DEPOT_PASSWORD
./jarbor-cli ping
./jarbor-cli info libs-release-local/com/example/demo/1.0/demo-1.0.jar
./jarbor-cli download libs-release-local/com/example/demo/1.0/demo-1.0.jar "$HOME/demo-1.0.jar"
unset DEPOT_PASSWORD
```

Passe Server, Konto und Pfade an. Die Adresse enthält weder Zugangsdaten noch `/artifactory`. HTTP ist auf `localhost`, `127.0.0.1` und `[::1]` beschränkt. Die CLI folgt keinen Weiterleitungen. Für interne Zertifikate muss die verwendete JVM der ausstellenden Stelle vertrauen.

## Befehle

| Aufruf nach dem Startskript | Wirkung |
| --- | --- |
| `--help` oder `--version` | Lokale Auskunft ohne Anmeldung |
| `ping` | Anmeldung und Erreichbarkeit prüfen |
| `repos` | Sichtbare Repository-Schlüssel und Typen auflisten |
| `search --artifact demo` | Mindestens einen exakten Filter aus `--group`, `--artifact`, `--version`, `--classifier` angeben. Optional `--repos repo1,repo2`. |
| `info REPO/PFAD` | Gespeicherte Dateidetails oder unmittelbare Kinder eines Ordners abrufen |
| `download REPO/PFAD ZIEL [--sha256 HASH]` | In ein bestehendes Verzeichnis laden. Die CLI prüft den SHA-256-Header und optional einen unabhängig angegebenen Hash. Bereits vorhandene Ziele bleiben erhalten. |
| `upload DATEI REPO/PFAD` | Eine Datei mit SHA-256 per PUT veröffentlichen und die bestätigte Prüfsumme vergleichen |

Die CLI ist auch über `java -jar depot.jar cli --help` mit Java 21 aufrufbar. Die Optionen gehören hinter den Befehl. `--url` und `--user` ersetzen die entsprechenden Umgebungswerte. Für CI oder Firmenkonten verwende `--token` mit einem über die Umgebung gesetzten `DEPOT_TOKEN`. Ohne Benutzernamen wird ein vorhandenes Token automatisch verwendet. Wenn beide Zugänge konfiguriert sind, wähle einen explizit. Passwörter und Tokens gehören weder in die Argumentliste noch in Skripte oder Protokolle.

**Upload verändert das Repository.** Wähle ein freigegebenes lokales Schreibziel und prüfe den vollständigen Zielpfad. Snapshots können bestehende Inhalte ersetzen. Bei einer unterbrochenen Übertragung prüfe das Ergebnis mit `info`, bevor du den Upload wiederholst. Eine einzelne JAR ersetzt kein vollständiges Maven- oder Gradle-Deployment mit POM und Metadaten.

Der Abruf einer Datei über eine virtuelle Gruppe kann sich mit der Reihenfolge der Quellen ändern. Verwende den kopierten Befehl mit `--sha256`, um abweichenden Inhalt zu erkennen. Die Serverprüfsumme alleine bestätigt keine Herkunft. Die CLI lädt Artefakte mit SHA-256-Header, keine separaten Prüfsummendateien. Unter Linux erfordert das Zielverzeichnis Hardlinks für die exklusive Ablage.

## Automatisierung

Mit `--json` liefern die sechs Netzwerkbefehle JSON auf der Standardausgabe. Fehlerhinweise gehen auf die Fehlerausgabe. Für `ping` lautet die Antwort `{"status":"OK"}`. Der Download meldet `file` und `sha256`. Die übrigen Befehle liefern die JSON-Antwort der API. Eine leere Treffermenge ist erfolgreich.

| Exitcode | Bedeutung |
| --- | --- |
| 0 | Erfolg |
| 1 | Sonstiger Fehler, etwa HTTP 409, belegte Zieldatei, Verbindungsfehler oder unerwartete Antwort |
| 2 | Ungültiger Aufruf oder fehlende Zugangsdaten |
| 3 | HTTP 401 oder 403 |
| 4 | HTTP 404 |
| 5 | Fehlende oder abweichende Prüfsumme beim lokalen Vergleich |

## Maven-Suche und Kompatibilität

Die CLI verwendet die Jarbor-Routen unter `/artifactory`. Die [GAVC-Suche von JFrog](https://docs.jfrog.com/artifactory/reference/searchgavc) ist die Referenz für `GET /artifactory/api/search/gavc`. Mit `g`, `a`, `v`, `c` und optional `repos` durchsucht Jarbor bis zu 1.000 Treffer im lesbaren lokalen Index. Die Grenze betrifft die Rückgabe, nicht die Anzahl durchsuchter Dateien. Groß- und Kleinschreibung zählen. Virtuelle Schlüssel und entfernte Server werden in dieser Suche nicht aufgelöst.

- Ohne Zusatzoption enthält `results` Einträge mit `uri` zur Dateiauskunft.
- `specific=true` liefert `downloadUrl`, `ext`, `version` und `classifier`. Ohne Classifier ist dessen Wert leer.
- Der Header `X-Result-Detail: info` liefert die Dateiauskunft mit Größe und Prüfsummen. Eine Kombination mit `specific=true` und andere Detailmodi werden abgewiesen.

Für den lokalen Test im Quellprojekt zuerst das JAR bauen. Auf einer separaten Loopback-Testinstanz mit integriertem PostgreSQL, `DEPOT_QA_FIXTURE=1`, absolutem `DEPOT_DATA`, `DEPOT_URL`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` eines Testadministrators `node qa/cli39.mjs` sowie `node qa/ci-contract.mjs` ausführen. Die Tests legen eigene Repositories an. Optional wählt `DEPOT_CLI_HOME` das entpackte Paket. Für `node qa/portal39.mjs` werden Chrome, Playwright Core und axe-core benötigt. Bei Bedarf `qa-cli-freigabe` in der isolierten Testumgebung als geschütztes Ziel vorsehen.

[OpenAPI](OpenAPI-3.9.json) · [Entwicklerportal](Entwicklerportal.md) · [Prüfbericht im Quellprojekt](QS-3.9.0.md)
