# Jarbor 4.0 · Trennung der Service-Schichten

[Architekturabnahme](QS-Architektur-4.0.md) · [Bestandsaufnahme](QS-Servicearchitektur-4.0.md) · [Transaktionen und Audit](QS-Transaktionen-4.0.md)

## Schritt 6 · Ergebnis

Die HTTP-Controller binden Eingaben, prüfen die HTTP-Vorgaben und übersetzen Ergebnisse in Antworten. Anwendungsdienste prüfen die fachlichen Voraussetzungen, koordinieren die Abläufe und steuern die Transaktionen. Die sechs Zeitpläne für Betrieb und Wartung sind im [OperationsScheduler](../jarbor-server/src/main/java/dev/jarbor/operations/OperationsScheduler.java) gebündelt. Die übrigen vier Zeitpläne gehören zu den Hintergrundaufgaben für POMs, Abrufhistorie und Webhooks.

| Produktionscode des Servers | Nach Schritt 5 | Nach Schritt 6 |
| --- | ---: | ---: |
| REST-Controller | 34 | 28 |
| Methoden mit HTTP-Mapping | 113 | 113 |
| Davon mit Admin-Vorgabe | 65 | 65 |
| Controller mit Import aus `internal.persistence` | 15 | 0 |
| Controller mit `@Transactional` | 17 | 0 |
| Controller mit `TransactionTemplate` | 8 | 0 |
| Controller mit `@Scheduled` | 2 | 0 |
| Zeitpläne insgesamt | 10 | 10 |

Gezählt wurden Klassen je Merkmal. Die Kategorien überschneiden sich. Eine Methode mit mehreren Pfaden zählt einmal. Bei der Bestandsaufnahme in Schritt 4 hatten noch 18 Controller eine Transaktionsannotation. Schon in Schritt 5 wechselte die Steuerung der Einstellungsänderung in einen Dienst.

## Aufteilung

| Bereich | Verantwortung |
| --- | --- |
| Übersicht, Audit und Repositorys | [OverviewService](../jarbor-server/src/main/java/dev/jarbor/OverviewService.java) erstellt die Übersicht innerhalb eines konsistenten Lesestands. Die bestehenden Dienste für Audit und Repository-Verwaltung bleiben die fachlichen Einstiege. CSV-Formatierung und Download-Header gehören zum HTTP-Adapter. |
| Identität und Einstellungen | [AccountLogin](../jarbor-server/src/main/java/dev/jarbor/identity/AccountLogin.java) koordiniert die Anmeldung und Passwortprüfung. [Oidc](../jarbor-server/src/main/java/dev/jarbor/identity/Oidc.java) verwaltet die einmaligen Anmeldevorgänge und die Buchung der Sitzung. Cookie, Redirect und Servlet-Sitzung liegen im HTTP-Adapter. Benutzer- und Tokenlisten haben festgelegte Ausgabefelder. [Settings](../jarbor-server/src/main/java/dev/jarbor/configuration/Settings.java) übernimmt Vorschau und Tickets. `SettingsCommit` behält die Commit- und Wiederanlauflogik. |
| Maven und Artefakte | [MavenContent](../jarbor-server/src/main/java/dev/jarbor/maven/MavenContent.java) prüft Ziele, Pfadrechte, Snapshot-Voraussetzungen und Prüfsummen. Der Dienst öffnet den Eingabestrom für den Upload erst nach diesen Prüfungen. Die Artifactory-Abfragen, Artefaktsuche, Baumansicht, Änderungen und Eigenschaften haben eigene Dienste. Die Übertragung großer Dateien bleibt außerhalb der Veröffentlichungstransaktion. |
| Builds und Analyse | [ReleaseChecks](../jarbor-server/src/main/java/dev/jarbor/builds/ReleaseChecks.java) wird von der Freigabe und dem HTTP-Adapter gemeinsam verwendet. Builds und Build Info nutzen dieselbe Veröffentlichung. Analyse, Vergleich, Abhängigkeitsgraph und Auswirkungsanalyse verwenden die vorhandenen Lesetransaktionen und Abbruchmechanismen. |
| Betrieb und Webhooks | Die Betriebseinstiege verwenden Dienste für Sicherungen, Integrität, Reparatur, Speicher, Wartung und Monitoring. [StorageGate](../jarbor-server/src/main/java/dev/jarbor/operations/StorageGate.java) erkennt Ausnahmen von der Lesesperre über eine Annotation. [WebhookManagement](../jarbor-server/src/main/java/dev/jarbor/webhooks/WebhookManagement.java) prüft Ziele und Berechtigungen und speichert Änderungen samt Audit. |

**Betriebsübersicht.** `GET /api/v1/operations` liest den letzten verfügbaren Eintrag aus dem Sicherungskatalog. Die dedizierte Sicherungsansicht `GET /api/v1/backups` erkennt weiterhin nachträglich bereitgestellte Archivpaare. Eine neu kopierte Sicherung erscheint dadurch in der Betriebsübersicht erst nach dem Katalogabgleich. Der Regressionstest entfernt in einer isolierten Datenbank nur die Katalogzeile und prüft beide Lesewege.

## Automatische Grenzen

[WebArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/WebArchitectureTest.java) prüft die kompilierten Klassen. Jeder Controller benötigt eine direkte Abhängigkeit zu einem Anwendungsdienst. Zugriffe auf interne Persistenz, Spring Data, Transaktionssteuerung und Zeitplanung sind dort untersagt. Andere Anwendungsklassen dürfen keine Controller aufrufen. Spring-Dienste dürfen keine Servlet- oder MVC-Bindungen verwenden. Die bisherigen Prüfungen für Method Security, Identitätsparameter und Modulgrenzen bleiben aktiv.

Die Regeln erfassen strukturelle Abhängigkeiten. Sie entscheiden nicht, ob jede einzelne fachliche Prüfung am richtigen Ort liegt. Die QS hat daher auch die Aufrufwege, JSON-Verarbeitung, Berechtigungsprüfungen, Sperren und Transaktionsgrenzen im Quelltext verglichen. Spring-HTTP-Statusfehler und JSON-Eingaben kommen weiterhin in einzelnen Diensten vor. SQL- und HQL-Zugriffe auf andere Fachbereiche sind Gegenstand von Schritt 7.

## Prüflauf

Unter Windows mit Java 21 und PostgreSQL 17.12 wurde der vollständige Build über `mvn -Ppostgres-it "-Djarbor.it.postgres=local" verify` ausgeführt. Alle 238 regulären Tests und acht Integrationstests bestanden ohne Auslassungen. Dazu gehören die Regressionstests für die drei Commit-Fehler aus Schritt 5. Die [Modulprüfung](../qa/modules.py) bestätigte 30 Fachabhängigkeiten, insgesamt 49 Paketbeziehungen, keinen Zyklus und ein funktionsfähiges JAR mit CLI. Die [separate Flyway-QS](../qa/flyway.py) bestand einschließlich der sechs Sicherungsformate und 114 Aufbewahrungsprüfungen.

Ein einmaliger Vergleich der kompilierten Klassen vor und nach der Umstellung erfasste die HTTP-Mappings einschließlich Parameterbindung, Statusannotation und Admin-Vorgabe sowie die Zeitpläne. Nach dem Zusammenführen von Klassen- und Methodenpfaden und dem Sortieren der Attribute der Zeitpläne blieb keine Differenz. Dieser Vergleich ist kein vollständiger Vergleich aller möglichen JSON-Antworten.

| Zusätzliche Prüfung am laufenden Server | Ergebnis |
| --- | --- |
| [Spring Security](../qa/spring-security.mjs) und [OIDC](../qa/oidc.mjs) | 76 und 125 HTTP-Prüfungen, 14 Code-Austausche mit einem lokalen Testanbieter |
| [Artefakte](../qa/artifacts.mjs), [Eigenschaften](../qa/properties.mjs) und [Builds](../qa/builds.mjs) | 180, 223 und 198 HTTP-Prüfungen |
| [Maven-Katalog](../qa/maven-catalog.mjs) | 2.500 Module über alle Ergebnisseiten vollständig und ohne Duplikate, kombinierte Filter geprüft |
| [Webhooks](../qa/integrations.mjs) | 283 HTTP-Prüfungen und 14 signierte HTTPS-Übertragungen einschließlich Wiederholungen und pausierter Zustellung |

| [Auswirkungsanalyse](../qa/impact.mjs) | 205 HTTP-Prüfungen einschließlich paralleler Projektanalyse |
| [Speicher](../qa/storage.mjs), [Integrität](../qa/integrity.mjs) und [Reparatur](../qa/repair.mjs) | 234, 222 und 146 HTTP-Prüfungen |
| [Sicherungen](../qa/backups.mjs) | 156 HTTP-Antworten, Wiederherstellung in ein separates Ziel, 150 Objektprüfsummen, Schlüssel und unveränderte Live-Daten geprüft |
| [Konfiguration](../qa/settings.mjs) | 132 HTTP-Prüfungen über drei Starts (87, 35 und 10). Die QS simulierte eine unterbrochene Veröffentlichung der Konfigurationsdatei und prüfte anschließend Aktivierung und Rücknahme. |

## Einordnung

Beim ersten gemeinsamen HTTP-Lauf ergab die parallele Auswirkungsanalyse für das sechste Projekt `incomplete` statt `absent`. Bei der ersten Webhook-Zustellung fehlte der erwartete Status 503. Beide Prüfungen bestanden auf getrennten, frisch eingerichteten Instanzen mit unveränderten Testvorgaben. Die Ursache bleibt offen. Bei Betrieb und Konfiguration überschritt jeweils eine Instanz die Startfrist von 130 Sekunden. Die externen Testskripte warteten bei der Wiederholung bis zu 400 Sekunden auf die Bereitschaft. Beim Konfigurationstest wurde zusätzlich die JVM-Option `-XX:TieredStopAtLevel=1` verwendet. Die Startzeit unter Last bleibt ungeklärt.

Die zusätzlichen Laufzeitprüfungen verteilen sich auf zwei aufeinanderfolgende Builds. Die letzte Korrektur bewahrt bei gleichzeitig ungültigen Suchparametern die bisherige Reihenfolge der Fehlermeldungen. Der abschließende Maven-Lauf enthält dafür einen neuen Regressionstest. Die Prüfungen liefen mit lokalen PostgreSQL-Instanzen unter Windows. Docker, Linux sowie Installation und Update waren nicht Teil dieses Laufs.
