# Jarbor · Signierte Updates und Betriebsabnahme

**Jarbor 4.0.1** · Die GitHub-Archive enthalten keine externe Freigabesignatur. Für diese Pakete gilt der [Installationsassistent für unsignierte Pakete](../README.md#installationsassistent-für-unsignierte-pakete). Die folgenden Signaturbeispiele setzen separat signierte Archive voraus. 3.9.0 und 4.0.1 verwenden verschiedene Startklassen. Vor der Anwendung immer die freigegebene Zielversion und den unabhängig bestätigten Paketstand prüfen.

Unter **Serverbetrieb → Betriebsabnahme** das Zielsystem wählen und die Vorlage herunterladen. Vor dem Test die vereinbarten Grenzwerte für Ausfallzeit, Datenverlust, Durchsatz, Antwortzeiten und Fehlerrate eintragen. Das Formular enthält weder Serverpfade noch Zugangsdaten. Die Angaben zum Betriebszustand gelten nur für die gerade geöffnete Instanz.

## Einem Paket vertrauen

1. Das vollständige, separat geprüfte Jarbor-Setup des Zielstands einschließlich seiner PostgreSQL-Programme in einem geschützten Ordner bereithalten. Ein altes Setup kann die signierte Prüfsummenliste weiterhin prüfen. Für die Installation ist der neue Prüfer erforderlich. Beim ersten Einsatz beispielsweise intern aus dem geprüften Quellstand bauen oder aus der freigegebenen Softwareverteilung beziehen. Niemals den Prüfer aus dem noch ungeprüften Download starten.
2. Den öffentlichen Ed25519-Schlüssel im PEM-Format mit `BEGIN PUBLIC KEY` über einen unabhängigen Kanal beziehen, seine Herkunft überprüfen und außerhalb des Paketordners geschützt ablegen. Ein zum Download mitgelieferter Schlüssel allein belegt keine Herkunft. Der private Schlüssel verbleibt auf dem Freigabesystem.
3. Im Paketordner das zur Plattform passende Archiv sowie `SHA256SUMS.txt` und `SHA256SUMS.txt.sig` ablegen. Die unveränderte Liste enthält beide Plattformen, eine Zeile je Archiv. Die Signatur umfasst die exakten Bytes der Liste. Die erwartete Version aus der Freigabe übernehmen.
4. Im Verzeichnis des vertrauenswürdigen Setups zunächst `verify-release` ausführen. Die Prüfung kontrolliert die Signatur und die Prüfsumme des eigenen Archivs. Sie ändert weder Installation noch Daten. Bei einem Fehler abbrechen und die Freigabe klären. Niemals automatisch auf das Verfahren für unsignierte Testpakete ausweichen.

### Windows x64

```powershell
Set-Location -LiteralPath 'C:\Jarbor\Pruefer'
.\Setup.cmd verify-release 'C:\Jarbor\Pakete' 4.0.1 'C:\Jarbor\Schluessel\release.pem'
```

### Linux x64

```sh
cd /srv/jarbor/verifier
./setup verify-release /srv/jarbor/packages 4.0.1 /etc/jarbor/release.pem
```

Für den eigentlichen Wechsel sind unter Windows das Systemprogramm `System32\tar.exe` mit ZIP-Unterstützung und unter Linux `/usr/bin/tar` mit gzip erforderlich. Platz für die private Archivkopie, die entpackten Dateien, den neuen Programmordner und die Sicherung einplanen. Der Dienstbenutzer benötigt keine Schreibrechte im Programmordner.

## Neuinstallation

Nur für einen neuen, noch nicht existierenden Zielordner. Die Befehle installieren Programmdateien. Die Dienstregistrierung und die erste Kontoanlage folgen separat gemäß README.

```powershell
.\Setup.cmd install-signed 'C:\Jarbor\Pakete' 4.0.1 'C:\Jarbor\Schluessel\release.pem' 'C:\Program Files\Depot'
```

```sh
sudo ./setup install-signed /srv/jarbor/packages 4.0.1 /etc/jarbor/release.pem /opt/depot
```

## Bestehende Installation aktualisieren

Dieser Weg setzt das integrierte PostgreSQL 17 und einen vollständig gestarteten 3.9.0- oder 4.0.0-Bestand oder eine Wiederholung des neuen Stands voraus. Ältere Installationen zuerst mit dem bisherigen 3.9.0-Setup aktualisieren, starten, prüfen und sichern. Offene Einstellungsänderungen vor dem Update auflösen. Externe Datenbanken erfordern eine eigene konsistente Sicherung und einen mit der Datenbankadministration abgestimmten Wechsel.

1. Vor dem Wartungsfenster Signatur und Archiv wie oben prüfen. Einen bekannten Maven-Abruf einschließlich SHA-256, die aktuelle Version und die wirksamen Zeitpläne dokumentieren.
2. Schreibzugriffe unterbrechen und laufende Aufträge beenden. Unter **Sicherungen** eine Sicherung erstellen und prüfen. ZIP und JSON-Index müssen im Standardverzeichnis `backups` des Datenordners liegen. Eine geschützte Kopie separat aufbewahren.
3. Dienst und eingebettete Datenbank vollständig stoppen. Den gesamten gestoppten Datenordner samt Konfiguration für den Rückweg sichern. Bei laufendem PostgreSQL zuerst die Zugehörigkeit zur Instanz prüfen. Keine PID-Dateien löschen.
4. Aus dem separaten Prüferordner genau den passenden Befehl für den gestoppten Dienst ausführen. Bei vom Standard abweichenden Pfaden die tatsächlichen Verzeichnisse einsetzen.

```powershell
.\Setup.cmd update-signed 'C:\Jarbor\Pakete' 4.0.1 'C:\Jarbor\Schluessel\release.pem' 'C:\Program Files\Depot' 'C:\ProgramData\Depot\data'
```

```sh
sudo ./setup update-signed /srv/jarbor/packages 4.0.1 /etc/jarbor/release.pem /opt/depot /var/lib/depot
```

Das Setup prüft die Signatur erneut und entpackt nur die geprüfte private Kopie. Es kontrolliert die Version im JAR, die interne Dateiliste, die gestoppte Installation sowie die letzte Sicherung. Der Installer startet den vorhandenen Cluster kurzzeitig mit den PostgreSQL-Programmen des Prüfers auf einem freien Loopback-Port. Er prüft das tatsächliche Datenverzeichnis, die 3.9-Struktur, die Bindung an den Objektspeicher und eine etwaige Flyway-Historie mit lesenden Transaktionen. Start und Stopp verändern PostgreSQL-Betriebsdateien. Flyway schreibt die Baseline oder Migrationen erst beim regulären Start. Bei Ausführung als root unter Linux startet das Setup PostgreSQL über /usr/sbin/runuser als Dienstkonto depot. Das Konto muss den Cluster besitzen und die PostgreSQL-Programme des Prüfers ausführen können. Der signierte Updatepfad weist ältere Versionen ab. Die vorherigen Programmdateien bleiben in einem benachbarten Ordner mit dem Zusatz `.previous-` und einer Kennung erhalten.

5. Unter Linux kann nach erfolgreichem Wechsel und vor dem Start die mitgelieferte systemd-Unit mit `sudo /opt/depot/service refresh` aktualisiert werden. Dadurch behandelt systemd den regulären Java-Exitcode 143 beim Beenden als Erfolg. Das Skript ersetzt ausschließlich bekannte Standarddateien, lädt die Dienstkonfiguration neu und startet den Dienst nicht. Eigene Anpassungen an der Unit separat prüfen. Für den Rückweg die bisherige Unit mit der Konfiguration sichern.
6. Erst nach Erfolg starten. Bereitschaft, Version, Port, Pfade, Rechte und SHA-256 des bekannten Abrufs vergleichen. Erst danach Schreibzugriffe freigeben. Bei Fehlern den Dienst stoppen, den Fehlerstand sichern und die vorherigen Programmdateien zusammen mit dem zugehörigen vollständigen Datenstand wiederherstellen.

## Wiederanlauf und Last prüfen

Die folgenden Werkzeuge liegen im Quellprojekt unter `qa/`. Für die Dienstprüfung die Ausgabe vor und nach einem genehmigten Neustart des Testrechners vergleichen. Beide Skripte lesen den Zustand und lösen selbst keinen Neustart aus. Sie prüfen die Standardinstallation mit lokalem Listener, Dienstkonto, automatischem Start und passendem Prozess. Unter Linux sind Leserechte auf die Prozessinformationen des Dienstes erforderlich.

| Plattform | Vor dem Neustart | Nach dem Neustart |
| --- | --- | --- |
| Windows | `.\qa\windows-service.ps1` | `.\qa\windows-service.ps1 -PreviousBoot "<BootUTC>"` |
| Linux | `python3 qa/linux-service.py` | `python3 qa/linux-service.py --previous-boot "<bootId>"` |

Für andere Ports und HTTPS unter Windows `-Port 8443 -Https`, unter Linux `--port 8443 --https` ergänzen. Das Zertifikat muss für 127.0.0.1 gelten und lokal vertrauenswürdig sein. Externe Proxys und den Zugriff aus dem Zielnetz zusätzlich prüfen.

**Isolierte QS mit Node 24.** Nur auf einer eigens bereitgestellten Testmaschine mit `DEPOT_QA_FIXTURE=1` ausführen. Die Installations- und Ausfalltests benötigen freie lokale PostgreSQL-Ports 55438 und 55439. Unter Linux ein unprivilegiertes Testkonto verwenden.

- `node qa/signed-update.mjs <Prüferordner>` prüft signierte Testarchive und Ablehnungen. Für `node qa/package.mjs <Prüferordner> [<Original 3.9.0> [<Original 3.8.0>]]` zusätzlich `DEPOT_QA_SIGNED=1` setzen. Die Tests erzeugen vergängliche Schlüssel. Setze `DEPOT_QA_RELEASE` auf den absoluten Ordner der Kandidatenarchive mit Prüfsummenliste. Für die zusätzliche Altarchivprüfung verweist `DEPOT_QA_LEGACY_RELEASE` auf den separaten Archivordner der veröffentlichten Version 3.9.0.
- `node qa/restart.mjs <entpacktes Testpaket>` verwendet einen eigenen temporären Datenordner. Es stoppt die selbst gestartete Java-Instanz zuerst regulär und anschließend abrupt. Bleibt PostgreSQL aktiv, prüft das Skript die Startverweigerung und stoppt nur den zuvor identifizierten Testcluster kontrolliert. Die Zeit bis zum bestätigten Abruf umfasst diesen Eingriff. Ein einzelnes erhaltenes Testartefakt genügt nicht zum Nachweis des maximalen Datenverlusts.
- Für `node qa/load.mjs` und `node qa/maven/scoped.mjs` eine eigene laufende Testinstanz mit `DEPOT_URL`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` verwenden. Der Lasttest unterstützt 2 bis 32 parallele Clients und 10 bis 300 Sekunden je Lauf. Der Buildtest benötigt Maven, Gradle und Zugriff auf die freigegebene externe Maven-Quelle. Er hinterlässt die Testartefakte.

Im Zielnetz zusätzlich einen repräsentativen mehrstündigen Lauf und die Rücksicherung auf eine separate Instanz prüfen. Den letzten bestätigten Schreibvorgang mit dem jüngsten wiederherstellbaren Stand vergleichen. Die gemessene Zeit bis zum ersten korrekten Abruf und die Datenlücke mit den vereinbarten Zielen RTO und RPO abgleichen. Offene Nachweise im Protokoll festhalten.
