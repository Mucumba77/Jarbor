# Depot 1.7.0 · Abnahme

[Bedienung](../README.md) · [Integritätsprüfung](Integritaet-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.7.json) · [Prüfsummen](../release/SHA256SUMS-1.7.0.txt)

## Ziel

Die Prüfung unterstützt die Betriebskontrolle und den Wiederanlauf nach Abschnitt 11 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md). Administratoren vergleichen referenzierte lokale Binärobjekte mit dem Katalog. Die Prüfung umfasst aktive Dateien, gespeicherte Remote-Inhalte und Papierkorb. SHA-256 und Größe werden je Inhalt einmal geprüft. Ein bereits ersetzter Snapshot ohne verbleibende Referenz und andere verwaiste Dateien bleiben ausgenommen. Die Prüfung repariert keine Inhalte und verändert keine Haltefristen.

## Entwicklung und Qualitätssicherung

- TypeScript, Vite und `mvn clean verify` mit JDK 21 erfolgreich. 90 Java-Tests ohne Fehler oder ausgelassene Tests. Die [fünf neuen Tests](../jarbor-server/src/test/java/dev/jarbor/operations/IntegrityTest.java) behandeln gleich große geänderte Dateien, Größenfehler, fehlende Objekte, unzulässige Pfade, inkonsistente Metadaten, die Detailgrenze und den gegenseitigen Ausschluss mit der Bereinigung.
- Die QS prüfte den [Auftragsablauf](../jarbor-server/src/main/java/dev/jarbor/operations/Integrity.java) und den [Dateivergleich](../jarbor-server/src/main/java/dev/jarbor/operations/IntegrityScan.java). Der erste Entwicklungslauf deckte einen Fehler beim Zugriff auf die Datenbank über einen Spring-Proxy auf. Die Katalogabhängigkeit wird nun direkt übergeben. Nach dem Review wird ein Lauf erst bei regulärer Rückkehr und vollständiger Zählung als abgeschlossen gespeichert.
- Die leere Datenbank ergab null Prüfobjekte und null Fehler. Im Entwicklungssystem ließ sich auch eine blockierte Bestandsaufnahme abbrechen. Die QS hielt kurzzeitig eine exklusive PostgreSQL-Sperre auf der Testtabelle `artifacts` und bestätigte die wartende Abfrage. Der Auftrag erreichte bereits vor Freigabe der Sperre den Status `cancelled`. Die anschließende Prüfung verarbeitete alle 260 Objekte mit 134.282.240 Bytes ohne Fehler.
- Der [HTTP-Test](../qa/integrity.mjs) bestätigte im Paketlauf 216 Antworten einschließlich der Statusabfragen. Er erzeugt seine eigenen Dateien in einem isolierten Datenverzeichnis. Er verändert ausschließlich verifizierte Testobjekte und stellt sie anschließend wieder her. Echte Fehlerfälle umfassen fehlende Dateien, falsche Größen, gleich lange veränderte Inhalte, einen Verzeichnisersatz, geteilte Verweise und Papierkorb. Bei 101 fehlenden Dateien wurden 101 Fehler und 100 Details in Status und Export bestätigt. Nach Wiederherstellung der Testdateien verlief der Abschlusslauf ohne Fehler. Geprüft wurden auch die Bereinigungssperre, ein doppelter Start, veraltete Kennungen, Abbruch, Rollen und Sitzungsprüfung.

## Oberfläche

Der Designer prüfte die Anordnung mit simulierten Zuständen und langen Pfaden in Chrome bei zwölf Fensterbreiten von 320 bis 1.440 Pixeln. Die UI/UX-Prüfung deckte einen Fehler beim Wechsel aus der Hilfe zum Prüfbereich auf kleinen Bildschirmen auf. Nach der Korrektur behalten Sprünge innerhalb derselben Seite den Fokus am Ziel. Die [Browserprüfung](../qa/integrity-browser.mjs) umfasst Navigation, Start, Tastaturbedienung und den Vergleich der heruntergeladenen JSON-Datei mit der Serverantwort. Für längere Zwischenstände, Abbruch, Konflikte und Ausfälle werden zusätzlich Antworten innerhalb der Testseite simuliert.

[Prüfergebnis](1.7/integritaet.png) · [Fehlerbericht](1.7/pruefbericht.png) · [Mobilansicht](1.7/mobil-integritaet.png) · [Fehlerbericht mobil](1.7/mobil-pruefbericht.png)

Die vier Aufnahmen stammen aus dem Windows-Paket. Ein Testbestand mit fünf referenzierten Inhalten wurde zunächst vollständig gelesen. Für die Fehleransicht hat die QS ein Byte eines selbst erzeugten Snapshots ersetzt, ohne die Länge zu verändern. Genau ein Objekt wurde mit dem erwarteten Pfad und dem Grund `checksum` gemeldet. Die QS hat das ursprüngliche Byte wieder eingesetzt und den fehlerfreien Folgelauf bestätigt. Design und UI/UX haben die Aufnahmen geprüft. In der Mobilansicht folgt die Prüfsumme beim Scrollen unterhalb des sichtbaren Ausschnitts.

## Paket und Schnittstellen

- Der [Pakettest](../qa/package.mjs) umfasste eine Neuinstallation, das Update von 1.6.0, Neustarts und die Wiederherstellung der vorhandenen Sicherung in ein separates Ziel. Nach einem weiteren Neustart stimmten Laufkennung, Ergebnis und JSON-Export der Integritätsprüfung überein. Haltefrist, Eigenschaften, POM, Pfadberechtigung, Build-Verweise, Quellenvorschau und historische Abrufe blieben erhalten.
- Die Teilbeschreibung umfasst 16 Operationen. Die Schema-Stichprobe prüfte den leeren Status, den Start, das Ergebnis und den Export anhand echter HTTP-Antworten sowie die bisher erfassten Speicher-, Vorschau-, Aktivitäts-, Abhängigkeits- und Abrufantworten. Der [Browserrundgang](../qa/journeys-browser.mjs) prüfte die [Übersicht](1.7/uebersicht.png), den Sicherungszeitplan, beide Richtungen der [Verbindungskarte](1.7/verbindungen.png), Maven-Filter, GAV, Dateidialog und [Modulnavigation](1.7/mobil-module.png).
- Die QS verglich die Paketmanifeste, alle 1.815 Windows-Dateien, die 1.130 regulären Linux-Dateien, Dateirechte und 159 interne Verknüpfungen. Beide Pakete enthalten dasselbe Server-JAR mit 150 Anwendungsklassen und den 17 Webdateien des finalen Builds einschließlich der mobilen Navigationskorrektur.

## Regressionen und Wiederherstellung

- Die [Speicherverwaltung](../qa/storage.mjs) bestand 234 HTTP-Prüfungen. Die [Aktivitäten](../qa/activities.mjs) bestanden 203, die [Quellenvorschau](../qa/preview.mjs) 172 und die [POM-Abhängigkeiten](../qa/dependencies.mjs) 123. Die Abrufdiagnose lief mit lokalen Beständen. Für die Integritätsprüfung wurden zusätzlich die Filter für Start, Abbruchanforderung und Ende einschließlich der Laufkennung geprüft.
- Die Chrome-Tests zum Speicher und zur Integritätsprüfung liefen bei 1.440 × 900, 390 × 844 und 320 × 700 Pixeln. Die [allgemeine Bedienprüfung](../qa/experience-browser.mjs) mit Admin- und Lesekonto umfasste 46 Seitenaufrufe und 76 Dialoge. In 160 Läufen von axe-core 4.14.1 wurden keine automatischen Verstöße gefunden. 77 Prüfungen des Farbkontrasts blieben maschinell unentschieden. Eine vollständige Prüfung auf Barrierefreiheit steht aus.
- Die [Sicherungsprüfung](../qa/backups.mjs) bestätigte 100 HTTP-Antworten und verglich die Prüfsummen von 148 Objekten in einem unabhängigen Ziel. Die Archivprüfung bestätigte Format 4 und die eingestellte Haltefrist von 14 Tagen.
- Nach dem Start des wiederhergestellten Ziels war der Prüfstatus leer. Die Haltefrist von 14 Tagen blieb erhalten, die Automatik war abgeschaltet. Eigenschaften, Papierkorb, zwei Releases und der Snapshot zum Sicherungszeitpunkt entsprachen dem erwarteten Stand. Die erneute Integritätsprüfung las 67.170.037 Bytes aus 148 von 148 Objekten und meldete null Fehler. Der Export entsprach dem Status.
- Im regulären Windows-Paket bestanden alle zwölf [Maven- und Gradle-Tests](../qa/maven/pilot.mjs). Release und Snapshot, Metadaten, CI-Meldung, Parent-POM, BOM, Plugin und der erneute Build mit abgeschalteter Quelle und leerem Maven-Cache wurden geprüft. Der technische Testzugang wurde widerrufen.

## Grenzen

Die Prüfung bezieht sich auf den erfassten Katalog. Parallel hinzukommende Dateien gehören zum nächsten Lauf. Die Datenbank kann zum Sortieren und Zwischenspeichern temporären Plattenplatz benötigen. Bei großen Beständen beeinflussen insbesondere die gelesene Datenmenge und die Laufwerksgeschwindigkeit die Dauer. Die kleine lokale Stichprobe ersetzt keine Lastmessung mit einem Produktionskatalog.

Die Laufzeittests erfolgten unter Windows x64 mit isolierten Datenverzeichnissen, eingebettetem PostgreSQL 17 und dem Windows-Diensthost im Konsolenmodus. Ein Rechnerneustart mit installiertem Windows-Dienst und der Betrieb unter Linux mit systemd wurden nicht geprüft. Bestehende Installationen und Produktivdaten blieben unverändert.
