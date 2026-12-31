# Jarbor 4.0 · Datenbankmigration mit Flyway

[Roadmap](Roadmap.md) · [Modulstruktur](Modulstruktur-4.0.md) · [Spring Boot](QS-Spring-Boot-4.2.md)

Der Entwicklungsstand bindet Flyway 12.11.0 über das Spring-Boot-Parent-POM 4.2.1 und das PostgreSQL-Modul ein. Die Produktnummer bleibt für die Vergleichstests 3.9.0. Zum Zeitpunkt dieser Prüfung erfolgte der Datenzugriff über JDBC. Die spätere [Umstellung der Repository-Verwaltung auf Hibernate](QS-JPA-Repositories-4.0.md) verwendet dasselbe Schema.

## Start und Update

Der [Installer aus Schritt 8](QS-Installation-4.0.md) prüft beim lokalen Update die Voraussetzungen vor dem Dateiaustausch. Für eine Erstinstallation auf einer leeren Datenbank und die Übernahme eines vorhandenen Clusters gelten unterschiedliche Prüfungen.

1. **Neuinstallation.** Die Zielverbindung muss auf ein eigenes, vorhandenes Schema mit Schreib- und DDL-Rechten zeigen. Flyway legt in einem leeren Schema die Historie `flyway_schema_history` an und führt V1 und V2 gemeinsam aus. Die vier Start-Repositories entstehen einmal.
2. **Bestehende Installation.** Der geprüfte Weg beginnt bei Jarbor 3.9.0. Vor dem Wechsel eine Sicherung erstellen und prüfen. Für externe Datenbanken eine konsistente Kopie von Datenbank, Objektbestand und Schlüsseln bereithalten. Ältere Stände vorher mit der bisherigen 3.9.0-Ausgabe aktualisieren und starten. Die Versionsliste des Paketassistenten allein belegt keine Datenbankkompatibilität.
3. **Erstübernahme.** Vor dem ersten Eintrag vergleicht Jarbor [Katalogmerkmale](../jarbor-server/src/main/resources/db/compatibility/structure.sql) mit dem [Referenzstand](../jarbor-server/src/main/resources/db/compatibility/schema-3.9.txt). Dazu gehören 35 Tabellen, vier Sequenzen, Spalten, Constraints, Indizes, Trigger und die Triggerfunktion. Hinzu kommen Einrichtungs- und Richtliniendaten sowie bei gebundenem Objektspeicher der Abgleich von `objects/.depot-store`. Die Prüfung erkennt ein passendes Schema. Mehrere Programmversionen können denselben Schemastand haben.
4. **Baseline.** Ausschließlich nach erfolgreicher Prüfung erhält ein unversionierter Bestand einen Eintrag vom Typ `BASELINE` auf Version 2. Bestehende Daten und entfernte Start-Repositories bleiben erhalten. Flyway überspringt bei einer Baseline die Migrationen bis einschließlich der markierten Version. [Flyway-Dokumentation](https://documentation.red-gate.com/flyway/reference/commands/baseline)
5. **Weitere Starts.** Jarbor prüft die Historie. Ausstehende Migrationen laufen vor den Datenbankverbrauchern. Änderungen an angewendeten SQL-Dateien, unvollständige Historien und unbekannte neuere Versionen blockieren den Start. Für V2 wird zusätzlich die Struktur kontrolliert. Optionale Suchindizes bleiben beim bestehenden nebenläufigen Aufbau nach dem Start.

Bei Abweichungen die ursprüngliche Installation und Sicherung erhalten, Verbindungsziel, Suchpfad, Datenverzeichnis und Schemastand kontrollieren. Die Anwendung führt kein automatisches `repair` oder `clean` aus. Die Historie darf nicht gelöscht oder von Hand ergänzt werden, um eine Prüfung zu umgehen.

## Wiederherstellung

| Stufe | Inhalt |
| --- | --- |
| [V1](../jarbor-server/src/main/resources/db/migration/V1__repository_and_backup_data.sql) | Gemeinsames Importziel für die 21 fachlichen Tabellen. Jedes Sicherungsformat 1 bis 6 hat eine eigene feste Auswahl von Tabellen und Spalten in [BackupData](../jarbor-server/src/main/java/dev/jarbor/infrastructure/BackupData.java). |
| Import | Jarbor prüft das lokale Datenbankziel, importiert mit PostgreSQL COPY in einer Transaktion und prüft Administratorkonto, Speicherzuordnung, Objektgrößen und Anzahl. Ausgehende Webhooks bleiben deaktiviert. Sequenzen und die neue Speicherkennung werden gesetzt. |
| [V2](../jarbor-server/src/main/resources/db/migration/V2__local_state_and_indexes.sql) | Erst nach dem Commit entstehen lokale Betriebsdaten, Trigger und abgeleitete Suchstrukturen. Die Anwendung prüft Historie, Schema und importierte Daten erneut. |
| Freigabe | Nach erfolgreicher Prüfung werden der neue Speichermarker geschrieben und PostgreSQL gestoppt. Erst dann benennt Jarbor das temporäre Verzeichnis atomar um. |

Die Archivprüfung kontrolliert die SHA-256-Werte beim Entpacken. Das Archiv liefert weder ausführbares SQL noch eine Flyway-Historie. Eine teilweise wiederhergestellte V1-Datenbank ist kein zulässiges Startziel.

## Wartung

Die gemeinsame Konfiguration liegt in [DatabaseMigrations](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/DatabaseMigrations.java). Spring Boot startet sie über den Flyway-Initializer. Die parallele Initialisierung mit `schema.sql` ist abgeschaltet. Das alte Skript liegt ausschließlich in den Testressourcen. [Spring Boot zur Datenbankinitialisierung](https://docs.spring.io/spring-boot/how-to/data-initialization.html)

Ausgelieferte Migrationen bleiben unverändert. Die nächste Korrektur erhält eine neue Datei unter `jarbor-server/src/main/resources/db/migration/` mit dem Präfix `V3__`. Bei einem neuen Sicherungsformat die COPY-Projektion, den Importstand und die Prüfdaten zusammen ergänzen. Die Referenz für die Erstübernahme bleibt auf dem Stand 3.9.

## Lokale QS

Mit JDK 21, Maven 3.9, Node.js 24 und PostgreSQL 17.12 unter Windows geprüft. Nach Installation der Web-Abhängigkeiten und mit `DEPOT_PG_HOME` als absolutem Pfad zur PostgreSQL-Installation können die Kernprüfungen im Projektstamm wiederholt werden. Der lokale Wiederherstellungsport 55439 muss frei sein.

```sh
mvn clean verify
python qa/modules.py
python qa/flyway.py
```

- 183 Maven-Tests ohne Fehler oder ausgelassene Tests. Der Pakettest vergleicht die Datenbankressourcen bytegenau mit dem JAR.
- Ein separater Start des gepackten JARs gegen eine fremde Testtabelle wurde vor der Bereitschaftsmeldung abgebrochen. Der vorhandene Datensatz blieb unverändert. Es entstanden weder eine Historientabelle noch Jarbor-Repositories.
- Die PostgreSQL-Prüfungen verwenden eigene temporäre Cluster. Sie prüfen Neuinstallation, Neustart, ein separates Schema, einen 3.9-Bestand, abweichende Strukturen, einen falschen Speichermarker, beschädigte Prüfsummen, einen neueren Stand und eine fremde oder unvollständige Historie.
- Alle sechs Sicherungsformate wurden mit synthetischen Archiven und anschließendem Datenbankneustart geprüft. Fehlerfälle mit falscher Speicherkennung, fehlendem Administrator und ungültigem Fremdschlüssel rollten die importierten Nutzdaten zurück. 95 Aufbewahrungsprüfungen bestanden.
- Eine Testinstallation mit einer Kopie des bisherigen 3.9-JARs wurde mit einem signierten Testpaket aktualisiert und gestartet. Der alte und der neue Paketprüfer akzeptierten Installation und Update. Der Hash des zuvor gespeicherten Testartefakts blieb identisch. Der Versuch verwendete Testschlüssel und ein minimales Programmpaket.
- Der lokale Anwendungstest umfasste sieben Starts auf drei isolierten Datenbeständen. Konfiguration, Wartung, Veröffentlichung, Remote-Cache, Suche, Berechtigungen, CLI und Freigaben bestanden. Die Wiederherstellung über die HTTP-API verifizierte 2.557 Objektprüfsummen im separaten Ziel. Der laufende Bestand blieb unverändert.

SHA-256 des geprüften JARs ist `e6f25b7f5afb2f0b234b3799ee552b2fd70ef882c3c4df87c506139e7bca478c`.

Die [GitHub-QS](../.github/workflows/qa.yml) enthält die PostgreSQL-Prüfungen für Windows und Ubuntu. Die Ausführung auf Linux und eine Freigabe echter Installationspakete stehen aus. Die lokalen Tests verwendeten keine produktiven Datenbanken.
