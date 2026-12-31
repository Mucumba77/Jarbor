# Jarbor 4.0 · Repository-Verwaltung mit Hibernate und Spring Data JPA

Der lokale Entwicklungsstand verwendet Spring Boot 4.2.1, Spring Data JPA 4.2.1 und Hibernate ORM 7.4.18.Final. Die Produktnummer bleibt für die Upgrade-Prüfung bei 3.9.0. Der Umbau betrifft das Fachmodul `dev.jarbor.repositories` im Maven-Modul `jarbor-server`.

## Umfang

- [RepositoryManagement](../jarbor-server/src/main/java/dev/jarbor/repositories/RepositoryManagement.java) koordiniert Anlegen, Ändern, Statuswechsel, Löschen und Quoten. Der HTTP-Vertrag und die Reihenfolge virtueller Mitglieder bleiben erhalten.
- [RepositoryPersistence](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryPersistence.java) kapselt die beiden Spring-Data-Repositories für `repos` und `deleted_repos`. Die Entitäten bleiben intern. Katalog und Routenauswahl lesen [Projektionen](https://docs.spring.io/spring-data/jpa/reference/repositories/projections.html). Bei der Routenauswahl werden Zugangsdaten bereits in der Datenbank ausgeblendet.
- [Flyway](QS-Flyway-4.0.md) bleibt für das Schema zuständig. Die unveränderten Migrationen V1 und V2 reichen aus. Hibernate prüft die Zuordnungen mit `ddl-auto=validate`. `open-in-view=false` beendet die Persistenzsitzung an der Transaktionsgrenze.
- Der [Katalog](../jarbor-server/src/main/java/dev/jarbor/repositories/Catalog.java) gibt keinen JDBC-Zugang weiter. Bei diesem Schritt verwendeten die anderen Fachbereiche weiterhin JDBC, etwa für Artefaktzahlen, Rechte und Audit. Die [Identitätsverwaltung](QS-JPA-Identity-4.0.md) wurde anschließend ebenfalls auf JPA umgestellt. Einige Auswertungen lesen Repository-Daten in Joins. Der logische Sicherungsimport behält PostgreSQL COPY.

## Gleichzeitige Änderungen

Konfigurationsänderungen sperren zuerst das Administratorkonto, dann den Katalog und bei bestehenden Einträgen die betreffende Zeile. Die Sperrprüfung berücksichtigt Instanz-ID und Revision. Beim Neuanlegen eines gelöschten Schlüssels erhält er eine neue Instanz-ID und eine höhere Revision. Auch das erneute Speichern identischer Werte erhöht die Konfigurationsrevision. Die Quote hat eine eigene UUID. Ein einzelnes JPA-Versionsfeld würde diese beiden Regeln vermischen.

Die [nativen Abfragen](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryStore.java) sind auf PostgreSQL-Sperren, JSONB-Auszüge, Löschhindernisse und die gemeinsame Prüfung von Quote und Artefaktvolumen begrenzt. Die Übersicht und die Quellenvorschau lesen mit `REPEATABLE_READ`. Schreibvorgänge und das inzwischen ebenfalls auf [JPA umgestellte Audit-Modul](QS-JPA-Audit-4.0.md) teilen sich über den [JpaTransactionManager](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/orm/jpa/JpaTransactionManager.html) eine Transaktion auf derselben Datenquelle.

## Lokale Prüfung unter Windows

Verwendet wurden Java 21, Maven 3.9.9, Node.js 24 und isolierte PostgreSQL-17.12-Instanzen. Der Lauf verwendet Testdaten. Die Abnahme auf Linux steht aus.

| Prüfung | Ergebnis |
| --- | --- |
| Maven und [Modulprüfung](../qa/modules.py) | 183 Tests in fünf Maven-Modulen bestanden. Das ausführbare JAR enthält beide Bibliotheken. Die Bytecode-Prüfung verbietet JDBC im Repository-Paket und Zugriffe anderer Fachbereiche auf dessen interne Persistenz. |
| [PostgreSQL-Test](../qa/RepositoryJpa.java) | Gemeinsamer Rollback von Repository und Audit, Isolation und veraltete Revision geprüft. Mit 20 zusätzlichen Repositories benötigen `list(false)` und `routes()` jeweils genau eine Hibernate-Abfrage bei geleertem Persistenzkontext. Die Messung umfasst keine JDBC-Statistiken der Gesamtübersicht. |
| [Parallelzugriffe und Referenzen](../qa/repository-jpa.mjs) | 50 HTTP-Prüfungen einschließlich konkurrierender Konfigurationsänderungen, konkurrierender Quoten, paralleler Änderung beider Werte, Löschschutz und Wiederanlage. |
| [Repository-Verwaltung](../qa/repositories.mjs) und [Vorschau](../qa/preview.mjs) | 141 HTTP-Prüfungen einschließlich Maven Central und Offline-Cache sowie 172 HTTP-Antworten der lokalen Vorschau geprüft. |
| [Berechtigungen](../qa/permissions.mjs) und [Speicher](../qa/storage.mjs) | 155 und 234 HTTP-Prüfungen bestanden. |
| [Migration und Restore](../qa/flyway.py) | Neuanlage, Neustart, Altbestand, neun Restore-Fälle und 95 Prüfungen zur Aufbewahrung bestanden. |
| Integrationslauf | Sieben vollständige Starts und Stopps. Geprüft wurden Einstellungen, Wartung, parallele Veröffentlichungen, Remote-Cache, Monitoring, Suche über 2.500 Maven-Module, Auswirkungsanalyse, CI- und CLI-Verträge, Webhooks, Release-Freigaben und Sicherungen. |
| Signierter Test mit 3.9 | Installation und Update mit Testschlüsseln. Der SHA-256-Wert des Testartefakts blieb nach dem Update gleich. |

## Prüfungen wiederholen

Nach Installation der Web-Abhängigkeiten und mit `DEPOT_PG_HOME` auf dem absoluten PostgreSQL-Installationsverzeichnis im Projektstamm ausführen.

```sh
mvn clean verify
python qa/modules.py
python qa/flyway.py
```

Der [QS-Workflow](../.github/workflows/qa.yml) startet für die HTTP-Tests eine eigene Instanz auf der Loopback-Adresse. `node qa/repository-jpa.mjs` benötigt eine solche Wegwerfinstanz mit `DEPOT_QA_FIXTURE=1`, `DEPOT_URL`, `DEPOT_USERNAME` und `DEPOT_PASSWORD`. Der Test legt Repositories und einen befristeten Schreibzugang an und räumt sie anschließend ab. Die Prüfung mit echtem Maven Central ist ein separater Lauf mit freigegebenem Zielhost.
