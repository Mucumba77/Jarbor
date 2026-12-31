# Depot 2.5.0 · Abnahme

[Bedienung](../README.md) · [Maven-Auflösung](Maven-Aufloesung-API.md) · [Verwendungsanalyse](Verwendungsanalyse-API.md) · [OpenAPI](OpenAPI-2.5.json) · [Prüfsummen](../release/SHA256SUMS.txt)

## Praxisbeispiel

Die Aufnahmen zeigen das Windows-Paket mit isolierten Beispieldaten. Im Hafenportal 3.7.1 bindet der Routenplaner 2.5.0 die Seekarten 1.8.2 ein. Ohne Profil wählt Maven die Version 1.8.2. Das Profil `flotte` importiert `flotten-bom:5.1.0`. Die Vorgabe in Zeile 8 dieser BOM setzt sich durch. Der Befund wechselt auf 1.9.0, die verworfene Version 1.8.2 bleibt erkennbar. Depot las zunächst drei, dann vier POMs.

| Fenster in Chrome | Standard | Profil und Pfad | Ausgewertete POMs | Versionsvorgabe |
| --- | --- | --- | --- | --- |
| 1440 × 1120 | [Standard](2.5/1440-standard.png) | [Profil flotte](2.5/1440-profil.png) | [Quellen](2.5/1440-quellen.png) | [BOM](2.5/1440-bom.png) |
| 390 × 844 | [Standard](2.5/390-standard.png) | [Profil flotte](2.5/390-profil.png) | [Quellen](2.5/390-quellen.png) | [BOM](2.5/390-bom.png) |

Design und UI/UX haben alle acht Aufnahmen geprüft. In der mobilen Ansicht passt der gesamte aufgeklappte Pfad ins Bild. Die Quellenliste lässt sich vertikal scrollen.

## Abgleich mit Maven

Die [neue Prüfsuite](../qa/resolution.mjs) erzeugt isolierte Beispielprojekte und einen temporären Maven-Bestand. Apache Maven 3.9.9 und das lokal zwischengespeicherte Maven Dependency Plugin 3.8.1 liefern offline die Referenzbäume. Die Anwendung verwendet den Model Builder 3.9.16 und Maven Resolver 1.9.27 aus dem Paket. Für 21 Referenzfälle stimmten alle ausgewählten Abhängigkeiten nach Gruppe, Artefakt-ID, Version, Endung, Classifier und Scope mit dem Referenzbaum überein. Für die Zieldatei wurde außerdem der gewählte Pfad geprüft.

Die Fälle decken Konflikte bei gleicher Tiefe mit vertauschter Reihenfolge, einen kürzeren Pfad, Versionsverwaltung aus Parent und importierter BOM, lokale Vorrangregeln, Profile, Properties, Versionsbereiche, Test-JARs, Scopes, optionale Verweise und Ausschlüsse ab. Die HTTP-Prüfung variiert zusätzlich die Klassenpfade `all`, `compile`, `runtime` und `test` bei vier Ausgangsprojekten.

### Datenqualität und Rechte

- Unsichtbare Eltern, BOMs und Zwischenmodule führten zu einem unvollständigen Befund. Nach einer Lesefreigabe wurden sie berücksichtigt. Nach Widerruf waren sie erneut unzugänglich. Der Test kontrollierte, dass keine verborgenen Repository-Namen oder Prüfsummen in der Antwort erschienen.
- Bei widersprüchlichen Fundorten außerhalb der Projektquelle meldete Depot eine unvollständige Auflösung. Mit einer passenden POM im Repository des Ausgangsprojekts hatte diese Vorrang.
- Der Test verwendete zwei Snapshot-JARs mit identischen Bytes, unterschiedlichen Zeitstempeln und verschiedenen POMs. Ein fester Verweis auf den früheren Snapshot wählte dessen POM und unterschied die beiden JAR-Pfade. Ein nicht vorhandener Zeitstempel führte zu einem unvollständigen Befund.
- Falsch abgelegte Modelle einschließlich Parent und BOM, ungültiges XML, fehlende POMs, unbekannte Profile, dateibasierte Aktivierung und Systempfade wurden als unvollständig erkannt. Veraltete Prüfsummen der beiden ausgewählten Dateien ergaben HTTP 409.

## Build und Regression

TypeScript, Vite und `mvn clean verify` mit JDK 21 bestanden. Alle 131 Java-Tests liefen ohne Fehler oder ausgelassene Tests. Sechs [neue Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/MavenResolutionTest.java) prüfen Standardwerte, Profile, Properties, Eingabegrenzen, Snapshot-Zuordnung, das Nachrichtenformat und die Anzahl der Katalogabfragen. Nach 1.024 Nachfragen kann der Prüfprozess seinen Abschlussbericht übermitteln. Eine weitere Nachfrage führt vor dem Katalogzugriff zum Befund `incomplete`.

In neun HTTP-Prüfläufen gegen das Windows-Paket wurden 1.861 Antworten geprüft. Die Anzahl enthält Abfragen, die auf die Hintergrundverarbeitung warten.

| Bereich | Antworten |
| --- | ---: |
| [Maven-Auflösung und Haupt-POM-Suche](../qa/resolution.mjs) | 215 |
| [Transitive Verweise](../qa/transitive.mjs) | 427 |
| [Direkte Verweise und Builds](../qa/usage.mjs) | 255 |
| [Nachindizierung](../qa/usage-backlog.mjs) | 212 |
| [Abhängigkeitsgraph](../qa/dependencies.mjs) | 123 |
| [Moduldateien](../qa/module-files.mjs) | 170 |
| [POM-Quelltext](../qa/pom-source.mjs) | 131 |
| [Versionsvergleich](../qa/compare.mjs) | 161 |
| [Maven-Suche](../qa/maven-search.mjs) | 167 |

Gegen das OpenAPI-Schema wurden eine gültige und eine ungültige Anfrage, die Haupt-POM-Suche, alle vier fachlichen Ergebnisarten sowie die bisherigen Listen mit 13 Builds, 13 direkten und 14 indirekten Treffern geprüft. Die beiden Begrenzungstests der transitiven Pfadsuche bestätigten sieben eindeutige Treffer bei 54.796 möglichen Pfaden und 87 von 100 Treffern bei besonders umfangreichen Ausschlusslisten. Die 8-MiB-Grenze dieser Pfadsuche gilt unabhängig von der neuen Maven-Prüfung.

Alle zwölf [Maven- und Gradle-Prüfungen](../qa/maven/pilot.mjs) bestanden. Dazu gehörten Veröffentlichungen von Release und Snapshot, ein CI-Bericht, Abrufe mit leerem Client-Cache und die Wiederholung des Maven-Builds bei abgeschalteter Quelle. Der technische Testzugang wurde widerrufen.

## Bedienung

Der [Maven-Browsertest](../qa/resolution-browser.mjs) prüfte bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln die Übernahme eines Projekts aus der transitiven Liste, die eigene Suche mit Seitenwechsel, alle vier Befunde, Änderungen am Profil, Quellen und Pfad sowie Fokus und Rückkehr mit Esc. Auf dem Desktop kamen eine Property, eine Änderung des Klassenpfads und eine im Browser simulierte 409-Antwort hinzu. Die ausgewählten Projekte wurden im Paket tatsächlich aufgelöst. Die automatisierten axe-Prüfungen im Dialog ergaben keine festgestellten Verstöße.

Auch die Prüfungen der [Verwendungslisten](../qa/usage-browser.mjs), [Moduldateien](../qa/module-files-browser.mjs) und des [POM-Quelltexts](../qa/pom-source-browser.mjs) bestanden bei allen drei Breiten. Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Ansichten ohne automatischen Befund. Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) bei 1366 und 320 Pixeln umfasste 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten. In 162 axe-Läufen gab es keine festgestellten Verstöße. 46 Kontrastprüfungen blieben maschinell unentschieden.

## Auslieferung

Die QS bestätigte die SHA-256-Prüfsummen für 2.5 und die [Vorgängerversion 2.4](../release/SHA256SUMS-2.4.0.txt). Das entpackte Windows-Paket stimmt in allen 1.815 Dateien mit dem ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Rechte und Manifeste wurden geprüft. 212 Anwendungsklassen und 22 Webdateien entsprechen dem Build. Alle elf Maven-Bibliotheken stimmen mit dem lokalen Build-Cache überein. Die Pakete enthalten keine Testdaten.

Der [Windows-Pakettest](../qa/package.mjs) hat eine Installation mit Testdaten aus 2.4.0 auf 2.5.0 aktualisiert. Nach dem Update und einem weiteren Neustart erkannte Depot mit eingeschränkten Pfadrechten den direkten Compile-Verweis und den optionalen Testverweis über eine Zwischen-POM auf `org.qa:runtime:3`. Der benachbarte geschützte Pfad blieb unzugänglich. Auch der bestehende Prüfplan, Berichtsverlauf, historischer Abruf, Versionsvergleich, POM-Quelltext und Moduldateien waren weiterhin verfügbar.

Die separate Neuinstallation bestand Ersteinrichtung, Herunterfahren, Neustart und erneute Anmeldung. Die Prüfung bestätigte einen leeren Artefaktbestand und das einzelne eingerichtete Administratorkonto.

## Grenzen

Die Berechnung prüft das Projektmodell aus dem sichtbaren Bestand. Sie belegt keine tatsächlichen Downloads und prüft nicht die Existenz jeder zugehörigen Binärdatei. Die Referenzfälle decken weder jede Maven-Version noch alle denkbaren Build-Umgebungen ab. [Funktionsumfang und Betriebsgrenzen](Maven-Aufloesung-API.md) beschreiben die Voraussetzungen.

Die Laufzeitprüfung erfolgte unter Windows x64 mit integriertem PostgreSQL 17 in separaten Testverzeichnissen. Der Windows-Dienststarter lief im Konsolentestmodus. Ein Rechnerneustart mit installiertem Dienst sowie ein Lauf unter Linux mit systemd wurden nicht geprüft. Die Archive sind nicht codesigniert. Die Prüfung mit Chrome und emulierten Fenstergrößen ersetzt keine vollständige manuelle Kontrast- und Screenreaderprüfung oder Tests auf physischen Mobilgeräten.
