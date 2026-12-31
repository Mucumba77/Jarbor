# Jarbor 4.0 · Artefaktverwaltung mit Hibernate und Spring Data JPA

Die Artefaktverwaltung ist nach Repository-Verwaltung, Identitäten und Audit der vierte umgestellte Fachbereich. Die Datenbanktabellen, Dateipfade und HTTP-Schnittstellen bleiben erhalten. Flyway benötigt für diesen Schritt keine neue Migration. Hibernate validiert die Abbildungen beim Start.

## Zuständigkeiten

| Daten | Umsetzung |
| --- | --- |
| [Artefakte](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactEntity.java) | Repository und Pfad bilden den Schlüssel. Listen und Downloads laden eine Projektion ohne Eigenschaftsdokument, Prüfsummenbelege oder POM-Graph. Die Detailabfrage lädt zusätzlich die Eigenschaften. |
| [Papierkorbvorgänge](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/TrashBatchEntity.java) und [Dateien](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/TrashFileEntity.java) | Ein Vorgang sichert die Dateien und ihre Revisionen vor der Löschung. Die Wiederherstellung sperrt den Vorgang. Die endgültige Bereinigung und ihr Audit-Eintrag gehören zur selben Transaktion. |
| [Reservierte Pfade](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/PurgedPathEntity.java) | Nach der Bereinigung bleiben der Pfad und bei unveränderlichen Releases der ursprüngliche Hash erhalten. Dadurch kann eine veraltete Versionsliste keine entfernte Version wieder einführen. |

[Storage](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java) schreibt Binärdaten weiterhin in den inhaltsadressierten Dateispeicher. Nach dem Empfang prüft Jarbor die aktuellen Rechte, die Repository-Revision und die Bedingungen für die Veröffentlichung. Datenbankänderungen, Benachrichtigungen in der Warteschlange und Audit werden gemeinsam zurückgerollt. Eine bereits abgelegte Datei ohne Referenz unterliegt der normalen Aufbewahrungsfrist.

Der [POM-Index](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactUsageIndex.java) prüft beim Schreiben erneut Pfad, Hash und Größe. Ein zwischenzeitlich ersetztes POM erhält kein veraltetes Analyseergebnis. Der [Maven-Index](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/MavenIndexPersistence.java) ergänzt fehlende Koordinaten in wiederaufnehmbaren Gruppen von höchstens 500 Einträgen.

## Abfragen und Grenzen

Die [gemeinsamen JPA-Kriterien](../jarbor-server/src/main/java/dev/jarbor/shared/PathCriteria.java) berücksichtigen sichtbare physische Quellen, Pfadfreigaben, Maven-Gruppenfilter und private Gruppen. Bei der [Dateisuche für Builds](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactLookup.java) kommen nur lesbare lokale Dateien als Ausgaben infrage. Abhängigkeiten können zusätzlich aus dem lesbaren Remote-Cache stammen.

Im Paket `dev.jarbor.artifacts` gibt es keine direkten JDBC-Zugriffe mehr. Die [Modulprüfung](../qa/modules.py) kontrolliert das am kompilierten Code. Die [Persistenzschicht](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence) verwendet auch native PostgreSQL-Abfragen über JPA. Dazu gehören die atomare Veröffentlichung mit `ON CONFLICT`, JSONB-Belege, Mehrfachwerte, Suchindizes, die Auswahl einer physischen Quelle je Treffer und gebündelte Indexaktualisierungen. Die [technische Indexwartung](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/SearchIndexes.java) führt paralleles Anlegen und Erneuern von PostgreSQL-Indizes außerhalb einer JPA-Transaktion aus.

Die fachlichen Schreibzugriffe für Build-Freigaben, Reparaturen, POM-Indexierung und Papierkorbbereinigung laufen über die Artefaktverwaltung. Andere Fachbereiche enthalten weiterhin lesende SQL-Abfragen über mehrere Tabellen, etwa für Auswirkungsanalyse, Monitoring, Integrität und Webhooks. Die technische Sicherung und Wiederherstellung verwendet weiterhin PostgreSQL COPY.

## Lokale QS unter Windows

Java 21, Spring Boot 4.2.1, PostgreSQL 17.12 und Node.js 24. Alle Datenbankläufe verwendeten isolierte Testinstanzen.

| Prüfung | Ergebnis |
| --- | --- |
| Build und Modulgrenzen | 187 Java-Tests ohne Fehler oder Auslassungen, fünf Maven-Module, Web-Build, CLI und Server-JAR geprüft. |
| [PostgreSQL-Vertrag](../qa/ArtifactJpa.java) | Sofortige Sichtbarkeit, gemeinsamer Rollback einschließlich Trigger, eine Projektion pro Einzelabruf, Erhalt oder Rücksetzung von Eigenschaften und Indexdaten, Begrenzung auf 32 Belege, Zeit- und Kontobindung geprüft. Der Test ersetzt ein POM zwischen Lesen und Schreiben im selben Transaktionsablauf. |
| Suche und Berechtigungen | Identischer Dateiname und Hash in lokalen, entfernten und gesperrten Nachbarpfaden. Die Ausgabe ist eindeutig, die Abhängigkeit ohne weitere Eingrenzung mehrdeutig. |
| HTTP-Vergleich | Je 1.761 Prüfungen mit dem vorherigen JDBC-Stand und JPA für Artefakte, Eigenschaften, Berechtigungen, Snapshots, Vorschau, Maven-Suche, Moduldateien, Vergleich, Speicher und Aktivitäten. |
| HTTP-Integration | Insgesamt 2.849 Prüfungen im JPA-Lauf einschließlich der 1.761 Vergleichsprüfungen. Zusätzlich abgedeckt sind Builds, Build-Verweise, direkte und indirekte Verwendung, POM-Abhängigkeiten, Reparatur und Maven-Zugriff. |
| Parallele Übertragung | Fünf Durchläufe mit je acht parallelen Erstablagen. 50 gleichzeitige Downloads lösten genau einen HTTPS-Abruf an der lokalen Testquelle aus. |
| Maven | 21 Offline-Vergleiche mit Maven `dependency:tree` und 236 HTTP-Prüfungen zur Auflösung bestanden. 2.500 Module wurden vollständig und ohne Duplikate über alle Ergebnisseiten gelesen. |
| Weitere Integrationen | 197 HTTP-Prüfungen zur Auswirkungsanalyse, 244 für Integrationen mit 14 signierten HTTPS-Übertragungen, 211 zur Release-Freigabe und 140 zur Sicherung bestanden. |
| [Modul-Explorer](../qa/explorer35.mjs) und [erweiterte Suche](../qa/search36.mjs) | Chrome bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. 24 automatisierte axe-Prüfungen ohne gemeldete Verstöße. |
| [Flyway](../qa/flyway.py) und [Aufbewahrung](../qa/OrphanRetention.java) | Neun Wiederherstellungsfälle für die Formate 1 bis 6 und 99 Aufbewahrungsprüfungen bestanden. |

Nach Installation der Web-Abhängigkeiten im Projektstamm `mvn clean verify`, `python qa/modules.py` und mit gesetztem `DEPOT_PG_HOME` den Befehl `python qa/flyway.py` ausführen. Der [QS-Workflow](../.github/workflows/qa.yml) startet für Artefakte, Eigenschaften, Snapshots, Moduldateien, Vergleich und Speicher eine eigene Testinstanz. Dieser neue Abschnitt bestand lokal mit 1.055 HTTP-Prüfungen. Die Läufe unter Linux und auf GitHub Actions stehen aus.
