# Jarbor · QS des Maven-Umbaus für 4.0

[Modulstruktur](Modulstruktur-4.0.md) · [Roadmap](Roadmap.md) · [Build-Anleitung](../README.md#aus-dem-quellcode-bauen)

**Vergleichsstand vom 29. Dezember 2026** · Windows x64, Java 21, Maven 3.9.9, Node.js 24 und PostgreSQL 17.12. Die Versionsangabe bleibt für diesen Strukturvergleich bei 3.9.0. Das neue JAR unterscheidet sich vom veröffentlichten 3.9.0-Stand. Es ist kein Release.

| Prüfobjekt | SHA-256 |
| --- | --- |
| Ursprüngliches 3.9.0-JAR | `e20fb1bdc334be7fadd79b6f9fdd8358f6c9da340ad500c56a0e0f7b01f4c69e` |
| Lokales JAR nach dem Umbau | `2f3327c1cd4ed8c6c5a997d916725cc657c92ee5222ac35c9722271d203b8ea6` |

## Build und Modulgrenzen

- `mvn -o -ntp clean verify` mit vorbereitetem lokalem Maven-Cache und installierten npm-Abhängigkeiten hat alle fünf Module gebaut. 177 Java-Tests bestanden. Alle 174 bisherigen Testmethoden sind im Ergebnis enthalten. Drei neue Tests betreffen die gemeinsamen Artefaktpfade, Maven-Koordinaten und Prüfsummen.
- `mvn -o -ntp -pl jarbor-cli -am test` hat ausschließlich Parent, Artefaktmodell und CLI benötigt.
- [Die Paketprüfung](../qa/modules.py) hat das JAR, die drei eingebetteten Projektbibliotheken, die Startklasse, den CLI-Start außerhalb des Arbeitsverzeichnisses und alle 39 Webdateien gegen `web/dist` geprüft. Die Dateien waren bytegleich.
- Zum Zeitpunkt des Paketumbaus gab es 41 gerichtete Abhängigkeiten zwischen den zehn Fachpaketen und zwölf gegenseitige Paketpaare. Die [spätere Architekturabnahme](QS-Architektur-4.0.md) dokumentiert ihre Auflösung und die erweiterten Prüfungen.

## Laufzeit und Kompatibilität

Die lokale Windows-Prüfung verwendete den Ablauf des [CI-Workflows](../.github/workflows/qa.yml) mit isolierten Datenbanken, automatisch erzeugten Konten und Loopback-Adressen. Hinzu kam der Vergleich mit [Maven dependency:tree](../qa/resolution.mjs).

| Bereich | Geprüftes Verhalten |
| --- | --- |
| Remote-Abruf und Suche | 50 parallele Erstabrufe mit genau einem HTTPS-Aufruf der Quelle, Abbruch ohne Teildatei, vollständige Seiten mit 2.500 Modulen. |
| Maven-Worker | 21 lokale Maven-Referenzfälle und 236 HTTP-Prüfungen zur Auflösung. |
| CI und CLI | 19 Aufrufe des CI-Profils, 27 CLI-Prozesse und 29 zusätzliche HTTP-Prüfungen. |
| Webhooks und Freigabe | 245 HTTP-Prüfungen mit 14 signierten HTTPS-Übertragungen sowie 211 HTTP-Prüfungen zur Release-Freigabe. |
| Aufbewahrung | Beide separat gepflegten Java-Helfer kompiliert und ausgeführt. 95 Prüfungen für verwaiste Dateien sowie Grenzen von 100.000 Abrufen und 30 Tagen geprüft. |
| Neustart und Zeitpläne | Sieben vollständige Starts und Stopps im Windows-Dienstmodus einschließlich PostgreSQL. Die Wartung bestand 89 HTTP-Prüfungen zur Vorbereitung und 136 nach dem Neustart einschließlich einer zeitgesteuerten Bereinigung. |
| Installation und Update | Das ursprüngliche JAR und das neue JAR haben als Prüfer jeweils ein isoliertes, lokal signiertes Windows-Testpaket installiert und aktualisiert. Der vorherige Programmordner blieb erhalten. Nach dem Neustart war ein Testartefakt mit 32 KiB über seine SHA-256-Prüfsumme identisch. |

Im ersten Windows-Durchlauf brach die JVM beim Start von `pg_ctl` während des Herunterfahrens ab. Die PostgreSQL-Hilfsprozesse bekommen nun eine eigene geschlossene Standardeingabe. Damit übernehmen sie die bereits geschlossene Steuerleitung des Dienstes nicht mehr.

**Grenzen** · Der Test startete den Windows-Dienstmodus als Prozess ohne systemweite Registrierung. Eine Linux-Installation, ein Rechnerneustart und ein externer Artifactory-Server waren nicht Teil des Laufs. Die Signaturprüfung verwendete temporäre Testschlüssel. Der echte Versionswechsel auf ein künftiges 4.0-Release mit Datenbankmigration bleibt separat abzunehmen.
