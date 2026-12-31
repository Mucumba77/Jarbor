# Jarbor 4.0 · Service-Schichten und Transaktionsgrenzen

[Roadmap](Roadmap.md) · [Architekturabnahme](QS-Architektur-4.0.md) · [PostgreSQL-Prüfungen](QS-PostgreSQL-4.0.md)

**Nachtrag zu [Schritt 5](QS-Transaktionen-4.0.md)** · Die drei Commit-Fehler sind behoben und durch Regressionstests abgedeckt. Die folgenden Befunde und Zahlen dokumentieren den Stand vor der Korrektur.

**Nachtrag zu [Schritt 6](QS-Service-Schichten-4.0.md)** · Die HTTP-Controller delegieren an Anwendungsdienste. ArchUnit prüft die Trennung von Persistenz, Transaktionssteuerung und Zeitplanung.

**Nachtrag zu [Schritt 7](QS-Datenzugriffe-4.0.md)** · Die früheren fachübergreifenden Abfragen sind durch Schnittstellen und drei begrenzte Lesemodelle ersetzt. Der neue Bericht enthält die aktuelle Bestandsaufnahme der nativen Abfragen.

**Nachtrag zu [Schritt 8](QS-Installation-4.0.md)** · Die unten beschriebene Lücke der Programm- und Schemaüberprüfung ist im neuen Installer geschlossen.

**Schritt 4 · Freigabe zurückgestellt.** Bei drei Aktionen hat Jarbor trotz eines fehlgeschlagenen Datenbank-Commits einen neuen Zustand dauerhaft gespeichert. Die QS hat die Fälle in einer Wegwerfinstanz mit echtem PostgreSQL nachvollzogen. Zusätzlich muss das 4.0-Update vor dem Dateiaustausch die unterstützte Ausgangsversion prüfen. Der untersuchte Arbeitsstand trägt noch die Versionsnummer 3.9.0.

| Reihenfolge | Befund | Nachweis | Abnahmekriterium |
| --- | --- | --- | --- |
| 1 | Konfiguration kann ohne Audit wirksam werden | HTTP und erneutes Einlesen der Datei | Bei abgelehntem Commit bleibt die bisherige Revision gültig, auch nach Neustart. |
| 2 | Sicherung und Bereinigung melden Erfolg ohne abschließendes Audit | Zwei Aufträge mit erzwungenem Commit-Fehler | Status und erforderlicher Nachweis werden gemeinsam festgeschrieben. Ein Wiederanlauf wiederholt keine Dateioperation. |
| 3 | Installer und Flyway akzeptieren unterschiedliche Voraussetzungen | Quelltextvergleich | Ein nicht unterstützter Stand bleibt unverändert. Ein Update von 3.9 auf 4.0 startet mit den vorhandenen Daten. |
| 4 | Fachlogik und Transaktionen liegen teilweise im HTTP-Einstieg. Abfragen überbrücken Modulgrenzen. | Klasseninventar, Bytecode und Abfragen | Kritische Schreibvorgänge haben einen verantwortlichen Dienst. Fremdlesezugriffe sind dokumentiert und getestet. |
| 5 | Lange Transaktionen und uneinheitliche Rechteprüfungen | Statische Prüfung | Paralleltests belegen das vereinbarte Verhalten bei Widerruf, langsamen Clients und großen Datenmengen. |

## Was beim Commit tatsächlich passiert

Die QS hat eine leere Instanz mit dem Testaufbau aus [JarborPostgresIT](../jarbor-server/src/test/java/dev/jarbor/JarborPostgresIT.java) gestartet. Die gesonderte Diagnose lief außerhalb der regulären Tests. Vor dem Eingriff wurden das temporäre Datenverzeichnis und das von PostgreSQL gemeldete `data_directory` abgeglichen. Der Cluster wurde anschließend gestoppt.

Für eine Wiederholung ausschließlich ein isoliertes Testsystem verwenden. Nach der Ersteinrichtung einen Constraint-Trigger auf `events` für `AFTER INSERT`, `DEFERRABLE INITIALLY DEFERRED`, pro Zeile anlegen. Nur für die vier folgenden Aktionen eine Testsequenz erhöhen und eine Exception auslösen. So schlägt der Abschluss der Transaktion fehl, nachdem der Aufruf zum Schreiben des Audits bereits zurückgekehrt ist. Die Sequenz erlaubt es, beim Hintergrundauftrag den tatsächlichen Versuch abzuwarten. HTTP-Aufrufe als angemeldeter Testadministrator mit Sitzungscookie, passendem `Origin` und `X-Depot-UI: 1` für Änderungen unter `/api/v1` ausführen und danach mit einer eigenen Datenbankverbindung lesen.

| Aktion | Ablauf | Beobachtung |
| --- | --- | --- |
| `CREATE_REPO` als Kontrolle | Lokales Release-Repository über `POST /repositories` anlegen | HTTP 500, kein Repository in `repos`. Der Rollback funktioniert. |
| `BACKUP` | `POST /backups`, nach HTTP 202 auf den Auditversuch warten | `backup_jobs.status = success`, ein Eintrag in `backup_files`, kein zugehöriges Audit. HTTP 202 bestätigt nur die Annahme. |
| `CLEANUP` | `POST /storage/preview` für `orphans`, danach `POST /storage/apply` mit der Vorschau-Revision | Null Löschkandidaten, HTTP 500, `maintenance_runs.status = success`, kein Abschlussereignis. Die Probe traf keine Nutzdaten. |
| `SETTINGS` | Aktuelle Revision laden, `DEPOT_SCAN_DAYS` von 30 auf 12 ändern, Ticket von `POST /settings/preview` über `POST /settings/apply` einlösen | HTTP 500. `GET /settings` liefert aktiv 30, gespeichert 12 und `pending=true`. Eine neue `InstanceConfig` im selben Verzeichnis liest 12. Kein vollständiger Prozessneustart. |

Insgesamt vier ausgelöste Fehler und null gespeicherte Ereignisse für diese Aktionen. Der Vergleich mit `CREATE_REPO` grenzt die Ursache auf die jeweiligen Transaktionsgrenzen ein. Die Probe belegt die Auswirkungen eines späten Fehlers. Sie sagt nichts über dessen Häufigkeit im Betrieb aus.

### 1 · Einstellungen

[Settings.apply](../jarbor-server/src/main/java/dev/jarbor/configuration/Settings.java#L201) ruft zuerst das Audit und dann [InstanceConfig.save](../jarbor-server/src/main/java/dev/jarbor/configuration/InstanceConfig.java#L178) auf. Die Datei wird atomar ersetzt und die Revision im Speicher aktualisiert. Der Spring-Commit steht zu diesem Zeitpunkt noch aus. Ein Rollback kann die Datei nicht zurücksetzen. Wer nach HTTP 500 von der alten Einstellung ausgeht, kann beim nächsten Laden eine unerwartete Änderung erhalten.

**Empfehlung.** Neue Revision zunächst als ausstehend ablegen. Bestätigung der Revision und Audit gemeinsam in PostgreSQL festschreiben. Nur bestätigte Revisionen aktivieren. Vor dem Start klären, wie Jarbor die letzte bestätigte Konfiguration für den Datenbankzugang findet. Bei einem Abbruch nach dem Commit muss die Aktivierung wiederholbar sein. Die Aufrufe einfach zu vertauschen verschiebt das Fehlerfenster. QS prüft Schreibfehler, abgelehnten Commit, Prozessabbruch vor und nach der Bestätigung sowie einen erneuten Aufruf mit derselben Revision.

### 2 · Auftragsabschluss

- [Backups](../jarbor-server/src/main/java/dev/jarbor/operations/Backups.java#L236) wiederholt [BackupJobStore.finish](../jarbor-server/src/main/java/dev/jarbor/operations/internal/persistence/BackupJobStore.java#L26) bis zu dreimal. Die Transaktion ist beim anschließenden `c.log` bereits abgeschlossen. Die Wiederholungen erfassen diesen letzten Schritt nicht.
- [Cleanup](../jarbor-server/src/main/java/dev/jarbor/operations/Cleanup.java#L236) schließt den Lauf über ein eigenes `TransactionTemplate` ab. Beim folgenden Auditfehler versucht die Fehlerbehandlung einen zweiten Abschluss. [MaintenanceStore.finish](../jarbor-server/src/main/java/dev/jarbor/operations/internal/persistence/MaintenanceStore.java#L20) ändert nur laufende Aufträge. Ein bereits gespeicherter Erfolg bleibt stehen. Der Befund betrifft das abschließende `CLEANUP` und erlaubt keine Aussage über fehlende Einzelbelege für gelöschte Artefakte.

**Empfehlung.** Je Fachvorgang in einem kurzen Service-Aufruf den bedingten Statuswechsel und das erforderliche Audit in dieselbe Transaktion legen. Nur bei tatsächlich geändertem Status protokollieren. Den gesamten Abschluss mit derselben Auftrags-ID wiederholen können. Archivierung und Löschung bleiben außerhalb dieser Transaktion. Nach einem Prozessabbruch müssen bereits ausgeführte Dateischritte erkennbar bleiben. QS prüft auch doppelte Abschlüsse, Fehlerstatus und geplante Leerlaufdurchgänge, für die heute bewusst kein Ereignis anfällt.

### 3 · Update vor der 4.0-Freigabe

[Setup](../jarbor-installer/src/main/java/dev/jarbor/setup/Setup.java#L129) lässt im Manifest Versionen von 0.9.0 bis 3.9.0 zu. Zusätzlich werden unter anderem PostgreSQL 17, Stillstand, Konfiguration und Sicherung geprüft. [ServerChecks](../jarbor-server/src/main/java/dev/jarbor/operations/ServerChecks.java#L26) vergleicht dabei kein laufendes Datenbankschema. [DatabaseMigrations](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/DatabaseMigrations.java#L81) übernimmt ein bestehendes Schema ohne Flyway-Historie nur nach [Abgleich mit der 3.9-Struktur](../jarbor-server/src/main/java/dev/jarbor/infrastructure/database/DatabaseMigrations.java#L126).

Ein älterer Stand, der die Vorprüfung besteht, aber ein abweichendes Schema hat, könnte erst nach dem Austausch der Dateien beim Start scheitern. Das ist ein Risiko aus der Codeprüfung. Ein fehlgeschlagenes Paketupdate wurde hier nicht nachgestellt.

Für den 4.0-Installer den [Zwischenschritt über 3.9](QS-Flyway-4.0.md) verbindlich prüfen. Jarbor 3.9 muss mit dem betroffenen Datenbestand erfolgreich gestartet worden sein. Das Manifest allein belegt den Schemastand nicht. Der frühere Flyway-Test mit einem signierten Minimalpaket deckte den erfolgreichen 3.9-Pfad ab. [Paket-QS](../qa/package.mjs#L20) testet heute den Vorgänger 3.8.0 für das Ziel 3.9.0. Beim Versionswechsel Negativfall vor Dateiaustausch, regulären Umstieg 3.9 → 4.0, verändertes Schema und Wiederanlauf unter Windows und Linux ergänzen. Die Freigabe des bisherigen 3.9-Installers bleibt davon unberührt.

## 4 · Schichten und Abhängigkeiten

### Wo die Transaktionen liegen

Die [Roadmap](Roadmap.md) weist Anwendungsdiensten die Transaktionssteuerung zu. Die folgende Bestandsaufnahme zählt die Produktionsklassen mit `@RestController` einschließlich des Anwendungseinstiegs. 112 Methoden verwenden die HTTP-spezifischen Mapping-Annotationen. Eine weitere Methode in [ArtifactProperties](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactProperties.java#L167) verarbeitet PUT und DELETE über ein gemeinsames `@RequestMapping`. Die Tabelle zählt diese Methode einmal. Die übrigen Spalten zählen Klassen und können sich überlappen.

| Paket | Controller | HTTP-Methoden im Code | Import aus internal.persistence | @Transactional | TransactionTemplate | @Scheduled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dev.jarbor direkt | 1 | 1 | 0 | 1 | 0 | 0 |
| analysis | 5 | 8 | 0 | 4 | 1 | 0 |
| artifacts | 5 | 15 | 5 | 5 | 0 | 0 |
| audit | 1 | 2 | 0 | 0 | 0 | 0 |
| builds | 3 | 11 | 1 | 3 | 2 | 0 |
| configuration | 1 | 3 | 0 | 1 | 0 | 0 |
| identity | 4 | 22 | 1 | 0 | 1 | 0 |
| maven | 4 | 9 | 0 | 0 | 0 | 0 |
| operations | 8 | 31 | 7 | 3 | 4 | 2 |
| repositories | 1 | 5 | 0 | 0 | 0 | 0 |
| webhooks | 1 | 6 | 1 | 1 | 0 | 0 |
| **Summe** | **34** | **113** | **15** | **18** | **8** | **2** |

Ein Import kann auch nur eine Projektion betreffen. Die 15 Klassen sind Prüfkandidaten. Die Zahlen messen weder die Anzahl der Schreibzugriffe noch die gleichzeitig offenen Transaktionen. Im Serverquelltext stehen insgesamt 161 `@Transactional`-Annotationen.

**Bewährte Muster.** [RepositoryManagement](../jarbor-server/src/main/java/dev/jarbor/repositories/RepositoryManagement.java#L100) bündelt Anlage und Audit, bestätigt durch die Rollback-Kontrolle. [Storage.upload](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java#L165) prüft die Identität und das Schreibrecht nach dem Empfang der Datei erneut, bevor die Metadaten veröffentlicht werden. [BuildController.publish](../jarbor-server/src/main/java/dev/jarbor/builds/BuildController.java#L39) liest den Bericht vor der Schreibtransaktion ein. Beim Selbstaufruf [ArtifactMutations.index → link](../jarbor-server/src/main/java/dev/jarbor/artifacts/internal/persistence/ArtifactMutations.java#L59) verlangen beide Methoden eine bestehende Transaktion. Hier wurde keine fehlende Transaktionsgrenze nachgewiesen.

**Konkrete Trennungen für die nächsten Änderungen**

1. [BuildPromotion](../jarbor-server/src/main/java/dev/jarbor/builds/BuildPromotion.java#L27) verwendet [ReleaseChecks](../jarbor-server/src/main/java/dev/jarbor/builds/ReleaseChecks.java#L24) als fachliche Abhängigkeit. Diese Klasse ist zugleich REST-Controller. Freigaberegeln und Nachweise in einen gemeinsamen Dienst verschieben, den beide Einstiege nutzen. Die Transaktion der Freigabe muss Rechte, Quoten, Verknüpfungen und Nachweise gemeinsam schützen.
2. [Operations.status](../jarbor-server/src/main/java/dev/jarbor/operations/Operations.java#L31) ruft [Backups.overview](../jarbor-server/src/main/java/dev/jarbor/operations/Backups.java#L107) auf. Die Suche nach vollständigen Archivpaaren registriert fehlende Metadaten. Die QS hat dies nach der Messung des Auditfehlers in einer separaten Probe mit dem erzeugten Archiv samt Index nachgestellt. Nur die zugehörige Zeile aus `backup_files` wurde im Test entfernt. Vor `GET /api/v1/operations` waren es null Zeilen, nach HTTP 200 wieder eine. Die Erkennung auf Ersatzinstallationen ist nützlich. Sie sollte beim Start oder über einen gezielten Abgleich laufen. Die Statusansicht sollte nur lesen.
3. `Backups` und `Integrity` enthalten Zeitsteuerung und HTTP-Einstiege. Planer und Controller sollten denselben Anwendungsdienst aufrufen. [StorageGate](../jarbor-server/src/main/java/dev/jarbor/operations/StorageGate.java#L24) erkennt Ausnahmen von der Lesesperre über die Methodennamen `apply` und `observe`. Nach einer Umbenennung könnte ein exklusiver Vorgang an seiner eigenen Lesesperre scheitern. Die Sperrart explizit kennzeichnen und mit konkurrierenden HTTP-Aufrufen prüfen.

Als erste ArchUnit-Regel nach der Trennung der Freigabe prüfen, dass Anwendungsdienste keine REST-Controller benötigen. Bei den Persistenzimporten zuerst die schreibenden Pfade in Betrieb, Artefakten und Webhooks entflechten. Schlanke Leseprojektionen dürfen erhalten bleiben.

### Was die Modulprüfung nicht sieht

Die fünf Maven-Module bauen gemeinsam. Das [Server-POM](../jarbor-server/pom.xml) bindet Modell, CLI, Installer und den Web-Build ein. Spring Boot Test, Testcontainers, Spring Modulith und ArchUnit sind Testabhängigkeiten. Das ausführbare `target/depot.jar` enthält 105 Bibliotheken unter `BOOT-INF/lib`, darunter keine dieser Testbibliotheken. Die Integritätsprüfung des Archivs bestand. Die kompilierten Serverpakete haben 49 gerichtete Beziehungen, davon 30 zwischen Fachpaketen, ohne Zyklus. Trotzdem können Abfragen fremde Tabellen und Entitäten lesen. Im Serverquelltext finden sich 44 Stellen mit `@NativeQuery` und fünf Aufrufe von `createNativeQuery(`. Diese Zählung erfasst weder alle HQL-Abfragen noch die Anzahl unterschiedlicher SQL-Anweisungen.

| Lesender Bereich | Beispiel | Kopplung |
| --- | --- | --- |
| Audit | [AuditStore](../jarbor-server/src/main/java/dev/jarbor/audit/internal/persistence/AuditStore.java#L18) | Liest `TrashBatchEntity` der Artefaktverwaltung für Sammelereignisse. Im Java-Graphen verwendet die Artefaktverwaltung das Audit. |
| Repositorys | [RepositoryStore](../jarbor-server/src/main/java/dev/jarbor/repositories/internal/persistence/RepositoryStore.java#L55) | Prüft vor Änderungen unter anderem Papierkorb, Webhooks, Token und Artefaktgrößen. |
| Builds | [BuildStore](../jarbor-server/src/main/java/dev/jarbor/builds/internal/persistence/BuildStore.java#L25) | Verknüpft historische Build-Dateien mit dem aktuellen Bestand in `repos` und `artifacts`. |
| Betrieb | [StoragePolicyStore](../jarbor-server/src/main/java/dev/jarbor/operations/internal/persistence/StoragePolicyStore.java#L38) | Aggregiert Repositorys, Artefakte und Papierkorb über mehrere Entitätstypen. |

Für jede dieser Abfragen verantwortliches Modul, benötigte Felder, Sperren und Verhalten bei fehlenden Zeilen festhalten. Änderungen am Schema gegen die betroffenen Leser testen. Mengenabfragen beibehalten, damit eine Auswertung keine Einzelabfrage pro Artefakt benötigt. Die Beispiele belegen fachübergreifende Lesezugriffe. Ein Schreibzugriff auf fremde Tabellen folgt daraus nicht.

## 5 · Transaktionsdauer und Nebenläufigkeit

| Pfad | Beobachtung im Code | Nächste QS-Prüfung |
| --- | --- | --- |
| [MavenResolution](../jarbor-server/src/main/java/dev/jarbor/analysis/MavenResolution.java#L122) | Graph und Auflösung halten einen lesenden `REPEATABLE_READ`-Snapshot während der Worker-Ausführung. Zwei Plätze begrenzen die Parallelität. Der [Worker](../jarbor-server/src/main/java/dev/jarbor/analysis/MavenResolution.java#L250) hat bis zu 30 Sekunden Zeit. [ArtifactImpact](../jarbor-server/src/main/java/dev/jarbor/analysis/ArtifactImpact.java#L100) prüft Rechte, Routen und Eingaben nach dem Snapshot erneut. | Rechte während der Auswertung entziehen und alle drei Antworten vergleichen. Festlegen, ob der Stand bei Aufruf oder Ausgabe gelten soll. Verbindungsauslastung und Wartezeiten messen. |
| [BackupArchive](../jarbor-server/src/main/java/dev/jarbor/operations/BackupArchive.java#L127) | Der Snapshot umfasst das Schreiben und Komprimieren der Objektdateien. | Bei großer Sicherung parallele Uploads messen. Prüfen, ob Datenexport und Objektliste innerhalb des Snapshots genügen. Die Objekte müssen bis zum Ende vor Bereinigung geschützt bleiben. Wiederherstellung und Prüfsummen erneut testen. |
| [BuildPromotion](../jarbor-server/src/main/java/dev/jarbor/builds/BuildPromotion.java#L73) | Beim Anwenden werden Repositorys vor der Prüfsummenberechnung gesperrt. | Große Freigabe mit konkurrierender Änderung testen. Bei vorgelagerter Prüfung Identität, Revision und unveränderten Inhalt unter Sperre erneut absichern. |
| [Settings](../jarbor-server/src/main/java/dev/jarbor/configuration/Settings.java#L201), [ArtifactProperties](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactProperties.java#L92), [WebhookController](../jarbor-server/src/main/java/dev/jarbor/webhooks/WebhookController.java#L24), [ReleaseChecks](../jarbor-server/src/main/java/dev/jarbor/builds/ReleaseChecks.java#L134) | Die Transaktion beginnt vor dem manuellen Lesen des JSON-Inhalts. Das Größenlimit von 2 MiB begrenzt die Datenmenge. | Langsam gesendete Anfragen testen. Eingaben vor der Schreibtransaktion einlesen und validieren. Veränderliche Rechte und Revisionen weiterhin darin prüfen. |
| [IdentityAccess](../jarbor-server/src/main/java/dev/jarbor/identity/IdentityAccess.java#L75) und [OidcLoginStore](../jarbor-server/src/main/java/dev/jarbor/identity/internal/persistence/OidcLoginStore.java#L19) | Die Veröffentlichung sperrt über die Konten und aktualisiert die Identität. Die OIDC-Abmeldung löscht separat die Login-Revision. Der OIDC-Lesezugriff verwendet im Unterschied zur [Token-Abfrage](../jarbor-server/src/main/java/dev/jarbor/identity/internal/persistence/TokenStore.java#L21) kein `FOR SHARE`. | Veröffentlichung nach der letzten Identitätsprüfung anhalten, gleichzeitig abmelden und den erlaubten Abschlusszeitpunkt festlegen. Es wurde kein unberechtigter Zugriff nachgewiesen. |

Die Transaktionsdauer wurde in diesem Schritt nicht unter Last gemessen. Die genannten Fehlerfenster sind Prüfaufträge.

## Versionspflege und Prüfumfang

Die Versionsangabe steht unter anderem im [Parent-POM](../pom.xml#L11), in der [Paketierung](../packaging/package.py#L14) und in der [Betriebsansicht](../web/src/Operations.tsx#L82). Vor dem Versionswechsel aus einer Quelle ableiten oder im Pakettest auf Übereinstimmung prüfen. Die Startklasse `dev.depot.Depot`, `depot.jar` und die Variablen `DEPOT_*` sind bestehende Kompatibilitätsschnittstellen.

Die QS hat die HTTP-Einstiege, Persistenz und Transaktionen sowie Modulgrenzen und Auslieferung getrennt geprüft. Unter Windows mit Java 21 und temporärem PostgreSQL 17.12 bestanden folgende Prüfungen.

- `mvn -Ppostgres-it "-Djarbor.it.postgres=local" verify` mit 210 regulären Java-Tests und vier PostgreSQL-Integrationstests, keine Fehler oder übersprungenen Tests.
- `python qa/modules.py` mit Paketgraph, ausführbarem JAR, 39 Web-Ressourcen und CLI.

Die Fehlerproben sind separate Diagnoseergebnisse. Sie sollten bei der Korrektur als automatisierte Tests mit dem gewünschten Sollverhalten in die PostgreSQL-Suite aufgenommen werden. Linux, Docker, Lasttests und ein installiertes 4.0-Update waren nicht Teil dieses Laufs.
