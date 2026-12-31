# Jarbor 4.0 · Audit mit Hibernate und Spring Data JPA

Der Fachbereich `dev.jarbor.audit` verwaltet die Tabelle `events`. Das bestehende Schema, die Sequenz, die Indizes und die öffentlichen HTTP-Pfade bleiben erhalten. Flyway prüft die vorhandenen Migrationen. Hibernate validiert die Abbildungen beim Start.

## Schreiben

[AuditPersistence](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/AuditPersistence.java) implementiert den bestehenden [AuditTrail](../jarbor-server/src/main/java/dev/jarbor/shared/AuditTrail.java). Die Fachänderung und das Ereignis teilen sich die Transaktion. Ein eigenständiger Bericht aus einer Hintergrundaufgabe erhält eine eigene Transaktion. PostgreSQL vergibt die ID und die Transaktionszeit. Das [Ereignis](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/AuditEvent.java) ist für Hibernate unveränderlich. Das Repository stellt keine Löschmethode bereit.

Für den Papierkorb verwendet [AuditStore](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/AuditStore.java) eine HQL-Sammelanweisung über die [Papierkorbvorgänge](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/TrashBatchEntity.java). Die Auswahl verwendet denselben Repository-Schlüssel und dieselbe Altersgrenze in Stunden wie die [Artefaktverwaltung](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactRetentionStore.java). Pro entferntem Vorgang entsteht ein Eintrag mit der Aktion `PURGE`. Weichen die Anzahlen ab, wird die Transaktion zurückgerollt. Bei Änderungen der Aufbewahrungsregel müssen beide Auswahlbedingungen gemeinsam geprüft werden.

Die technische [Sicherung und Wiederherstellung](../jarbor-server/src/main/java/dev/jarbor/infrastructure/BackupData.java) bleibt wie in der [Modulstruktur](Modulstruktur-4.0.md) vorgesehen bei PostgreSQL COPY und dem Zurücksetzen der Sequenz. Die Audit-Zugriffe der Fachanwendung benötigen kein JDBC.

## Lesen

[AuditHistory](../jarbor-server/src/main/java/dev/jarbor/audit/AuditHistory.java) prüft Filter, bestimmt die sichtbaren Aktionen und stellt die Ergebnisse für Aktivitäten, CSV, Übersicht und Dateidetails bereit. Die Abfragen verwenden `REPEATABLE_READ`. Die [JPA-Kriterien](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/AuditQueries.java) begrenzen die Ergebnisse vor der Seitenbildung. Ein späteres Löschen des Repositorys verbirgt frühere Ereignisse für Nichtadministratoren auch nach Wiedervergabe des Schlüssels.

- [PathVisibility](../jarbor-server/src/main/java/dev/jarbor/repositories/PathVisibility.java) bündelt die Regeln für physische Quellen, Pfadfreigaben, Gruppenfilter und private Maven-Gruppen für Artefakte und Historie.
- Aktivitäten verwenden absteigende numerische IDs und laden höchstens eine zusätzliche Zeile für den nächsten Cursor. IDs und Cursor werden als Dezimalstrings ausgegeben. Der Export erfordert Administration und lehnt mehr als 10.000 Treffer mit HTTP 413 ab.
- Die Übersicht liefert höchstens 60 Ereignisse ohne ID. Die Dateidetails laden nach der Berechtigungsprüfung nur Akteur und Aktion der letzten Veröffentlichung. Eine spätere Änderung von Eigenschaften überschreibt diese Herkunft nicht.

## Lokale QS unter Windows

Verwendet wurden Java 21, Spring Boot 4.2.1, PostgreSQL 17.12 und Node.js 24 mit isolierten Datenbanken. Vergleichsstand war der lokale Entwicklungsstand unmittelbar vor der Audit-Umstellung.

| Prüfung | Ergebnis |
| --- | --- |
| Maven und [Paketgrenzen](../qa/modules.py) | 187 Tests ohne Fehler oder Auslassungen. Alle fünf Module einschließlich Web-Build, Server-JAR und CLI geprüft. Die Paketprüfung verbietet JDBC im Audit-Modul sowie fremden Zugriff auf seine interne Persistenz. |
| [Aktivitäten](../qa/activities.mjs) | Je 212 HTTP-Prüfungen mit JDBC und JPA. Enthalten sind wörtliche Filter, Cursor bei laufenden Änderungen, Rechteentzug, Wiedervergabe eines Schlüssels, Eigenschaften, CSV-Formelschutz und Papierkorb. |
| [Datenbank](../qa/AuditJpa.java) | Eigenständiger Commit, sofortige Sichtbarkeit, gemeinsamer Rollback, identische Zeitstempel und JSON-Cursor über 2⁵³ geprüft. Für die Adminübersicht, die letzte Veröffentlichung und die Sammelprotokollierung wurde jeweils eine Hibernate-Anweisung gemessen. Die Leserübersicht benötigt zusätzlich eine Routenabfrage. |
| [Aufbewahrung](../qa/OrphanRetention.java) | 99 Prüfungen einschließlich manueller und automatischer Bereinigung. Der Audit-Test prüft die Grenze von 168 Stunden mit einer Mikrosekunde Abstand. |
| [Flyway und Wiederherstellung](../qa/flyway.py) | Neuinstallation, Neustart, Schemaübernahme und neun Wiederherstellungsfälle für die Formate 1 bis 6 bestanden. |
| Separater CSV-Grenztest | 10.217 HTTP-Antworten einschließlich der 212 regulären Prüfungen. 10.000 Zeilen vollständig exportiert, 10.001 mit HTTP 413 abgewiesen, gefilterte Teilmenge mit 5.000 Zeilen exportiert. |
| HTTP-Integration | 1.074 Prüfungen insgesamt. Davon 212 für Aktivitäten, 180 für Artefakte, 125 für Reparatur, 172 für Quellenvorschau und 385 für Anmeldung, Konten, Repositories und Berechtigungen. |

Zur Wiederholung nach Einrichtung der Web-Abhängigkeiten `mvn clean verify`, `python qa/modules.py` und mit gesetztem `DEPOT_PG_HOME` den Befehl `python qa/flyway.py` ausführen. Der [QS-Workflow](../.github/workflows/qa.yml) enthält jetzt die regulären Aktivitätenprüfungen. Der optionale CSV-Grenztest benötigt eine isolierte lokale Testinstanz und `DEPOT_QA_ACTIVITY_LIMIT=1`. Linux und GitHub Actions wurden für diesen Schritt nicht ausgeführt.
