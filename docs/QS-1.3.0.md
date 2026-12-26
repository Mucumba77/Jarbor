# Depot 1.3.0 · Abnahme

[Bedienung](../README.md) · [Aktivitäten](Aktivitaeten-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.3.json) · [SHA-256](../release/SHA256SUMS-1.3.0.txt)

## Übernahme der beiden Designrunden

Die regulären Starter verwenden weiterhin die Datenpfade der regulären Ausgabe. Die [Übersicht](1.3/uebersicht.png), Strg+K, Hilfe am aktuellen Ort, die Projektanbindung und die Bereichssprünge gehören zum regulären Web-Build. Über [Verbindungen](1.3/verbindungen.png) lassen sich die Reihenfolge der Quellen und die [Gegenrichtung](1.3/gruppen.png) prüfen. Die [Abhängigkeiten](1.3/abhaengigkeiten.png) zeigen pro Ebene die lokal gespeicherten POM-Deklarationen. Die [mobile Übersicht](1.3/mobil-start.png) und [mobile Modulansicht](1.3/mobil-module.png) stammen ebenfalls aus dem regulären Paket.

## Änderungsverlauf

![Aktivitäten im lokalen Beispielprojekt](1.3/aktivitaeten.png)

- [API-Prüfung](../qa/activities.mjs) mit 10.208 geprüften HTTP-Antworten im Paketlauf einschließlich der Grenzprüfung. 10.000 Zeilen vollständig exportiert, bei 10.001 Treffern HTTP 413 und nach Eingrenzung 5.000 Einträge. Eigene Daten für Rechteentzug zwischen Seiten, erneute Vergabe eines gelöschten Repository-Schlüssels, exakte Zielpfade, geschützte Verwaltungsereignisse, Sonderzeichen und Formelpräfixe.
- [Browserprüfung](../qa/activities-browser.mjs) für Administratoren bei 1.440 und 390 Pixeln sowie mit einem Lesekonto bei 320 Pixeln. Direkteinstiege aus Datei und Repository, Pluszeichen im Pfad, Filter, Tastaturfokus, lokaler Tag mit Zeitumstellung, Blättern und Export über beide Seiten. Die automatisierte Fehlermeldung zu HTTP 413 verwendet eine simulierte Antwort. Die Meldung wurde zusätzlich in Chrome gegen den realen Bestand mit über 10.000 Einträgen geprüft. [Mobile Darstellung](1.3/mobil-aktivitaeten.png)
- Der SQL-Filter beschränkt die Ergebnismenge vor der Seitenauswahl. Der Verlauf speichert keine nachträgliche Auflösung früherer Downloads. Die API beschreibt Änderungen und aktuelle Sichtbarkeit. Die [OpenAPI-Datei](OpenAPI-1.3.json) dokumentiert drei neue GET-Routen. Die JSON-Antworten für eine gefüllte und eine leere Seite sowie ein Maven-Modul wurden mit Ajv 8 gegen die zugehörigen Schemata geprüft. Für die CSV wurden Medientyp und Kopfzeile geprüft.

## Installation und Aktualisierung

Der [Pakettest](../qa/package.mjs) lief auf Windows x64 über den Diensthost im Konsolentestmodus mit eingebettetem PostgreSQL 17 in getrennten temporären Ordnern.

1. Unverändertes 1.2.0-Paket installieren und initialisieren. POM und Eigenschaften speichern, Build melden, Lesekonto mit Pfadrecht einrichten, Sicherung erstellen und prüfen.
2. Installation stoppen, mit dem 1.3.0-Assistenten aktualisieren und die Programmdateien verifizieren. Bei zwei anschließenden Starts blieben POM, Eigenschaften, Build-Verweise, Sicherung und Leserecht erhalten. Die ursprünglichen Änderungen waren über den Verlauf abrufbar. Die Prüfsumme der POM entsprach dem Bestand. Auf Benutzerverwaltung und CSV-Export hatte das Lesekonto keinen Zugriff.
3. Separat 1.3.0 frisch installieren und nach der Ersteinrichtung neu starten. Anmeldung, Bereitschaft und vollständiger Stopp erfolgreich.

Die [1.2-Prüfsummen](../release/SHA256SUMS-1.2.0.txt) wurden vor dem Wechsel archiviert. Die beiden Vorschauarchive je Plattform blieben erhalten. Die regulären Archive und die internen Manifeste wurden abgeglichen. Die Windows-Ausgabe enthält 1.814 geprüfte Einträge zuzüglich Manifest. Die Linux-Ausgabe enthält 1.288 geprüfte Einträge einschließlich symbolischer Links zuzüglich Manifest. Beide Pakete enthalten die geprüfte JAR mit Versionsangabe 1.3.0 und den Dateien aus dem aktuellen Web-Build.

## Weitere Prüfungen

- TypeScript und Vite sowie Maven `clean verify` mit JDK 21 erfolgreich. 70 Java-Tests, keine Fehler, keine ausgelassenen Tests.
- Die elf bisherigen Chrome-Testreihen für Konten, Repositories, Berechtigungen, Artefakte, Maven-Suche, Builds, Eigenschaften, Monitoring, Serverbetrieb, Sicherungen und Speicher bestanden.
- [POM-API](../qa/dependencies.mjs) mit 123 geprüften HTTP-Antworten. [Durchgängiger Bedienweg](../qa/journeys-browser.mjs) auf einem zweiten leeren Datenordner bis zur dritten Modulebene und zurück.
- [UX-Prüfung](../qa/experience-browser.mjs) im Paket bei 1.366 und 320 Pixeln mit Administrations- und Lesekonto. 44 Seitenaufrufe und 74 Dialoge. In 156 axe-Läufen keine erkannten Verstöße. 73 Einzelbewertungen zum Farbkontrast blieben maschinell unentschieden. Designstichproben zu Filter, Exporthinweis und Aktionen ergaben 7,20 zu 1, 6,59 zu 1 und 11,03 zu 1. Eine vollständige manuelle Prüfung der Barrierefreiheit steht aus.
- [Maven und Gradle](../qa/maven/pilot.mjs) mit zwölf erfolgreichen Tests einschließlich Sammeltests. Release und Snapshot, Parent, BOM, Plugin, Build-Info, erneuter Maven-Build bei ausgeschalteter Quelle und leerem Client-Cache sowie drei Gradle-Läufe mit jeweils leerem Client-Cache. Der dafür erzeugte technische Testzugang wurde widerrufen.

### Lokale Suchmessung

Der [Katalogtest](../qa/maven-catalog.mjs) schrieb in 3,96 Sekunden 2.500 kleine synthetische Dateien über fünf parallele Clients in ein eigenes Repository. Die Tabelle zeigt für jede Abfrage den ersten Aufruf und danach 30 Messungen mit Ergebnisprüfung über lokales HTTP mit Administrationssitzung.

| Suchfall | Erster Aufruf | Median | 95. Perzentil |
| --- | ---: | ---: | ---: |
| Exakte Artifact-ID | 5,45 ms | 3,52 ms | 4,24 ms |
| Teil der Artifact-ID | 3,26 ms | 2,62 ms | 3,25 ms |
| Kein Treffer | 2,39 ms | 2,42 ms | 2,72 ms |
| Kombinierter Filter, letzte Seite | 5,60 ms | 5,23 ms | 6,39 ms |

## Offene Abnahme

Für eine Aussage zur Produktivlast fehlen Messungen mit repräsentativem Katalog im Zielnetz. Windows wurde mit dem Diensthost im Testmodus geprüft. Eine Installation als LocalService mit Rechnerneustart wurde nicht durchgeführt. Für Linux stand hier keine Laufzeit zur Verfügung. Start und Betrieb unter systemd bleiben offen. Die Prüfungen verwendeten ausschließlich getrennte Testdaten. Es wurden keine vorhandenen Installationen oder Produktivdaten aktualisiert.
