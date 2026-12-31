# Jarbor 4.0 · Paketstruktur und Maven-Module

**Architekturentscheidung** · [Roadmap](Roadmap.md) · [QS des Umbaus](QS-Modulstruktur-4.0.md) · Basis ist `dev.jarbor`. Die Umstellung von 3.9.0 erfolgt schrittweise. Die Zielstruktur und die Abnahmekriterien beschreiben den vereinbarten Umfang für 4.0.

**Umsetzungsstand** · Die fünf Maven-Module und die zehn Fachpakete des Servers sind angelegt. Der Server läuft mit [Spring Boot 4.2.1](QS-Spring-Boot-4.2.md) und Java 21. [Flyway](QS-Flyway-4.0.md) verwaltet das PostgreSQL-Schema bei Start und Wiederherstellung. Für Vergleichstests bleibt die Produktversion 3.9.0 erhalten. Der lokale Build ist kein veröffentlichtes 4.0-Paket. Die [Repository-Verwaltung](QS-JPA-Repositories-4.0.md), die [Identitätsverwaltung](QS-JPA-Identity-4.0.md), das [Audit-Modul](QS-JPA-Audit-4.0.md), die [Artefaktverwaltung](QS-JPA-Artifacts-4.0.md), das [Maven-Modul](QS-JPA-Maven-4.0.md), das [Build-Modul](QS-JPA-Builds-4.0.md), das [Analyse-Modul](QS-JPA-Analysis-4.0.md), das [Webhook-Modul](QS-JPA-Webhooks-4.0.md), die [Konfiguration](QS-JPA-Configuration-4.0.md) und [Betrieb und Wartung](QS-JPA-Operations-4.0.md) nutzen Hibernate und Spring Data JPA. Die [erste Architekturabnahme](QS-Architektur-4.0.md) beseitigt die zwölf wechselseitigen Paketabhängigkeiten. Die Paketprüfung erfasst auch längere Zyklen.

## Ein Server, fachlich gegliedert

Das Parent-POM `dev.jarbor:jarbor-parent` steuert den Maven-Reaktor und die gemeinsamen Versionen. Die fünf Build-Module grenzen Abhängigkeiten ab. Die fachlichen Module im Server sind Java-Pakete mit kleinen öffentlichen Schnittstellen. Sie werden zusammen als eine Anwendung mit einer PostgreSQL-Datenbank installiert.

| Maven-Modul | Zuständigkeit | Projektinterne Abhängigkeiten |
| --- | --- | --- |
| `jarbor-artifact-model` | `dev.jarbor.artifactmodel` mit Regeln für Artefaktpfade, Prüfsummen und Koordinaten | Keine |
| `jarbor-cli` | `dev.jarbor.cli` mit HTTP-Client und Befehlen | Artefaktmodell |
| `jarbor-installer` | `dev.jarbor.setup` mit Paketprüfung, Signaturprüfung und Installation | Artefaktmodell. Der Server stellt Prüfungen der Instanzkonfiguration und Sicherungen über eine Schnittstelle bereit. |
| [`jarbor-web`](../web/pom.xml) | React und TypeScript im bisherigen Ordner `web`. Das Modul führt den npm-Build aus. | Keine Java-Abhängigkeit |
| `jarbor-server` | `dev.jarbor.Jarbor` und die zehn Fachmodule. Der Server stellt das ausführbare Spring-Boot-JAR zusammen. | Artefaktmodell, CLI, Installer und Webdateien |

Seit [Schritt 8](QS-Installation-4.0.md) startet das ausführbare JAR über `dev.jarbor.Jarbor`. Der Einstieg `dev.depot.Depot` bleibt eine delegierende Klasse. Das geänderte Manifest verhindert einen Programmwechsel durch das ältere Setup ohne die neue Datenbankprüfung. Die Spring-Konfiguration liegt in `dev.jarbor`. CLI, Setup und Maven-Worker starten vor der Serverinitialisierung. Dateiname `depot.jar`, Dienstnamen, Datenverzeichnisse und `DEPOT_*` bleiben kompatibel.

### Abnahme des Maven-Builds

- Nur der Server erzeugt ein ausführbares Spring-Boot-JAR. Die Bibliotheken enthalten keine eingebettete Serverlaufzeit. Das Paketwerkzeug prüft die Webdateien weiterhin bytegenau unter `BOOT-INF/classes/static/`.
- Die CLI wird aus einem fremden Arbeitsverzeichnis aufgerufen. Versionsausgabe, Exitcodes und Protokoll bleiben stabil. Der Maven-Worker startet aus dem Server-JAR und über den Klassenpfad. Seine Standardausgabe bleibt dem Worker-Protokoll vorbehalten.
- Ein unveränderter 3.9-Prüfer muss ein isoliertes, mit einem Testschlüssel signiertes Paket über `install-signed` installieren und eine gestoppte Testinstanz über `update-signed` aktualisieren können. `verify-release` allein endet vor der Prüfung des entpackten Manifests.
- Auch die separat kompilierten QS-Helfer für Aufbewahrungsfristen müssen nach der Paketumstellung weiter funktionieren.

## Wer ist wofür zuständig?

Die Tabelle ordnet jede bestehende Tabelle aus [V1](../jarbor-server/src/main/resources/db/migration/V1__repository_and_backup_data.sql) und [V2](../jarbor-server/src/main/resources/db/migration/V2__local_state_and_indexes.sql) genau einem fachlich verantwortlichen Modul zu. Das Modul entscheidet über die Schreibregeln und seine JPA-Abbildungen. Die Namen der Tabellen bleiben dabei unverändert. Alle Module teilen sich eine geordnete Flyway-Historie.

| Paket unter dev.jarbor | Verantwortung | Tabellen aus 3.9 |
| --- | --- | --- |
| identity | Anmeldung, OIDC, Benutzer, Gruppen, Tokens und Pfadrechte. Spring-Security-Adapter bleiben intern. | accounts, oidc_logins, tokens, user_groups, memberships, permissions |
| repositories | Lokale, entfernte und virtuelle Quellen, Mitglieder, Reihenfolge, Richtlinien und Repository-Revisionen. | repos, deleted_repos |
| artifacts | Artefakte und Dateien, Prüfsummen, lokale Suche, Veröffentlichung, Papierkorb und Schutz bereits belegter Release-Pfade. | artifacts, trash_batches, trash_files, purged_paths |
| maven | Maven-GET, HEAD und PUT, Auswahl der Quelle, Remote-Abruf, Metadatenzusammenführung und Abrufdiagnose. | retrievals |
| analysis | POM-Index, effektives Modell, Abhängigkeitsgraph, Verwendungsanalyse und der zugehörige Worker. | pom_worker |
| builds | Build-Nachweise, Scanergebnisse, Freigabe und Übernahme in geschützte Repositories. | builds, build_files, build_promotions, release_checks, release_proofs |
| webhooks | Ziele, dauerhaft eingereihte Ereignisse, Zustellung und Wiederholung. | webhooks, webhook_events |
| audit | Unveränderliche Protokolleinträge und deren gefilterte Anzeige. | events |
| operations | Zeitpläne, Wartung, Speicherbereinigung, Integrität, Backup, Restore und Monitoring. Interne Teilpakete nach Aufgabe. | storage_policy, maintenance_runs, integrity_report, integrity_plan, integrity_history, orphan_observations, backup_policy, backup_jobs, backup_files, monitor_policy, monitor_samples, monitor_alerts |
| configuration | Einrichtungsfortschritt, Startwerte, Servereinstellungen, Zertifikate und Verbindungsvorgaben. | depot_setup |

Die Trennung zwischen `repositories`, `artifacts` und `maven` ist für Jarbor besonders wichtig. Für eine Anfrage an ein virtuelles Repository liefert `repositories` die geordneten Quellen. `maven` orchestriert die Auflösung und den erlaubten Remote-Abruf. `artifacts` liest und speichert die konkreten Dateien. Die Suche im lokalen Bestand löst keinen Remote-Abruf aus. Für die Leistungsübersicht bezieht `operations` die aggregierten Abrufdaten über [Retrievals](../jarbor-server/src/main/java/dev/jarbor/maven/Retrievals.java). Pfade, Konten und einzelne Auflösungsschritte bleiben innerhalb der Abrufdiagnose.

Für Build-Verweise definiert `artifacts` die Schnittstelle [BuildLinks](../jarbor-server/src/main/java/dev/jarbor/artifacts/BuildLinks.java). Das Build-Modul implementiert sie mit `Builds.links`. Die Verwendungs- und Auswirkungsanalyse beziehen ihre Build-Treffer über `Builds.evidence`. Beide Abfragen prüfen zuerst die Lesbarkeit des gesamten Builds. Ein Build, der dieselbe Eingabedatei in mehreren Modulen verwendet, zählt in der Analyse einmal.

`analysis` verwaltet die Steuerung des POM-Workers. Die abgeleiteten Felder in `artifacts` gehören zur Artefaktverwaltung. [ArtifactUsageIndex](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactUsageIndex.java) stellt dafür begrenzte Abfragen und die kurze Schreibtransaktion bereit. Die Leistungsübersicht erhält die globale Abdeckung und den Pausenstatus über [PomWorkerControl](../jarbor-server/src/main/java/dev/jarbor/analysis/PomWorkerControl.java).

Die Pakete `artifactmodel`, `cli` und `setup` gehören zu den oben genannten separaten Maven-Modulen. Sie besitzen keine eigenen Fachtabellen. Keines davon darf das Servermodul importieren.

## Identitätsverwaltung

Das Paket `dev.jarbor.identity` enthält die HTTP-Endpunkte, Anwendungsdienste und Zugriffskontrollen. Die [Persistenz](../jarbor-server/src/main/java/dev/jarbor/identity/internal/persistence) bleibt intern. Die sechs Tabellen werden über fünf Spring-Data-Repositories verwaltet. Gruppen und Mitgliedschaften haben einen gemeinsamen Datenzugriff.

| Komponente | Aufgabe |
| --- | --- |
| [Accounts](../jarbor-server/src/main/java/dev/jarbor/identity/Accounts.java) | Einrichtung, Passwortprüfung, Kontenverwaltung und Sitzungsrevisionen |
| [PermissionManagement](../jarbor-server/src/main/java/dev/jarbor/identity/PermissionManagement.java) | Gruppen, Mitgliedschaften, Regeln und Vorschau der wirksamen Rechte |
| [TokenManagement](../jarbor-server/src/main/java/dev/jarbor/identity/TokenManagement.java) | Technische Zugänge ausstellen, auflisten und widerrufen |
| [IdentityAccess](../jarbor-server/src/main/java/dev/jarbor/identity/IdentityAccess.java) | Identität und Rechte neu laden sowie vor der Veröffentlichung sperren |
| [SecurityConfiguration](../jarbor-server/src/main/java/dev/jarbor/identity/SecurityConfiguration.java) und [JarborAuthenticationProvider](../jarbor-server/src/main/java/dev/jarbor/identity/JarborAuthenticationProvider.java) | [Spring Security](QS-Spring-Security-4.0.md) prüft Anfragen und Methoden. Die Controller erhalten die Identität aus dem SecurityContext. |
| [Oidc](../jarbor-server/src/main/java/dev/jarbor/identity/Oidc.java) und [OidcClient](../jarbor-server/src/main/java/dev/jarbor/identity/OidcClient.java) | Firmenanmeldung über Spring Security OAuth2 Client, lokale Gruppenzuordnung und Widerruf von Anmeldungen |

## Vier Entscheidungen an konkreten Abläufen

1. **Rollenwechsel.** Der interne Kontendienst aktualisiert Rolle und Revision und lässt den Vorgang in derselben Transaktion über [AuditTrail](../jarbor-server/src/main/java/dev/jarbor/shared/AuditTrail.java) protokollieren. Der Schreibzugriff des Audit-Moduls braucht keine Rückfrage an die Kontenverwaltung. Der aufrufende Dienst übergibt die Identität des Handelnden. Bei Abfragen muss der Zugriff auf die sichtbaren Einträge begrenzt bleiben.
2. **Upload.** `maven` nimmt die Anfrage entgegen. `artifacts` prüft unmittelbar vor der Veröffentlichung über `identity` die aktuelle Berechtigung und über `repositories` den gültigen Repository-Stand. Die fachliche Sperre bleibt auf den abschließenden Datenbankschritt begrenzt. Die Übertragung großer Dateien bleibt außerhalb dieser Transaktion. Die Regel für geschützte Ziele gehört zur Repository-Richtlinie. Damit benötigt `artifacts` keinen Rückverweis auf `builds`.
3. **Webhook.** [Storage](../jarbor-server/src/main/java/dev/jarbor/artifacts/Storage.java) veröffentlicht vor dem Schreiben ein [ArtifactPublication](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactPublication.java). Ein synchroner Listener in [Webhooks](../jarbor-server/src/main/java/dev/jarbor/webhooks/Webhooks.java) kann dadurch noch den alten Dateistand vergleichen und den Auftrag innerhalb derselben Transaktion speichern. Erst nach erfolgreichem Commit darf ein separater Sender ihn zustellen. Bei einem Rollback darf kein zustellbarer Auftrag übrig bleiben.
4. **Suche und Auswertung.** Die fachliche Suche einschließlich Trefferzahl und Seitenbildung liegt bei `artifacts`. Berechtigungsregeln kommen aus `identity`. Erst die erlaubten Treffer zählen und paginieren. `analysis` verwendet öffentliche, gefilterte Leseschnittstellen. Für teure Auswertungen sind gebündelte Projektionen sinnvoll. Keine JPA-Beziehungen quer durch die Module und kein Nachladen je Treffer.

Normale Anwendungsfälle verwenden die öffentlichen Schnittstellen des zuständigen Moduls. Backup und Restore bleiben als eng begrenzte technische Ausnahme tabellenübergreifend, einschließlich der vorhandenen PostgreSQL-COPY-Verarbeitung. Der Wiederherstellungstest prüft alle unterstützten Archivformate und deaktivierte Webhooks.

## Reihenfolge der Umstellung

| Schritt | Zuschnitt | Prüfnachweis |
| --- | --- | --- |
| 1 | Bestehende Tests und Abhängigkeiten als Referenz sichern. Erste ArchUnit-Regeln für ausgegliederte Pakete aktivieren. | Für die neuen Pakete keine zusätzlichen Rückverweise in die alten Implementierungen. Verbleibende Altverweise ausdrücklich erfassen. |
| 2 | Pfadprüfung aus `Catalog.safePath` und Prüfsummenbildung aus `Storage.hash` lösen. Danach die CLI abgrenzen. | Gültige und ungültige Pfade, SHA-256, Exitcodes und Übertragungen prüfen. Die CLI startet ohne Datenbank und Serverkontext. |
| 3 | Repository-Verwaltung auf Hibernate und Spring Data JPA umstellen und Audit-Schreibvertrag abgrenzen. | [Katalog, Revisionen, Quoten, Referenzen, Sichtbarkeit und Rollback](QS-JPA-Repositories-4.0.md). |
| 4 | [Konten, Gruppen, Pfadrechte, Tokens und OIDC-Anmeldungen](QS-JPA-Identity-4.0.md) auf JPA umstellen. | Keine vertraulichen Zusatzfelder, stabile Sortierung, konstante Abfragezahl für die Liste, Rechteentzug während Upload und gemeinsamer Rollback. |
| 5 | `Api` und `Catalog` nach Anwendungsfall aufteilen. Zuerst Tokenverwaltung, dann Suche, Quellenwahl und Veröffentlichung. | Bestehende HTTP-Pfade, JSON, Rechte, Pagination und Verhalten bei parallelen Erstabrufen bleiben erhalten. |
| 6 | [Audit-Modul](QS-JPA-Audit-4.0.md) auf JPA umstellen. | Gemeinsamer Rollback, Datenbankzeit, Historie nach Wiederanlage, Sichtbarkeit vor Seiteneinteilung und CSV-Grenze. |
| 7 | [Artefaktverwaltung](QS-JPA-Artifacts-4.0.md) auf JPA umstellen. | Atomare Veröffentlichung, begrenzte Projektionen, aktuelle Pfadrechte, konkurrierende Änderungen, Wiederherstellung und erneute Indexierung. |
| 8 | [Maven-Modul](QS-JPA-Maven-4.0.md) auf JPA umstellen. | Abrufdiagnose, Quellenfilter, JSON-Export, Aufbewahrung und Leistungsübersicht mit gemeinsamen Sichtbarkeitsgrenzen. |
| 9 | [Build-Modul](QS-JPA-Builds-4.0.md) auf JPA umstellen. | Sichtbarkeit vor Zählung und Seitenbildung, Dateireihenfolge, Build-Info, Freigabenachweise und gemeinsamer Rollback. |
| 10 | [Analyse-Modul](QS-JPA-Analysis-4.0.md) auf JPA umstellen. | Direkte und transitive Abhängigkeiten, Standortreihenfolge, Sichtbarkeit, Indexabdeckung und transaktionale Steuerung des POM-Workers. |
| 11 | [Webhook-Modul](QS-JPA-Webhooks-4.0.md) auf JPA umstellen. | Gemeinsamer Rollback mit dem Upload, begrenzte Historie je Ziel, parallele Sender, Wiederholung und pausierte Rücksicherung. |
| 12 | [Konfiguration](QS-JPA-Configuration-4.0.md) auf JPA umstellen. | Einrichtungsstand, konsistente Vorschau, erneute Prüfung bei Übernahme, Konflikte mit Dateiänderungen, Neustart und Rücksicherung. |
| 13 | [Betrieb und Wartung](QS-JPA-Operations-4.0.md) auf JPA umstellen. | Speicherfristen, Zeitpläne, Integritätsprüfung und Reparatur, Monitoring, Sicherungsaufträge und Wiederherstellung. |
| 14 | Verbleibende Abläufe schrittweise zuordnen. Spring Modulith und ArchUnit nach jeder Ausgliederung ausführen. | Keine Zyklen zwischen fertigen Modulen, keine fremden internen Zugriffe. Abschließend Server, CLI, Setup, Worker, Update und Restore unter Windows und Linux prüfen. |

Die bisherige Klasse `Api` ist in [Übersicht](../jarbor-server/src/main/java/dev/jarbor/OverviewController.java), [Tokens](../jarbor-server/src/main/java/dev/jarbor/identity/TokenController.java), [Artefaktsuche](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactQueryController.java) und [Artifactory-Adapter](../jarbor-server/src/main/java/dev/jarbor/maven/ArtifactoryController.java) aufgeteilt. Die [Release-Richtlinie](../jarbor-server/src/main/java/dev/jarbor/repositories/ReleasePolicy.java) ist vom Build-Controller getrennt.

Die [Service-Schichten](QS-Service-Schichten-4.0.md) trennen die HTTP-Einstiege von den Anwendungsdiensten. Controller binden Anfragen und formatieren Antworten. Dienste prüfen fachliche Regeln, koordinieren Transaktionen und verwenden die Persistenz ihres Fachmoduls. Der [OperationsScheduler](../jarbor-server/src/main/java/dev/jarbor/operations/OperationsScheduler.java) ruft die Dienste für Zeitpläne und die Wiederholung offener Auftragsabschlüsse auf.

Zwischen den Maven-Modulen gibt es keine zyklischen Abhängigkeiten. Auch die zehn Fachpakete des Servers bilden einen gerichteten Graphen ohne Zyklen. Die Anwendung in `dev.jarbor` darf Fachmodule zusammenführen. Hilfstypen in `dev.jarbor.shared` dürfen keine Servermodule aufrufen. [Catalog](../jarbor-server/src/main/java/dev/jarbor/repositories/Catalog.java) stellt fachliche Lesemethoden bereit. Die zehn Fachmodule kommen ohne direkte JDBC-Zugriffe aus. In der [Datenbankinfrastruktur](../jarbor-server/src/main/java/dev/jarbor/infrastructure) liegen die Flyway-Initialisierung, die nebenläufige Indexwartung und der PostgreSQL-COPY-Adapter für Sicherung und Wiederherstellung. Nur `BackupArchive` und sein Manifest verwenden diesen Adapter. `ServerChecks` ruft für die Offline-Updateprüfung ausschließlich `UpdateDatabase` auf. [Die Paketprüfung](../qa/modules.py) prüft zusätzlich zu Bibliotheken und Startformat den kompilierten Server einschließlich der technischen Pakete auf Zyklen. Die [Architekturtests](QS-Architektur-4.0.md) prüfen die öffentlichen Schnittstellen mit Spring Modulith und die zulässigen direkten Abhängigkeiten, Persistenz- und Webgrenzen mit ArchUnit.

Die [Prüfung der Datenzugriffe](QS-Datenzugriffe-4.0.md) ergänzt die Paketregeln um Tabellenzuständigkeiten und erlaubte native Aufrufstellen. Der Wiederanlauf der Einstellungen und die Sammelprotokollierung verwenden zusammen drei explizite, unveränderliche Lesemodelle.
