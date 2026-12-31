# Depot 2.2.0 · Abnahme

[Bedienung](../README.md) · [POM-Quelltext](POM-Quelltext-API.md) · [OpenAPI](OpenAPI-2.2.json) · [Prüfsummen](../release/SHA256SUMS.txt)

## Ziel und Abgrenzung

Die Textansicht ergänzt den Weg „Entwicklung · Paket finden“ aus Abschnitt 9 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md). Die [Funktionsprüfung von 1.2](Funktionsabgleich-1.2.md) hatte diese Lücke beim POM-Download benannt. Das Beispiel zeigt die Property `seekarten.version` in der veröffentlichten Projektdatei von `de.werft:routenplaner:2.4.0`. Die Ansicht enthält keine Auswertung der von Maven letztlich aufgelösten Versionen.

## Bedienung

**POM-Quelltext** ergänzt die Trefferliste der POM-Suche, das Startmodul im Graphen, jeden sichtbaren POM-Fundort und die Dateidetails. Die visuelle Prüfung umfasste auch schmale Displays, die Position des aktiven Suchtreffers neben der festen Zeilennummernspalte sowie den Rückweg zur vorherigen Auswahl. Der Verlauf und die Filter des Graphen bleiben erhalten.

| Fenster in Chrome | Abhängigkeitsgraph | POM und Suchtreffer |
| --- | --- | --- |
| 1440 × 940 | [Graph](2.2/1440-graph.png) | [Quelltext](2.2/1440-quelle.png) |
| 390 × 844 | [Graph](2.2/390-graph.png) | [Quelltext](2.2/390-quelle.png) |
| 320 × 700 | [Graph](2.2/320-graph.png) | [Quelltext](2.2/320-quelle.png) |

Die Aufnahmen stammen aus dem Windows-Paket mit isolierten Beispieldaten. Der [Browsertest](../qa/pom-source-browser.mjs) prüfte die vier Einstiege, Strg + F, die Vorwärts- und Rückwärtssuche mit Eingabe und Umschalt + Eingabe, die Rückkehr mit Esc und die Fokusrückgabe. Ein Dokument mit über 400 Zeilen enthielt eine mehr als 26.000 Zeichen lange Zeile. Nach dem Ausschalten des Zeilenumbruchs lag der markierte Treffer sichtbar rechts neben der festen Nummernspalte. Über die Clipboard-Schnittstelle wurde der vollständige Text beider Dokumente an einen Testersatz übergeben. Die Systemzwischenablage blieb unberührt.

Für die Fehlermeldungen des Dialogs simulierte der Browsertest HTTP 404, 409, 413, 415 und 503. Ein eingebetteter HTML-Text erzeugte weder ein Bildelement noch eine Anfrage. Die automatisierten Barrierefreiheitsprüfungen im Quelltextdialog ergaben bei den drei geprüften Fenstergrößen keine Verstöße.

Ein weiterer Durchlauf prüfte den Fokus auf **Zurück** auch beim erneuten Öffnen und bei Fehlern. Die [Moduldateien](../qa/module-files-browser.mjs) bestanden die Browserprüfung bei 1440, 390 und 320 Pixeln. Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Ansichten ohne automatischen Befund. Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) bei 1366 und 320 Pixeln umfasste 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten. In 162 axe-Läufen gab es keine festgestellten Verstöße. 46 Kontrastbewertungen blieben maschinell unentschieden. Design und UI/UX begutachteten die sechs Paketaufnahmen.

## Schnittstelle

TypeScript, Vite und `mvn clean verify` mit JDK 21 bestanden. 115 Java-Tests liefen ohne Fehler oder ausgelassene Tests. Die fünf [neuen Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/PomSourceTest.java) behandeln XML-Fragmente, Zeilenenden, Unicode, unterschiedliche Kodierungen, lange XML-Deklarationen und ungültige Daten.

Die Antwort ist auf eine POM von maximal 2 MiB begrenzt. Die Rechteprüfung erfolgt vor dem Vergleich der angeforderten Prüfsumme. Die Serverprüfung bezieht sich auf die gespeicherten Bytes. Der Browser erhält dekodierten Text. Die Textansicht lädt keine abhängigen oder externen Dateien nach.

Der [HTTP-Test](../qa/pom-source.mjs) bestand im Windows-Paket 131 Prüfungen einschließlich realer Fehlerantworten, Pfadrechten, Berechtigungsentzug, anderer Quelle, verschiedenen Snapshot-Builds, Austausch der POM, fehlendem Objekt und der Größenbegrenzung. Acht Antworten wurden zusätzlich mit dem OpenAPI-Antwortschema abgeglichen, darunter UTF-8 mit und ohne BOM, UTF-16 in beiden Byte-Reihenfolgen, ISO-8859-1, Windows-1252 und eine Datei mit exakt 2 MiB.

Die Tests für Moduldateien (170), Abhängigkeiten (123), Versionsvergleich (161) und Maven-Suche (167) bestanden ebenfalls. Insgesamt wurden damit 752 HTTP-Antworten in fünf Testläufen geprüft.

Alle zwölf [Maven- und Gradle-Prüfungen](../qa/maven/pilot.mjs) bestanden. Dazu gehörten die Veröffentlichung von Release und Snapshot, die CI-Buildmeldung, der Abruf mit leerem Client-Cache und die Wiederholung des Maven-Builds bei abgeschalteter Quelle. Nach Testende brach beim Aufräumen die HTTP-Verbindung ab. Der temporäre technische Zugang wurde in einer neuen Sitzung widerrufen. Eine Folgeabfrage bestätigte die Entfernung.

## Auslieferung

Die unabhängige Paketprüfung bestätigte die Prüfsummen beider Archive für 2.2 und der [Vorgängerversion 2.1](../release/SHA256SUMS-2.1.0.txt). Das entpackte Windows-Paket stimmt in allen 1.815 Dateien mit dem ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Rechte und Manifeste wurden geprüft. Im JAR wurden 181 Anwendungsklassen, 20 Webdateien und 38 Bibliotheken kontrolliert. Die Pakete enthalten keine Testdaten.

Der [Pakettest](../qa/package.mjs) hat unter Windows eine mit Testdaten bestückte Installation von 2.1.0 auf 2.2.0 aktualisiert. Nach dem Wechsel und einem weiteren Neustart wurden beide übernommenen POMs mit ihren Originaltexten verglichen. Pfadgrenzen, die bisherige Moduldateiliste einschließlich Zeitpunkten und Prüfsummen, Versionsvergleich, Eigenschaften, Build-Verweise, der Prüfplan und historische Abrufe blieben erhalten. Eine getrennte Neuinstallation von 2.2.0 bestand Ersteinrichtung, Stopp, Neustart und erneute Anmeldung.

## Grenzen

Die Laufzeitprüfung erfolgte unter Windows x64 mit integriertem PostgreSQL 17 in separaten Testverzeichnissen. Der Windows-Dienststarter lief im Konsolentestmodus. Ein Rechnerneustart mit installiertem Dienst sowie ein Lauf unter Linux mit systemd wurden nicht geprüft. Die Archive sind nicht codesigniert. Die Prüfung mit Chrome und emulierten Fenstergrößen ersetzt keine vollständige manuelle Kontrast- und Screenreaderprüfung oder Tests auf physischen Mobilgeräten.
