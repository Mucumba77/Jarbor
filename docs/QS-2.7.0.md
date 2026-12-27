# Jarbor 2.7.0 · Große Bestände

[Roadmap](Roadmap.md) · [Leistung im Monitoring](Monitoring-API.md) · [Prüfsummen](../release/SHA256SUMS.txt)

## Suche mit 20.000 Maven-Pfaden

Gemessen wurde die Zeit vom HTTP-Aufruf bis zur gelesenen JSON-Antwort auf dem lokalen Windows-Rechner. Für beide Versionen wurde dasselbe Test-Repository verwendet. Die 20.000 synthetischen JAR-Pfade haben je zur Hälfte die Gruppe `com.firma.west` und `com.firma.ost`, die Version 1.7 und eindeutige Artifact-IDs. Ein eingeschränktes Konto durfte ausschließlich `com/firma/west` lesen. Es gab weitere QS-Repositories außerhalb der Suche. Alle Test-JARs im Messkatalog teilen denselben kleinen Dateiinhalt. Das misst Katalog- und Rechteabfragen und sagt wenig über den Durchsatz für große Binärdateien aus.

Je Abfrage wurden vier Aufwärmaufrufe und anschließend 20 Messungen mit einer Seitengröße von zehn ausgeführt. Die Werte zeigen **Median / p95 in Millisekunden**. Der Test prüft Anzahl, Sichtbarkeit und bei einem einzelnen Treffer den exakten Pfad. Die Messung unter 2.7 erfolgte mit dem gebauten Server-JAR und der mitgelieferten Java- und PostgreSQL-Laufzeit. Der Aufbau der Indizes nach dem Start zählt nicht zur Suchzeit.

| Anfrage | Treffer | 2.6.0 | 2.7.0 |
| --- | ---: | ---: | ---: |
| Exaktes GAV | 1 | 61,00 / 72,14 | 13,37 / 16,14 |
| Artifact-ID enthält `or_001235` | 1 | 70,98 / 79,70 | 12,83 / 19,51 |
| Fragment `001235` mit Pfadrecht | 1 | 78,82 / 96,86 | 13,00 / 17,85 |
| Fragment `001234` außerhalb des Pfadrechts | 0 | 77,87 / 90,83 | 13,89 / 16,36 |
| Gruppe, Artifact-ID und Endung mit Pfadrecht | 10.000 | 44,77 / 54,74 | 38,46 / 41,76 |
| Artifact-ID und Endung als Administrator | 20.000 | 44,77 / 52,83 | 28,19 / 35,53 |

Die Daten sind ein lokaler Vergleich. Wiederholungen, Hardware, konkurrierende Arbeit, PostgreSQL-Statistiken und Trefferverteilung beeinflussen das Ergebnis. Insbesondere die Verbesserung bei 10.000 Treffern muss an einem repräsentativen Firmenbestand erneut geprüft werden. Keine Zusage für Produktionslatenzen oder Millionenbestände.

## Funktionsprüfung

- Der Web-Build und `mvn clean verify` mit Java 21 waren erfolgreich. Alle 131 Java-Tests bestanden.
- Die Maven-Suche bestand 167 HTTP-Prüfungen einschließlich Koordinaten, Rechteentzug, Snapshots, virtueller Auflösung und Offline-Fall. Bei einer Kopie von 150 POMs waren zunächst alle 150 Auswertungen offen, nach rund 1,9 Sekunden vollständig. 212 HTTP-Prüfungen einschließlich der Trefferseiten und Pfadrechte bestanden.
- Unter 2.6 schlugen in einem reproduzierten Rennen beim erstmaligen Veröffentlichen identischer Bytes unter acht Pfaden sieben Anfragen unter Windows mit HTTP 500 fehl. Unter 2.7 waren fünf Gruppen mit je acht parallelen Erstablagen erfolgreich. Fünf abweichende Überschreibversuche endeten mit HTTP 409. Alle 40 Downloads stimmten mit der erwarteten SHA-256 überein.
- 50 gleichzeitige Abrufe einer neuen Release-Datei führten zu genau einem Abruf von der lokalen HTTPS-Testquelle. Alle Antworten stimmten. In einem getrennten Fall brach die Quelle nach 64 KiB ab. Es blieb weder ein nutzbares Teilobjekt noch eine temporäre Upload-Datei übrig. Der nächste Abruf funktionierte. Die Remote-Suite bestand 94 HTTP-Prüfungen und im abschließenden Lauf mit zusätzlicher Offline-Prüfung alle 95. Dabei wurden 51 Cachetreffer, acht Quellabrufe, ein Offline-Abruf und eine veraltete Antwort getrennt gezählt.
- Die POM-Pause blieb bei einem echten Prozessneustart mit drei offenen Dateien erhalten. Nach dem Fortsetzen wurden vollständige, teilweise und fehlgeschlagene Auswertung korrekt unterschieden. Prüfung von Berechtigungen, ungültigen Eingaben und wiederholtem Umschalten. Cache- und Langsamkeitswerte gegen die protokollierten Abrufe abgeglichen. Der neue OpenAPI-Ausschnitt wurde mit einer echten Antwort und gültigen und ungültigen Anweisungen geprüft.
- Der Test der Leistungsansicht in Chrome bei 1440, 390 und 320 Pixel Breite umfasste Tastatur, axe-core, simulierte HTTP-503-Fehler, Fortsetzung und Verlinkung zur Abrufdiagnose. Design und UX haben die Aufnahmen geprüft. Die bestehende Monitoring-QS bestand 126 HTTP-Prüfungen und drei Browsergrößen. Eine vollständige manuelle Screenreader-Prüfung steht aus.

### Weitere Regressionstests am Windows-Paket

- Bei 2.500 unterschiedlichen JAR-Dateien wurden wörtliche Unterstriche und Prozentzeichen, Groß- und Kleinschreibung, volle und unvollständige letzte Seiten, leere Folgeseiten sowie die Vorschau über zwölf virtuelle Gruppen geprüft.
- Ein temporäres Build-Konto mit Pfadrechten veröffentlichte Release und Snapshot per Maven. Der Test löste Parent-POM, BOM und Plugin mit leerem Maven-Cache auf. Gradle konsumierte die Ergebnisse in drei Durchläufen mit jeweils leerem Client-Cache. Alle zwölf Pilotprüfungen und 115 zusätzliche HTTP-Prüfungen einschließlich des Rechteentzugs waren erfolgreich.
- Die allgemeine UX-Prüfung erfasste 32 Seitenaufrufe und 56 Dialoge. 107 axe-Durchläufe ergaben keine bestätigten Verstöße. Bei 29 Prüfungen blieb der Farbkontrast maschinell unentschieden. Die ergänzende Designprüfung umfasste 87 Ansichten. Im Leistungsbereich liegen Text und Fokus zum Hintergrund rechnerisch zwischen 7,40:1 und 15,12:1. Die Cachefarben untereinander (1,08:1) und der äußere Rand der Sekundärschaltfläche zum Panel (1,92:1) sind kontrastarm. Textwerte, Beschriftungen und Symbole geben die Information zusätzlich. Eine vollständige Barrierefreiheitsabnahme steht aus.

### Lastlauf über zwei Minuten

`DEPOT_LOAD_SECONDS=120` und `node qa/load.mjs` auf der separaten Windows-Testinstallation mit 16 parallelen Arbeitern über lokales HTTP. Der Lauf war auf 1.000 Operationen pro Sekunde begrenzt. Er erreichte in 120,01 s insgesamt 120.000 Operationen ohne Fehler. Enthalten waren 6.000 Snapshot-Uploads, Downloads bis 512 KiB, HEAD, HTTP 304, Prüfsummen und Detailabfragen. Der Median betrug 5,37 ms, p95 10,00 ms und p99 12,91 ms. Die übertragenen Nutzdaten umfassten 6.552,8 MiB. Nach der Lastphase stimmten Bestand und Prüfsummen, der Dienst blieb bereit und der Leistungsbericht war mit 100.000 protokollierten Abrufen lesbar.

Der Lauf misst das vorgegebene Lastprofil. Die maximale Kapazität, ein mehrtägiger Dauerbetrieb, WAN-Latenzen und große Binärdateien wurden damit nicht ermittelt.

## Pakete und Betrieb

Die QS prüfte die beiden Archive, internen Dateilisten und die Übereinstimmung der Server-JARs mit dem Build. Der Signaturtest mit einem nur für den Test erzeugten Schlüssel bestand einschließlich negativer Fälle. Die lokalen Pakete sind **nicht für eine externe Auslieferung signiert**.

Unter Windows liefen Neuinstallation und Neustart über den Diensthost im Testmodus und den normalen Starter. Update einer eingerichteten 2.6.0 auf 2.7.0 einschließlich Sicherung, Pfadrechten, POM- und Build-Daten, historischem Abruf und erneuten Starts bestanden. Eine separate Rücksicherung konnte wieder mit 2.6.0 gestartet werden. Der Dienst `Depot` ist auf diesem Rechner nicht registriert. Start als LocalService und automatischer Start nach Rechnerneustart bleiben offen.

### Linux mit systemd

Das Linux-Archiv wurde in einer isolierten Debian-12-VM ohne Netzkarte unter QEMU installiert. Verwendet wurden 3 GiB RAM und drei emulierte Prozessoren in einem einzigen TCG-Ausführungsthread. Das heruntergeladene Debian-Abbild wurde mit der SHA-512-Liste des Anbieters abgeglichen. Der Assistent installierte das Paket unter `/opt/depot`. Die Dienstinstallation prüfte die Programmdateien und aktivierte den Start als Benutzer `depot`.

Der erste Start und der automatische Start nach einem Neustart des Gasts lieferten jeweils `{"status":"up"}` und `NRestarts=0`. Die Boot-ID wechselte. Die JVM meldete rund 115 und 105 Sekunden Prozesslaufzeit bis zum jeweiligen Anwendungsstart. Das sind keine Startzeiten auf nativer Hardware. Vor dem Neustart wurde ein Testkonto eingerichtet, die Auswertung pausiert und eine Datei veröffentlicht. Danach funktionierten die Anmeldung, der bytegenaue Vergleich, die Fragmentabfrage `artifactId=heck` für `org/qa/check/1/check-1.jar` sowie das Fortsetzen des weiterhin pausierten Index.

Die in [2.6 beobachteten JVM-Abstürze](QS-2.6.0.md) traten bei diesen beiden Starts nicht auf. Die Ursache bleibt offen. Der Lauf prüft weder parallele TCG-Ausführung noch einen nativen Linux-Server. Das Update, eine Rücksicherung und der externe Maven-Build wurden mit dieser Linux-VM nicht wiederholt.

## Wiederholung

Nur auf einer isolierten, entbehrlichen Installation mit freien PostgreSQL-Ports 55438 und 55439 arbeiten. Die Tests schreiben Dateien, legen Repositories an und ändern zeitweise den Pausenzustand. Node 24, JDK 21 mit keytool und für die Browsertests Chrome, playwright-core und axe-core bereitstellen. Für den lokalen HTTPS-Test `localhost:18444` beim Start der Testinstanz in `DEPOT_HOSTS` und `DEPOT_PRIVATE_HOSTS` aufnehmen. Der lokale Testproxy ist optional. Für den Test mit Maven Central in `qa/maven-search.mjs` werden zusätzlich `repo.maven.apache.org` in `DEPOT_HOSTS` und Internetzugang benötigt.

1. `DEPOT_QA_FIXTURE=1`, `DEPOT_URL=http://127.0.0.1:<Port>`, den absoluten Testdatenpfad `DEPOT_DATA` und die Zugangsdaten des lokalen Testadmins in `DEPOT_USERNAME` und `DEPOT_PASSWORD` setzen.
2. Für den Versionsvergleich `node qa/scale.mjs` zunächst auf 2.6 ausführen. Nach dem Wechsel auf 2.7 mit identischem Datenordner den ausgegebenen Wert für `DEPOT_SCALE_REPO` setzen und das Skript erneut starten. Standard sind 20.000 Pfade. `DEPOT_SCALE_COUNT` erlaubt gerade Werte von 2.000 bis 250.000. Den Wert in beiden Läufen beibehalten.
3. Nacheinander `node qa/concurrent-publish.mjs` und `node qa/remote.mjs` starten. Innerhalb derselben 60 Minuten nach der erfolgreichen Offline- und Langsamkeitsprüfung `DEPOT_QA_SLOW=1` setzen und `node qa/performance.mjs` sowie `node qa/performance-browser.mjs` ausführen.
4. `node qa/performance.mjs pause` ausführen. Den Testserver stoppen, mit identischem Datenordner und Port neu starten und `node qa/performance.mjs restart` ausführen. Für die Vorschau über zwölf virtuelle Gruppen `DEPOT_QA_PREVIEW_CATALOG=1` setzen. Weitere Prüfungen mit `node qa/maven-catalog.mjs`, `node qa/maven-search.mjs` und `node qa/usage-backlog.mjs`.
5. Nach dem Stoppen der Testinstanz `node qa/package.mjs <2.7-Ordner> <2.6-Ordner>` für den Wechsel und ohne zweiten Ordner für die Neuinstallation ausführen.

Der [manuell auslösbare Workflow](../.github/workflows/qa.yml) deckt den Quellstand unter Ubuntu und Windows mit PostgreSQL des jeweiligen Runners ab. Er ersetzt keine Paket- oder Dienstabnahme. Der eingebettete Node-Integrationstest lief unter Windows lokal mit der PostgreSQL-Laufzeit aus dem Paket erfolgreich einschließlich Neustart, Offline-Abruf und Katalogsuche. Die Ausführung auf den GitHub-Runnern steht noch aus.
