# Jarbor 4.0 · Datenzugriffe über Modulgrenzen

[Architekturabnahme](QS-Architektur-4.0.md) · [Service-Schichten](QS-Service-Schichten-4.0.md) · [Roadmap](Roadmap.md)

**Aktueller Stand** · [Schritt 16](QS-Hibernate-4.0.md) enthält den neuen Bestand mit 27 direkten SQL-Stellen und sieben Criteria-Fragmenten. Die folgenden Zahlen dokumentieren die früheren Prüfschritte.

## Schritt 7 · Ergebnis

Die zehn Fachmodule verwenden für Abfragen über Modulgrenzen hinweg fachliche Schnittstellen. Drei eng begrenzte Lesemodelle bleiben für den Wiederanlauf und die Sammelprotokollierung erforderlich. Die Anwendung benötigt dafür keine Schemaänderung. Die SQL-Dateien für Flyway, die Indexwartung und das Sicherungsformat bleiben unverändert.

### Zuständigkeiten und Transaktionen

| Vorgang | Datenweg und abgesichertes Verhalten |
| --- | --- |
| Repository löschen | [RepositoryPersistence](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryPersistence.java) prüft unter den bestehenden Katalog- und Zeilensperren Papierkorb, aktive Dateien, Webhooks, virtuelle Mitgliedschaft und gültige Schreibzugänge in der bisherigen Reihenfolge. Die jeweiligen Eigentümer beantworten Existenzfragen. Abgelaufene Zugänge blockieren die Löschung nicht. |
| Quoten | Die Repository-Verwaltung liest die Grenze. Das Artefaktmodul summiert die Dateien ohne den zu ersetzenden Pfad. Ohne Quote entfällt die Summenabfrage. Die Vorprüfung hat einen gemeinsamen Lesestand, die verbindliche Prüfung erfolgt unter der Veröffentlichungssperre. Der Vergleich zieht die Eingangsgröße von der Grenze ab und vermeidet eine überlaufende Addition. |
| Suche | [PathFilter](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/PathFilter.java) schränkt physische Quellen anhand des Repository-Katalogs ein. Bei virtuellen Repositorys bleiben Mitgliedschaft, Pfadrechte und Gruppenfilter wirksam. Die Einschränkung erfolgt vor Zählung und Paginierung. Die Routenprojektion lässt Verbindungsgeheimnisse weg. |
| Builds | [Builds](../jarbor-server/src/main/java/dev/jarbor/builds/Builds.java) gleicht historische Dateien mit der aktuellen Instanz-ID, dem Aktivstatus sowie Größe und Prüfsumme ab. Die Detailansicht verwendet einen gemeinsamen Lesestand mit gebündelter Abfrage. Ein gleichnamiges neu angelegtes Repository ersetzt die ursprüngliche Instanz nicht. Bei einer Freigabe werden die Quellen unter Sperre erneut geprüft. |
| Webhooks | Die Upload-Transaktion prüft abonnierte Ziele und ermittelt den bisherigen Inhalt über die Artefaktverwaltung. [WebhookDispatch](../jarbor-server/src/main/java/dev/jarbor/webhooks/WebhookDispatch.java) fragt aktive Ziele gesammelt ab. Vor jeder Reservierung prüft der Dienst den Repository-Schlüssel und den Aktivstatus erneut unter einer Lesesperre. Der atomare Zugriff auf die Warteschlange verknüpft Ziel und Repository. Die 60 Sekunden beginnen mit der Anweisung nach der Sperrwartezeit. HTTPS folgt erst nach dem Commit. |
| Speicher und Monitoring | [StorageInventory](../jarbor-server/src/main/java/dev/jarbor/operations/StorageInventory.java) kombiniert Repository-Metadaten, aktive Dateien und Papierkorb als getrennte Mengen auf einem Lesestand. Fehlende Summen zählen als null Bytes. Der Papierkorb zählt einen Vorgang einmal, auch bei mehreren Dateien. Quotenstichproben verwenden Blöcke von höchstens 1.000 Schlüsseln. Die anschließende Alarmverarbeitung schreibt separat. Ändert sich eine Quote dazwischen, kann ein Messpunkt noch den vorherigen Stand abbilden. |
| Integrität und Reparatur | [ArtifactInspectionQueries](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactInspectionQueries.java) hält den PostgreSQL-Cursor im Artefaktmodul und liefert 128 Einträge pro Abruf. Für die Reparatur verknüpft der Betrieb die sortierten Verweise mit den Instanz-IDs aus demselben Lesestand. Bei fehlender Instanz bricht die Prüfung ab. |

### Drei explizite Lesemodelle

| Modell | Eigentümer und freigegebene Felder | Grund |
| --- | --- | --- |
| [RecoveryBinding](../jarbor-server/src/main/java/dev/jarbor/configuration/internal/persistence/RecoveryBinding.java) | Betrieb, `storage_policy` mit `singleton, bound, store_id` | Vor Flyway muss die Datenbank zur lokalen Speichermarkierung passen. |
| [RecoveryReceipt](../jarbor-server/src/main/java/dev/jarbor/configuration/internal/persistence/RecoveryReceipt.java) | Audit, `events` mit `id, action, repo, path, actor` | Der isolierte Wiederanlauf benötigt den exakten Commit-Beleg. Er lädt keine vollständigen Fachmodule. Dieselbe Abfrage gilt für die Wiederholung im Betrieb. |
| [PurgeSource](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/PurgeSource.java) | Artefakte, `trash_batches` mit `id, repo, path, deleted` | Der Audit-Eintrag für jeden fälligen Vorgang entsteht in einem einzigen `INSERT … SELECT`. Auch große Bereinigungen laden keine vollständige Liste in den JVM-Speicher. |

Alle drei Projektionen sind mit `@Immutable` markiert. Schreiboperationen auf den zugrunde liegenden Tabellen bleiben beim jeweiligen Eigentümer. Der Test vergleicht Feldmenge, Java-Typen und Spaltennamen mit dessen Modell. Die Projektionen bleiben eine dokumentierte Kopplung an das Schema.

## Schritt 13 · Bestandsaufnahme der nativen Abfragen

Die zehn Fachmodule enthalten **37 direkte SQL-Stellen**. Davon sind 29 Spring-Data-Annotationen und acht Aufrufe der JPA- oder Hibernate-API. Hinzu kommen elf SQL-Ausdrücke in Criteria-Abfragen. Gezählt werden Stellen im Quelltext, unabhängig davon, wie oft eine Methode läuft oder welche dynamischen Suchvarianten sie erzeugt. Flyway, technische Indexwartung, Sicherung und Installer sind außerhalb dieser Zählung.

Vor Schritt 7 waren es 48 Annotationen, nach Schritt 7 noch 30. [Schritt 10](QS-Optimierung-4.0.md) verschob die Abrufdiagnose in ein JPA-Fragment. Dadurch änderte sich die Verteilung von 30 Annotationen und sieben API-Aufrufen auf 29 und acht. Die Gesamtzahl der direkten SQL-Stellen blieb gleich.

| Fachmodul | Annotationen vor Schritt 7 | Annotationen Schritt 13 | Gründe für die verbleibenden Annotationen |
| --- | ---: | ---: | --- |
| Artefakte | 6 | 6 | Atomare Veröffentlichung, begrenzte JSONB-Prüfsummenbelege, zwei JSONB-Sammelaktualisierungen und Release-Schutz per PostgreSQL-Regulärausdruck |
| Builds | 5 | 3 | Zwei Tabellensperren für parallele Freigaben und Nachweistabelle ohne Primärschlüssel |
| Konfiguration | 3 | 1 | Exaktes `FOR UPDATE` vor der Prüfung eines möglicherweise noch laufenden Commits |
| Identität | 9 | 4 | Zwei Tabellensperren, globale Gruppenrevision und OIDC-Sitzung mit aktuellen Gruppenrechten und Datenbankuhr |
| Maven | 1 | 0 | Abrufhistorie über die JPA-API, siehe unten |
| Betrieb | 11 | 7 | JSONB-Berichte, Sammelerfassung, Wartungsverlauf, `UPDATE … RETURNING` und zeitliche Gruppierung der Messwerte |
| Repositorys | 8 | 5 | Drei JSONB-Projektionen, Katalogsperre und exaktes `FOR UPDATE` für Änderungen |
| Webhooks | 5 | 3 | Globale Begrenzung, exklusive Zielsperre und atomare Reservierung mit `SKIP LOCKED` und `RETURNING` |
| Audit und Analyse | 0 | 0 | Keine nativen Repository-Methoden |
| **Summe** | **48** | **29** | **19 Annotationen weniger** |

### Programmatische Abfragen und SQL-Ausdrücke

| Ort | Native Aufrufe | Criteria-Ausdrücke | Begründung |
| --- | ---: | ---: | --- |
| [ArtifactNative](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactNative.java) | 4 | 0 | Drei gebundene PostgreSQL-Projektionen für Ergebnisliste, Datenstrom und Zählung. Der vierte Aufruf begrenzt den individuellen Abfrageplan auf die laufende Transaktion. |
| [ArtifactInspectionQueries](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactInspectionQueries.java) | 3 | 0 | Der Inventurcursor benötigt `DECLARE … WITH HOLD`, `FETCH` und `CLOSE` auf derselben Verbindung. Die erste und letzte Operation verwenden `createNativeMutationQuery`. |
| [RetrievalQueriesImpl](../jarbor-server/src/main/java/dev/jarbor/maven/internal/persistence/RetrievalQueriesImpl.java) | 1 | 4 | Die Abrufdiagnose bindet alle Felder direkt und begrenzt die Historie mit der tatsächlich erzeugten ID in derselben Anweisung. Die Criteria-Ausdrücke nutzen Datenbankzeit für zwei Fenster und durchsuchen die JSONB-Quellen nach exakten und teilweisen Treffern. |
| [PomQueries](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/PomQueries.java) | 0 | 7 | Partieller POM-Index, JSONB-Zielsuche und Suchtext, Auslesen der drei Maven-Koordinaten und Sortieren der eindeutigen Scopes direkt in PostgreSQL. |
| **Summe** | **8** | **11** | Sechs `createNativeQuery`, zwei `createNativeMutationQuery` und elf `HibernateCriteriaBuilder.sql`. |

Einzelne HQL-Abfragen verwenden zusätzlich Datenbankfunktionen, etwa die Sequenz für Gruppenrevisionen. Diese Funktionen sind in den Zahlen nicht enthalten. Die [zweite Optimierungsrunde](QS-Optimierung-2-4.0.md) behielt die Einzelprojektionen für Konto, Token, Repository und Artefakt in HQL.

## Automatische Prüfung

[QueryBoundaryTest](../jarbor-server/src/test/java/dev/jarbor/QueryBoundaryTest.java) ergänzt ArchUnit. Er prüft die Eigentümer der Tabellen, die drei Lesemodelle und die freigegebenen nativen Aufrufstellen. Der Java-Compiler liest die Stringliterale einschließlich mehrzeiliger Abfragen. Gegenproben prüfen unzulässige Tabellen- und Entitätszugriffe sowie Schreibzugriffe auf die Lesemodelle. Die Prüfung ist kein vollständiger SQL-Parser. Insbesondere zur Laufzeit zusammengesetzte Namen und indirekte Zugriffe benötigen weiterhin Prüfung am realen Datenbanksystem.

Die Freigabeliste unterscheidet Annotationen, native API-Methoden und eingebettete Criteria-Ausdrücke. Für jeden programmatischen Zugriff müssen Aufrufart, umgebende Methode und Anzahl übereinstimmen. Änderungen am SQL-Text innerhalb einer freigegebenen Stelle benötigen weiterhin eine fachliche Prüfung. Bei neuen Ausnahmen sind der PostgreSQL-spezifische Grund, Parametrisierung und Modulzuständigkeit zu prüfen und die betroffenen Transaktions- oder Abfrageverträge mit PostgreSQL zu testen.

## QS-Ergebnisse unter Windows in Schritt 7

Der vollständige Lauf mit Java 21 und temporärem PostgreSQL 17.12 nutzte `mvn -Ppostgres-it "-Djarbor.it.postgres=local" verify`. 246 reguläre Tests und elf Integrationstests bestanden ohne Auslassungen. Die [Modulprüfung](../qa/modules.py) fand 30 Fachabhängigkeiten und 49 Paketbeziehungen insgesamt, ohne Zyklen. JAR-Integrität, 39 Web-Ressourcen und CLI-Start wurden geprüft. Die Anwendung trägt weiterhin die Versionsnummer 3.9.0.

- [PostgresPersistenceIT](../jarbor-server/src/test/java/dev/jarbor/PostgresPersistenceIT.java) prüft unter anderem die Repositorys der tatsächlich gelieferten Treffer auf zwei Seiten, exakte Gruppenmitgliedschaft bei OIDC und die Revisionsänderung nach dem Entfernen eines Kontos. Eine zweite Verbindung prüft, dass Lesesperren parallele Leser zulassen und sowohl `FOR UPDATE` als auch `FOR NO KEY UPDATE` bis zum Commit blockieren.
- Die [Flyway-QS](../qa/flyway.py) bestand einschließlich Wiederherstellung der Formate 1 bis 6 und 116 Aufbewahrungsprüfungen. [RepositoryJpa](../qa/RepositoryJpa.java) prüft Referenzschutz, Quoten und Sperrfreigabe nach Rollback. [ConfigurationJpa](../qa/ConfigurationJpa.java) prüft Datenbankbindung und Commit-Belege. [AuditJpa](../qa/AuditJpa.java) kontrolliert die Sammelprotokollierung mit einer einzigen Anweisung.
- [BuildJpa](../qa/BuildJpa.java) prüft 1.000 Build-Dateien und die Anzahl der Abfragen. [IntegrityJpa](../qa/IntegrityJpa.java) prüft unter anderem 1.001 Repository-Schlüssel in zwei Blöcken, Abbruch und Freigabe des Cursors. [WebhookJpa](../qa/WebhookJpa.java) prüft eine zwischenzeitliche Deaktivierung und die volle Reservierungszeit nach der Repository-Prüfung. Bei der QS-Durchsicht fiel auf, dass die Transaktionsstartzeit eine Reservierung nach längerem Warten verkürzen konnte. Die Reservierung verwendet jetzt die Zeit der ausführenden Anweisung.
- Die folgenden HTTP-Läufe erfolgten auf isolierten lokalen Instanzen. Für den abschließenden Build wurden die Tests nochmals verschärft. Die kompilierten Anwendungsklassen beider JARs stimmen überein.

| Prüflauf | HTTP-Prüfungen bzw. Antworten |
| --- | ---: |
| [Repositorys](../qa/repository-jpa.mjs) und [Identität](../qa/identity-jpa.mjs) | 50 und 47 |
| [Maven-Suche](../qa/maven-search.mjs) | 167 |
| [Builds](../qa/builds.mjs) und [Verweise](../qa/build-links.mjs) | 198 und 83 |
| [Webhooks](../qa/integrations.mjs) | 297, zusätzlich 14 signierte HTTPS-Übertragungen |
| [Monitoring](../qa/monitoring.mjs) und [Speicher](../qa/storage.mjs) | 126 und 234 |
| [Integrität](../qa/integrity.mjs) und [Reparatur](../qa/repair.mjs) | 213 und 126 |
| [Konfiguration](../qa/settings.mjs) mit simulierter Unterbrechung und zwei Neustarts | 87, 35 und 10 |
| **Summe** | **1.673** |

Linux, Docker sowie der vollständige Installations- und Updatepfad waren nicht Teil dieser Datenzugriffsprüfung. Den späteren Abgleich der zulässigen Ausgangsversionen mit den Flyway-Voraussetzungen dokumentiert [Schritt 8](QS-Installation-4.0.md).

## Einordnung für Schritt 15

Hibernate erzeugt auch für eine reine Entity-Abfrage SQL. Die Ausnahme hier ist der **im Quelltext vorgegebene SQL-Dialekt**. Eine native Spring-Data-Methode bleibt Teil der JPA-Transaktion. Die 37 direkten SQL-Stellen und elf Criteria-Ausdrücke aus Schritt 13 sind unverändert.

- **Kandidaten für einen Ersatz.** Einzelne Zeilensperren wie `SetupStore.lockStep` lassen sich grundsätzlich als Entitätsabfrage mit einem JPA-Schreib-Lock modellieren. Die generierte Sperre muss für den Wiederanlauf dieselben konkurrierenden Schreiber abwarten. Bei `RepositoryStore` kommen typisierte JSON-Attribute mit HQL-Projektionen infrage. Die Abfrage muss weiterhin nur die freigegebenen Felder lesen. Ein Test der erzeugten Abfragen und Ausführungspläne gehört zur Umstellung.
- **Verhalten bei Konkurrenz.** Die Reservierung in `EventStore` kombiniert `SKIP LOCKED` und `RETURNING`. Erst eine Liste laden und später einzelne Entitäten speichern würde die ursprüngliche atomare Operation aufteilen. Die globalen PostgreSQL-Tabellensperren schützen außerdem Vorgänge, bei denen noch keine Zielzeile existiert.
- **Lebensdauer und Datenvolumen.** Der Inventurcursor muss über Transaktionsgrenzen hinweg auf derselben Verbindung erhalten bleiben. JSONB-Sammeländerungen und indizierte Maven-Suchen halten Filterung und Aktualisierung in der Datenbank. Das Verlagern der Funktionen in eine Hibernate-Dialekterweiterung allein würde die Bindung an PostgreSQL nicht beseitigen.
- **Schema und Betrieb.** Flyway-Migrationen, technische Indexwartung und Sicherungsformate erfüllen andere Aufgaben als das Laden und Speichern von Entitäten. Die fachliche Zählung umfasst diese Skripte und Werkzeuge nicht.
