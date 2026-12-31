# Jarbor 4.0 · Gezielte Performance-Optimierung

## Ergebnis

**Der Server allokiert pro Anfrage deutlich weniger Speicher.** Das geschätzte Allokationsvolumen pro Anfrage sank beim Windows-Profil um 52,9 %. Der größte Effekt kommt von der Abrufdiagnose. Die JVM benötigte im festen Windows-Vergleich weniger CPU-Zeit als vor der Änderung. Gegenüber 3.9 bleibt ein Mehrbedarf. Unter Linux widersprechen sich die beiden Vergleichspaare bei CPU-Zeit und Durchsatz.

Alle 84.461 gewerteten Anfragen ohne Profiler waren erfolgreich, davon 54.702 unter Windows und 29.759 unter Linux. Pro Durchgang wurden zusätzlich 394 Dateien bytegenau zurückgelesen und fünf Wellen mit je acht parallelen Erstablagen geprüft. Ein abgebrochener Zusatztest mit aktivem Profiler ist unter „Wiederholung und Grenzen“ dokumentiert. Die Leistungsfreigabe bleibt offen.

## Profil und Änderungen

Die Referenz ist das unveränderte [Server-JAR aus Schritt 9](QS-Performance-4.0.json) mit SHA-256 `057e06909e8240c0eabbc4b9b6d6a9eff8773c8ebcc58af97565871cda1450f0`. Die Versionsanzeige reicht zur Identifikation nicht aus. Die Messdateien enthalten die Prüfsummen beider Entwicklungsstände.

### Java Flight Recorder unter Windows

Pro Stand liefen nach dem Aufwärmen drei vollständige feste Runden mit je 2.872 Anfragen auf einem Katalog mit 2.000 Artefakten. Flight Recorder lief mit Profilkonfiguration, 128 Stackframes, 5 ms für die Ausführungsstichproben und bis zu 1.000 Allokationsstichproben pro Sekunde. Das Fenster beginnt mit dem ersten Download und endet nach der letzten Detailanfrage. Es umfasst auch die kurzen Vorbereitungszeiten zwischen den Phasen und Hintergrundaufgaben des Servers. Der Aufbau der Instanz und die anschließende zeitgesteuerte Last sind ausgeschlossen.

| JFR-Messgröße | Vorher | Optimiert |
|---|---:|---:|
| Gewichtete Allokationen der JVM | 3.264,71 MiB | 1.538,93 MiB |
| Geschätzte Allokation pro Anfrage | 388,01 KiB | 182,90 KiB |
| Davon mit `Retrievals.record` im Stack, insgesamt | 1.678,00 MiB | 231,27 MiB |
| CPU-Stichproben mit `Retrievals.record` im Stack | 213 von 835 | 80 von 598 |

Für die Allokationen wurden die Gewichte von `jdk.ObjectAllocationSample` summiert. Bei `jdk.ExecutionSample` wurde jedes Ereignis einmal gezählt. Der Stack zählt einschließlich der aufgerufenen Methoden, auch nach der Auslagerung der Schreiboperation. Die Stichproben erlauben Schätzungen. Das insgesamt allokierte Volumen ist vom gleichzeitig belegten Heap zu unterscheiden.

Im ersten Profil entfielen rund 979 MiB auf Aufrufketten mit Spring Expression Language. Die Auswertung der 18 Ausdrücke für jeden Eintrag der Abrufdiagnose erforderte unter anderem wiederholtes Ermitteln und Sortieren von Zugriffsmethoden.

* [Abrufdiagnose](../jarbor-server/src/main/java/dev/jarbor/maven/internal/persistence/RetrievalQueriesImpl.java) bindet die Felder des Datensatzes und die Kapazität direkt über den JPA-EntityManager. Einfügen und Entfernen des alten Eintrags erfolgen wie bisher in einer PostgreSQL-Anweisung. [Retrievals](../jarbor-server/src/main/java/dev/jarbor/maven/Retrievals.java) schreibt die beiden JSON-Werte direkt ohne Zwischenbaum.
* [Berechtigungen](../jarbor-server/src/main/java/dev/jarbor/identity/internal/persistence/PermissionStore.java) werden direkt als Regeln gelesen. Die Prüfung erfolgt weiterhin je Anfrage und vor dem endgültigen Veröffentlichen. Rechte und Repository-Konfiguration werden nicht über Anfragen hinweg zwischengespeichert.
* [Virtuelle Repositories](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryPersistence.java) laden die sichtbaren Mitgliedsdefinitionen in einer Abfrage und stellen die konfigurierte Reihenfolge wieder her. Ohne sichtbare Mitglieder entfällt der Zugriff. Die Suche nach der Datei in den einzelnen Quellen bleibt unverändert. Das Lastprofil verwendet maximal ein virtuelles Mitglied. Die Einsparung bei 32 Mitgliedern wird separat im PostgreSQL-Test belegt.
* [Snapshot-Uploads](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java) überspringen beim Einlesen eine ausschließlich für Releases benötigte Abfrage. Quoten, Snapshot-Vorbedingungen, Release-Schutz und die abschließende Transaktion bleiben erhalten.
* Die Pfadprüfung in [ArtifactPath](../jarbor-artifact-model/src/main/java/dev/jarbor/artifactmodel/ArtifactPath.java), die Erkennung statischer Ressourcen und die Prüfung des Repository-Schlüssels nutzen vorkompilierte reguläre Ausdrücke.

## Vergleich ohne Profiler

Die feste Messrunde aus [Schritt 9](QS-Performance-4.0.md) folgt auf 224 Aufwärmanfragen und eine ungewertete vollständige Runde. Die gemessenen 2.872 Anfragen je Durchgang umfassen Downloads mit 1, 8 und 16 Clients, 64 Release-Uploads mit acht Clients, gemischte Last mit 1, 8 und 16 Clients sowie Detail-, GAV- und Fragmentabfragen. Anschließend folgt das separate Profil mit 16 Clients für zehn Sekunden. Dort sind maximal 100 Starts pro 100 ms erlaubt. Jeder Durchgang erhält eine eigene Kopie des gestoppten, über die 3.9-API aufgebauten Katalogs mit 2.000 Artefakten.

Die Tabellen geben für die Lastprofile jeweils Anfragen pro Sekunde und das p95 der Antwortzeit in Millisekunden an. Die Ressourcenwerte beziehen sich nur auf die feste Runde. CPU-Zeit und Dauer der Speicherbereinigung (GC) sind Differenzen zwischen erster und letzter Stichprobe der Server-JVM. Sie schließen Client und PostgreSQL aus. Heap und Pool wurden alle 100 ms abgetastet. Alle festen Fenster erfüllen die Abdeckungsprüfung aus Schritt 9. Die JVM lief mit 256 bis 768 MiB Heap, G1, vier für die JVM sichtbaren Prozessoren und zehn Poolverbindungen.

### Windows 11 Pro

[Messdatei Windows](QS-Optimierung-4.0-Windows.json) · Intel Core i7-12700KF, 32 GiB RAM, Temurin 21.0.13.1, PostgreSQL 17.12, Node 24.22.0. Reihenfolge 3.9, vorher, optimiert, optimiert, vorher, 3.9.

| Maß je Durchgang | 3.9 A | vorher A | optimiert A | optimiert B | vorher B | 3.9 B |
|---|---:|---:|---:|---:|---:|---:|
| CPU-Zeit (s) | 10,219 | 26,859 | 13,594 | 17,125 | 18,953 | 9,516 |
| Heap-Spitze (MiB) | 166,4 | 210,4 | 205,2 | 212,3 | 206,8 | 166,9 |
| GC-Ereignisse | 2 | 10 | 5 | 6 | 10 | 2 |
| GC-Dauer (ms) | 15 | 70 | 40 | 32 | 82 | 12 |
| Pool mit Wartenden / Proben | 0 / 63 | 18 / 261 | 0 / 73 | 3 / 74 | 1 / 66 | 0 / 50 |
| GET 1 | 266 / 5,5 | 209 / 7 | 229 / 6,8 | 238 / 7,2 | 263 / 5,7 | 348 / 4,1 |
| GET 8 | 1141 / 12,1 | 1027 / 15,6 | 1152 / 15,2 | 1132 / 13,7 | 1222 / 11,3 | 1534 / 9,9 |
| GET 16 | 1377 / 19,3 | 1049 / 24,9 | 961 / 54,0 | 1185 / 29,9 | 1461 / 18,1 | 1526 / 16,2 |
| PUT 8 | 345 / 31,1 | 161 / 60,6 | 235 / 93,0 | 220 / 49,5 | 211 / 47,6 | 397 / 25,2 |
| Mix 1 | 214 / 10,8 | 84 / 32,6 | 187 / 12,9 | 166 / 15,1 | 173 / 14,4 | 223 / 10,0 |
| Mix 8 | 977 / 19,6 | 65 / 326,9 | 760 / 31,9 | 831 / 25,6 | 908 / 19,2 | 1174 / 13,5 |
| Mix 16 | 568 / 53,5 | 51 / 631,7 | 452 / 72,4 | 580 / 58,8 | 826 / 32,4 | 1144 / 22,3 |
| 10 s mit 16 Clients | 692 / 46,0 | 19 / 1564,2 | 515 / 86,2 | 582 / 56,0 | 961 / 26,2 | 974 / 22,0 |
| Clientlimit erreicht | ja | nein | ja | ja | ja | ja |

In der festen Runde sank die CPU-Zeit gegenüber Schritt 9 in Paar A um 49,4 % und in Paar B um 9,6 %. Der erste Referenzlauf wurde während der gemischten Last deutlich langsamer. Der Unterschied zwischen den Paaren ist zu groß, um daraus eine allgemeine Einsparquote abzuleiten. Beide optimierten Durchgänge benötigten für dieselbe Arbeit weiterhin mehr CPU-Zeit als 3.9. Der Spitzenwert des belegten Heaps nahm trotz des geringeren Allokationsvolumens nicht verlässlich ab.

Die zehnsekündige Last ergab für den bisherigen Entwicklungsstand einmal rund 19 und einmal 961 Anfragen pro Sekunde. Im ersten Fenster war die Dichte der Ressourcenstichproben zu gering. In fünf der sechs Läufe griff die Begrenzung des Clients zeitweise ein. Bei der optimierten Version nahm der gemischte Durchsatz von acht auf 16 Clients in beiden Runden ab.

### Linux

[Messdatei Linux](QS-Optimierung-4.0-Linux.json) · Debian 12.15 mit Kernel 6.1.0-59, vier vCPUs und 2.290 MiB RAM in einer isolierten QEMU-VM unter WHPX. Java 21.0.13.1 und PostgreSQL 17.12 stammen aus dem Linux-Paket, Node 24.22.0 aus dem geprüften Linux-Archiv. Das Gastnetz war deaktiviert. Der Client nutzte Loopback. Die VM führte das vorbereitete Prüfprogramm und denselben HTTP-Test mit beiden 4.0-JARs aus. Die Prüfsummen der beiden Server stimmen mit den Windows-Läufen überein. 3.9 diente hier nur zum Erstellen des Testbestands.

| Maß je Durchgang | vorher A | optimiert A | optimiert B | vorher B |
|---|---:|---:|---:|---:|
| CPU-Zeit (s) | 43,18 | 13,46 | 20,96 | 17,36 |
| Heap-Spitze (MiB) | 213,5 | 205,5 | 212,0 | 207,7 |
| GC-Ereignisse | 11 | 8 | 6 | 8 |
| GC-Dauer (ms) | 222 | 59 | 72 | 93 |
| Pool mit Wartenden / Proben | 30 / 262 | 4 / 89 | 10 / 141 | 4 / 105 |
| GET 1 | 125 / 18,2 | 233 / 8,4 | 143 / 16,5 | 185 / 10,4 |
| GET 8 | 254 / 66,8 | 921 / 17,3 | 474 / 39,4 | 616 / 25,6 |
| GET 16 | 147 / 270,5 | 820 / 31,6 | 644 / 45,0 | 621 / 44,6 |
| PUT 8 | 43 / 288,9 | 110 / 98,1 | 75 / 155,4 | 106 / 92,8 |
| Mix 1 | 58 / 47,8 | 145 / 20,4 | 82 / 38,4 | 132 / 23,3 |
| Mix 8 | 95 / 196,9 | 373 / 49,4 | 362 / 54,6 | 411 / 45,8 |
| Mix 16 | 137 / 262,7 | 607 / 54,3 | 399 / 82,2 | 427 / 71,7 |
| 10 s mit 16 Clients | 220 / 143,2 | 604 / 51,0 | 468 / 64,5 | 527 / 58,8 |
| Clientlimit erreicht | nein | nein | nein | nein |

Der erste Vergleich zeigt 68,8 % weniger JVM-CPU-Zeit, der zweite 20,7 % mehr. Die Reihenfolge dreht sich auch beim Durchsatz der Zehn-Sekunden-Last um. Der Client erreichte sein Limit in keinem der vier Läufe. Der optimierte Stand brauchte in beiden festen Runden weniger Zeit für die Speicherbereinigung. Die Daten belegen keine allgemeine Beschleunigung unter Linux.

## Qualitätssicherung

* Der Maven-Reaktor mit `-Ppostgres-it -Djarbor.it.postgres=local verify` bestand unter Windows 256 reguläre Tests und elf PostgreSQL-Integrationstests ohne Auslassungen. `qa/modules.py` prüfte fünf Module, zehn Fachpakete, den Paketgraphen ohne Zyklen, CLI und 39 Web-Ressourcen.
* [RetrievalRetention](../qa/RetrievalRetention.java) prüft in PostgreSQL alle 18 Felder einschließlich der serialisierten Quellen und Schritte mit Sonderzeichen, eine Anweisung pro Schreibvorgang, Übernahme der laufenden Transaktion, Ablaufgrenzen, Rollback und einen absichtlich fehlschlagenden Schreibzugriff.
* [RepositoryJpa](../qa/RepositoryJpa.java) prüft die Abfragezahl für bis zu 32 Mitglieder, Sichtbarkeit, fehlende und deaktivierte Quellen. [IdentityJpa](../qa/IdentityJpa.java) prüft Gruppenrechte, Entzug, Reihenfolge und null geladene Entitäten für die Regelprojektion. [StoragePolicyTest](../jarbor-server/src/test/java/dev/jarbor/artifacts/StoragePolicyTest.java) stellt sicher, dass beim Einlesen von Snapshots die Quote geprüft wird und abweichender Release-Inhalt weiterhin HTTP 409 auslöst.
* Acht ergänzende HTTP-Testreihen bestanden unter Windows 866 Prüfungen zu Spring Security, Identitäten, Repositorys, Rechten, Snapshots, Abrufdiagnose, Auswirkungsanalyse und Zugriffsschutz. Die separate PostgreSQL-Suite `qa/flyway.py` schloss auch die 116 Prüfungen zur Bereinigung ein.

Die Architekturprüfungen [ArchUnit](../jarbor-server/src/test/java/dev/jarbor/PersistenceArchitectureTest.java) und [jdeps](../qa/modules.py) erkennen jetzt auch Spring-Data-Repositories mit eigener lokaler JPA-Fragmentimplementierung. ArchUnit prüft die tatsächliche Implementierung der Schnittstelle und den EntityManager-Aufruf. [QueryBoundaryTest](../jarbor-server/src/test/java/dev/jarbor/QueryBoundaryTest.java) hat den zugelassenen nativen Einstiegspunkt von `RetrievalStore.append` auf `RetrievalQueriesImpl.append` verschoben. Die Zahl der freigegebenen Einstiegspunkte bleibt gleich.

## Wiederholung und Grenzen

Den unveränderten Server aus Schritt 9 vor dem Neubau separat sichern. Der [Vergleichstreiber](../qa/benchmark.py) erwartet die Werkzeuge aus Schritt 9 und einen noch freien Ausgabepfad. Unter Windows wurde folgender Aufruf verwendet.

```powershell
python qa/benchmark.py --baseline-jar tmp/step10/before.jar --include-release --count 2000 --seconds 10 --output tmp/step10/win.json
```

Ohne `--include-release` führt der Treiber mit angegebener Referenz nur den Vorher-Nachher-Vergleich durch. Ohne `--baseline-jar` bleibt der bisherige Vergleich mit 3.9 erhalten.

Eine zusätzliche zwölfsekündige Lastphase nach den festen JFR-Runden brach beim optimierten Stand mit einem HTTP-Timeout ab. Die JVM-Sonde hatte nach Ende des festen Fensters eine Lücke von rund 59 Sekunden. Der Hikari-Hintergrunddienst meldete einen Abstand von 83 Sekunden. Die Ursache ließ sich nicht eindeutig zuordnen. Diese Phase ist in den Vergleichswerten nicht enthalten. Die nachfolgenden Vergleichsläufe ohne Profiler verwendeten unveränderte Timeouts.

Der Rechner wurde nicht exklusiv für die Tests reserviert. Die Plattformen teilen sich denselben Host und wurden nacheinander getestet. Die Last beschreibt einen einzelnen Server, lokale und virtuelle Quellen und einen synthetischen Katalog. Tests mit 20.000 Einträgen aus Schritt 9 wurden für diese Optimierungsrunde nicht wiederholt. Eine Freigabe für große Produktionsbestände erfordert einen längeren Vergleich auf reservierter Hardware mit getrenntem Lastgenerator. Als Nächstes die verbleibenden Kosten der Account- und Artefaktabfragen und die tatsächliche Ausleihdauer von Verbindungen im gemischten Profil messen. Die Poolgröße bleibt bis dahin unverändert.
