# Depot 2.0.0 · Abnahme

[Bedienung](../README.md) · [Vergleichs-API](Versionsvergleich-API.md) · [OpenAPI](OpenAPI-2.0.json) · [Prüfsummen](../release/SHA256SUMS-2.0.0.txt)

## Ziel

Aus den Abschnitten 7 bis 9 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) wurde der Vergleich von Maven-Veröffentlichungen als Schwerpunkt gewählt. Ein Entwickler kann etwa vor einer Freigabe prüfen, ob sich zwei gleich benannte Dateien in verschiedenen Repositories unterscheiden und welche direkten Abhängigkeiten sich geändert haben.

## Funktionsprüfung

- TypeScript, Vite und Maven mit JDK 21 erfolgreich. 107 Java-Tests ohne Fehler oder ausgelassene Tests. Die [sieben neuen Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/MavenDiffTest.java) behandeln Versionsreihenfolge, mehrwertige Eigenschaften, doppelte Deklarationen, Typ und Classifier, Änderungen an einzelnen Feldern, Snapshot-Zuordnung und Prüfung der POM-Datei.
- Der [Vergleichstest](../qa/compare.mjs) bestand im Windows-Paket 161 HTTP-Prüfungen. Geprüft wurden unter anderem gleiche Pfade in zwei Repositories, Präfixgrenzen und Widerruf von Rechten, Filterung vor der Seitenauswahl, Snapshot-Ersetzung, JSON und Grenzen von 250 bzw. 251 direkten Abhängigkeiten.
- Die QS prüfte den gemeinsamen Lesepfad von Abhängigkeitsansicht und Vergleich. Bei einer fehlenden katalogisierten POM-Datei blieb der Dateivergleich nutzbar. Die Abhängigkeitsansicht meldete HTTP 503 und nach Wiederherstellung wieder HTTP 200.
- Die Variantenliste, 17 Vergleichspaare und ihre JSON-Downloads wurden gegen die OpenAPI-Schemas geprüft. Die Exporte stimmten mit den Ergebnissen überein.

## Oberfläche

Der [Browsertest](../qa/compare-browser.mjs) prüfte in Chrome bei 1440 × 900, 390 × 844 und 320 × 700 Pixeln die Auswahl über Seiten hinweg, Filter, Tastaturfokus, Richtungswechsel und Export. Bei simulierten Änderungen an Eigenschaften oder POM zwischen Anzeige und Download forderte Depot zum Neuladen auf. Die Designprüfung berücksichtigte 13 Fenstergrößen einschließlich Querformat. Die UI/UX-Prüfung führte zu einer Korrektur der Fokusrückgabe beim Schließen mit Escape.

Die Aufnahmen aus dem Windows-Paket zeigen den Vergleich von `versand-core` 1.9 und 1.10. Die Abhängigkeit `com.firma:adressbuch` wechselt von 2.4 mit `compile` auf 2.5 mit `runtime`.

[Auswahl](2.0/auswahl.png) · [Vergleich](2.0/vergleich.png) · [Alle Unterschiede](2.0/unterschiede.png) · [Filter „Geändert“](2.0/geaendert.png) · [Mobilansicht](2.0/mobil-vergleich.png) · [Geänderter Scope](2.0/mobil-aenderung.png)

Ein zusätzlicher axe-Test der Auswahl fand einen Downloadlink, dessen zugänglicher Name die sichtbare URL ausließ. Nach der Korrektur an vier Links und dem erneuten Build ergaben sechs Prüfungen von Auswahl, Vergleich und Filtern keine Verstöße. Für die beim Scrollen maschinell unklaren Kontraste im Ergebnisbereich bestätigte die Designprüfung auf Weiß 6,59:1 für „Maven-Versionsrang“ und 14,51:1 für „Ziel höher“. Der [Browser-Test der Maven-Suche](../qa/maven-search-browser.mjs) gleicht zugänglichen Namen, Linkziel und URL-Text miteinander ab.

## Regression und Sicherung

- Die fachlichen Tests im ersten Windows-Build erfassten Maven-Suche (167 HTTP-Prüfungen), Artefakte (180), Eigenschaften (223), Einzelreparatur (123), Integrität (213), Sicherungen (97), Aktivitäten (203), lokale Abrufdiagnose, lokale Quellenvorschau (172) und POM-Abhängigkeiten (123). Die Tests zur Suche verwendeten auch eine POM aus Maven Central.
- Alle zwölf [Integrationstests](../qa/maven/pilot.mjs) bestanden. Maven veröffentlichte Release und Snapshot. Gradle lud die Artefakte mit leeren Client-Caches. Der Maven-Build gelang auch bei abgeschalteter Quelle und erneut leerem Client-Cache. Der temporäre Testzugang wurde widerrufen.
- Der [Oberflächentest](../qa/experience-browser.mjs) mit Administrator- und Lesekonto prüfte bei 1366 und 320 Pixeln 46 Seitenaufrufe und 76 Dialoge. 160 axe-Läufe lieferten keine automatischen Befunde. 79 Prüfungen zum Farbkontrast blieben maschinell unentschieden.
- Die beiden Sicherungen im Format 4 enthielten 90 Objekte bei sieben Tagen und 224 Objekte bei 14 Tagen Haltefrist für verwaiste Inhalte. Archivprüfsummen und jeweils 19 im Manifest hinterlegte Prüfsummen stimmten. Beim Erstellen der zweiten Sicherung war ein wöchentlicher Prüfplan aktiv.

- Das endgültige Paket startete mit der wiederhergestellten Sicherung in einem separaten Datenverzeichnis. Die Haltefrist von 14 Tagen blieb erhalten. Der automatische Prüfplan war deaktiviert und der Verlauf leer. Papierkorb, Eigenschaften, zwei Releases und ein Snapshot wurden kontrolliert. Der vollständige Integritätslauf las 224 von 224 Objekten mit 69.428.215 Bytes ohne Fehler. Alle 17 Vergleichsergebnisse waren vor und nach der Wiederherstellung identisch. Die Exporte entsprachen erneut den API-Antworten.

## Pakete

Nach der Änderung an den Linkbeschriftungen bestand der erneute Build alle 107 Java-Tests. Die QS verglich die 177 Serverklassen beider Builds byteweise. Im JAR änderten sich ausschließlich die Startseite der Oberfläche und vier JavaScript-Dateien. Die Browsertests für Vergleich, Maven-Suche und Artefaktverwaltung liefen auf drei Fensterbreiten mit dem endgültigen Paket erneut erfolgreich durch.

Die unabhängige QS bestätigte die Prüfsummen beider Archive für 2.0.0 und [1.9.0](../release/SHA256SUMS-1.9.0.txt). Alle 1.815 Dateien im ausgepackten Windows-Paket stimmten mit dem ZIP überein. Das Linux-Paket enthält 1.130 reguläre Dateien und 159 auflösbare interne Verknüpfungen. Dateirechte, Inventare, Starter, PostgreSQL, JRE, Version, JAR und 17 Webdateien wurden kontrolliert.

Der [Installationstest](../qa/package.mjs) bestätigte unter Windows sowohl das Update von 1.9.0 als auch die Neuinstallation mit Ersteinrichtung, Stopp, Neustart und Anmeldung. Der Diensthost lief im Konsolenmodus. Nach dem Update verglich ein auf den Testpfad beschränktes Lesekonto zwei unter 1.9 gespeicherte POMs. Versionsrang, Eigenschaften, die hinzugefügte Abhängigkeit und der JSON-Export stimmten auch nach erneutem Start. Der Prüfplan, der übernommene Bericht, der neue Verlauf und die historische Abrufdiagnose blieben erhalten.

## Grenzen

Der Vergleich verwendet die SHA-256-Werte im Katalog. Die tatsächlichen Bytes einer JAR prüft die [Integritätsprüfung](Integritaet-API.md). Für Abhängigkeiten wertet Depot die lokal gespeicherten POMs mit ihren direkten Deklarationen aus. Eltern-POMs, importierte BOMs, Profile und transitive Auflösung sind nicht enthalten. Die Anzeige macht keine Aussage zur Binärkompatibilität.

Die Laufzeittests erfolgten unter Windows x64 mit isolierten Datenverzeichnissen und integriertem PostgreSQL 17. Linux wurde statisch geprüft. Der Betrieb mit systemd sowie der Rechnerneustart mit installiertem Windows-Dienst sind offen. Eine vollständige manuelle Abnahme der Barrierefreiheit und eine Lastmessung mit einem produktiven Katalog stehen aus.
