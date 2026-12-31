# Jarbor 4.0 · Builds mit Hibernate und Spring Data JPA

Der sechste umgestellte Fachbereich ist `dev.jarbor.builds`. Die vorhandenen fünf Tabellen, die Sicherungsformate und die HTTP-Schnittstellen bleiben erhalten. Flyway benötigt keine weitere Migration.

## Datenzugriff und Transaktionen

| Bereich | Umsetzung |
| --- | --- |
| [Build-Berichte](../jarbor-server/src/main/java/dev/jarbor/builds/Builds.java) | Die Identität wird vor der Veröffentlichung erneut geprüft. Die Anwendung sperrt die beteiligten Repositories in Schlüsselreihenfolge. Die Datenbank entscheidet über die Eindeutigkeit von Name und Nummer. Eine konkurrierende Doppelveröffentlichung führt zu HTTP 409. |
| [Dateien](../jarbor-server/src/main/java/dev/jarbor/builds/internal/persistence/BuildStore.java) | `build_files` verwendet Build-ID und Position als Schlüssel. Eine gemeinsame Abfrage der Artefaktverwaltung liefert Prüfsummen und Größen für die angeforderten Pfade. Hibernate schreibt die Referenzen in Gruppen von bis zu 50 und stellt die vorherige Einstellung der Sitzung wieder her. Mehrere Module dürfen dieselbe Abhängigkeit verwenden. |
| [Suche und Verknüpfungen](../jarbor-server/src/main/java/dev/jarbor/builds/internal/persistence/BuildQueriesImpl.java) | Vor Zählung und Seitenbildung prüft die Abfrage für Nichtadministratoren jede historische Repository-Instanz und jeden Pfad. Für Freigaben gelten zusätzlich die Leserechte an allen Zielpfaden der Ausgaben. Die Artefaktansicht unterscheidet Ausgabe, Abhängigkeit und Freigabe und zeigt höchstens zehn sichtbare Verweise. |
| [Build-Info](../jarbor-server/src/main/java/dev/jarbor/builds/BuildInfoApi.java) | Der Artifactory-Adapter nutzt dieselben Rechte und dieselbe Veröffentlichung. Er gibt die erlaubten Namen und Nummern nach Startzeit sortiert zurück. |
| [Freigaben](../jarbor-server/src/main/java/dev/jarbor/builds/BuildPromotion.java) | Kopien, Maven-Metadaten, Quotenprüfung, Prüfbelege, Freigabe und Audit gehören zur selben Transaktion. PostgreSQL liefert die Freigabezeit. Die Zuordnung erlaubt nach dem Einfügen keine Feldänderungen. |
| [Prüfrevisionen](../jarbor-server/src/main/java/dev/jarbor/builds/internal/persistence/ReleaseStore.java) | Je SHA-256 gilt die höchste Generation, auch wenn dieselbe Datei in mehreren Builds vorkommt. Die Prüfung verwendet eine HQL-Abfrage für alle unterschiedlichen Ausgaben. Beim Anhängen einer Revision gilt die Tabellensperre `SHARE ROW EXCLUSIVE`, bei der Freigabe `SHARE`. Der Nachweis behält die zum Freigabezeitpunkt genehmigte Revision. |

Die [Verwendungsanalyse](../jarbor-server/src/main/java/dev/jarbor/analysis/ArtifactUsage.java) und die Auswirkungsanalyse lesen Build-Treffer über `Builds.evidence`. Ein mehrfach genannter Eingang zählt pro Build einmal. Repository-Instanz, Pfad, SHA-256 und Größe müssen übereinstimmen. Andere Auswertungen im Analysepaket, etwa zu POMs, verwenden weiterhin JDBC.

Native Anweisungen bleiben in den Spring-Data-Repositories für die konfliktfreie Erstanlage, den Abgleich historischer Dateien mit dem aktuellen Bestand, die beiden PostgreSQL-Sperren und das Anhängen an `release_proofs`. Die Nachweistabelle besitzt keinen Primärschlüssel. Ein künstlicher JPA-Schlüssel könnte gleichlautende Belege fälschlich zusammenfassen. Die technische Sicherung verwendet weiterhin PostgreSQL COPY.

## Lokale QS unter Windows

JDK 21, Maven 3.9.9, Hibernate 7.4.18.Final, Spring Boot 4.2.1, PostgreSQL 17.12 und Node.js 24. Für die Vergleichsläufe wurde jeweils eine frische Jarbor-Instanz mit eigenem Datenverzeichnis eingerichtet.

| Test | JDBC | JPA |
| --- | ---: | ---: |
| [Build-Verwaltung und Build-Info](../qa/builds.mjs) | 198 | 198 |
| [Artefaktverweise](../qa/build-links.mjs) | 83 | 83 |
| [Geschützte Freigaben](../qa/gates.mjs) | 211 | 211 |
| [Verwendungsanalyse](../qa/usage.mjs) | 249 | 243 |
| [Auswirkungsanalyse](../qa/impact.mjs) | 178 | 201 |
| [Pflichtaufrufe des CI-Profils](../qa/ci-contract.mjs) | 19 | 19 |

Alle Testfälle der Vergleichsläufe bestanden. Die Zahlen beschreiben HTTP-Aufrufe. Die Analysen prüfen während der Verarbeitung wiederholt den Status, daher schwankt die Anzahl der Anfragen.

### Zusätzliche Abnahme

- `mvn clean verify` hat alle fünf Maven-Module gebaut. Alle 187 Java-Tests bestanden. Die [Modulprüfung](../qa/modules.py) schließt direkte JDBC-Zugriffe im Build-Paket und Zugriffe anderer Fachbereiche auf dessen interne Persistenz aus.
- Der [PostgreSQL-Vertrag](../qa/BuildJpa.java) prüft Sperrmodi, Reihenfolge, Wiederanlage eines Repository-Schlüssels, doppelte Eingaben pro Modul, gemeinsame Prüfrevisionen, den Datenbankzeitstempel und den Rollback einschließlich Audit. Beim Test mit 1.000 verschiedenen Dateien lieferte eine Abfrage alle 1.000 Treffer. Für die Referenzen registrierte Hibernate eine vorbereitete Insert-Anweisung und 20 Batch-Ausführungen. Die vorherige Einstellung der Hibernate-Sitzung blieb erhalten.
- Der [Flyway-Testlauf](../qa/flyway.py) bestätigte Migration, Neustart, Wiederherstellungsformate 1 bis 6 und die Ablehnung fehlerhafter Sicherungen. Alle 99 Prüfungen zur Bereinigung bestanden.
- Der erste Freigabetest zeigte, dass Hibernate den von PostgreSQL gelieferten Zeitstempel bei einer mit `@Immutable` markierten Freigabe nicht übernehmen konnte. Die korrigierte Zuordnung verwendet `updatable=false` an den Spalten. Der erneute Datenbank- und HTTP-Lauf bestand.
- Die [CI](../.github/workflows/qa.yml) prüft Build-Verwaltung, Artefaktverweise und Verwendung zusätzlich im isolierten Artefaktlauf. Bei der lokalen Wiederholung dieser Reihenfolge mit anschließender Prüfung der geschützten Freigaben bestanden 1.793 HTTP-Aufrufe. Dieser Wert überschneidet sich mit den Vergleichssuiten.
- Die lokalen Läufe verwenden ein Entwicklungs-JAR mit der bisherigen Versionskennung 3.9.0. Linux, GitHub Actions und ein Abgleich mit einem laufenden Artifactory-Referenzserver wurden in diesem Schritt nicht ausgeführt.
