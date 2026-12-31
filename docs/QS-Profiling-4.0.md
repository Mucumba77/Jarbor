# Jarbor 4.0 · Performanceanalyse in Schritt 18

**Priorität 1 ist die Zeit unter der Repository-Sperre beim Upload.** Bei acht parallelen Schreibzugriffen auf dasselbe Repository entfielen in 4.0 rund 95 % der kumulierten PostgreSQL-Ausführungszeit auf die Sperrabfrage. Verteilt auf acht Repositories entfielen in der Gegenprobe sämtliche beobachteten Warteproben auf Zeilen- und Transaktionssperren. **Priorität 2 ist der Schreibpfad der Abrufhistorie.** Bei Downloads entfielen 73,5 % der kumulierten PostgreSQL-Ausführungszeit auf die Speicherung der Abrufdiagnose. Diese Anteile beziehen sich jeweils nur auf die erfassten Datenbankbefehle.

Die Freigabeentscheidung aus [Schritt 17](QS-Release-4.0.md) bleibt bestehen. Dieser Schritt ergänzt die Messwerkzeuge und ändert keinen Produktivcode. [Geprüfte Einzelwerte und Stichproben](QS-Profiling-4.0.json) enthalten beide JAR-Hashes, die JVM-Optionen und die Ergebnisse für alle fünf Profile.

## Prüfumgebung und Grenzen

Windows x64, Temurin 21, lokales PostgreSQL 17.12, Node 24, vier für Java sichtbare Prozessoren, G1, 256 bis 768 MiB Heap, zehn Poolverbindungen. Client und Server laufen auf demselben Rechner. Keine erneute Linux-Profilierung. Verglichen wurden dieselben Server-JARs wie in Schritt 17. Jeder Modus erzeugt mit 3.9 einen Katalog von 20.000 Einträgen und kopiert diesen für jeden Lauf. Die Anmeldung erfolgt über eine lokale Admin-Sitzung. Maven-Clients mit Basic-Authentifizierung, Remote-Quellen und TLS können andere Kosten verursachen.

Die Hauptprofile messen nach Aufwärmen 16.384 GETs auf dasselbe 64-KiB-Artefakt mit 16 parallelen Clients und 2.048 PUTs verschiedener 64-KiB-Artefakte mit acht Clients. Die feste Arbeitsmenge nutzt keinen Durchsatzdeckel. Die Messfenster sind länger als die kurzen GET- und PUT-Phasen aus Schritt 17. Die dortige gemischte Last ist ein eigener Test.

- Kontrolllauf und Java Flight Recorder (JFR) jeweils in der Reihenfolge 3.9, 4.0, 4.0, 3.9. Im Kontrolllauf bleibt nur die gemeinsame JVM-Ressourcensonde aktiv.
- Separates Datenbankprofil je Version mit PostgreSQL-Zählern und bei 4.0 zusätzlich Hibernate Statistics. Zwei weitere Profile untersuchen die Verteilung auf ein und acht Repositories, einmal ohne und einmal mit PostgreSQL-Zählern.
- Insgesamt 14 Läufe mit 200.704 gewerteten Anfragen. Alle 41.836 Datei-Nachprüfungen einschließlich der Aufwärmdaten bestanden. Status, ETag, Inhalt, SHA-256, Dateizahl, Bereitschaft und sauberer Stopp wurden geprüft. Keine als lückenhaft markierten Ressourcenfenster und keine gemeldeten JFR-Datenverluste.

## Kontrolllauf ohne JFR und Datenbankstatistik

Je Zeile stehen die Einzelwerte der beiden Wiederholungen und die durchschnittliche CPU-Zeit des Java-Prozesses. PostgreSQL und Client sind in der CPU-Zeit nicht enthalten.

| Last | Version | Anfragen/s | p95 in ms | JVM-CPU in ms/Anfrage |
| --- | --- | ---: | ---: | ---: |
| GET × 16 | 3.9 | 3.275 / 2.717 | 9,39 / 11,32 | 1,50 |
| GET × 16 | 4.0 | 2.484 / 2.571 | 12,91 / 14,03 | 2,39 |
| PUT × 8 | 3.9 | 878 / 767 | 11,74 / 14,09 | 4,74 |
| PUT × 8 | 4.0 | 213 / 472 | 64,75 / 25,85 | 10,06 |

Die 4.0-Uploads streuten stark. Die beiden Fenster dauerten 9,62 und 4,34 Sekunden. In beiden Durchgängen benötigte 4.0 mehr CPU und hatte höhere p95-Werte. Zwei Wiederholungen reichen für keine präzise Kapazitätsprognose.

## Java Flight Recorder

| Geschätzte Allokation pro Anfrage | 3.9 | 4.0 | Änderung |
| --- | ---: | ---: | ---: |
| GET | 106,8 KiB | 174,6 KiB | +63 % |
| PUT | 211,3 KiB | 363,8 KiB | +72 % |

Die Zahlen verwenden das Gewicht von `ObjectAllocationSample`. Sie schätzen die neu zugewiesenen Bytes, unabhängig von deren Lebensdauer. Die 3.9-Uploads lieferten nur 77 bzw. 48 Java-Ausführungsstichproben. Daher erfolgt keine prozentuale CPU-Zuordnung zu einzelnen Methoden.

- GET in 4.0. Der nächste klassifizierte Stackframe lag für rund 32–36 KiB je Abruf in Spring Security, für 35–37 KiB im PostgreSQL-Treiber und für 27–29 KiB in Hibernate. Bei Hibernate fallen Parameter-Metadaten und Parameterbindungen auf. Mit Hibernate im Stack und ohne davorliegenden JDBC- oder Pool-Frame führten rund 14,5–15,4 KiB je Abruf über `RetrievalQueriesImpl.append`.
- PUT in 4.0. Der nächste klassifizierte Frame lag für 102–117 KiB je Upload im PostgreSQL-Treiber und für 77–78 KiB in Hibernate. Der Veröffentlichungspfad und die Quotenabfrage sind geeignete Messpunkte. Bei Socket-Leseereignissen ab 2 ms entfielen in beiden 4.0-Läufen über 99 % der summierten Dauer auf Aufrufe über `RepositoryPersistence.guard`. Bei 3.9 zeigt `Catalog.guard` denselben Mechanismus.
- Stack-Zuordnung ist ein Indiz. Verschachtelte Aufrufe überlappen sich und ihre Anteile dürfen nicht addiert werden. Summierte Blockierzeiten mehrerer Threads können die Dauer des Versuchs übersteigen.

## Hibernate und Spring Data JPA

| Hibernate-Zähler für 4.0 | GET × 16 | PUT × 8 |
| --- | ---: | ---: |
| Vorbereitete Statements | 65.562 | 24.601 |
| Geöffnete Sessions | 65.562 | 10.257 |
| Transaktionen | 16.384 | 4.098 |
| Geladene Entitäten / zusätzliche Fetches | 0 / 0 | 1 / 0 |
| Flushes | 0 | 2.049 |
| Abfrageplan-Treffer / Fehlzugriffe | 98.352 / 0 | 36.902 / 8 |

Je GET gibt es vier fachliche Statements für Konto, Repository, Datei und Abrufhistorie. Je PUT sind es rund zwölf vorbereitete Statements, fünf Sessions und zwei Transaktionen. Die Zähler umfassen Hintergrundaufgaben, darunter ein geladenes `MonitorPolicyEntity`. Eine Session entspricht keiner neu aufgebauten physischen Datenbankverbindung. Keine Hinweise auf ein N+1-Problem oder einen überlasteten Hibernate-Abfrageplan-Cache in diesen Zugriffspfaden. Für 3.9 gibt es keine Hibernate-Zähler.

## PostgreSQL

Die Sonde aktiviert `pg_stat_statements`, Planungs- und I/O-Messung nur in gestoppten Wegwerfkopien, prüft das Datenverzeichnis und schließt eigene Abfragen aus. Sie bildet Differenzen ohne globalen Reset. Ein Reset oder verdrängte Einträge führen zum Abbruch. Die SQL-Fenster schließen die HTTP-Fenster ein und enthalten bis zu 177 ms Vor- und Nachlauf einschließlich Vorbereitung der PUT-Daten. Erfasst wird eine Messung pro Version. PostgreSQL-Zeiten umfassen auch Sperrwarten und sind keine End-to-End-Zeiten.

| Kumulierte Ausführungszeit | 3.9 | 4.0 |
| --- | ---: | ---: |
| GET gesamt | 2.822 ms | 4.134 ms |
| Davon Abrufhistorie | 1.984 ms | 3.039 ms |
| PUT gesamt | 12.530 ms | 21.411 ms |
| Davon Repository-Zeile mit FOR UPDATE | 11.390 ms | 20.375 ms |
| PUT ohne diese Abfrage | 1.141 ms | 1.036 ms |

Die Abrufhistorie erklärt rund 80 % der zusätzlichen erfassten SQL-Ausführungszeit beim GET. PostgreSQL erfasste in 4.0 zusätzlich ein BEGIN pro Abruf. Die Aufzeichnung von Steuerbefehlen ist unvollständig, insbesondere für COMMIT. Die gesamte Planungszeit blieb in jedem Hauptfenster unter 11 ms. Die Uploads zeigen vor allem eine längere Sperrabfrage. Der reine Artefakt-Upsert dauerte kumuliert rund 619 statt 686 ms.

## Gegenprobe zur Repository-Sperre

Acht feste Clients schreiben pro Fenster 1.024 neue Release-Pfade. Die Reihenfolge lautet ein, acht, acht und ein Repository. Jedes Fenster erhält frische Ziele und 128 Aufwärm-Uploads. Bei acht Repositories schreibt pro Repository genau ein Client. Die Laufzeitwerte stammen aus dem Versuch ohne PostgreSQL-Profilierung, die Datenbankwerte aus einer separaten Wiederholung.

| Version | Repositories | Ø PUT/s | Ø Lauf-p95 | Ø Sperrabfrage | Lock-Stichproben |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3.9 | 1 | 702 | 14,46 ms | 4,224 ms | 317 |
| 3.9 | 8 | 786 | 12,95 ms | 0,030 ms | 0 |
| 4.0 | 1 | 469 | 23,02 ms | 9,684 ms | 713 |
| 4.0 | 8 | 653 | 15,64 ms | 0,032 ms | 0 |

Die Stichproben summieren `Lock.tuple` und `Lock.transactionid` bei der Sperrabfrage über beide Fenster. Die Sonde liest aktive Backends mit 25 ms Pause. Mehrere Backends können im selben Durchgang warten. Null Treffer schließen kurze Wartezeiten nicht aus. In beiden Varianten wurde die Sperrabfrage exakt einmal je PUT ausgeführt. Die Verteilung erhöht in 4.0 den mittleren Durchsatz um rund 39 %. Auch Cache- und Indexlokalität sowie der wachsende Datenbestand ändern sich. Das Ergebnis belegt Konkurrenz auf derselben Repository-Zeile, erklärt aber nicht den gesamten Abstand zu 3.9.

## Empfehlung für Schritt 19

1. Zunächst die Dauer zwischen Erwerb der Repository-Sperre und Commit getrennt vom Warten messen. Den aktuellen Quotenwert direkt mit der gesperrten Zeile abfragen und die zusätzliche Abfrage im kritischen Abschnitt einsparen, sofern das Quotenverhalten identisch bleibt. Rechte nach dem Streaming, Reservierungen, Versionsschutz, Quoten und Audit atomar halten.
2. In einem separaten Vergleich den Bindungsaufwand von `RetrievalQueriesImpl.append` sowie die Transaktionsgrenzen der Abrufhistorie untersuchen. Vollständigkeit der Diagnose, Kapazitätsgrenze und Rollback prüfen. Keine ungesicherte asynchrone Auslagerung.
3. Erst danach die Zuordnung der Allokationen zu Spring Security und JDBC weiter auflösen. Dieselben Kontrollläufe, parallele Erstablage, konkurrierende Quotenänderung, Rechteentzug und Rollback sowie den plattformübergreifenden Vergleich aus Schritt 17 wiederholen.

## Reproduktion

Vom Repository-Stamm mit JDK 21, Node 24, Python 3.12, lokalem PostgreSQL 17 mit pg_stat_statements, freiem Port 55438 und gesetztem `DEPOT_PG_HOME`. Voraussetzung sind das geprüfte `target/depot.jar` und das originale Windows-Archiv 3.9.0. Ein frisches Verzeichnis pro Modus verwenden, die Tests nacheinander starten und die Dateizeitstempel der Markierungen erhalten.

```text
python qa/profiling/run.py control tmp/profile/control
python qa/profiling/run.py jfr tmp/profile/jfr
python qa/profiling/summarize.py tmp/profile/jfr
python qa/profiling/run.py db tmp/profile/db
python qa/profiling/run.py locks tmp/profile/locks
python qa/profiling/run.py locks-db tmp/profile/locks-db
python qa/profiling/evidence.py tmp/profile tmp/profile/results.json
```

Nach der Erweiterung bestand auch der bisherige Standardbenchmark mit 2.000 Katalogeinträgen und zehn Sekunden Last je Lauf. Alle vier Durchgänge bestätigten jeweils 394 Dateien, parallele Erstablagen und Bereitschaft ohne Lastfehler. Die nachträglich ergänzte Zeitbegrenzung des Phasenwechsels wurde separat mit korrektem und falschem Signal geprüft.

Die lokalen Rohdaten liegen in `tmp/step18`. JFR-Dateien, Hibernate-Abfragetexte und private Testverzeichnisse gehören nicht in die Veröffentlichung. Die [Auswertung](../qa/profiling/evidence.py) übernimmt nur Zähler, Methodennamen und bereinigte SQL-Strukturen.
