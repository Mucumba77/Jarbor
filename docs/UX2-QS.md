# QS · Zweite Designrunde

[Zur Bedienung und zu den Bildern](UX-Runde-2.md) · Prüfsummen (damals `release/UX-Runde-2/SHA256SUMS.txt`)

## Arbeitsstand im Entwicklungsserver

Design, UI/UX und QS haben die drei Ansichten mit lokalen Testbeständen geprüft. Im ersten Gesamtdurchlauf der [Browserprüfung](../qa/experience-browser.mjs) entfielen auf die Administration 75 Seitenaufrufe und 135 Dialoge bei 320, 768, 1050, 1051 und 1366 Pixel Breite. Ein Lesekonto durchlief 14 Seitenaufrufe und 20 Dialoge bei 320 und 1366 Pixel Breite. Die Prüfung deckte 15 Bereiche für die Administration und sieben für das Lesekonto ab.

- 312 axe-Läufe ohne erkannte Regelverletzung. 113 automatische Einzelbewertungen für Kontraste blieben unentschieden. Die Werte zählen Prüfungen, dieselbe Stelle kann mehrfach vorkommen.
- In der Designstichprobe erreichte der Hinweis zur Sicherungsaufgabe 6,59 zu 1, die Quellennummer 6,76 zu 1, der POM-Hinweis 7,62 zu 1 und die Verbindungslinie zur Rastergrundfarbe 3,44 zu 1. Das ersetzt keine vollständige manuelle Prüfung.
- Tastatur, Zurück und Vor, Touch-Emulation, lange Mitgliederlisten, Modulwechsel bei verzögerter Antwort, Zyklen, Anzeige von 250 direkten Abhängigkeiten und Fokus nach dem Blättern wurden separat erprobt. Die große Gruppe mit zwölf Mitgliedern war simuliert.
- Im Anschluss wurden die mobile Filtersteuerung, der direkte Weg zum Sicherungszeitplan und die gemeinsame Aktualisierung von Glocke und Aufgaben nachgeprüft. Ein Fehler der Statusabfrage unterdrückt die veraltete Zahl offener Warnungen auf der Übersicht.

## Auslieferungsstand

TypeScript-Prüfung und Vite-Build erfolgreich. Maven `clean verify` mit JDK 21 bestand offline mit 66 Tests ohne Fehler oder übersprungene Tests. Die [Parser-Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/PomModelTest.java) berücksichtigen unter anderem Namensräume, lokale Versionsverwaltung, nicht auflösbare Platzhalter, DTDs, Tiefen- und Größenlimits.

Die Prüfsummen beider Archive und ihre internen Manifeste wurden abgeglichen. In der Windows-Ausgabe wurden 1.814 Einträge, unter Linux 1.288 einschließlich symbolischer Links geprüft. Die JAR in beiden Archiven entspricht dem geprüften Build. Der eingebettete Webinhalt stimmt mit dem Web-Build überein. Die unveränderten 1.2.0-Archive im Arbeitsordner stimmen mit ihren vorhandenen Prüfsummen überein.

Das entpackte Windows-Paket bestand die elf vorhandenen Chrome-Testreihen für Konten und Anmeldung, Repositories, Berechtigungen, Artefakte, Maven-Suche, Builds, Eigenschaften, Monitoring, Serverbetrieb, Sicherungen und Speicher. [Der HTTP-Test](../qa/dependencies.mjs) prüfte 123 Antworten unter anderem für zeitgestempelte Snapshots, mehrfache Fundorte, lokale Versionsverwaltung, Importgrenzen, ungültige Dateien, Zugriffsfilter und Widerruf von Rechten.

Die abschließende Browserprüfung an dieser Installation umfasste bei 1366 und 320 Pixel Breite insgesamt 44 Seitenaufrufe und 74 Dialoge. In 104 axe-Läufen für die Administration und 52 für ein temporäres Lesekonto wurde keine Regelverletzung erkannt. 73 Einzelbewertungen zum Farbkontrast blieben maschinell unentschieden. Die Prüfung umfasst auch den Filter auf kleinen Bildschirmen, den Fokus nach dem Zurücksetzen, den Zeitplan-Link und den Verzicht auf vollständige Monitoringdaten beim Öffnen der Übersicht. Das temporäre Lesekonto wurde entfernt.

Eine zweite, frische Instanz diente dem [durchgängigen Test mit Beispielprojekt](../qa/journeys-browser.mjs). Geprüft wurden der leere Zustand, der Sicherungszeitplan, beide Richtungen der Verbindungskarte, der Weg über Repository-Details, der Maven-Filter, die Suche nach vollständigen Koordinaten und der Aufruf aus den Dateidetails. Die Navigation verlief von `portal-service` über `portal-api` bis `basis-core` in einem anderen Repository und zurück. Auch der Filter für fehlende POM-Fundorte und der mobile Einstieg über die zuletzt gespeicherte Datei bestanden. Ein zusätzlicher Browserdurchlauf bestätigte den Weg über den letzten Build und seine Dateidetails bis zur POM.

## Grenzen

Die Laufzeitprüfung erfolgte unter Windows mit lokalem PostgreSQL und Chrome. Linux wurde am Archiv geprüft. Ein Linux-Start, Dienstinstallationen und Tests mit echten Anwendern gehörten nicht zu dieser Abnahme. Die Prüfungen erfolgten mit isolierten Daten. Die Vorschau enthält keine Testzugänge.

Der Test mit Beispielprojekt setzt einen leeren, entbehrlichen Testserver voraus. Er legt ein Administratorkonto, zwei Repositories, vier POMs und vier Build-Berichte an. Die Skripte nutzen Node, Playwright Core und Chrome, der Barrierefreiheitstest zusätzlich axe-core. Die Umgebungsvariablen `DEPOT_QA_FIXTURE=1`, `DEPOT_URL`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` werden nur für die lokale Testinstanz gesetzt. Für den Graphen im Browserlauf dient die von `qa/dependencies.mjs` ausgegebene Test-ID als `DEPOT_QA_GRAPH`.
