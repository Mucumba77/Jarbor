# Jarbor 4.0.0 · Vorbereitung der öffentlichen Version

**Prüfstand vor der Veröffentlichung** · Die Tabelle dokumentiert die damaligen Testarchive. Die [Release-Archive von 4.0.0](https://github.com/Mucumba77/Jarbor/releases/tag/v4.0.0) enthalten die aktualisierte Dokumentation und dasselbe Server-JAR. Für Downloads gelten die [finalen Prüfsummen](../release/SHA256SUMS.txt). Die Betriebsabnahme im jeweiligen Zielnetz steht aus.

## Build und Lieferumfang

Für den Neubau wurde eine separate Kopie der versionierten und neuen, nicht ignorierten Quelldateien verwendet. Java 21, Maven 3.9.9 und Node.js 24 bauten den Kandidaten unter Windows. Der lokale PostgreSQL-Modus des Profils `postgres-it` lief mit PostgreSQL 17.12. Alle 272 regulären Tests und 16 Integrationstests liefen ohne Auslassungen durch. Die Prüfungen für Testabdeckung, Modulgrenzen, Flyway, Wiederherstellung und JPA bestanden. Die CycloneDX-Stückliste enthält 117 eingebettete JARs und fünf npm-Laufzeitpakete.

Die Paketprüfung vergleicht Archivprüfsummen, Server-JAR, Version, Stückliste und die [Apache-2.0-Lizenz](../LICENSE). Der neue Build hat einen anderen Archivhash als der vermessene Stand aus Schritt 19. Ein rekursiver Vergleich aller entpackten JAR-Einträge einschließlich der eingebetteten JARs ergab identische Namen und Dateiinhalte.

| Datei | SHA-256 |
| --- | --- |
| depot.jar | `58791adb54eb68afad8ca19f691e125ca63ccf88d47bc300152f29ae25c99522` |
| Jarbor-4.0.0-windows-x64.zip | `56ec63cc297db27006fc28bbf06302834d19939e2c1e59b521fcf683cc805562` |
| Jarbor-4.0.0-linux-x64.tar.gz | `caef830ee4297a42164b575a89a51f4df98c29d6c44a5780596b30c100cb70a0` |

## Installation, Update und Wiederanlauf

Windows x64 und Debian 12 x64 in einer isolierten VM bestanden Neuinstallation, Anmeldung, Neustart, Update von 3.9 und separate Rücksicherung auf 3.9. Geprüft wurden unter anderem POMs, Builds, Eigenschaften und Pfadrechte. Beide Installer lehnten 3.8 vor einer Datenänderung ab. Die Signaturtests mit temporären Testschlüsseln umfassten je Plattform zwölf negative Paketfälle. Für die Verteilung fehlt die externe Freigabesignatur.

| Zeit vom Stopp bis zum geprüften Abruf | Geplant | Anwendung abrupt beendet |
| --- | ---: | ---: |
| Windows | 10,109 s | 9,619 s |
| Debian | 10,272 s | 10,481 s |

Pro Fall war ein bestätigtes Artefakt nach dem Neustart mit korrekter SHA-256-Summe lesbar. Beim abrupten Anwendungsstopp wurde PostgreSQL kontrolliert beendet. Ein vollständiger Hostausfall und Aussagen zur garantierten Wiederanlaufzeit sind damit nicht abgedeckt.

Für den Betrieb bleiben die [Prüfungen im Zielnetz](Betriebsabnahme.md), der Windows-Dienst über den Service Control Manager einschließlich Rechnerneustart und die CI-Läufe mit Linux-Testcontainers offen. Der frühere [Fehler beim Datenbankstopp in der Windows-Sandbox](QS-Release-4.0.md) trat beim regulären Test außerhalb der Sandbox nicht auf. Seine Ursache ist weiter offen.

## Kurzvergleich mit 3.9.0

Nach der [Optimierung in Schritt 19](QS-Optimierung-3-4.0.md) bleiben Uploads und Detailabfragen die deutlichsten Engpässe. Der Durchsatz eines einzelnen Lesers steigt in beiden Umgebungen. Bei parallelen Abrufen und im gemischten Profil bleibt 4.0 zurück. Die Fragmentsuche gewinnt unter Windows und verliert in der Debian-VM. Kataloggröße und Ausführungsumgebung unterscheiden sich. Die Messung kann die Ursache dieses Unterschieds nicht isolieren.

Je System liefen 3.9, 4.0, 4.0 und 3.9 nacheinander gegen eigene Kopien desselben mit 3.9 aufgebauten Katalogs. Jede Instanz arbeitete lokal mit PostgreSQL 17.12. Die JVM nutzte vier logische Prozessoren, G1 und 256 bis 768 MiB Heap. Debian 12 lief unter QEMU/WHPX. Alle acht Durchläufe prüften jeweils 394 Dateien und die Bereitschaft des Servers. Die zweite Runde umfasst jeweils 2.872 gemessene Anfragen in zehn Phasen. Der erste Durchgang pro Instanz dient zum Aufwärmen.

Die Tabellen zeigen arithmetische Mittel der beiden Durchsätze und der beiden separat ermittelten p95-Werte je Version. Besonders die Such- und Detailphasen mit nur 24 Anfragen je Lauf unterliegen Schwankungen. Die Zahlen sind Anhaltspunkte für diese Systeme. Mehrstündige Last und Langzeitmessungen von Heap, Garbage Collection und Datenbank wurden zurückgestellt.

**Profile** · hot liest wiederholt eine vorhandene Datei. put schreibt achtfach parallel. mixed kombiniert Abrufe, HEAD, Upload, Suche und Detailansicht. exact sucht nach vollständigen Maven-Koordinaten, fragment nach einem Teil der artifactId und detail nach einem konkreten Artefakt.

### Windows · 100.000 Einträge

| Profil | Parallel | 3.9 Anfragen/s | 4.0 Anfragen/s | Änderung | p95 3.9 / 4.0 in ms |
|---|---:|---:|---:|---:|---:|
| hot | 1 | 651,4 | 662,7 | +1,7 % | 2,22 / 2,10 |
| hot | 8 | 2329,0 | 2056,6 | -11,7 % | 6,13 / 7,25 |
| hot | 16 | 2698,1 | 2311,4 | -14,3 % | 9,50 / 18,96 |
| put | 8 | 575,6 | 353,2 | -38,6 % | 18,68 / 29,60 |
| mixed | 1 | 442,8 | 386,5 | -12,7 % | 5,31 / 6,81 |
| mixed | 8 | 1633,8 | 1288,0 | -21,2 % | 9,64 / 13,95 |
| mixed | 16 | 1702,4 | 1417,3 | -16,7 % | 15,13 / 20,34 |
| exact | 1 | 643,9 | 476,8 | -26,0 % | 2,08 / 2,87 |
| fragment | 1 | 264,3 | 310,3 | +17,4 % | 4,96 / 3,88 |
| detail | 1 | 486,1 | 262,5 | -46,0 % | 2,42 / 4,88 |

### Debian 12 · 20.000 Einträge

| Profil | Parallel | 3.9 Anfragen/s | 4.0 Anfragen/s | Änderung | p95 3.9 / 4.0 in ms |
|---|---:|---:|---:|---:|---:|
| hot | 1 | 350,6 | 417,1 | +18,9 % | 4,04 / 4,70 |
| hot | 8 | 1407,1 | 1205,0 | -14,4 % | 9,67 / 12,32 |
| hot | 16 | 1204,6 | 1175,1 | -2,4 % | 68,62 / 25,88 |
| put | 8 | 214,9 | 108,6 | -49,5 % | 44,47 / 143,57 |
| mixed | 1 | 270,2 | 218,2 | -19,2 % | 10,41 / 14,75 |
| mixed | 8 | 852,0 | 574,7 | -32,5 % | 19,55 / 35,02 |
| mixed | 16 | 1090,1 | 723,8 | -33,6 % | 30,38 / 48,00 |
| exact | 1 | 879,7 | 550,0 | -37,5 % | 1,69 / 2,44 |
| fragment | 1 | 267,5 | 212,4 | -20,6 % | 4,29 / 5,38 |
| detail | 1 | 476,8 | 232,6 | -51,2 % | 2,71 / 5,14 |

[Einzelergebnisse mit JAR-Prüfsummen](QS-Kurzvergleich-4.0.json) · [Kurztest](../qa/compare_fixed.py) · [HTTP-Profil](../qa/benchmark-http.mjs)

Für die lokale Wiederholung werden das geprüfte Windows-Archiv von 3.9.0 unter `release/`, das gebaute `target/depot.jar`, JDK 21, Node.js 24, Python ab 3.11 und eine lokale PostgreSQL-Installation über `DEPOT_PG_HOME` benötigt. Die Ausgabedatei darf noch nicht existieren. In der VM wurden die beiden Server-JARs direkt mit derselben Funktion `trial` und dem PostgreSQL des Linux-Pakets geprüft.

```sh
python qa/compare_fixed.py --count 100000 --output vergleich.json
```
