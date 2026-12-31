# Jarbor 4.0 · Spring Boot Test und PostgreSQL

[Architekturabnahme](QS-Architektur-4.0.md) · [Roadmap](Roadmap.md) · [Maven-Konfiguration](../jarbor-server/pom.xml) · [GitHub-Workflow](../.github/workflows/qa.yml)

## Ausführung

Der normale Build mit `mvn clean verify` bleibt ohne Docker ausführbar. Das Profil `postgres-it` ergänzt die regulären Tests um die Integrationstests in Maven Failsafe. Der Lauf muss bis zur Phase `verify` gehen. Ohne gefundene Integrationstests schlägt er fehl.

Vorausgesetzt werden JDK 21, Maven 3.9 und die installierten Web-Abhängigkeiten aus `npm --prefix web ci`. Alle Befehle laufen im Projektstamm.

### Mit Testcontainers

```shell
mvn -Ppostgres-it clean verify
```

Dieser Weg benötigt eine für Testcontainers erreichbare Docker-Laufzeit für Linux-Container. Spring Boot verwaltet für jede Testklasse einen eigenen Container mit dem Image `postgres:17.12-bookworm`. Der Container erhält ein zufälliges Passwort und stellt die JDBC-Verbindung über `@ServiceConnection` bereit. Ein fehlender Docker-Dienst bricht den Lauf ab. Es gibt keinen automatischen Wechsel auf eine vorhandene Datenbank.

### Mit lokalen PostgreSQL-Programmen

`DEPOT_PG_HOME` verweist auf den Installationsordner mit `bin/initdb` und `bin/pg_ctl`. Der lokale Weg benötigt die Programme und startet pro Testklasse einen eigenen temporären Cluster. Ein vorhandener PostgreSQL-Datenordner wird nicht benötigt. Unter Linux läuft der Test als normaler Benutzer.

```shell
mvn -Ppostgres-it "-Djarbor.it.postgres=local" clean verify
```

Der manuell gestartete GitHub-Workflow wählt unter Ubuntu den Containerweg. Unter Windows übernimmt er `PGROOT` als `DEPOT_PG_HOME` und verwendet den lokalen Weg. Testcontainers und die Testbibliotheken gehören ausschließlich zum Testklassenpfad. Die [JAR-Prüfung](../qa/modules.py) kontrolliert das ausgelieferte Archiv.

## Was wird geprüft?

Die gemeinsame [Testkonfiguration](../jarbor-server/src/test/java/dev/jarbor/JarborPostgresIT.java) lädt die Anwendung über `@SpringBootTest` mit einem echten Tomcat auf einem freien Loopback-Port. Sie richtet pro Klasse ein neues Datenverzeichnis ein und stellt dieselbe Instanzkonfiguration wie beim Serverstart bereit. Die Tests verwenden die produktive Spring-Security-Filterkette, Flyway und Hibernate mit Schemavalidierung. Die Testklassen teilen weder Konten noch Artefakte. Nach dem Schließen des Spring-Kontexts wird die Ablage entfernt. Bei einer verbliebenen PostgreSQL-PID-Datei bleibt der Ordner zur Prüfung erhalten.

| Test | Abnahme |
| --- | --- |
| [PostgresPersistenceIT](../jarbor-server/src/test/java/dev/jarbor/PostgresPersistenceIT.java) · Migration | Flyway validiert die Historie, V1 und V2 sind angewandt, es gibt keine ausstehenden Migrationen. Hibernate erkennt die Entitäten aller zehn Fachpakete. Die vorinstallierte virtuelle Quelle enthält die erwarteten Mitglieder in der richtigen Reihenfolge. |
| Quellenauswahl | Die Projektion behält Gruppenfilter und Revisionsdaten. Remote-URL, Authentifizierung, Proxy und Zertifikatsprofil werden ausgeblendet. |
| Transaktionen | Eine Änderung der Speicherquote verwendet ein gesperrtes Administratorkonto. Getestet werden die exakte Bytegrenze, das Audit-Ereignis, der Konflikt bei veralteter Revision und der gemeinsame Rollback der drei Tabellen. |
| [PostgresHttpIT](../jarbor-server/src/test/java/dev/jarbor/PostgresHttpIT.java) · HTTP | Erstinstallation, An- und Abmeldung, Schreibschutz für Leser, Maven-Veröffentlichung mit Prüfsumme, Konflikt beim Überschreiben eines Releases, Download der ursprünglichen Bytes und genau ein passender Audit-Eintrag. |
| [ServiceBoundaryIT](../jarbor-server/src/test/java/dev/jarbor/ServiceBoundaryIT.java) · Commit-Fehler | Rollback bei der Anlage eines Repositorys, Einstellungsjournal mit Wiederanlauf sowie gemeinsame Bestätigung von Status und Audit bei Sicherung und Bereinigung. |

Die XML-Ergebnisse liegen unter `jarbor-server/target/failsafe-reports`. Die bisherigen [PostgreSQL-Prüfungen](../qa/flyway.py) bleiben für Altstände, logische Wiederherstellung, Parallelität und Aufbewahrung erhalten.

## Prüfergebnisse unter Windows

- [Schritt 8](QS-Installation-4.0.md) umfasst 254 reguläre Tests und elf Integrationstests. Die Offline-Prüfung mit dem Paket-PostgreSQL und die Installationsläufe ergänzen diese Tests.
- [Schritt 7](QS-Datenzugriffe-4.0.md) umfasst 246 reguläre Tests und elf Integrationstests. Hinzu kamen Prüfungen für virtuelle Suchquellen, gemeinsame Lesesperren und Gruppenrevisionen.
- [Schritt 6](QS-Service-Schichten-4.0.md) umfasst 238 reguläre Tests und acht Integrationstests. Der erweiterte Integrationstest prüft zusätzlich, dass die Betriebsübersicht den Sicherungskatalog unverändert lässt.
- [Schritt 5](QS-Transaktionen-4.0.md) erweitert den Umfang auf 224 reguläre Tests und acht Integrationstests in drei isolierten Instanzen.
- Der ursprüngliche vollständige Build und die Wiederholungsprüfung mit lokalen PostgreSQL-17.12-Clustern bestanden jeweils 210 reguläre Tests und vier Integrationstests ohne Auslassungen. In beiden Läufen wurden die beiden Cluster gestoppt und ihre temporären Verzeichnisse entfernt.
- Absichtlich unbrauchbare externe Datenbank- und Sicherungsvorgaben im aufrufenden Prozess beeinflussten den isolierten Testbetrieb nicht. Ein unbekannter Datenbankmodus wurde vor der Migration abgewiesen.
- Die Prüfung des ausführbaren JARs und die eigenständige PostgreSQL-QS mit Flyway, sechs Sicherungsformaten und 114 Aufbewahrungsprüfungen bestanden.
- Für den Containerweg bestätigte die Gegenprobe die Anbindung über Spring Boot und den Abbruch ohne Docker. Ein erfolgreicher Containerlauf und der Linux-Workflow wurden hier nicht ausgeführt.
