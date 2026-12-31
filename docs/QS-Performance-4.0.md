# Jarbor 4.0 · Architekturabnahme, Schritt 9

## Ergebnis

**Funktionsprüfung unter Last bestanden. Die Leistungsfreigabe bleibt offen.** In acht Durchgängen mit zwei Kataloggrößen wurden 104.947 gewertete HTTP-Anfragen erfolgreich verarbeitet. Pro Durchgang ließen sich alle 394 Testdateien bytegenau zurücklesen. Auch die parallele Erstablage bestand in allen acht Durchgängen. Aufwärm-, Kontroll- und Einrichtungsanfragen sind in der Summe nicht enthalten.

Bei gleicher fester Arbeitsmenge benötigte die JVM der neuen Architektur in allen vier Paaren **rund 60 bis 71 % mehr CPU-Zeit**. Der Mehrbedarf trat schon mit 2.000 Einträgen auf. Es gibt keinen belastbaren Faktor für den Durchsatz. Die Messungen schwanken stark und die zeitgesteuerten Läufe erreichten teilweise das Clientlimit.

Als Nächstes sollten beide Server unter stabilen Bedingungen mit Java Flight Recorder auf denselben GET-, PUT- und Detailpfaden verglichen werden. Dabei CPU und Allokationen je Anfrage, Anzahl und Dauer der Datenbankzugriffe sowie die Wartezeit auf Verbindungen erfassen. Der Vergleich umfasst die gesamte JVM einschließlich Hintergrundarbeit. Er isoliert den Hibernate-Anteil nicht.

## Versuchsaufbau

* Der Vergleich verwendet das unveränderte Server-JAR aus dem Windows-Paket 3.9.0 und den mit Schritt 8 gebauten lokalen Server. Beide melden 3.9.0. Der Prüflauf identifiziert sie über den SHA-256-Wert des Archivs, die Startklassen `dev.depot.Depot` und `dev.jarbor.Jarbor` sowie die in der [Messdatei](QS-Performance-4.0.json) festgehaltenen JAR-Prüfsummen.
* Die Server laufen nacheinander, jeweils zusammen mit dem Node-Client auf demselben Windows-11-Pro-Rechner mit Core i7-12700KF, 20 logischen Prozessoren und 32 GiB RAM. Temurin 21.0.13.1, G1, 256 bis 768 MiB Heap, `ActiveProcessorCount=4`, Hikari mit zehn Verbindungen, integriertes PostgreSQL 17.12, Node 24.22.0. Die JVM-Einstellung begrenzt die Prozessorzahl, die Java für seine Konfiguration annimmt. Sie reserviert keine CPU-Kerne.
* [scale.mjs](../qa/scale.mjs) erzeugt über die 3.9-HTTP-API 20.000 Pfade mit zwei Gruppen und einem gemeinsam genutzten Blob. Die Vorprüfung umfasst auch eingeschränkte Leserechte. Jeder JVM-Start erhält eine eigene Kopie des sauber gestoppten Clusters samt Objekten. Der erste Start von 4.0 enthält die Übernahme durch Flyway. Die Startzeiten sind deshalb kein Vergleich regulärer Neustarts.
* Reihenfolge 3.9 → 4.0 → 4.0 → 3.9. Jeder Durchgang verwendet einen neuen Prozess und ein neues lokales Repository für die Schreiblast. Gemessen wird über HTTP auf dem Loopback-Interface einschließlich Client, Antwortprüfung und Datentransfer. Die Worker starten die nächste Anfrage nach Abschluss der vorherigen. Das modelliert eine begrenzte Zahl gleichzeitiger Clients.
* [benchmark-http.mjs](../qa/benchmark-http.mjs) verwendet eine Admin-Sitzung, 224 Anfragen zum Aufwärmen und eine vollständige ungewertete Runde vor der Messrunde. Je Runde 512 Downloads à 64 KiB pro Parallelitätsstufe, 64 neue Releases à 64 KiB mit acht Workern, 400 gemischte Anfragen pro Stufe und je 24 serielle Detail-, GAV- und Fragmentabfragen. Der Mix enthält 40 % GET mit 64 KiB und je 10 % GET mit 512 KiB, HEAD, PUT, Detail, exakte GAV-Suche und Fragment. Beide Sucharten liefern einen geprüften Treffer im großen Katalog. Am Schluss prüft der Client alle geschriebenen Dateien noch einmal bytegenau.
* [load.mjs](../qa/load.mjs) erzeugt anschließend 30 Sekunden Last mit 16 parallelen Clients, lokalem und virtuellem Repository, begrenztem CI-Zugang und wiederholten Snapshot-Uploads. Das Limit von 100 Starts pro 100 ms kann Durchsatzunterschiede verdecken. Monitoring und Abgleich der Zähler sind in diesem Profil aktiv. Zum Schluss prüft [concurrent-publish.mjs](../qa/concurrent-publish.mjs) in fünf Wellen von acht Uploads gleichzeitige Erstablagen, Release-Schutz und temporäre Dateien.
* [BenchmarkProbe.java](../qa/BenchmarkProbe.java) liest lokale JVM- und Hikari-MBeans im 100-ms-Takt. Die Maxima für belegten Heap, aktive und wartende Verbindungen sind Stichproben. CPU-Zeit und GC-Dauer betreffen den Serverprozess vom ersten bis zum letzten Messpunkt eines Fensters. PostgreSQL und Client sind darin nicht enthalten. Die Messrunde umfasst zwischen den Phasen auch kurze Vorbereitungszeiten.

## Messwerte für 20.000 Einträge

Je Zelle stehen Anfragen pro Sekunde und p95 in Millisekunden. p95 ist der Messwert an Rang ⌈0,95 × n⌉ der sortierten Einzelzeiten. Bei den drei seriellen API-Proben mit je 24 Messwerten entspricht das dem zweithöchsten Wert. Die [JSON-Datei](QS-Performance-4.0.json) enthält auch die Mediane und den Mix nach Operation.

| Last und parallele Clients | 3.9 A | 4.0 A | 4.0 B | 3.9 B |
|---|---:|---:|---:|---:|
| GET 1 | 378 / 4,11 | 328 / 4,62 | 310 / 4,82 | 89 / 28,58 |
| GET 8 | 1597 / 8,50 | 1157 / 21,37 | 213 / 32,42 | 187 / 81,90 |
| GET 16 | 1976 / 14,95 | 1515 / 19,44 | 741 / 51,47 | 201 / 118,80 |
| PUT 8 | 463 / 27,06 | 251 / 37,07 | 286 / 30,11 | 85 / 156,45 |
| Mix 1 | 194 / 13,16 | 197 / 13,52 | 133 / 19,42 | 65 / 41,66 |
| Mix 8 | 1014 / 20,05 | 953 / 19,29 | 224 / 139,48 | 121 / 132,95 |
| Mix 16 | 1010 / 27,05 | 783 / 41,23 | 90 / 404,06 | 124 / 234,56 |
| GAV exakt | 224 / 5,65 | 225 / 6,67 | 25 / 138,60 | 73 / 30,53 |
| Fragment | 85 / 16,54 | 163 / 19,37 | 14 / 122,93 | 68 / 25,79 |
| Detail | 292 / 4,11 | 103 / 19,15 | 19 / 104,88 | 55 / 30,94 |
| 30 s, 16 | 801 / 36,54 | 900 / 35,19 | 47 / 729,48 | 111 / 265,28 |

### Auslastung und Streuung

| Messgröße | 3.9 A | 4.0 A | 4.0 B | 3.9 B |
|---|---:|---:|---:|---:|
| Start bis Bereitschaft (s) | 58,4 | 69,3 | 20,6 | 41,0 |
| 30 s · Anfragen | 24059 | 27008 | 1414 | 3339 |
| 30 s · p99 (ms) | 102,7 | 51,4 | 906,4 | 373,5 |
| 30 s · Clientlimit erreicht | ja | ja | nein | nein |
| Messrunde · CPU (s) | 9,83 | 16,83 | 16,95 | 10,61 |
| Messrunde · Heap (MiB) | 166,9 | 211,5 | 210,1 | 166,3 |
| Messrunde · GC (ms) | 17 | 61 | 60 | 11 |
| Messrunde · aktiv / wartend (Max.) | 7 / 0 | 10 / 7 | 10 / 10 | 10 / 0 |
| Messrunde · Proben mit Wartezeit / gesamt | 0 / 54 | 2 / 61 | 22 / 158 | 0 / 257 |
| Messrunde · größte Messlücke (ms) | 115 | 138 | 2041 | 144 |
| 30 s · CPU (s) | 41,27 | 83,03 | 11,02 | 10,73 |
| 30 s · Heap (MiB) | 175,9 | 216,0 | 213,9 | 166,7 |
| 30 s · GC (ms) | 94 | 148 | 14 | 22 |
| 30 s · aktiv / wartend (Max.) | 10 / 6 | 10 / 12 | 10 / 11 | 10 / 6 |
| 30 s · Proben mit Wartezeit / gesamt | 8 / 299 | 25 / 300 | 45 / 295 | 7 / 299 |
| 30 s · größte Messlücke (ms) | 180 | 150 | 335 | 186 |

### Einordnung der Hauptmessung

* Bei 20.000 Katalogeinträgen verarbeitete 4.0 mit acht parallelen Clients in beiden Messungen mehr gemischte Anfragen als mit einem. Von acht auf 16 fiel der Durchsatz von 953 auf 783 bzw. von 224 auf 90 Anfragen/s. Das p95 stieg in beiden Fällen auf mehr als das Doppelte. Reine Downloads legten dagegen von acht auf 16 Clients in beiden Läufen zu. Acht Clients sind damit ein sinnvoller Ausgangspunkt für die nächste Messung. Eine allgemeine Obergrenze lässt sich daraus nicht ableiten.
* Im 30-Sekunden-Profil brachen beide Versionen beim zweiten Durchgang ein. Das p95 der neuen Architektur stieg dabei von 35 auf 729 ms. Auch 3.9 fiel von 801 auf 111 Anfragen/s zurück. In den beiden schnelleren Läufen begrenzte der Client zeitweise die Starts. Der Unterschied lässt sich keiner einzelnen Ursache zuordnen.
* Die JVM benötigte in der festen Runde für 2.872 Anfragen bei 3.9 rund 9,8 und 10,6 CPU-Sekunden, bei 4.0 rund 16,8 und 17,0. Der beobachtete Heap lag in 4.0 um rund 44 MiB höher. Die Sonde zeigt im zweiten festen 4.0-Durchgang eine Lücke von 2.041 ms. Das beeinträchtigt die Aussagekraft von Spitzenwerten und Häufigkeiten. Die Lücke liegt außerhalb des 30-Sekunden-Profils. Der Treiber markiert künftig Abstände über 500 ms oder weniger als 90 % der geplanten Stichproben mit `sparse`.
* Bei 30 Sekunden Last erfasste die Sonde wartende Anfragen an den Pool bei 4.0 in 25 von 300 und 45 von 295 Stichproben, bei 3.9 in 8 von 299 und 7 von 299. Das sind Momentaufnahmen. Die Dauer einzelner Wartevorgänge bleibt unbekannt. Die gesamte gemessene GC-Zeit lag in diesem Profil je Lauf unter 150 ms.

### Kontrollmessung mit 2.000 Katalogeinträgen

Die [Kontrollmessung](QS-Performance-4.0-Kontrolle.json) wiederholt die feste Last unverändert. Das zusätzliche zeitgesteuerte Profil dauert hier zehn Sekunden. Die beiden ersten Zehn-Sekunden-Profile haben Lücken von 627 bzw. 2.097 ms in der Ressourcenmessung. Alle vier festen Messrunden der Kontrolle haben eine maximale Lücke von unter 170 ms.

| Vergleichspaar | 3.9 CPU-s | 4.0 CPU-s | Mehrbedarf der JVM |
|---|---:|---:|---:|
| 20.000 A | 9,828 | 16,828 | +71,2 % |
| 20.000 B | 10,609 | 16,953 | +59,8 % |
| 2.000 A | 10,125 | 17,359 | +71,4 % |
| 2.000 B | 6,625 | 11,125 | +67,9 % |

Die Kontrolle umfasst 37.639 gewertete Anfragen, die Hauptmessung 67.308. In beiden Größen erreichte der Entwicklungsstand bei acht parallelen Clients in der gemischten Last und bei den Release-Uploads in jedem Paar weniger Durchsatz als 3.9. Im großen Katalog liefert die exakte Suche je nach Lauf eine andere Rangfolge. Aus den unterschiedlichen Rechnerbedingungen lässt sich keine Laufzeitfunktion für das Katalogwachstum bestimmen.

## Prüfung des Datenbankzugriffs

Der Lauf von `qa/flyway.py` mit PostgreSQL 17.12 einschließlich der 116 Prüfungen der Bereinigung war erfolgreich. Die PostgreSQL-Tests prüfen die Zahl der von Hibernate vorbereiteten Statements und die geladenen Entitäten des Entwicklungsstands separat. Sie zählen keine Netzwerkpakete und messen keine SQL-Laufzeiten. In den geprüften Lesepfaden trat keine zusätzliche Abfrage je Treffer auf.

| Pfad | Anzahl | Vorbereitete Statements |
|---|---|---|
| Exakte Dateisuche nach Gruppe, Fragment, Module, Ordner | je 1 und 100 Ergebnisse | 3, 4, 2, 2 |
| Letzte Dateiseite, GAVC-Projektion | 2 bzw. 1.002 Dateien | je 2 |
| Quotenüberwachung | 1, 1.000, 1.001 Repositories | 2, 2, 3 |
| Vollständiges Monitoring, Speicherbilanz | dieselben Größen | 2 bzw. 3 |

[ArtifactJpa](../qa/ArtifactJpa.java) arbeitet mit 501 Modulen und je zwei Dateien. Die Fragmentsuche zählt eine lokale PostgreSQL-Einstellung mit. [MonitoringJpa](../qa/MonitoringJpa.java) prüft auch den Wechsel zum zweiten Block bei 1.001 Repositories. Beide Tests verlangen null zusätzlich geladene Entitäten in diesen Projektionen und prüfen den Rollback.

## Wiederholung

Vorausgesetzt sind der gebaute Entwicklungsstand in `target/depot.jar`, das Archiv `release/Jarbor-3.9.0-windows-x64.zip`, ein JDK 21, Node 24, Python 3.12 und `DEPOT_PG_HOME` mit einem PostgreSQL-17-Verzeichnis. Die lokale Datenbank und die QA-Prüfungen benötigen freie Ports. Die beiden Befehle nacheinander aus dem Projektverzeichnis ausführen. Für jeden Lauf einen neuen Ausgabepfad wählen.

```powershell
python qa/benchmark.py --count 20000 --seconds 30 --output benchmark-run.json
python qa/benchmark.py --count 2000 --seconds 10 --output benchmark-control.json
python qa/flyway.py
```

Der [Treiber](../qa/benchmark.py) erzeugt ein eigenes temporäres Datenverzeichnis und zufällige Zugangsdaten. Die Ergebnisdatei ist erst mit allen vier Durchgängen und erfolgreichem Programmende vollständig. Bei Abbruch bleibt das im Fehlerfall ausgegebene Verzeichnis für die Diagnose erhalten. Vor dem Entfernen prüfen, dass Jarbor und der Testcluster beendet sind.

## Grenzen und nächste Schritte

1. Die Lasten liefen auf einem gemeinsam genutzten Entwicklungsrechner. Zwei Durchgänge je Version und Katalog erlauben keine belastbare Kapazitätsgrenze oder SLA-Zusage. Für die Freigabe die Messung mit getrenntem Lastgenerator auf reservierter Hardware wiederholen, einschließlich Linux und einer längeren Dauerlast mit realer Größenverteilung.
2. Der Test umfasst einen Server mit einer lokalen Datenbank und synthetischen, überwiegend warmen Daten. Remote-Misses, WAN, TLS, parallele Vollauflösungen, Langzeitverhalten und horizontale Skalierung bleiben offen.
3. [BuildPromotion](../jarbor-server/src/main/java/dev/jarbor/builds/BuildPromotion.java) und [ArtifactOperations](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactOperations.java) prüfen beim Freigeben und Kopieren einzelne Dateien. Das Mengenverhalten dieser Schreibpfade separat messen, bevor Prüfungen gebündelt werden.
