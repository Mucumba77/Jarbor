# Depot 2.4.0 · Abnahme

[Bedienung](../README.md) · [Verwendungsanalyse](Verwendungsanalyse-API.md) · [OpenAPI](OpenAPI-2.4.json) · [Prüfsummen](../release/SHA256SUMS.txt)

## Vom Projekt zur Datei

Im Beispiel des Windows-Pakets verwendet das Hafenportal den Routenplaner. Erst dessen POM nennt die Seekarten. Der Reiter **Transitiv** führt vom Hafenportal zum Routenplaner und zur gewählten JAR. Im Quelltext des Routenplaners steht die Version in Zeile 6. Die Vorschau zeigt drei Buildberichte, drei direkte und drei indirekte Verweise. Die Zähler beziehen sich auf unterschiedliche Nachweise.

| Chrome | Trefferliste | Abhängigkeitspfad | Zwischen-POM | Löschvorschau |
| --- | --- | --- | --- | --- |
| 1440 × 970 | [Liste](2.4/1440-liste.png) | [Pfad](2.4/1440-pfad.png) | [Quelltext](2.4/1440-quelle.png) | [Vorschau](2.4/1440-vorschau.png) |
| 390 × 844 | [Liste](2.4/390-liste.png) | [Pfad](2.4/390-pfad.png) | [Quelltext](2.4/390-quelle.png) | [Vorschau](2.4/390-vorschau.png) |

Design und UI/UX haben alle acht Bilder geprüft. Der erste Schritt ist gekürzt, weil die vollständigen Angaben bereits im Trefferkopf stehen. Die mobile Aufnahme zeigt den gesamten Pfad bis zur JAR. Der Desktopdialog ist zum geöffneten Pfad gescrollt.

## Server und Datenbank

TypeScript, Vite und `mvn clean verify` mit JDK 21 bestanden. Alle 125 Java-Tests liefen ohne Fehler oder ausgelassene Tests. Fünf [neue Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/TransitiveUsageTest.java) prüfen die Weitergabe von Scopes und optionalen Abhängigkeiten, Zyklen, Ausschlüsse und lokal verwaltete Angaben.

Der [HTTP-Test für indirekte Verweise](../qa/transitive.mjs) bestand im Windows-Paket 426 Prüfungen einschließlich Indexabfragen. Ein Projekt mit mehreren möglichen Wegen zählt einmal. Ein lokaler Ausschluss kann den kürzesten Pfad verhindern, während ein längerer Pfad gültig bleibt. Geprüft wurden auch die Abgrenzung direkter Treffer, unterschiedliche Fundorte und Classifier, zeitgestempelte Snapshots, Versionsunterschiede, Ersetzen, Löschen und Wiederherstellen. Bei fehlendem Leserecht auf ein Zwischenprojekt verschwand der Pfad aus Liste und Zähler. Die Suche nach dem Ausgangsprojekt blieb über die Zwischenstationen hinweg möglich.

### Grenzen der Pfadsuche

| Testbestand | Beobachtetes Ergebnis |
| --- | --- |
| Pfad mit acht Schritten, dann neunter Schritt | Bis acht Schritte sichtbar. Bei weiterer zulässiger Fortsetzung meldet Depot `truncated`. Ein wirksamer Ausschluss verhindert die Fortsetzung. |
| Elf POMs mit 54.796 möglichen Pfaden | Die Arbeitsgrenze griff. Sieben eindeutige indirekte POMs erschienen mit je einem kurzen Pfad. |
| 100 Projekte mit je 100 langen Ausschlüssen | Die direkte Abfrage am Zwischenmodul bestätigte alle 100 Verweise. Bei 8 MiB gelesenen Verweisdaten ergaben zwei indirekte Abfragen dieselben 87 Treffer und `truncated=true`. |

Die Datenbankabfrage liest die Verweise in Gruppen zu 16 Zeilen. Die 8 MiB gelten für die Summe der zur Auswertung angenommenen JSON-Daten. Die nächste Zeile wird noch gelesen, um eine Überschreitung zu erkennen. Sie sind keine Obergrenze für den gesamten Arbeitsspeicher der Anwendung. Die Belastungsfälle sind künstliche Testbestände und erlauben keine Laufzeitprognose für große produktive Repositories.

### Bestehende Funktionen

Die [direkte Verwendungsanalyse](../qa/usage.mjs) bestand 247 HTTP-Prüfungen, die [Nachindizierung](../qa/usage-backlog.mjs) 211. Bei der Kopie von 150 POMs zeigten sich zuerst 150 offene Einträge. 1.879 ms nach Abschluss der Kopie war die Zielauswertung vollständig. Die anschließende Prüfung aller Treffer mit den Seitengrößen 10 und 100 dauerte insgesamt 106 ms.

Die HTTP-Prüfungen für [Abhängigkeiten](../qa/dependencies.mjs), [Moduldateien](../qa/module-files.mjs), [POM-Quelltext](../qa/pom-source.mjs), [Versionsvergleich](../qa/compare.mjs) und [Maven-Suche](../qa/maven-search.mjs) bestanden ebenfalls. Gegen das OpenAPI-Antwortschema wurden vollständige, seitenweise und leere Listen für 13 Builds, 13 direkte und 14 indirekte Treffer geprüft. Anfragen ohne Erweiterung behielten das Antwortformat von 2.3.

Alle zwölf [Maven- und Gradle-Prüfungen](../qa/maven/pilot.mjs) bestanden. Dazu gehörten Veröffentlichungen von Release und Snapshot, ein CI-Bericht, Abrufe mit leerem Client-Cache und die Wiederholung des Maven-Builds bei abgeschalteter Quelle. Der technische Testzugang wurde widerrufen.

## Bedienung

Der [Browsertest](../qa/usage-browser.mjs) prüfte die beiden Testbestände bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln. Im neuen Reiter wurde aus 14 indirekten Treffern über Seitenwechsel und Suche das Projekt `hafen-12` ausgewählt. Der Test öffnete den dreistufigen Pfad, las die mittlere POM und prüfte nach Esc Fokus und Suchtext. Für die Anzeige einer Untergrenze in Liste und Löschvorschau wurde das Antwortfeld `truncated` im Browser gesetzt. Die oben beschriebenen HTTP-Tests lösten die Grenzen am Server aus. Der Browsertest führte keine Löschung aus.

Auch [Moduldateien](../qa/module-files-browser.mjs) und [POM-Quelltext](../qa/pom-source-browser.mjs) bestanden bei allen drei Breiten. Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Ansichten ohne automatischen Befund. Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) bei 1366 und 320 Pixeln umfasste 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten. In 162 axe-Läufen gab es keine festgestellten Verstöße. 46 Kontrastprüfungen blieben maschinell unentschieden.

## Auslieferung

Die QS bestätigte die SHA-256-Prüfsummen für 2.4 und die [Vorgängerversion 2.3](../release/SHA256SUMS-2.3.0.txt). Das entpackte Windows-Paket stimmt in allen 1.815 Dateien mit dem ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Rechte und Manifeste wurden geprüft. 197 Anwendungsklassen und 21 Webdateien entsprechen dem Build. Die Pakete enthalten keine Testdaten.

Der [Windows-Pakettest](../qa/package.mjs) hat eine Installation mit vollständig aufgebautem 2.3.0-Index auf 2.4.0 aktualisiert. Nach dem Update und einem weiteren Neustart erkannte Depot den Pfad `service:1.0 → upgrade:1.10 → runtime:3`. Der erste Schritt war als optionale Testabhängigkeit gekennzeichnet. Die direkte API-Antwort blieb kompatibel. Ein Konto mit Pfadrecht sah nur seine drei POM-Dateien. Die Datei unter dem ähnlich benannten Nachbarpfad blieb verborgen. Auch Prüfplan, Berichtsverlauf, historischer Abruf, Versionsvergleich, POM-Quelltext und Moduldateien waren weiterhin verfügbar.

Eine separate Neuinstallation bestand die Ersteinrichtung, das Herunterfahren, den Neustart und die erneute Anmeldung. Die Prüfung bestätigte einen leeren Artefaktbestand und das einzelne eingerichtete Administratorkonto.

## Grenzen

Die Pfade belegen mögliche Verwendungen in den sichtbaren veröffentlichten POMs. Maven kann durch Versionskonflikte, Eltern-POMs, Profile oder importierte BOMs zu einem anderen Ergebnis kommen. Ein fehlender Treffer ist keine Freigabe zur Löschung.

Die Laufzeitprüfung erfolgte unter Windows x64 mit integriertem PostgreSQL 17 in separaten Testverzeichnissen. Der Windows-Dienststarter lief im Konsolentestmodus. Ein Rechnerneustart mit installiertem Dienst sowie ein Lauf unter Linux mit systemd wurden nicht geprüft. Die Archive sind nicht codesigniert. Die Prüfung mit Chrome und emulierten Fenstergrößen ersetzt keine vollständige manuelle Kontrast- und Screenreaderprüfung oder Tests auf physischen Mobilgeräten.
