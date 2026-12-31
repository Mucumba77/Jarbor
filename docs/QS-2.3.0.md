# Depot 2.3.0 · Abnahme

[Bedienung](../README.md) · [Verwendungsanalyse](Verwendungsanalyse-API.md) · [OpenAPI](OpenAPI-2.3.json) · [Prüfsummen](../release/SHA256SUMS.txt)

## Welche Projekte sind betroffen?

Die Prüfung beginnt bei einer konkreten Datei. Ein Buildbericht belegt, dass ein Build diese Datei als Eingabe gemeldet hat. Eine POM belegt nur den direkten Verweis auf passende Maven-Koordinaten. Aus der Deklaration allein ergibt sich weder der tatsächliche Abrufort noch der konkrete Snapshot-Build. Depot zählt jeden passenden Bericht und jede passende POM-Datei einmal. Unbekannte, transitive oder nicht gemeldete Verwendungen können fehlen. Die Prüfung allein gibt keine Löschung frei.

Die folgenden Aufnahmen zeigen das Windows-Paket mit isolierten Beispieldaten. Für `seekarten-1.8.2.jar` sind drei Meldungen und drei Projektdateien sichtbar. In der POM des Routenplaners steht die Versionsangabe in Zeile 6. Die Warnung über unvollständige Auswertung umfasst alle für das Testkonto sichtbaren Haupt-POMs.

| Fenster in Chrome | Buildberichte | POM-Deklarationen | Versionsangabe | Löschvorschau |
| --- | --- | --- | --- | --- |
| 1440 × 970 | [Builds](2.3/1440-builds.png) | [Projekte](2.3/1440-poms.png) | [Quelltext](2.3/1440-quelle.png) | [Vorschau](2.3/1440-vorschau.png) |
| 390 × 844 | [Builds](2.3/390-builds.png) | [Projekte](2.3/390-poms.png) | [Quelltext](2.3/390-quelle.png) | [Vorschau](2.3/390-vorschau.png) |

## Bedienung

Der [Browsertest](../qa/usage-browser.mjs) lief bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln. Eine separate Testdatei mit je 13 Treffern ermöglichte die Prüfung von Filter, Seitenwechsel, Zählern und Tastaturbedienung. Der Test öffnete einen Buildbericht in einem eigenen Tab und eine POM im Dialog. Nach der Rückkehr mit Esc lag der Fokus wieder auf dem Auslöser. Die automatisierte Prüfung der Dialoge mit axe ergab keine Verstöße.

Bei verzögerter Auskunft blieb die Bestätigung auch bei einem direkten Absendeversuch über `requestSubmit()` gesperrt. Der Desktoptest prüfte zusätzlich, dass nach dem auf acht Sekunden eingestellten Zeitlimit eine Warnung erscheint und die Bestätigung wieder möglich ist. Die Fehlerantworten 503 und 409 wurden im Browser simuliert. Bei fehlender Auskunft erscheint eine Warnung, bei ersetzter Datei ist eine erneute Auswahl nötig. Der Browsertest führte keine Löschung aus.

Auch [Moduldateien](../qa/module-files-browser.mjs) und [POM-Quelltext](../qa/pom-source-browser.mjs) bestanden die Prüfungen bei allen drei Breiten. Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Ansichten ohne automatischen Befund. Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) bei 1366 und 320 Pixeln umfasste 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten. Bei 162 axe-Läufen blieben 46 Kontrastprüfungen maschinell unentschieden. Es gab keine festgestellten Verstöße. Design und UI/UX begutachteten alle acht Beispielbilder. In der Designstichprobe lagen die Kontraste für Hilfetext, Zähler, Warntext und Löschaktion zwischen 6,49:1 und 8,30:1.

## Schnittstelle und Index

TypeScript, Vite und `mvn clean verify` mit JDK 21 bestanden. Alle 120 Java-Tests liefen ohne Fehler oder ausgelassene Tests. Die fünf [neuen Tests](../jarbor-server/src/test/java/dev/jarbor/analysis/PomUsageIndexTest.java) prüfen Dateityp und Classifier, dynamische Versionen, lokale Properties und Versionsverwaltung, mehrere Scopes und unvollständige Modelle.

Im Windows-Paket wurden in sieben Läufen 1.212 HTTP-Antworten geprüft. Die Anzahl enthält Abfragen, die auf die Hintergrundverarbeitung warten.

| Prüfung | Antworten |
| --- | ---: |
| [Verwendungsanalyse](../qa/usage.mjs) | 245 |
| [Nachindizierung](../qa/usage-backlog.mjs) | 215 |
| [POM-Quelltext](../qa/pom-source.mjs) | 131 |
| [Moduldateien](../qa/module-files.mjs) | 170 |
| [Abhängigkeiten](../qa/dependencies.mjs) | 123 |
| [Versionsvergleich](../qa/compare.mjs) | 161 |
| [Maven-Suche](../qa/maven-search.mjs) | 167 |

Zu den Prüffällen gehörten mehrfach gemeldete Eingaben, identische Bytes an einem anderen Ort, Versionsbereiche, optionale Abhängigkeiten, beschädigte POMs, getrennte Snapshot-Builds, Austausch, Entfernung und Wiederherstellung. Leserechte wurden vor der Zählung und Seitenwahl geprüft. Bei veralteter SHA-256 lieferte der Server HTTP 409. Für beide Ansichten wurden vollständige, seitenweise und leere Antworten mit dem OpenAPI-Schema abgeglichen.

Im Test mit 150 kleinen POMs dauerte das Kopieren in ein zweites Repository 287 ms. Die erste Abfrage zeigte 150 offene Einträge. Nach 1.907 ms ab Abschluss der Kopie waren alle ausgewertet. Das Auslesen aller Treffer mit Seitengrößen 10 und 100 dauerte zusammen 442 ms. Die Zeiten sind Einzelmessungen auf dem Testrechner. Für große Produktionsbestände liegt keine Laufzeitprognose vor.

Alle zwölf [Maven- und Gradle-Prüfungen](../qa/maven/pilot.mjs) bestanden. Dazu gehörten die Veröffentlichung von Release und Snapshot, die CI-Buildmeldung, der Abruf mit leerem Client-Cache und die Wiederholung des Maven-Builds bei abgeschalteter Quelle. Der Testzugang wurde widerrufen.

## Auslieferung

Die unabhängige Paketprüfung bestätigte die Prüfsummen beider Archive für 2.3 und die der [Vorgängerversion 2.2](../release/SHA256SUMS-2.2.0.txt). Das entpackte Windows-Paket stimmt in allen 1.815 Dateien mit dem ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Rechte und Manifeste wurden geprüft. 189 Anwendungsklassen und 21 Webdateien entsprechen dem Build. Die Pakete enthalten keine Testdaten.

Der [Pakettest](../qa/package.mjs) aktualisierte eine isolierte Installation mit Testdaten von 2.2.0 auf 2.3.0. Ein Leser mit Pfadrecht sah nach der Nachindizierung einen gemeldeten Build und eine passende Projektdatei. Zwei POMs waren für dieses Konto insgesamt sichtbar. Die verdeckte Datei blieb unzugänglich. Diese Ergebnisse blieben nach einem weiteren Neustart gleich. Auch Prüfplan, Berichtsverlauf, historischer Abruf, Versionsvergleich, POM-Quelltext und Moduldateien waren weiterhin abrufbar.

Die separate Neuinstallation von 2.3.0 bestand Ersteinrichtung, Stopp, Neustart und erneute Anmeldung. Der Test bestätigte den leeren Artefaktbestand und das einzelne eingerichtete Administratorkonto.

## Grenzen

Die Laufzeitprüfung erfolgte unter Windows x64 mit integriertem PostgreSQL 17 in separaten Testverzeichnissen. Der Windows-Dienststarter lief im Konsolentestmodus. Ein Rechnerneustart mit installiertem Dienst sowie ein Lauf unter Linux mit systemd wurden nicht geprüft. Die Archive sind nicht codesigniert. Die Prüfung mit Chrome und emulierten Fenstergrößen ersetzt keine vollständige manuelle Kontrast- und Screenreaderprüfung oder Tests auf physischen Mobilgeräten.
