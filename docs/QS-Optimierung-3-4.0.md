# Jarbor 4.0 · Gezielte Optimierung in Schritt 19

**Ergebnis.** Die JVM weist beim Upload geschätzt 16,3 % und beim Download 10,9 % weniger Speicher zu. In den Kontrollserien lag der mittlere Upload-Durchsatz 17,4 % höher, der Download-Durchsatz war nahezu unverändert. Die Zeit vom Ende der Sperrabfrage bis zum Commit sank im Datenbankprofil nicht. Die [Produktionsfreigabe](QS-Release-4.0.md) bleibt offen.

## Umfang

Die [Analyse aus Schritt 18](QS-Profiling-4.0.md) zeigte hohe Kosten im Schreibpfad der Abrufhistorie und Konkurrenz auf der Repository-Zeile. Hier werden zwei Builds von 4.0.0 auf demselben Windows-Rechner verglichen. Die SHA-256-Werte stehen in den [Messdaten](QS-Optimierung-3-4.0.json). `before` bezeichnet den unveränderten Kandidaten aus Schritt 17, `after` den optimierten Build. Die Archive aus Schritt 17 bleiben historische Prüflinge.

### Was sich geändert hat

- Die [Repository-Abfragen](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryStore.java) liefern die aktuelle 64-Bit-Quote mit der gesperrten Zeile. Die Instanz- und Revisionsprüfung sowie die Sperrmodi bleiben bestehen. Die separate Quotenrevision kann sich unabhängig von der Konfiguration ändern. Ein fehlender Treffer bleibt ein Konflikt, der Grenzwert 0 bedeutet unbegrenzt.
- [Storage](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java) ermittelt die Maven-Koordinaten vor der Sperre und serialisiert sie ohne JSON-Zwischenbaum. Die Prüfung nach der endgültigen Verknüpfung bleibt vor dem Audit. Bei gesetzter Quote zählt weiterhin der tatsächliche Bestand unter Sperre. Ein Fehler führt zum Rollback. Die Vorprüfung behält den gemeinsamen Datenbanksnapshot und benötigt höchstens zwei skalare Abfragen. Eine zusätzliche Abfrage auf eine aktive Quote hätte bei gesetztem Limit die Zahl auf drei erhöht.
- Für Upload und Download werden höchstens 16 Puffer à 64 KiB zur Wiederverwendung aufbewahrt. Sind alle ausgeliehen, wird ein zusätzlicher Puffer angelegt. Jeder Puffer wird auch nach Fehlern geleert. Der Pool begrenzt die vorgehaltenen Daten auf 1 MiB. Während gleichzeitig laufender Übertragungen kann der tatsächliche Bedarf höher ausfallen.
- [Abrufhistorie](../jarbor-server/src/main/java/dev/jarbor/maven/internal/persistence/RetrievalQueriesImpl.java) verwendet eine auf `retrievals` begrenzte Hibernate-Synchronisierung. Die 19 benannten Parameter sowie das atomare Einfügen und Bereinigen anhand der erzeugten ID bleiben erhalten. Keine Änderung an Aufbewahrung, Zugriffsrechten, Prüfsummen, Audit oder Datenbankschema.
- Eine zuerst getestete Variante bündelte die Textfelder in einem PostgreSQL-Array. Im ersten Datenbankpaar brauchte die Abrufabfrage 171 statt 160 µs je Download. Über die Profile hinweg war kein robuster Vorteil erkennbar. Die Variante wurde verworfen. Sie ist nicht Teil der folgenden Vergleichszahlen.

## Messaufbau

Wie in Schritt 18 mit Java 21 und PostgreSQL 17.12. Pro Modus eigener Katalog mit 20.000 Einträgen und pro Lauf eine eigene Kopie. Je Hauptlauf nach dem Aufwärmen 16.384 GETs mit 16 parallelen Clients und 2.048 PUTs mit acht Clients, je 64 KiB. Authentifizierung über lokale Admin-Sitzung. JVM-Statistiken messen die Server-JVM, ohne PostgreSQL und Client. Die Laufmittel gewichten jeden Durchgang gleich. Die p95-Angaben sind Mittelwerte der p95-Werte je Lauf.

### Vorher und nachher

Zwei Kontrollserien in der Reihenfolge ABBA und BAAB (A = vorher, B = nachher) ohne JFR und Datenbankstatistik. Die Spalten zeigen die einzelnen Läufe in zeitlicher Reihenfolge pro Build. Die Schätzung der Allokationen stammt aus einer separaten JFR-Serie ABBA und verwendet das Gewicht der Allokationsstichproben.

| Messwert | Vorher einzeln | Nachher einzeln | Ø vorher | Ø nachher | Änderung |
| --- | ---: | ---: | ---: | ---: | ---: |
| GET · Anfragen/s | 2524,92 / 2631,88 / 2167,10 / 2331,66 | 2513,78 / 2683,26 / 2033,39 / 2347,02 | 2413,89 | 2394,36 | -0,81 % |
| GET · p95 (ms) | 13,78 / 13,49 / 15,88 / 13,84 | 12,97 / 12,62 / 15,43 / 14,10 | 14,25 | 13,78 | -3,28 % |
| GET · JVM-CPU (ms/Anfrage) | 2,39 / 2,44 / 2,67 / 2,58 | 2,32 / 2,32 / 2,75 / 2,53 | 2,52 | 2,48 | -1,52 % |
| GET · Allokationen (KiB/Anfrage) | 172,96 / 174,32 | 152,72 / 156,55 | 173,64 | 154,64 | -10,95 % |
| PUT · Anfragen/s | 494,58 / 501,26 / 401,78 / 406,35 | 527,14 / 506,56 / 510,72 / 573,41 | 450,99 | 529,46 | 17,40 % |
| PUT · p95 (ms) | 22,23 / 21,62 / 28,03 / 25,00 | 28,35 / 20,37 / 22,94 / 19,19 | 24,22 | 22,71 | -6,22 % |
| PUT · JVM-CPU (ms/Anfrage) | 7,92 / 7,74 / 9,93 / 9,18 | 7,23 / 8,76 / 8,07 / 7,35 | 8,69 | 7,85 | -9,64 % |
| PUT · Allokationen (KiB/Anfrage) | 359,24 / 350,24 | 311,14 / 282,40 | 354,74 | 296,77 | -16,34 % |

Der PUT-Durchsatz stieg in der ersten Kontrollserie um 3,8 % und in der zweiten um 34,2 %. Das Mittel der PUT-p95-Werte verschlechterte sich in der ersten Serie um 11,1 % und verbesserte sich in der zweiten. Die kürzeren Kontrollfenster mit frischen Repositories und fest zugeordneten Clients zeigten bei einem gemeinsamen Ziel sogar einen Rückgang von 399 auf 344 PUT/s, bei acht Zielen von 577 auf 512 PUT/s. Diese Profile verwenden je Version nur eine JVM mit vier kurzen Fenstern. Die Werte hängen erkennbar von Aufwärmung, Last und Reihenfolge ab. Ein allgemeiner Geschwindigkeitsgewinn oder eine Kapazitätsgarantie lässt sich daraus nicht ableiten.

### Hibernate und PostgreSQL

Die zusätzliche [QS-Sonde](../qa/profiling/BenchmarkHibernate.java) instrumentiert nur die Test-JVM. Sie misst den Aufruf von `RepositoryPersistence.guard` und die Zeit ab dessen Rückkehr bis zum Spring-Callback `afterCommit` derselben Transaktion. Beide Builds lieferten je 2.048 erfolgreiche Messungen. Die erste Dauer umfasst auch Aufruf- und JDBC-Kosten. Die zweite beginnt erst nach Rückgabe der Abfrage und endet nach dem Commit. Sie ist eine Näherung für den kritischen Abschnitt. Die Zeiten dürfen nicht zur PostgreSQL-Ausführungszeit addiert werden.

| Hauptprofil, je ein Lauf | Vorher | Nachher |
| --- | ---: | ---: |
| Separate Quotenabfragen je 2.048 PUTs | 4.096 | 2.048 |
| Hibernate-Statements inklusive Hintergrundarbeit je PUT-Fenster | 24.604 | 22.553 |
| PostgreSQL FOR UPDATE je PUT einschließlich Warten | 11,160 ms | 10,577 ms |
| Guard-Aufruf in Java je PUT | 11,404 ms | 10,854 ms |
| Rückkehr bis afterCommit je PUT | 2,442 ms | 2,497 ms |
| Abrufhistorie in PostgreSQL je GET | 161,0 µs | 168,1 µs |

GET benötigt weiterhin vier fachliche Statements. Der Abfrageplan-Cache hatte bei GET keine und bei PUT in beiden Versionen acht Fehlzugriffe. Der JFR-Schätzwert für Allokationen im Hibernate-Pfad über `RetrievalQueriesImpl.append` ohne davorliegenden Treiber- oder Pool-Frame sank um rund 28 %. Die Datenbankausführung der Abrufhistorie war im Einzelvergleich rund 4,4 % langsamer. Ein Gewinn bei den Datenbankkosten ist hier nicht belegt.

In der separaten PostgreSQL-Gegenprobe fiel beim optimierten Build die mittlere SQL-Dauer der Sperrabfrage von 14,135 ms für ein gemeinsames Repository auf 0,065 ms für acht getrennte Repositories. Die Zahl der beobachteten Zeilen- und Transaktionssperren sank von 1.024 Stichproben auf null. Auch der alte Build zeigte diesen Effekt (19,397 bzw. 0,068 ms). Konkurrierende Veröffentlichungen im selben Repository bleiben ein Engpass. Der Schutz vor konkurrierenden Änderungen bleibt bestehen.

## Abnahme und Reproduktion

- 272 reguläre Maven-Tests und 16 PostgreSQL-Integrationstests ohne Auslassungen. Modul- und Abdeckungsprüfung bestanden. Die Serverschicht erreicht 50,52 % Zeilen- und 38,70 % Zweigabdeckung.
- Flyway, Rücksicherung und JPA einschließlich Quoten > 2 GiB, veralteter Instanz und Revision, Sperren mit zweiter Verbindung, Abrufhistorie mit 100.001 Datensätzen, Rollback und 122 Bereinigungsprüfungen bestanden.
- 766 HTTP-Prüfungen für Eigenschaften, Snapshots, Abrufdiagnose, Berechtigungen, Zugriff und Repositories sowie fünf Wellen mit je acht parallelen Erstablagen bestanden. Der Puffertest prüft auch den Abbruch von Upload und Download.
- Die endgültige Profilserie umfasst 18 Läufe, 274.432 gewertete Requests und 51.156 erfolgreiche Datei-Nachprüfungen einschließlich der Aufwärmdaten. Keine lückenhaften Ressourcenfenster. Version 3.9 diente ausschließlich zum Anlegen des gemeinsamen Katalogs. Ein erneuter Linux- und 3.9-Vergleich sowie längere Lasttests stehen in Schritt 20 an.

Die Voraussetzungen aus [Schritt 18](QS-Profiling-4.0.md) gelten weiter. Als Baseline das unveränderte Server-JAR des Kandidaten aus Schritt 17 verwenden. Für die Wiederholung leere Zielverzeichnisse verwenden. Die Auswertung vergleicht beide JAR-Hashes mit den tatsächlichen Dateien. Die unverdichteten lokalen Protokolle liegen unter `tmp/step19`, die endgültigen Messungen unter `tmp/step19/final`.

```text
python qa/profiling/run.py control tmp/profile19/control --baseline-jar tmp/step19/before.jar
python qa/profiling/run.py db tmp/profile19/db --baseline-jar tmp/step19/before.jar
python qa/profiling/run.py jfr tmp/profile19/jfr --baseline-jar tmp/step19/before.jar
python qa/profiling/run.py locks tmp/profile19/locks --baseline-jar tmp/step19/before.jar
python qa/profiling/run.py locks-db tmp/profile19/locks-db --baseline-jar tmp/step19/before.jar
python qa/profiling/run.py control tmp/profile19/reverse --reverse-control --baseline-jar tmp/step19/before.jar
python qa/profiling/summarize.py tmp/profile19/jfr
python qa/profiling/evidence.py tmp/profile19 tmp/profile19/results.json --baseline-jar tmp/step19/before.jar
```
