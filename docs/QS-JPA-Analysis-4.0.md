# Jarbor 4.0 · Analyse mit Hibernate und Spring Data JPA

Mit `dev.jarbor.analysis` verwenden sieben der zehn Serverbereiche JPA. Das Modul besitzt die Tabelle `pom_worker`. Die abgeleiteten POM-Daten verbleiben in der Tabelle `artifacts` der Artefaktverwaltung. Das Schema, die Sicherungsformate und die HTTP-Verträge bleiben erhalten. Flyway benötigt keine weitere Migration.

## Zuständigkeiten

- [PomWorkerControl](../jarbor-server/src/main/java/dev/jarbor/analysis/PomWorkerControl.java) verwaltet die Pause über das [Spring-Data-Repository](../jarbor-server/src/main/java/dev/jarbor/analysis/internal/persistence/PomWorkerStore.java). Der bedingte Schreibzugriff und die Protokollierung laufen in derselben administrativen Transaktion. Wiederholte Anfragen mit demselben Zustand erzeugen keinen weiteren Audit-Eintrag.
- [PomUsageIndex](../jarbor-server/src/main/java/dev/jarbor/analysis/PomUsageIndex.java) prüft den Pausenstatus vor jedem Stapel mit bis zu 64 POMs. Die Dokumente werden außerhalb der Schreibtransaktion gelesen und ausgewertet. Das Speichern der Ergebnisse bleibt an Prüfsumme, Dateigröße und Indexzustand gebunden.
- [ArtifactUsageIndex](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactUsageIndex.java) stellt der Analyse typisierte Ergebnisse bereit. Das Monitoring liest die globale Abdeckung. Bei der Verwendungs- und Auswirkungsanalyse gelten die sichtbaren physischen Repositories, Pfadfreigaben, Gruppenfilter und privaten Gruppen. Eine leere Freigabeliste ergibt null Treffer.
- Die [Auswirkungsanalyse](../jarbor-server/src/main/java/dev/jarbor/analysis/ArtifactImpact.java) fragt die Build-Verwendung direkt beim Build-Dienst ab. Nach der Modellauswertung werden Rechte, Quellenkonfiguration und ausgewählte Eingaben erneut außerhalb der ursprünglichen Lesetransaktion kontrolliert.

## Abfragen im POM-Index

Die [Persistenz](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/PomQueries.java) verwendet Hibernate Criteria für Abdeckung, Trefferzahl und Seiten. PostgreSQL-Ausdrücke prüfen JSONB-Inhalte und liefern sortierte, eindeutige Scopes. Zwei native JPA-Abfragen übernehmen die Rangfolge der Fundorte und das geordnete Lesen der Abhängigkeiten aus JSONB. Sie verwenden gebundene Parameter.

| Abfrage | Vertrag |
| --- | --- |
| [Fundorte](../jarbor-server/src/main/java/dev/jarbor/analysis/Dependencies.java) | Eine Abfrage für die aufgelösten Koordinaten eines Knotens. Pro sichtbarem Repository gewinnt die neueste POM. Das bevorzugte Repository steht zuerst. Der neunte Treffer signalisiert weitere Fundorte. |
| [Direkte Verwendung](../jarbor-server/src/main/java/dev/jarbor/analysis/ArtifactUsage.java) | Gruppe, Artefakt, Version, Erweiterung und Klassifizierer müssen stimmen. Ältere Deklarationen bleiben während der Neuindizierung sichtbar. Eine Zählung braucht eine Abfrage, eine belegte Ergebnisseite zusätzlich eine zweite. |
| [Transitive Verwendung](../jarbor-server/src/main/java/dev/jarbor/analysis/TransitiveUsage.java) | Nur Indexformat 2 enthält die benötigten Angaben zu Ausschlüssen und optionalen Abhängigkeiten. Der letzte Schritt vergleicht die vollständige Dateiidentität. Zwischenschritte verwenden Gruppe, Artefakt und Version. Der Hibernate-Stream wird innerhalb der Lesetransaktion geschlossen, auch beim Erreichen einer Grenze. |

Die Rückwärtssuche verarbeitet jeweils bis zu 32 Module und liest Datenbankzeilen in Gruppen von 16. Sie begrenzt die Arbeit auf acht Ebenen, 2.048 Module, 8.192 Kanten, 32.768 Pfadbesuche und 8 MiB serialisierte Deklarationen. Ein zusätzlich angeforderter Treffer macht eine abgeschnittene Ergebnismenge erkennbar.

## Lokale QS unter Windows

JDK 21, Maven 3.9.9, Spring Boot 4.2.1, Hibernate 7.4.18.Final, PostgreSQL 17.12 und Node.js 24. Für JDBC und JPA wurden getrennte Instanzen mit eigenen Datenverzeichnissen verwendet.

- `mvn clean verify` hat alle fünf Maven-Module gebaut. Alle 188 Java-Tests bestanden. Die [Modulprüfung](../qa/modules.py) schließt direkte JDBC-Zugriffe in `dev.jarbor.analysis` und Zugriffe anderer Fachbereiche auf dessen interne Persistenz aus.
- Der [PostgreSQL-Vertrag](../qa/AnalysisJpa.java) prüft den Rollback von Pausenstatus und Audit, das Altformat, die leere Rechteauswahl, die eindeutige Scope-Liste, die Reihenfolge der Deklarationen und Fundorte sowie die Anzahl der Hibernate-Abfragen.
- Der [Flyway-Lauf](../qa/flyway.py) prüfte die Migration, Wiederherstellungsformate 1 bis 6, ungültige Sicherungen, die sieben JPA-Fachbereiche und 99 Fälle zur Bereinigung.
- Im separaten Vergleich mit 30.000 zusätzlichen synthetischen Haupt-POMs mit jeweils einer fremden Abhängigkeit blieb die Trefferzahl für das Testziel bei zwei sichtbaren direkten Verwendungen. Nach `ANALYZE artifacts` zeigte `EXPLAIN (ANALYZE, BUFFERS)` für die direkte Ergebnisseite und die erste Stufe der Rückwärtssuche jeweils einen `Bitmap Index Scan` auf `pom_dependencies`. Gemessen wurden 0,481 ms und 0,386 ms reine SQL-Ausführungszeit. Das sind Einzelmessungen in der lokalen Testdatenbank. Die Planwahl hängt vom Datenbestand und der Selektivität ab.
- Die [Transitivitätsprüfung](../qa/transitive.mjs) lieferte bei elf POMs mit 54.796 möglichen Pfaden sieben eindeutige Treffer. Beim Erreichen der 8-MiB-Grenze stimmten die ersten 87 von 100 Verweisen mit dem bisherigen Ergebnis überein.
- Der [Rückstandstest](../qa/usage-backlog.mjs) verarbeitete 150 POMs, kopierte sie atomar in ein zweites Repository und prüfte den vollständigen Zielindex mit Seitengrößen 10 und 100.

### HTTP-Vergleich

| Test | JDBC | JPA |
| --- | ---: | ---: |
| [POM-Abhängigkeiten](../qa/dependencies.mjs) | 123 | 123 |
| [Verwendungsanalyse](../qa/usage.mjs) | 248 | 248 |
| [Indirekte Verweise](../qa/transitive.mjs) | 424 | 419 |
| [POM-Quelltext](../qa/pom-source.mjs) | 131 | 131 |
| [Indexrückstand](../qa/usage-backlog.mjs) | 215 | 213 |
| [Auswirkungsanalyse](../qa/impact.mjs) | 199 | 204 |
| [Maven-Auflösung](../qa/resolution.mjs) | 236 | 236 |

Beide Stände bestanden alle aufgeführten Testfälle. Die Zahlen geben die Anzahl der HTTP-Aufrufe an. Die Tests fragen den Fortschritt im Hintergrund laufender Aufgaben wiederholt ab. Dadurch variiert die Zahl der Aufrufe. Zusätzlich stimmten alle 21 Offline-Referenzfälle mit `mvn dependency:tree` unter Maven 3.9.9 überein.

Die [CI](../.github/workflows/qa.yml) umfasst nun auch die POM-Standorte, den Indexrückstand, die transitive Verwendung samt Grenztests und den POM-Quelltext. Die Offline-Quelle für die Standortprüfung verwendet in der CI den bereits zugelassenen lokalen Testhost. Die vorhandenen acht HTTP-Suiten für Artefakte, Eigenschaften, Snapshots, Moduldateien, Vergleich, Speicher, Builds und Verweise bestanden mit weiteren 1.336 Aufrufen.

Der JPA-Abnahmelauf umfasste 1.574 HTTP-Aufrufe der oben aufgeführten Analysesuiten und 77 weitere Prüfungen der [Graph-API](../qa/graph37.mjs) einschließlich Testdaten. Mit den acht angrenzenden Suiten ergeben sich 2.987 gezählte HTTP-Aufrufe. Die Graph-Prüfung verwendete `--api-only`.

Der separate [Neustarttest](../qa/performance.mjs) lief mit der integrierten PostgreSQL-Instanz. Die Pause blieb nach dem Neustart mit drei offenen POMs erhalten. Nach dem Fortsetzen stimmten Fortschritt, Teil- und Fehlerzustände sowie die Verwendung. Der Testserver wurde beendet.

Geprüft wurde der lokale Entwicklungsstand mit der bisherigen Versionskennung 3.9.0. Linux, GitHub Actions und Browserprüfungen wurden in diesem Schritt nicht ausgeführt.
