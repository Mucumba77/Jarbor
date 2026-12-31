# Jarbor 4.0 · Architekturabnahme der Paketabhängigkeiten

[Modulstruktur](Modulstruktur-4.0.md) · [Roadmap](Roadmap.md) · [Automatische Prüfung](../qa/modules.py)

## Schritt 1 · Zyklen auflösen

Die zehn Fachpakete des Servers hatten vor diesem Schritt 42 gerichtete Abhängigkeiten. Zwölf Paketpaare verwendeten sich in beiden Richtungen. Jetzt verbleiben 30 gerichtete Abhängigkeiten. Alle zwölf Rückverweise sind entfernt. Es gibt keine neuen Verbindungen zwischen den Fachpaketen und keinen indirekten Zyklus.

Die Zahlen beziehen sich auf den kompilierten Produktionscode. Mehrere Klassen, die dieselbe Paketgrenze in derselben Richtung überschreiten, zählen einmal. Die Prüfung fasst Unterpakete mit ihrem Fachpaket zusammen. Sie bezieht außerdem die Anwendung in `dev.jarbor`, die gemeinsamen Typen in `shared` und die Datenbankinfrastruktur ein. Interne Klassenbeziehungen innerhalb eines Fachpakets sind keine eigenen Modulgrenzen.

### Was hat sich geändert?

| Entfernter Verweis | Neue Zuständigkeit |
| --- | --- |
| analysis → operations | Der POM-Worker benötigt die Lesesperre aus `SnapshotGate`. `StorageGate` stellt sie bereit. |
| artifacts → analysis | Der Versionsvergleich liegt bei der Analyse. `ArtifactSelection` prüft für den Vergleich und die Dateiansichten die physische Quelle und die Leserechte. |
| artifacts → builds | `BuildLinks` beschreibt die erlaubten Verweise auf sichtbare Builds. Das Build-Modul liefert die Treffer. |
| artifacts → maven | `CachedResolver` definiert den Zugriff auf vorhandene Dateien und die gemeinsame Auswahl der Quelle. `MavenXml` liegt bei den lokalen Metadaten. |
| configuration → identity | `SettingsAccess` liefert Gruppen und sperrt das Administratorkonto beim Anwenden. Vorschauen bleiben an die Sitzung und Kontorevision gebunden. |
| configuration → repositories | `RepositoryReferences` liefert Konfigurationsverweise. `Connections` definiert die benötigten Verbindungsdaten. `ReleaseSettings` validiert die Eingaben, `ReleasePolicy` entscheidet über Schreibrechte. |
| identity → artifacts | `ArtifactPresence` beantwortet für die Rechtevorschau, ob eine konkrete Datei vorhanden ist. Die Abfrage lädt keine Artefaktentität. |
| identity → repositories | `PermissionTargets` beschränkt den Austausch auf die Informationen und Sperren für Regeln, Tokens und die Rechtevorschau. Zugangsdaten bleiben im Repository-Modul. |
| maven → operations | `MavenTransfer` hält die Zuordnung und Bytezahlen pro Anfrage fest. Das Monitoring liest sie nach der Verarbeitung aus. |
| repositories → artifacts | `RepositoryInventory` liefert aggregierte Bestände. SQL-Filter für die Artefaktsuche bleiben in der Artefaktpersistenz. |
| repositories → maven | Die Quellenvorschau gehört zur Maven-Auflösung. Für den expliziten Verbindungstest gibt es `RepositoryProbe`. |
| repositories → operations | Das Ereignis `RepositoryRemoved` entfernt erst nach dem Commit die Zähler der gelöschten Instanz. Ein Rollback erhält sie. |

Die HTTP-Pfade, das Datenbankschema und die Installationsform bleiben gleich. Die bestehenden fünf Maven-Module bleiben erhalten. Die gemeinsamen Typen in `dev.jarbor.shared` dürfen keine anderen Serverpakete referenzieren. Nur die Anwendung führt die Fachmodule im Wurzelpaket zusammen.

### Prüfmethode

Nach `mvn clean verify` liest `python qa/modules.py` mit `jdeps` den Bytecode aus. Die bisherige Ausnahmeliste für zwölf Paare entfällt. Eine topologische Prüfung meldet bei einem Zyklus den konkreten Pfad. Rückverweise auf die Startklasse und Zugriffe auf fremde interne Pakete werden ebenfalls abgelehnt. Die getrennte Prüfung der eingebetteten Bibliotheken bleibt bestehen.

Als Gegenprobe wurde der Abhängigkeitsgraph des Ausgangsstands abgewiesen. Ein separat kompiliertes Beispiel mit dem Zyklus `artifacts → identity → configuration → artifacts` scheiterte ebenfalls. Es enthielt kein direkt gegenseitiges Paar.

### Abnahme der Entkopplung unter Windows

Der vollständige Build lief mit JDK 21, Maven 3.9.9 und PostgreSQL 17.12. Alle 196 Java-Tests liefen ohne Fehler oder Auslassungen. Die Paketprüfung ermittelte 30 gerichtete Verbindungen zwischen Fachpaketen und 49 einschließlich der technischen Pakete und der Anwendung. Sie prüfte zugleich das ausführbare JAR, die fünf Module, 39 Web-Ressourcen und den CLI-Start.

- Die neuen Tests prüfen die Rechtevorschau, die begrenzte Existenzabfrage, die Auswahl von Snapshot-Quellen und die Verarbeitung der Löschereignisse nach Commit und Rollback.
- Auf dem abschließenden Stand liefen 1.201 HTTP-Prüfungen am JAR. Sie umfassen Spring Security, Identitäten, Berechtigungen, Repositories, Quellenvorschau mit lokalem HTTPS-Server, Freigaben, Artefaktvergleich, Build-Verweise und Monitoring. Die Vorschau selbst öffnete keine Verbindung zur entfernten Quelle.
- Weitere 132 HTTP-Prüfungen liefen für die Konfiguration mit Start über den Klassenpfad und zwei Neustarts. Geprüft wurden unter anderem die Sitzungsbindung, OIDC, Zertifikatsprofile, Historie und Rücknahme einer Änderung.
- Begleitende Läufe während des Umbaus deckten weitere Anwendungsfälle ab, darunter die Suche über 2.500 Module und 21 Referenzfälle mit Maven. Der Maven-Worker lieferte für ein separates minimales POM über Klassenpfad und JAR dasselbe vollständige Ergebnis.
- `python qa/flyway.py` prüfte Migrationen, die Sicherungsformate 1 bis 6 mit Fehlerfällen, die JPA-Zugriffe und 114 Prüfungen zur Aufbewahrung verwaister Objekte.

## Schritt 2 · Spring Modulith und ArchUnit

Im [Server-POM](../jarbor-server/pom.xml) sind Spring Modulith Core 2.2.0 und ArchUnit JUnit 5 1.5.1 auf den Testklassenpfad begrenzt. Die Tests laufen im Maven-Reaktor ab der Phase `test`. Für den separaten JAR-Test mit `python qa/modules.py` ist ein vollständiger Paketbau erforderlich.

| Test | Verantwortung |
| --- | --- |
| [ModulithArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/ModulithArchitectureTest.java) | `ApplicationModules.of(Jarbor.class)` muss alle 15 Module erkennen. `verify()` prüft die geschlossenen Modulgrenzen und die Zyklen ohne ausgeblendete Verstöße. |
| [ModuleArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/ModuleArchitectureTest.java) | ArchUnit kontrolliert die erlaubten direkten Verbindungen aus [JarborModules](../jarbor-server/src/test/java/dev/jarbor/JarborModules.java). Die Fachpakete dürfen das Wurzelpaket und den alten Startadapter nicht aufrufen. |
| [PersistenceArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/PersistenceArchitectureTest.java) | Jede der zehn Domänen hat eigene JPA-Entitäten und Spring-Data-Repositories. Fremde Zugriffe auf interne Pakete sind unzulässig. Die Regeln begrenzen die Nutzung von Hibernate, JDBC, Flyway und den Zugriff auf den COPY-Adapter. |
| [WebArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/WebArchitectureTest.java) | Spring-Security-Implementierungen gehören zur Identitätsverwaltung. Kontoparameter in HTTP-Handlern benötigen `@AuthenticationPrincipal`. Die Persistenz darf keine Servlet- oder Controller-Abhängigkeiten haben. |

Die 15 erkannten Module bestehen aus den zehn Fachpaketen, `shared`, `infrastructure` und den drei Java-Bibliotheken `artifactmodel`, `cli` und `setup`. Die Anwendung selbst liegt in `dev.jarbor`. Das Web-Frontend bleibt ein eigenes Maven-Modul ohne Java-Paket.

Beim ersten Lauf fiel der Zugriff von `operations.BackupArchive` auf das interne Paket `infrastructure.database` auf. [BackupData](../jarbor-server/src/main/java/dev/jarbor/infrastructure/BackupData.java) bildet jetzt die öffentliche Schnittstelle für den logischen Export und Import. Die Implementierung von Flyway und die Suchindexverwaltung bleiben intern. ArchUnit und die separate Bytecode-Prüfung begrenzen die Aufrufer auf die Archivverwaltung und ihr Manifest.

### Prüfungen wiederholen

Der gezielte Lauf im Projektstamm führt nur die Architekturtests aus.

```shell
mvn -pl jarbor-server -am "-Dtest=*ArchitectureTest" "-Dsurefire.failIfNoSpecifiedTests=false" test
```

Die Option `-Dsurefire.failIfNoSpecifiedTests=false` erlaubt den vorgeschalteten Bibliotheksmodulen, keine passenden Tests zu enthalten. Im Server müssen vier Testsuiten mit insgesamt 14 Architekturprüfungen erscheinen. Der reguläre Lauf mit `mvn clean verify` benötigt keine Testauswahl. Der manuell startbare GitHub-Workflow führt ebenfalls `verify` und die JAR-Prüfung aus.

### Abnahme unter Windows

- Der reguläre Build mit Java 21 und Maven 3.9.9 bestand alle 210 Java-Tests einschließlich der 14 Architekturprüfungen. Kein Test wurde übersprungen.
- Auf einem separaten Klassenpfad lösten absichtlich fehlerhafte Klassen neun Prüfungen aus. Der Versuch enthielt einen Zyklus zwischen Konfiguration und Identität, einen unerlaubten direkten Zugriff von Webhooks auf Builds, fremde Persistenztypen, JDBC, JPA, den COPY-Adapter, einen Servlet-Zugriff aus der Persistenz und Verstöße gegen die Anmeldung im Web. Diese Klassen sind in keinem Produktiv- oder Testmodul enthalten.
- Die JAR-Prüfung bestätigte weiterhin 30 gerichtete Fachabhängigkeiten und 49 Serververbindungen insgesamt. Sie prüft auch den Startadapter `dev.depot.Depot` und verhindert die Auslieferung von ArchUnit oder Spring Modulith im Server-JAR.
- Nach dem Umzug von `BackupData` bestand `python qa/flyway.py` mit PostgreSQL 17.12 die Migrationen, die Wiederherstellung der Formate 1 bis 6, die vorgesehenen Fehlerfälle, die JPA-Prüfungen und 114 Aufbewahrungsprüfungen. Der separate HTTP-Test `qa/backups.mjs` prüfte 102 Antworten einschließlich beschädigter Archive und der Wiederherstellung in ein eigenes Ziel. Die Live-Daten blieben unverändert.

## Schritt 3 · Integrationstests

[Spring Boot Test und PostgreSQL](QS-PostgreSQL-4.0.md) prüfen die Zusammenarbeit der Module zur Laufzeit. Die Failsafe-Tests ergänzen die regulären Java-Tests im Maven-Profil `postgres-it`.

## Schritt 4 · Service-Schichten, Transaktionen und Altlasten

Die [Serviceprüfung](QS-Servicearchitektur-4.0.md) umfasst alle zehn Fachpakete und den gemeinsamen HTTP-Einstieg. Gezielte Fehler beim Commit bestätigten Lücken zwischen Konfigurationsdatei, Auftragsstatus und Audit. Bei der Anlage eines Repositorys griff der Rollback wie vorgesehen. Der Bericht enthält die Abnahmekriterien für die Korrekturen, den Updatepfad und die verbleibenden Paralleltests.

## Schritt 5 · Transaktionen und Audit

Die [Korrekturen und Regressionstests](QS-Transaktionen-4.0.md) schließen die drei reproduzierten Lücken bei Einstellungen, Sicherungen und Bereinigungen. Die neuen Dienste behalten diese Garantien bei.

## Schritt 6 · HTTP, Dienste und Zeitsteuerung

[Umstellung und QS](QS-Service-Schichten-4.0.md) dokumentieren die Trennung der 113 HTTP-Methoden von Persistenz, Transaktionssteuerung und Zeitplanung. Die Regeln in [WebArchitectureTest](../jarbor-server/src/test/java/dev/jarbor/WebArchitectureTest.java) prüfen die Grenzen bei jedem regulären Testlauf.

## Schritt 7 · Modulübergreifende Datenzugriffe und native Abfragen

[Umstellung und QS](QS-Datenzugriffe-4.0.md) dokumentieren die fachlichen Schnittstellen, drei explizite Lesemodelle sowie die verbleibenden PostgreSQL-Abfragen. [QueryBoundaryTest](../jarbor-server/src/test/java/dev/jarbor/QueryBoundaryTest.java) prüft zusätzlich zu den Bytecode-Regeln die Abfragetexte in den Fachmodulen.

## Schritt 8 · Installation und Migration

[Installer und Plattformprüfungen](QS-Installation-4.0.md) dokumentieren die zulässigen Ausgangsstände, die Prüfung des gestoppten PostgreSQL-Clusters und die Tests der signierten Testpakete. Die zusätzliche Architekturfreigabe erlaubt ausschließlich `ServerChecks` den Zugriff auf `UpdateDatabase`.

## Schritt 9 · Leistung unter Last

Der [Lastvergleich mit 3.9.0](QS-Performance-4.0.md) prüft den Durchsatz, die Antwortzeiten, die Server-JVM und den Datenbankpool. PostgreSQL-Tests begrenzen zusätzlich die Anzahl der Hibernate-Statements bei wachsenden Suchseiten und Repository-Beständen. Die Leistungsfreigabe bleibt offen.

## Schritt 10 · Gezielte Performance-Optimierung

Der [Profil- und Lastvergleich](QS-Optimierung-4.0.md) dokumentiert die Änderungen an Abrufdiagnose, Berechtigungsprojektion, virtuellen Mitgliedern, Snapshot-Uploads und Pfadprüfung. Er vergleicht den Stand aus Schritt 9 mit der optimierten JVM unter Windows und Linux. Die Allokationen gingen deutlich zurück. Ein allgemeiner Durchsatzgewinn ist noch nicht nachgewiesen.

## Schritt 11 · Authentifizierung, Artefakte und Transaktionen

Die [zweite Performance-Runde](QS-Optimierung-2-4.0.md) vergleicht den vorherigen und den optimierten Stand mit 20.000 und 100.000 Katalogeinträgen. Der QA-Starter misst nun Verbindungsbezug, Ausleihe und Spring-Transaktionen getrennt.

## Schritt 12 · Sicherheitsabnahme

[Schritt 12](QS-Sicherheit-4.0.md) dokumentiert die Sicherheitsprüfungen des Server-Builds und die [Softwarestückliste](Jarbor-4.0-SBOM.cdx.json). Die Paketprüfung und die Abnahme in der Zielumgebung bleiben offen.

## Schritt 13 · Codequalität und technische Restarbeiten

[Schritt 13](QS-Codequalitaet-4.0.md) dokumentiert die Testabdeckung je Java-Modul, die neuen Qualitätsprüfungen und die verbleibenden Testlücken.

## Schritt 14 · Gesamt- und Release-Abnahme

[Freigabeprotokoll](QS-4.0.0.md) mit den Prüfsummen beider Pakete, Plattformnachweisen und offenen Betriebskriterien.

## Schritt 15 · Spring-Integration

[Konfiguration, Validierung und Betriebsmetriken](QS-Spring-Integration-4.0.md) im Server nach der ersten Paketabnahme.

## Schritt 16 · Hibernate-Abfragen

[Einzelprüfung aller 48 Stellen](QS-Hibernate-4.0.md) mit 14 Umstellungen auf HQL und Criteria. 27 direkte SQL-Stellen und sieben eingebettete SQL-Ausdrücke bleiben unter Architekturkontrolle.

## Schritt 17 · Release-Abnahme

[Windows, Debian und Leistungsvergleich mit 3.9](QS-Release-4.0.md). Die Produktionsfreigabe bleibt wegen höherer CPU-Kosten, offener Windows-Dienstprüfung und fehlender Nachweise im Zielbetrieb ausstehend.

## Schritt 18 · Performanceanalyse

[Java Flight Recorder, Hibernate und PostgreSQL](QS-Profiling-4.0.md) zeigen Konkurrenz auf der Repository-Zeile bei parallelen Uploads und hohe Kosten der Abrufhistorie bei Downloads.

## Schritt 19 · Gezielte Performanceoptimierung

[Ergebnisse und Grenzen](QS-Optimierung-3-4.0.md) · Eine Quotenabfrage weniger je Upload und geringere Allokationen bei GET und PUT. Die Sperrhaltezeit bleibt offen. Der nächste Vergleich umfasst Windows, Linux und 3.9 unter längerer Last.

## Grenzen

Die statischen Prüfungen erfassen Abhängigkeiten im Bytecode. Dynamisch gebildete SQL- und HQL-Abfragen oder Zugriffe über Reflexion benötigen zusätzliche Laufzeittests. Die Grenzen der Plattformprüfung und die verbleibenden Freigabetests sind im Bericht zu Schritt 8 aufgeführt.
