# Jarbor 4.0 · Zweite Performance-Optimierung

**Die JVM benötigte in allen vier Paaren weniger CPU-Zeit für die feste Arbeitsmenge.** Bei 20.000 Einträgen betrug der Rückgang 2,3 % und 3,1 %, bei 100.000 Einträgen 12,9 % und 11,5 %. Bei den 84.983 gewerteten HTTP-Anfragen gab es keine Fehler und die Messsonde erfasste keine Zeitüberschreitung beim Verbindungsbezug. Die Antwortzeiten und der Durchsatz schwankten stark. Die Leistungsfreigabe bleibt offen.

## Geänderte Pfade

* Bei Sitzungs- und Tokenprüfungen, der Einzelabfrage eines Repositorys und der Zusammenfassung eines Artefakts führen die vorhandenen Persistenzadapter typisierte Hibernate-Projektionen direkt über den JPA-EntityManager aus. Das spart den zusätzlichen Aufruf über einen Spring-Data-Proxy. Der Datenbankzugriff bleibt bei jeder Anfrage erhalten. Das gilt auch für Rollen, Revisionen und die Gültigkeitsgrenze von Tokens.
* [RepositoryRow](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryRow.java) merkt sich ein einziges unveränderliches Parsergebnis. Wiederverwendung ist nur bei identischem JSON und gleichem Remote-Status zulässig. Der vollständige Datensatz einschließlich Revision, Zugangsdaten und Routing kommt weiterhin aus PostgreSQL. Die QS prüft sowohl geänderte Einstellungen als auch gleiches JSON für lokale und entfernte Quellen.
* Bei einem Release prüft [Storage](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java) Papierkorb und Hash-Konflikt über eine gemeinsame HQL-Projektion. Vorher brauchte der Normalfall zwei Abfragen. Beide Prüfungen sehen nun denselben PostgreSQL-Datenstand. Ein reservierter Papierkorbpfad hat weiterhin Vorrang. Die abschließende Sperre und die erneute Rechteprüfung nach der Übertragung bleiben erhalten.

## Messverfahren

Verglichen werden der gesicherte Entwicklungsstand aus [Schritt 10](QS-Optimierung-4.0.md) und der neue Build. Die Rohdaten enthalten beide JAR-Prüfsummen. Der 3.9-Server diente diesmal ausschließlich zum Anlegen des Ausgangsbestands. Das Verfahren ist auf die Wirkung dieses Schritts ausgerichtet.

* Auf dem gemeinsam genutzten Windows-Rechner liefen beide JVMs nacheinander mit Java 21, G1, 256 bis 768 MiB Heap, vier für Java sichtbaren Prozessoren, Hikari mit zehn Verbindungen, PostgreSQL 17 und Node 24 über Loopback. Jeder Lauf erhielt eine eigene Kopie des gestoppten Ausgangsbestands. Reihenfolge je Größe A vorher, A optimiert, B optimiert, B vorher.
* 20.000 Pfade wurden über die HTTP-API erzeugt. Eine separate Kopie wurde vor den Tests in PostgreSQL um 80.000 gleichartige Pfade mit demselben Blob ergänzt und die Tabellenstatistik aktualisiert. Die API bestätigte 100.000 Treffer sowie 50.000 für das eingeschränkte Konto. Der Aufbau ist von der Messung ausgeschlossen. Der große Bestand bildet die Kataloggröße ab. Er misst weder 100.000 individuelle Uploads noch 100.000 verschiedene Binärobjekte.
* Nach 224 Aufwärmanfragen und einer vollständigen ungewerteten Runde folgen 2.872 gewertete Anfragen mit dem [festen Lastprofil](../qa/benchmark-http.mjs). Die Suche und die Detailansicht arbeiten auf dem großen Katalog. Downloads und Uploads betreffen ein separates Test-Repository. Alle 394 Dateien werden bytegenau zurückgelesen. Anschließend laufen zehn Sekunden mit 16 Clients, CI-Token und einem Limit von 1.000 Starts pro Sekunde sowie fünf Wellen mit jeweils acht parallelen Erstablagen.

### Messung von Verbindungen und Transaktionen

Die optionale [Messsonde](../qa/BenchmarkPool.java) läuft ausschließlich mit dem QA-Starter. Sie registriert die Hikari-Messschnittstelle und einen Spring-Transaktionslistener. Beide Builds verwenden dieselbe Sonde. Dazu sind keine neuen Produktabhängigkeiten erforderlich.

* Der Bezug umfasst die Zeit bis zur Ausgabe einer Verbindung einschließlich Validierung. Die reine Warteschlangenzeit lässt sich daraus nicht isolieren.
* Hikari liefert die Ausleihdauer pro Rückgabe in ganzen Millisekunden. Die Mittelwerte haben daher nur begrenzte Genauigkeit.
* Die Transaktionsdauer reicht vom erfolgreichen Beginn einer neuen Spring-Transaktion bis zum Abschlussaufruf nach Commit oder Rollback. Die Zeit für den Beginn und Methoden, die nur einer Transaktion beitreten, werden nicht separat erfasst. Der Wert umfasst auch Anwendungsarbeit innerhalb der Transaktion.
* Der [Agent](../qa/BenchmarkProbe.java) liest die Zähler alle 100 ms aus. Angegeben sind Differenzen zwischen erster und letzter Probe der festen Runde, einschließlich Hintergrundaktivität. Bei laufenden Ausleihen können die Zähler an Fenstergrenzen differieren. Die CPU-Zeit bezieht sich nur auf den Serverprozess.

## Vergleichswerte

Bei GET, PUT, Mix und Suche steht jeweils der Durchsatz in Anfragen/s vor dem p95 in Millisekunden. Die Zahl nach der Operation bezeichnet die parallelen Clients. Bei der seriellen Suche umfasst jeder Messwert nur 24 Einzelanfragen.

### [20.000 Einträge](QS-Optimierung-2-4.0-20000.json)

| Messgröße | Vorher A | Optimiert A | Optimiert B | Vorher B |
|---|---:|---:|---:|---:|
| CPU (s) | 12,938 | 12,641 | 14,625 | 15,094 |
| GC (ms) | 16 | 33 | 28 | 15 |
| Heap-Maximum (MiB) | 206,0 | 210,4 | 208,4 | 208,4 |
| Ø Bezug (µs) | 12,473 | 7,397 | 7,387 | 19,825 |
| Ø Ausleihe (ms) | 0,498 | 0,492 | 0,576 | 0,676 |
| Ø Transaktion (ms) | 2,102 | 2,163 | 2,406 | 2,757 |
| GET 1 | 290 / 5,23 | 519 / 3,25 | 365 / 4,48 | 439 / 3,63 |
| GET 8 | 1465 / 11,14 | 1837 / 7,79 | 1634 / 7,88 | 1752 / 8,79 |
| GET 16 | 1308 / 24,53 | 2026 / 18,55 | 1911 / 14,83 | 2151 / 12,02 |
| PUT 8 | 244 / 52,6 | 332 / 27,58 | 270 / 35,03 | 290 / 29,71 |
| Mix 1 | 220 / 11,45 | 230 / 10,47 | 211 / 12,08 | 208 / 11,5 |
| Mix 8 | 1092 / 18,45 | 908 / 22,33 | 889 / 21,87 | 830 / 22,7 |
| Mix 16 | 1091 / 26,63 | 1003 / 30,7 | 979 / 29,41 | 825 / 35,82 |
| GAV exakt | 255 / 4,78 | 295 / 4,68 | 248 / 5,27 | 170 / 7,42 |
| Fragment | 105 / 11,45 | 103 / 10,59 | 87 / 14,26 | 77 / 16,55 |
| Detail | 166 / 9,38 | 189 / 7,36 | 133 / 9,26 | 128 / 10,42 |
| 10 s mit 16 Clients | 999 / 18,3 | 899 / 31,3 | 954 / 24,34 | 962 / 25,42 |
| Clientlimit erreicht | ja | ja | ja | ja |

### [100.000 Einträge](QS-Optimierung-2-4.0-100000.json)

| Messgröße | Vorher A | Optimiert A | Optimiert B | Vorher B |
|---|---:|---:|---:|---:|
| CPU (s) | 13,375 | 11,656 | 12,953 | 14,641 |
| GC (ms) | 29 | 35 | 36 | 31 |
| Heap-Maximum (MiB) | 201,3 | 211,6 | 206,9 | 209,8 |
| Ø Bezug (µs) | 15,312 | 169,051 | 9,354 | 32,038 |
| Ø Ausleihe (ms) | 0,375 | 2,326 | 0,393 | 1,514 |
| Ø Transaktion (ms) | 1,779 | 5,541 | 1,799 | 4,247 |
| GET 1 | 520 / 3,15 | 104 / 28,31 | 600 / 2,66 | 324 / 4,65 |
| GET 8 | 2083 / 7,16 | 271 / 77,06 | 2103 / 6,89 | 590 / 24,53 |
| GET 16 | 2443 / 12,32 | 692 / 38,02 | 1910 / 15,26 | 615 / 41,02 |
| PUT 8 | 316 / 28,59 | 165 / 64,45 | 282 / 33,63 | 146 / 74,44 |
| Mix 1 | 266 / 9 | 183 / 13,49 | 299 / 7,87 | 180 / 14,01 |
| Mix 8 | 1065 / 16,23 | 295 / 58,06 | 1114 / 14,95 | 264 / 64,74 |
| Mix 16 | 1111 / 23,78 | 281 / 105,88 | 878 / 33,9 | 227 / 133,39 |
| GAV exakt | 280 / 4,99 | 295 / 6,02 | 368 / 3,82 | 421 / 2,84 |
| Fragment | 115 / 10,74 | 113 / 11,03 | 162 / 6,92 | 109 / 10,48 |
| Detail | 189 / 7,14 | 172 / 8,15 | 201 / 6,12 | 104 / 17,69 |
| 10 s mit 16 Clients | 998 / 20,35 | 288 / 108,34 | 999 / 20,5 | 96 / 374,7 |
| Clientlimit erreicht | ja | nein | ja | nein |

## Bewertung

* Bei 20.000 Einträgen sank die mittlere Bezugszeit in beiden optimierten Läufen auf rund 7,4 µs. Bei 100.000 Einträgen war die Streuung mit 9,4 bis 169,1 µs wesentlich höher. Der mittlere Transaktionswert des optimierten Stands fiel beim zweiten Lauf von 5,54 auf 1,80 ms. Beim bisherigen Stand stieg er von 1,78 auf 4,25 ms. Das rechtfertigt keine pauschale Vergrößerung des Pools.
* Acht parallele Release-Uploads profitierten nicht durchgängig von der eingesparten Abfrage. In beiden Kataloggrößen wechselte die Reihenfolge der Durchsätze. Auch beim Heap ist keine konsistente Verbesserung erkennbar. Die erfasste GC-Dauer lag in allen vier optimierten Runden etwas höher.
* Alle Messfenster bestanden die Prüfung der Stichprobendichte. Der Client erreichte in sechs von acht zeitgesteuerten Läufen zeitweise sein Limit. Je zwei Durchgänge pro Build und Katalog auf geteilter Hardware reichen nicht aus, um eine allgemeine Beschleunigung oder Kapazitätsgrenze zu belegen. Linux wurde in diesem Schritt nicht erneut gemessen. Vor einer Produktionsfreigabe bleibt ein längerer Test auf reservierter Hardware mit getrenntem Lastgenerator sinnvoll.

## QS und Wiederholung

Der Maven-Build mit lokalem PostgreSQL bestand 256 reguläre Tests und elf Integrationstests ohne Auslassungen. `qa/modules.py` bestätigte die Modulgrenzen. `qa/flyway.py` prüfte unter anderem die Projektionen, den Token-Ablauf, neun Reservierungsfälle, Änderungen der Repository-Optionen und 116 Bereinigungsfälle. Acht zusätzliche HTTP-Testreihen bestanden insgesamt 849 Prüfungen. Die separate Parallelprüfung bestand fünf Wellen mit jeweils acht Erstablagen einschließlich Dateiprüfung und Schutz gegen Überschreiben.

Für eine Wiederholung den Server aus Schritt 10 vor dem Neubau separat sichern und die Voraussetzungen aus [Schritt 9](QS-Performance-4.0.md) verwenden. Der reguläre Treiber erzeugt den gesamten Katalog per API. Dadurch unterscheidet sich die Vorbereitung des großen Katalogs vom hier eingesetzten beschleunigten Aufbau.

```powershell
$env:DEPOT_BENCH_POOL = '1'
python qa/benchmark.py --baseline-jar tmp/step11/before.jar --count 20000 --seconds 10 --output test-20k.json
python qa/benchmark.py --baseline-jar tmp/step11/before.jar --count 100000 --seconds 10 --output test-100k.json
```
