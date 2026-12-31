# Depot 1.0.0 · Abnahme des Serverbetriebs

Geprüft unter Windows x64 am 26. Dezember 2026 mit getrennten Testordnern und den Laufzeiten aus den Startpaketen. Der Test hat keine Systemdienste registriert und keine produktiven Daten verwendet.

[Anleitung](../README.md#installation-und-serverbetrieb) · [Serverbetrieb und Abnahme am Zielsystem](Serverbetrieb-API.md) · [Prüfsummen](../release/SHA256SUMS-1.0.0.txt)

## Installation, Update und Betrieb

| Prüfung | Beobachtung |
| --- | --- |
| Paketinstallation | `Setup.cmd verify`, Installation in einen neuen Ordner mit Leerzeichen und Umlaut und anschließende erneute Prüfung bestanden. Der Installer lehnt bestehende Ziele, veränderte Dateien, unerwartete Inhalte und verschachtelte Pfade ab. |
| Konfiguration | Offline-Prüfung mit gültigem PKCS12-Speicher bestanden. Ein falsches Kennwort führte zum Abbruch ohne Ausgabe des Kennworts. Tests für ungültige Ports, fremde Bindung ohne HTTPS, ungültige Konfigurationsschlüssel und unvollständiges TLS bestanden. |
| Update 0.9.0 → 1.0.0 | Eine gestoppte Kopie mit PostgreSQL 17 diente als Ausgangspunkt. Mit gesperrtem Datenordner sowie bei fehlender ZIP-Datei der neuesten Sicherung brach Setup ab. Der Hash des alten JARs blieb gleich. Nach dem Update entsprachen alle 1.811 aufbewahrten Programmdateien dem 0.9.0-Paket. |
| Daten nach dem Update | Start mit dem aktualisierten `Depot.cmd`. Die API meldete 1.0.0, die erwarteten Pfade und Bereitschaft. Lesetest eines freigegebenen Builds über die Depot- und Artifactory-API sowie SHA-256-Abgleich eines vorhandenen JARs beim Abruf über `maven-public` bestanden. PostgreSQL meldete den vollständigen Stopp. |
| HTTPS | Windows-Diensthost im Konsolentest mit eingebettetem PostgreSQL, lokalem Testzertifikat und separatem Vertrauen im Testclient. [HTTPS-Test](../qa/https.mjs) mit Ersteinrichtung, Secure, HttpOnly und SameSite=Strict, Zugriff auf den Serverstand, verweigertem Fremdursprung und Abmeldung bestanden. |
| Oberfläche | [Browserprüfung](../qa/operations-browser.mjs) mit 1440 × 900, 390 × 844 und 320 × 680. Prüfung der Werte, Bedienung und Fehlerbehandlung einschließlich simuliertem 403 und 503. Designabnahme der sechs Anleitungen bei 320, 768, 1100 und 1440 Pixeln. Die Pfade in den [Windows-](Serverbetrieb.png), [HTTPS-](HTTPS.png) und [Update-Beispielen](Update.png) sind anonymisiert. |

## Regression

- Web-Build und Maven `clean verify` erfolgreich. 49 Java-Tests ohne Fehler oder ausgelassene Tests, darunter sechs [neue Tests für Installation und Serverbetrieb](../jarbor-server/src/test/java/dev/jarbor/operations/OperationsTest.java).
- 2.150 gezählte HTTP-Prüfungen im Windows-Paketlauf. Davon 1.767 in den bisherigen zehn Prüfszenarien, 126 im Monitoring einschließlich 401 und 403 für den Serverstand, 171 bei Builds und 86 bei Sicherungen. Die Zahl der Statusabfragen bei Sicherungen hängt von deren Laufzeit ab.
- Neun Chrome-Skripte bestanden. Telefonansichten wurden emuliert. 50 parallele Cache-Abrufe lieferten identische Inhalte. Remote-Tests deckten Basic, Bearer, Zertifikatsprofil und Proxy ab.
- Zwei [Maven- und Gradle-Läufe](../qa/maven/README.md) mit je zwölf bestandenen Tests einschließlich Sammeltests. Maven 3.9.9 veröffentlichte Releases und Snapshots, meldete Build-Informationen und kompilierte auch nach Abschalten der externen Quelle mit erneut leerem Client-Cache. Gradle 8.14.3 bezog beide Versionstypen mit leeren Client-Caches. Der zweite Lauf nutzte individuelle Zugriffsrechte.
- Ein zusätzlicher vollständiger Lauf über HTTPS mit dem Windows-Diensthost und einem separaten, temporären Java-Vertrauensspeicher bestand alle zwölf Tests einschließlich Maven-Deployment, Offline-Wiederholung und drei Gradle-Durchläufen. Die Zertifikatsprüfung blieb aktiv. Das Systemvertrauen wurde nicht geändert.
- Der abschließende [Pakettest](../qa/package.mjs) unter Windows bestand beide Start- und Stoppzyklen mit demselben Datenordner, der Anmeldung nach Neustart sowie der anschließenden erneuten Paketprüfung.

## Paketprüfung

Die Windows-Datei (damals `release/Depot-1.0.0-windows-x64.zip`) und die Linux-Datei (damals `release/Depot-1.0.0-linux-x64.tar.gz`) entsprechen den angegebenen SHA-256-Werten. Beide Pakete enthalten Java 21.0.13.1, PostgreSQL 17.12, das gebaute JAR mit 103 Anwendungsklassen, 38 Bibliotheken und elf Webdateien. Keine Testdaten oder Zugangsdaten im Paket gefunden.

- Windows enthält 1.815 Dateien, bytegleich mit dem entpackten Ordner. Alle 1.814 Werte im internen Manifest stimmen.
- Linux enthält 1.130 reguläre Dateien, 159 intern auflösbare Verknüpfungen und 97 Verzeichnisse. Alle 1.288 Manifestwerte, die Ausführungsrechte sowie die Shellsyntax wurden geprüft.

## Lokaler HTTPS-Lasttest

[Prüfskript](../qa/load.mjs) · [Messwerte pro Operation](Lasttest-1.0.0.json)

| Messgröße | Ergebnis |
| --- | ---: |
| Messdauer nach Aufwärmen | 120 s |
| Gleichzeitige Clients in der Spitze | 32 |
| Geprüfte Anfragen | 119.546 |
| Fehler | 0 |
| Mittlerer Durchsatz | 996,19 Anfragen/s |
| Nutzdaten | 6.529,17 MiB |
| Median | 14,65 ms |
| 95. Perzentil | 29,65 ms |
| 99. Perzentil | 43,73 ms |
| Längste Anfrage | 123,39 ms |

Client und Server liefen auf demselben Windows-Rechner. Der Treiber begrenzte die Last auf 100 Starts je 100 ms. Die Antwortzeiten umfassen den Transfer und die inhaltlichen Prüfungen im Client, ohne die Wartezeit bis zur Freigabe durch den Treiber. Der Lauf misst keinen maximalen Durchsatz.

Die Mischung umfasste 5.975 Snapshot-Uploads, Downloads von 64 und 512 KiB, POMs, parallele Snapshot-Lesezugriffe, HEAD, HTTP 304, SHA-256 und Artefaktdetails. Die Prüfung verglich die Dateiinhalte und Serverzähler und bestätigte die Bereitschaft nach der Messung. Der Treiber entfernte anschließend seinen technischen Zugang, sein Testkonto, seine Repositories und die zugehörigen Papierkorbeinträge.

## Reproduzierbarkeit und offene Betriebsprüfungen

Den [Pakettest](../qa/package.mjs) mit Node 24, `DEPOT_QA_FIXTURE=1` und freiem lokalem PostgreSQL-Port 55438 auf einer isolierten Maschine starten. `node qa/package.mjs release/Depot` prüft das entpackte Windows-Paket. Unter Linux als normaler Benutzer den Pfad zum entpackten Ordner `depot` angeben. Der Test installiert eine temporäre Kopie und verwendet Windows im Diensthost-Testmodus und Linux im Konsolenbetrieb. Er prüft die Anmeldung nach dem Neustart, den Datenpfad und den Stopp der Datenbank.

Für den Lastlauf eine eigene HTTPS-Testinstanz mit Testkonto vorbereiten. Nur im Testprozess `DEPOT_QA_FIXTURE=1`, `DEPOT_URL`, `DEPOT_USERNAME`, `DEPOT_PASSWORD`, `NODE_EXTRA_CA_CERTS`, `DEPOT_LOAD_SECONDS=120` und `DEPOT_LOAD_WORKERS=32` setzen. Nacheinander `node qa/https.mjs` und `node qa/load.mjs` ohne parallele Nutzer oder Abfragen ausführen.

**Grenzen der Abnahme.** Windows-Dienstregistrierung, automatischer Start nach Rechnerneustart und Zugriff auf Dienstsicherungen beim echten Kontowechsel von LocalService zur Administration stehen aus. Die Linux-Laufzeit und systemd konnten auf diesem Host nicht ausgeführt werden. Ein mehrstündiger Dauertest sowie Messungen mit großen realen Datenbeständen und externen Clients im Zielnetz stehen ebenfalls aus. Die Pakete sind unsigniert. Die Freigabe für einen konkreten Produktionsserver erfordert die [Prüfung am Zielsystem](Serverbetrieb-API.md#abnahme-auf-einem-zielserver).
