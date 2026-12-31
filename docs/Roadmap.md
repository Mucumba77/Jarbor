# Jarbor · Produktroadmap

**[4.0.0 · Release](https://github.com/Mucumba77/Jarbor/releases/tag/v4.0.0) · [Wiki](wiki/Home.md)** · [Produktkonzept](../output/pdf/Maven-Produktkonzept.md) · [Funktionsabgleich 1.2](Funktionsabgleich-1.2.md) · [Bedienung](../README.md) · [Prüfbericht 3.9](QS-3.9.0.md)

Das Ziel ist ein selbst betreibbarer Repository Manager für Maven und Gradle unter Windows und Linux. Ein Team soll nachvollziehen können, welche Version ein Projekt verwendet, woher die Datei kam und ob eine Änderung andere Projekte betrifft.

## Architekturentscheidungen für 4.0

### Spring-Plattform

Jarbor 4.0.0 läuft mit Java 21 und [Spring Boot 4.2.1](QS-Spring-Boot-4.2.md). Das Parent-POM verwaltet die Versionen von Spring Framework, Tomcat und Jackson. Flyway ist integriert. Die Repository-Verwaltung, die Identitätsverwaltung, das [Audit-Modul](QS-JPA-Audit-4.0.md), die [Artefaktverwaltung](QS-JPA-Artifacts-4.0.md), das [Maven-Modul](QS-JPA-Maven-4.0.md), das [Build-Modul](QS-JPA-Builds-4.0.md), das [Analyse-Modul](QS-JPA-Analysis-4.0.md), das [Webhook-Modul](QS-JPA-Webhooks-4.0.md), die [Konfiguration](QS-JPA-Configuration-4.0.md) und [Betrieb und Wartung](QS-JPA-Operations-4.0.md) verwenden Hibernate und Spring Data JPA. [Spring Security 7.2.1](QS-Spring-Security-4.0.md) schützt die HTTP-Zugänge und Verwaltungsmethoden. Der OAuth2 Client verarbeitet die OIDC-Firmenanmeldung. Die zehn Fachmodule verwenden JPA. Die statische Prüfung der Modulgrenzen ist eingerichtet. Die Prüfung der modulübergreifenden Datenzugriffe ist dokumentiert. Die [Spring-Integration in Schritt 15](QS-Spring-Integration-4.0.md) ergänzt Actuator, Micrometer, Jakarta Bean Validation und typisierte Laufzeitkonfiguration. Die Paketprüfung des neuen Builds ist in Schritt 17 dokumentiert.

| Bereich | Beschlossen |
| --- | --- |
| HTTP und Anmeldung | Spring Web MVC, Spring Security mit Method Security und OAuth2 Client für OpenID Connect. Benutzername und Passwort, CLI, Maven-Zugänge und Jarbor-Pfadrechte bleiben erhalten. |
| Daten und Konfiguration | Spring Data JPA, Spring Transaction Management, Jakarta Bean Validation und typisierte Spring Boot Configuration Properties. |
| Betrieb | Spring Boot Actuator, Micrometer und Spring Scheduling. Bestehende Monitoring-Schnittstellen und deren Zugriffsbeschränkungen bleiben erhalten. |
| Architektur und QS | Spring Modulith zunächst für Modulprüfungen, ArchUnit für ergänzende Regeln, Spring Boot Test, Spring Security Test und Testcontainers für PostgreSQL-Integrationstests. Der installierte Server benötigt keine Container-Laufzeit. |

### Schritt 16 · Hibernate-Abfragen

[Einzelprüfung aller 48 Stellen](QS-Hibernate-4.0.md) mit 14 Umstellungen auf HQL und Criteria. 27 direkte SQL-Stellen und sieben eingebettete SQL-Ausdrücke bleiben unter Architekturkontrolle.

### Schritt 17 · Release-Abnahme

[Windows, Debian und Leistungsvergleich mit 3.9](QS-Release-4.0.md). Die Produktionsfreigabe bleibt wegen höherer CPU-Kosten, offener Windows-Dienstprüfung und fehlender Nachweise im Zielbetrieb ausstehend.

### Schritt 18 · Performanceanalyse

[Java Flight Recorder, Hibernate und PostgreSQL](QS-Profiling-4.0.md) zeigen Konkurrenz auf der Repository-Zeile bei parallelen Uploads und hohe Kosten der Abrufhistorie bei Downloads.

### Schritt 19 · Gezielte Performanceoptimierung

[Ergebnisse und Grenzen](QS-Optimierung-3-4.0.md) · Eine Quotenabfrage weniger je Upload und geringere Allokationen bei GET und PUT. Die Sperrhaltezeit bleibt offen.

### Schritt 20 · Vorbereitung der ersten öffentlichen Version

[Abnahme des Kandidaten und Kurzvergleich mit 3.9](QS-Kurzvergleich-4.0.md) · Jarbor 4.0 verwendet Apache-2.0. Der Kurzvergleich umfasst 100.000 Einträge unter Windows und 20.000 in der Debian-VM. Mehrstündige Last und Langzeitbeobachtung von Heap, GC und Datenbank sind zurückgestellt. Die Betriebsfreigabe bleibt offen.

### Pakete und Maven-Module

Jarbor 4.0 nutzt ein Maven-Multi-Modul-Projekt mit dem Java-Basispaket `dev.jarbor`. Das gemeinsame Artefaktmodell, die CLI, der Installer, das Web-Frontend und der Server bilden eigene Build-Module. Innerhalb des Servers gelten die zehn fachlichen Grenzen aus der [Modulstruktur für 4.0](Modulstruktur-4.0.md). Die Installation bleibt eine Einheit. Der 3.9-Prüfer kann die Signatur weiterhin prüfen. Der Programmwechsel erfordert den neuen Installer mit Datenbankprüfung.

**Architekturabnahme** · [Schritte 1 und 2](QS-Architektur-4.0.md) sind umgesetzt. Die zehn Fachpakete sind zyklusfrei. Spring Modulith und ArchUnit prüfen bei jedem regulären Maven-Testlauf die Modulgrenzen und die erlaubten direkten Abhängigkeiten. Die separate Prüfung mit `jdeps` kontrolliert zusätzlich den Paketaufbau und das ausführbare JAR.

**PostgreSQL-Integration** · [Schritt 3](QS-PostgreSQL-4.0.md) bindet Spring Boot Test und Testcontainers über Maven Failsafe ein. Der manuelle GitHub-Workflow verwendet unter Linux Container und unter Windows temporäre lokale PostgreSQL-Cluster. Der erfolgreiche Lauf mit Docker steht noch aus.

**Service-Schichten und Transaktionen** · [Schritt 4](QS-Servicearchitektur-4.0.md) identifizierte Lücken beim Commit. [Schritt 5](QS-Transaktionen-4.0.md) sichert die Konfiguration und den Abschluss von Sicherungen und Bereinigungen ab. [Schritt 6](QS-Service-Schichten-4.0.md) trennt HTTP, Anwendungsdienste und Zeitsteuerung. [Schritt 7](QS-Datenzugriffe-4.0.md) trennt fachübergreifende Datenzugriffe und prüft die verbliebenen nativen Abfragen und drei Lesemodelle. [Schritt 8](QS-Installation-4.0.md) gleicht die Updateprüfung mit den Flyway-Voraussetzungen ab. Der direkte Wechsel setzt einen vollständig gestarteten 3.9.0-Bestand mit integriertem PostgreSQL 17 voraus.

**Leistung unter Last** · [Schritt 9](QS-Performance-4.0.md) vergleicht den Entwicklungsstand mit dem ausgelieferten 3.9.0-Server. [Schritt 10](QS-Optimierung-4.0.md) senkt das Allokationsvolumen der Maven-Zugriffe und prüft beide Entwicklungsstände unter Windows und Linux. [Schritt 11](QS-Optimierung-2-4.0.md) reduziert die gemessene CPU-Zeit bei 20.000 und 100.000 Katalogeinträgen. Für die Leistungsfreigabe steht ein längerer Test mit getrenntem Lastgenerator auf reservierter Hardware aus.

**Sicherheitsabnahme für 4.0**

[Schritt 12](QS-Sicherheit-4.0.md) dokumentiert die Sicherheitsprüfungen des Server-Builds und die [Softwarestückliste](Jarbor-4.0-SBOM.cdx.json). Die Paketprüfung und die Abnahme in der Zielumgebung bleiben offen.

**Codequalität für 4.0**

[Schritt 13](QS-Codequalitaet-4.0.md) dokumentiert die Testabdeckung je Java-Modul, die neuen Qualitätsprüfungen und die verbleibenden Testlücken.

### Datenzugriff

**Hibernate ORM mit Spring Data JPA ist der Standard für den relationalen Datenzugriff in Jarbor 4.0.** Der erste umgestellte Bereich ist die [Repository-Verwaltung](QS-JPA-Repositories-4.0.md) mit den Tabellen `repos` und `deleted_repos`. Die [Identitätsverwaltung](QS-JPA-Identity-4.0.md) verwaltet sechs weitere Tabellen über JPA. Das [Audit-Modul](QS-JPA-Audit-4.0.md) verantwortet die Tabelle `events` einschließlich Suche, Export und Sammelprotokollierung. Die [Artefaktverwaltung](QS-JPA-Artifacts-4.0.md) verwaltet Dateien, Eigenschaften, Prüfsummenbelege, Papierkorb und reservierte Release-Pfade über JPA. Das [Maven-Modul](QS-JPA-Maven-4.0.md) verantwortet die Abrufdiagnose einschließlich der Kennzahlen für die Leistungsübersicht. Das [Build-Modul](QS-JPA-Builds-4.0.md) verwaltet Build-Berichte, ihre Dateien, Freigaben, Prüfrevisionen und Nachweise. Das [Analyse-Modul](QS-JPA-Analysis-4.0.md) steuert den POM-Indexer und liest die sichtbaren Abhängigkeiten über die Artefaktverwaltung. Das [Webhook-Modul](QS-JPA-Webhooks-4.0.md) verwaltet die Ziele und ihre Zustellwarteschlange einschließlich Wiederholungen und Bereinigung. Die [Konfiguration](QS-JPA-Configuration-4.0.md) prüft den Einrichtungsstand und die Abhängigkeiten von Gruppen, Quellen und Webhooks über JPA. [Betrieb und Wartung](QS-JPA-Operations-4.0.md) verwaltet die zwölf Tabellen für Speicher, Zeitpläne, Integrität, Sicherungsaufträge und Monitoring. Flyway, der nebenläufige Indexaufbau und PostgreSQL COPY sind in der technischen Datenbankinfrastruktur gekapselt.

Neue fachliche Datenzugriffe gehören in Repositories. Anwendungsdienste steuern die Transaktionen. Controller verwenden die Dienste und geben eigene Antworttypen zurück. Für Listen und Suchergebnisse laden wir gezielt die benötigten Felder. Direktes SQL oder JDBC bleibt auf begründete Sonderfälle in der Persistenzschicht beschränkt, etwa den PostgreSQL-COPY-Import bei der Wiederherstellung.

Für die Kontenverwaltung prüft die QS unter anderem die Sortierung, sichtbare Felder, konkurrierende Rollenwechsel, Rechteentzug während eines Uploads und den gemeinsamen Rollback mit Audit. Konten, Gruppen mit Mitgliedern und technische Zugänge werden pro Liste mit jeweils einer Hibernate-Abfrage geladen.

### Datenbankmigrationen

**Flyway Open Source übernimmt die Versionierung des PostgreSQL-Schemas in Jarbor 4.0.** Beim Start und bei der Wiederherstellung werden dieselben [versionierten Migrationen](QS-Flyway-4.0.md) verwendet. Der lokale Windows-Lauf deckt Neuinstallation, Übernahme des 3.9-Schemas und die Sicherungsformate 1 bis 6 ab. Die Linux-Abnahme steht aus. Hibernate prüft seine Zuordnungen beim Start mit `spring.jpa.hibernate.ddl-auto=validate`. Ausgelieferte Migrationen bleiben unverändert. Korrekturen erhalten eine neue Version.

Die QS prüft auf Windows und Linux die Neuinstallation, das Upgrade einer geprüften 3.9-Datenbank und die Wiederherstellung der Sicherungsformate 1 bis 6. Vor dem Import muss das Zielschema zum Sicherungsformat passen. Erst nach erfolgreichem Import, den restlichen Migrationen und der Integritätsprüfung darf die wiederhergestellte Instanz in Betrieb gehen.

## Umgesetzte Funktionen

| Version | Was Teams damit tun können |
| --- | --- |
| 0.2–0.5 | Lokale, entfernte und virtuelle Repositories einrichten, Dateien veröffentlichen und abrufen, Benutzer, Gruppen und Pfadrechte verwalten. |
| 0.6–0.9 | Speicher begrenzen, Daten sichern und wiederherstellen, den Betrieb überwachen, Builds und Freigaben nachvollziehen. |
| 1.0–1.2 | Installieren und aktualisieren, [Eigenschaften](Eigenschaften-API.md) pflegen, nach [Maven-Fragmenten](Maven-Suche-API.md) suchen und Fundorte vergleichen. |
| 1.3–1.5 | [Änderungen](Aktivitaeten-API.md) filtern und exportieren, [frühere Abrufe](Abrufdiagnose-API.md) erklären und die [Wirkung geplanter Repository-Änderungen](Repository-Vorschau-API.md) prüfen. |
| 1.6–1.9 | Haltefristen setzen, [Integrität prüfen](Integritaet-API.md), [einzelne Dateien reparieren](Reparatur-API.md) und Prüfläufe planen und vergleichen. |
| 2.0–2.2 | [Versionen vergleichen](Versionsvergleich-API.md), [Moduldateien](Moduldateien-API.md) öffnen und [POM-Quelltext](POM-Quelltext-API.md) durchsuchen. Ab 2.1 gehört das dunkle Design zur regulären Ausgabe. |
| 2.3–2.5 | [Builds, direkte und transitive Verweise](Verwendungsanalyse-API.md) finden. Für ein ausgewähltes Projekt die [wirksame Maven-Version](Maven-Aufloesung-API.md) mit Profilen, Properties und Scope bestimmen. |

Die Auflösung in 2.5 nutzt lesbare POMs einschließlich bereits gespeicherter Remote-Inhalte. Ein früherer Download, eine Deklaration und eine für ein Projekt errechnete Version sind unterschiedliche Belege. Ein fehlender Beleg ist keine Freigabe zum Löschen.

Seit **2.6** heißt das Produkt Jarbor. In **2.7** beschleunigen neue Indizes die Maven-Suche. Unter [Monitoring → Leistung](Monitoring-API.md) lässt sich die POM-Auswertung pausieren und fortsetzen. Cachetreffer und langsame Abrufe führen zur historischen Diagnose.

In **2.8** zeigt die [Auswirkungsanalyse](Auswirkungsanalyse-API.md), welche ausgewählten Projekt-POMs eine Datei nutzen können. In **2.9** informieren [signierte Webhooks](Integrationen-API.md) die CI über neue und geänderte Dateien in lokalen Repositories.

In **3.1** führt ein Assistent nach der ersten Kontoanlage durch Netzwerk, Zertifikate, Firmenanmeldung und Freigabeziele. In den [Einstellungen](Systemkonfiguration-API.md) lassen sich aktive und gespeicherte Werte vergleichen, Änderungen prüfen und ältere Stände erneut übernehmen.

In **3.2** bewahrt das [Monitoring](Monitoring-API.md) bis zu 30 Tage Messwerte auf. Neue Warnschwellen für CPU, Datenbanklaufzeit und HTTP-Anfragen führen direkt zum Verlauf. Prometheus kann Messwerte und Schwellen abfragen.

In **3.3** bündelt die [Wartung](Wartung-API.md) Sicherungen, Integritätsprüfungen und Bereinigungen. Der gemeinsame Verlauf zeigt auch versäumte Termine. Die automatische Bereinigung unterstützt Tages- und Wochenpläne.

In **3.4** ergänzt die [Betriebsabnahme](Betriebsabnahme.md) die Anleitungen unter Serverbetrieb. Setup prüft signierte Pakete vor dem Entpacken. Neue Tests messen die Wiederanlaufzeit und kontrollieren den automatischen Dienststart.

In **3.5** gruppiert der [Modul-Explorer](Modul-Explorer.md) die sichtbaren Maven-Treffer nach Group-ID und Artifact-ID. Pro Version und physischer Quelle führen die Treffer zu Details, Ordner und Vergleich. Die Dateisuche und die Modulansicht teilen sich die Filter.

In **3.6** erweitert die [Suche](Erweiterte-Suche.md) beide Artefaktansichten um Ordner, Dateiname, lokale oder zwischengespeicherte Quellen, Releases und Snapshots, UTC-Kalendertage und Größenbereiche. Die Reihenfolge lässt sich nach Speicherzeit oder Name ändern.

In **3.7** zeigt der [Abhängigkeitsgraph](Abhaengigkeitsgraph.md) die Versionsauswahl von Maven für ein einzelnes Projekt. Die Ansicht vergleicht konkurrierende Pfade und kennzeichnet mehrfache Verweise und geänderte Versionsvorgaben.

In **3.9** ergänzt die [Jarbor CLI](CLI.md) die Projektvorlagen um Befehle für einzelne Dateien. Das CI-Profil umfasst nun 19 Aufrufe einschließlich der GAVC-Suche.

In **3.8** verbindet das [Entwicklerportal](Entwicklerportal.md) eine ausgewählte JAR mit vollständigen Beispieldateien für Maven und Gradle Kotlin. Die Vorlagen berücksichtigen Quelle, Anmeldeart, Veröffentlichungsrechte und Versionsrichtlinie.

## Stand der Abnahme

Seit **3.0** sind [Firmenanmeldung und geschützte Releases](Teamfreigabe-API.md) optional verfügbar. Die technische Umsetzung ist lokal prüfbar. Die Freigabe für den Produktivbetrieb bleibt von der Betriebsabnahme abhängig.

| Ziel | Nutzen | Wann der Schritt abgeschlossen ist |
| --- | --- | --- |
| **2.6 · Jarbor und Betriebsabnahme** | Die Pakete heißen Jarbor. Die neue Oberfläche und der kompatible Wechsel von Depot sind umgesetzt. Die vollständige [Betriebsabnahme](QS-2.6.0.md) bleibt offen. | [Dienstabnahme](Serverbetrieb-API.md) auf Windows und Linux mit systemd samt Rechnerneustart, Update, Rücksicherung und Testbuild mit eingeschränkten Rechten. Wiederanlaufzeit und möglichen Datenverlust messen und mit den Betriebszielen vergleichen. Signaturen und Herkunft der Pakete vor externer Verteilung prüfen. |
| **2.7 · Große Bestände** | [Lokale QS für Suche, POM-Index und parallele Downloads](QS-2.7.0.md) bestanden. Messungen mit realen Beständen und Langzeittest stehen aus. | Indizierung unterbrechen und fortsetzen. Suchzeiten für GAV, Fragmente und Rechtefilter am repräsentativen Bestand dokumentieren. Bei 50 gleichzeitigen Anfragen auf dieselbe neue Release-Datei nur einen Abruf an der gesunden Quelle messen. Abbrüche dürfen keine Teildateien hinterlassen. |
| **2.8 · Auswirkungen einer Änderung** | [Auswirkungsanalyse](Auswirkungsanalyse-API.md) für bis zu sechs auswählbare Projekte vor dem Ersetzen, Verschieben oder Löschen. [Prüfbericht](QS-2.8.0.md). | Mehrere ausgewählte Projekt-POMs mit Profilen prüfen. Berechnete Treffer, Build-Nachweise und offene Fälle getrennt ausweisen. Bei fehlenden POMs, beschränkten Rechten oder abgebrochenen Prüfungen keine Entwarnung geben. |
| **2.9 · Schnittstellen und Automatisierung** | [CI-Vertrag und Webhooks](Integrationen-API.md) sowie [OpenAPI](OpenAPI-2.9.json). | [Lokal geprüft](QS-2.9.0.md) sind 14 CI-Aufrufe, Signatur, Wiederholung, Neustart und Rücksicherung. Der direkte Vergleich mit Artifactory Self-Managed 7.146.25 steht aus. |
| **3.0 · Freigabe für den Teambetrieb** | [Lokal geprüft](QS-3.0.0.md) sind OIDC mit Gruppen und Rechteentzug, importierte Befunde je SHA-256 sowie Freigabe und Sperre derselben Datei ohne Neubau. | Mit dem vorgesehenen Firmenanbieter und dem externen Scanner im Zielbetrieb prüfen. Die Betriebsabnahme aus 2.6 und 2.7 muss bestanden sein. |
| **3.1 · Systemkonfiguration** | [Assistent, Vorschau, Verlauf und Rücknahme](QS-3.1.0.md) mit externen Vorgaben und Neustart. | Vor einem Einsatz im eigenen Netz auch den vorgesehenen Anbieter, interne Zertifikate, Ports und tatsächliche Proxys prüfen. |
| **3.2 · Monitoring** | [Messverlauf, Warnungen und Prometheus](QS-3.2.0.md) mit Neustart und Messlücken. | Die Schwellen unter realer Last einstellen und die Überwachung aus dem Betriebsnetz einschließlich Ausfall des Dienstes abnehmen. |
| **3.3 · Wartung** | [Zeitpläne, Bereinigung und Verlauf](QS-3.3.0.md) mit Neustart und Update. | Zeitfenster und Aufbewahrung unter realer Last prüfen. |
| **3.4 · Betriebsabnahme** | [Signierte Updates, Wiederanlauf, Last und Dienstprüfung](QS-3.4.0.md) mit Protokollvorlage. | Auf den Zielsystemen mit eigenen Betriebszielen, Freigabeschlüssel, repräsentativem Datenbestand und Dauerlast abnehmen. |
| **3.5 · Artefakt-Explorer** | [Maven-Module, Versionen und physische Quellen](QS-3.5.0.md) mit pfadbeschränktem Zugriff. | Den [API-Vertrag](OpenAPI-3.5.json) und das Verhalten bei großen Beständen auch mit dem eigenen Katalog prüfen. |
| **3.6 · Erweiterte Suche** | [Filter kombinieren und Treffer sortieren](QS-3.6.0.md). | Mit dem eigenen Katalog die [Suchkriterien](OpenAPI-3.6.json), Rechte und Laufzeiten für die häufigsten Abfragen prüfen. |
| **3.7 · Abhängigkeitsgraph** | [Aufgelöste Pfade und Versionskonflikte vergleichen](QS-3.7.0.md). | [Projektgraphen](OpenAPI-3.7.json) mit den Profilen und Klassenpfaden der eigenen Builds abgleichen. |
| **3.8 · Entwicklerportal** | [Eine Bibliothek einbinden oder ein Projekt veröffentlichen](QS-3.8.0.md). | Die Vorlagen mit den eigenen Build-Werkzeugen und den im Zielnetz erlaubten Paketquellen prüfen. |
| **3.9 · CLI und CI** | [Terminalbefehle und GAVC-Antworten](QS-3.9.0.md) für Maven-Dateien. | Den Vergleich mit Artifactory Self-Managed 7.146.25 im freigegebenen Testnetz durchführen. |

Für jede Version prüft die QS den Funktionsumfang und die Regressionen. Bei Änderungen der Oberfläche kommen Design, UI/UX, Tastaturbedienung und Tests bei kleinen Fensterbreiten hinzu. Eine manuelle Kontrast- und Screenreaderprüfung bleibt offen.

## Name und Kompatibilität

**Jarbor** ist seit 2.6 der Produktname. Repository-URLs, API-Pfade, Dienstkennungen, Datenverzeichnisse und `DEPOT_*`-Variablen bleiben erhalten. Die früheren Abnahmeberichte beziehen sich weiterhin auf Depot. Die Umstellung enthält keine Marken- oder Domainprüfung.

## Später nach Bedarf

Generische Repositories, npm, OCI, NuGet, Objektspeicher, Replikation und Hochverfügbarkeit sind separate Ausbauentscheidungen. Die vollständige Abdeckung aller Artifactory-, AQL- und CLI-Funktionen ist nicht zugesagt. Die Altinstallation, ihre TLS-Diagnose und eine Bestandsübernahme bleiben außerhalb dieser Planung.
