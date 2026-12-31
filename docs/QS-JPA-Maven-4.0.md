# Jarbor 4.0 · Maven mit Hibernate und Spring Data JPA

Der fünfte umgestellte Fachbereich ist `dev.jarbor.maven`. Das Paket verwaltet die Tabelle `retrievals`. Repositories, Identitäten und Artefakte bleiben in ihren jeweiligen Fachbereichen. Die HTTP-Schnittstellen, das Format der gespeicherten Diagnose und das Flyway-Schema bleiben unverändert.

## Abruf und Auswertung

- [MavenController](../jarbor-server/src/main/java/dev/jarbor/maven/MavenController.java) erfasst den Auflösungsweg. Erst nach der Übertragung lässt [Retrievals](../jarbor-server/src/main/java/dev/jarbor/maven/Retrievals.java) die Diagnose speichern. Ein Fehler beim Schreiben darf das Ergebnis des Abrufs nicht verändern.
- [RetrievalStore](../jarbor-server/src/main/java/dev/jarbor/maven/internal/persistence/RetrievalStore.java) speichert den Eintrag und entfernt die um 100.000 Positionen ältere ID in einer Transaktion. Eine native PostgreSQL-Anweisung mit `INSERT … RETURNING` benutzt dafür die tatsächlich vergebene ID. Das vermeidet einen zweiten Datenbankaufruf und funktioniert bei parallelen Schreibzugriffen.
- [RetrievalQueriesImpl](../jarbor-server/src/main/java/dev/jarbor/maven/internal/persistence/RetrievalQueriesImpl.java) verwendet Hibernate Criteria. Die globale Grenze von 30 Kalendertagen und 100.000 ID-Positionen gilt vor sämtlichen Benutzerfiltern. Lücken in der Sequenz werden nicht aufgefüllt. Die stündliche Bereinigung löscht die außerhalb dieser Grenzen verbliebenen Zeilen gesammelt. PostgreSQL-Ausdrücke für Kalenderintervalle und JSONB sind auf die Persistenz beschränkt.
- Der [Controller](../jarbor-server/src/main/java/dev/jarbor/maven/RetrievalController.java) schützt [Liste und Export](Abrufdiagnose-API.md) mit Method Security. Der Dienst prüft die Administratorrolle und validiert die Filter. `source` berücksichtigt die tatsächlich beitragenden Quellen. Der Cursor bleibt eine dezimale Zeichenfolge, auch oberhalb der sicheren Ganzzahlgrenze von JavaScript.
- Die [Leistungsübersicht](../jarbor-server/src/main/java/dev/jarbor/operations/Performance.java) erhält über den Maven-Dienst die Summen und höchstens fünf langsame Abrufe ohne Pfade oder Identitäten. Sie verwendet denselben sichtbaren Verlauf sowie ein Zeitfenster von 60 Minuten für GET und HEAD. Nur 2xx-Antworten zählen für die vier Cache-Kategorien. Für die Latenz ab 1.000 ms zählen auch Fehler. Die Abfragen teilen sich den Datenbankstand der Übersicht. Die POM-Indexabfragen im Betriebspaket gehören zu einem anderen Fachbereich.

## Lokale QS unter Windows

JDK 21, Maven 3.9.9, Spring Boot 4.2.1, Hibernate 7.4.18.Final, PostgreSQL 17.12 und Node.js 24. Die Läufe verwendeten isolierte Testdaten und lokale HTTPS-Quellen.

| Prüfung | Ergebnis |
| --- | --- |
| `mvn clean verify` und [Modulprüfung](../qa/modules.py) | Alle fünf Maven-Module gebaut. 187 Tests in vier Java-Modulen bestanden, kein Test übersprungen. Der Bytecode von `dev.jarbor.maven` enthält keine direkten JDBC-Zugriffe. JPA und Hibernate sind auf `internal.persistence` begrenzt. |
| [Vergleich der Abrufdiagnose](../qa/retrievals.mjs) und [lokales HTTPS](../qa/remote.mjs) | Je 222 und 100 HTTP-Prüfungen vor und nach der Umstellung. Einschließlich Quellenwechsel, Zusammenführung, Snapshots, Prüfsummen, 304, wörtlicher Suche, Cursor, Rechteentzug und Export. |
| [Leistung](../qa/performance.mjs) | Im Vergleichslauf je 134 Abrufe mit 51 Cache-Treffern, acht Remote-Abrufen, drei Offline-Abrufen und einem veralteten Treffer. Im separaten Neustartlauf stimmten vorher und nachher alle 174 Abrufe mit dem Verlauf überein. |
| [Parallele Veröffentlichung](../qa/concurrent-publish.mjs) und [Maven-Katalog](../qa/maven-catalog.mjs) | Fünf Durchgänge mit je acht parallelen Erstablagen, korrekten Prüfsummen und ohne Dateireste. 2.500 Module über alle Ergebnisseiten ohne Duplikate. |
| Weitere HTTP-Verträge | 854 Prüfungen für Zugriff, Snapshots, Maven-Suche, Eigenschaften, Berechtigungen und Artefakte. Zusätzlich 197 Prüfungen der Auswirkungsanalyse und 19 Pflichtaufrufe des CI-Profils. |
| [Aufbewahrung](../qa/RetrievalRetention.java) und [Kennzahlen](../qa/RetrievalMetrics.java) | Bei 100.001 Datensätzen blieben 100.000 erhalten. Exakte Altersgrenze, Ablauf eine Sekunde später, ID-Lücken, Cursor über 2⁵³, Zeitfenster und Sortierung der fünf langsamsten Abrufe geprüft. Je eine Anweisung pro Schreiben, Seite, Export und Bereinigung. |
| [PostgreSQL-Integration](../qa/flyway.py) | Migration, Neustart, Wiederherstellungsformate 1 bis 6, ungültige Sicherungen, fünf JPA-Vertragstests und 99 Prüfungen zur Bereinigung bestanden. Eine erschöpfte temporäre Sequenz erzeugte gezielt einen Schreibfehler. Der Diagnosedienst kehrte ohne Ausnahme zurück. Die betroffene Testtransaktion wurde zurückgerollt. |
| [Maven-Auflösung](../qa/resolution.mjs) | 21 Offline-Vergleiche mit Maven 3.9.9 und `dependency:tree` sowie 236 HTTP-Prüfungen zur Auflösung bestanden. |
| Manueller Fehlertest am lokalen Testserver | Ein Testtrigger verhinderte das Speichern der Diagnose. Der Client erhielt HTTP 200 und exakt dieselben Bytes wie zuvor. Der Export des fehlenden Eintrags lieferte 404. Nach Entfernen des Triggers war der nächste Abruf wieder exportierbar. |

Die [CI](../.github/workflows/qa.yml) ruft die lokale HTTPS-Prüfung jetzt über die Abrufdiagnose auf. Die Zahl der HTTP-Aufrufe kann je nach Wartezeit für das Speichern variieren. Die aufgeführten Werte beziehen sich auf die Vergleichsläufe. Der Windows-Test verwendete ein lokal gebautes JAR. Linux und GitHub Actions wurden für diesen Schritt nicht ausgeführt.
