# Depot 1.8.0 · Abnahme

[Bedienung](../README.md) · [Reparatur-API](Reparatur-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.8.json) · [Prüfsummen](../release/SHA256SUMS-1.8.0.txt)

## Ziel und Abnahmekriterien

Aus den Abschnitten 10 und 11 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) wurde die gezielte Wiederherstellung einzelner Inhalte als Ergänzung zur [Integritätsprüfung](Integritaet-API.md) gewählt. Ein Administrator muss den Befund, die Sicherung und die Auswirkungen der Reparatur vorab prüfen können. Die Reparatur darf erst nach ausdrücklicher Bestätigung erfolgen und nur Bytes mit der vom Katalog erwarteten Größe und SHA-256 veröffentlichen. Bei geänderten Voraussetzungen muss Depot den Austausch ablehnen.

## Ergebnis am laufenden Windows-Paket

Ein 3 MiB großes Testobjekt lag unter zwei Maven-Snapshot-Pfaden. Nach der Sicherung und Archivprüfung wurde ein Byte unter Beibehaltung der Dateigröße geändert. Die Integritätsprüfung erkannte den Prüfsummenfehler. In Chrome wurde die Reparatur auf dem Mobilbildschirm bestätigt. Beide Maven-Downloads und die Datei auf dem Datenträger entsprachen danach bytegenau dem Original. Der ursprüngliche Prüfbericht blieb bis zur neuen Prüfung unverändert. Der Kontrolllauf fand keinen Fehler. Die realen Anfragen und Antworten für Vorschau und Ausführung entsprachen den OpenAPI-Schemas.

| Schritt | Bildschirmaufnahmen |
| --- | --- |
| Befund prüfen und Archiv wählen | [Befund](1.8/befund.png) · [Sicherung](1.8/sicherung.png) |
| Auswirkungen prüfen | [Desktop](1.8/vorschau.png) · [Mobil](1.8/mobil-vorschau.png) |
| Bestätigen und erneut prüfen | [Bestätigung](1.8/mobil-bestaetigen.png) · [Ergebnis](1.8/mobil-erfolg.png) |

## Entwicklung und unabhängige Prüfung

- TypeScript, Vite und Maven mit JDK 21 erfolgreich. Die Testberichte weisen 95 Java-Tests ohne Fehler oder ausgelassene Tests aus. Die [fünf neuen Tests](../jarbor-server/src/test/java/dev/jarbor/operations/RepairTest.java) behandeln Größe und Prüfsumme, Pfadschutz, fehlende und beschädigte Inhalte, nachträglich veränderte temporäre Dateien und konkurrierende Speicherzugriffe.
- Die QS prüfte den [Auftragsablauf](../jarbor-server/src/main/java/dev/jarbor/operations/Repair.java) und den [Dateiaustausch](../jarbor-server/src/main/java/dev/jarbor/operations/RepairFiles.java). Ein ungültiger Archivzeitpunkt führt zu HTTP 409. Bei einem bereits erfolgten Austausch mit unbestätigtem Datenbankabschluss meldet Depot HTTP 503 und fordert zur erneuten Prüfung auf.
- Der [HTTP-Test der Reparatur](../qa/repair.mjs) bestand im Vorabpaket 122 Prüfungen. Dazu gehörten fehlende Dateien, falsche Größen, Prüfsummenabweichungen, elf aktive Verweise und ein Verweis im Papierkorb, Download und Eigenschaften. Der Test prüfte auch laufende Übertragungen, Kontobindung, fehlende Adminrechte, ungültige oder verbrauchte Vorschauen, neue Prüfberichte, veränderte Archive und fehlende Archiveinträge.
- Design und UI/UX prüften die Dialoge und die endgültigen Paketbilder. Der Hinweis nennt die Gesamtzahl der Verweise. Bei zwei Pfaden ist die Liste vollständig. Bei zwölf Verweisen werden die ersten zehn gezeigt und die Kürzung erklärt. Der [Browser-Test](../qa/repair-browser.mjs) nutzte für die Dialogzustände simulierte Antworten und prüfte bei 1.440 × 900, 390 × 844 und 320 × 700 Pixeln unter anderem Tastaturbedienung, Konfliktanzeige, erneute Freigabe und Kontrolllauf. Die Eingabetaste im Bestätigungsfeld löste keine Reparatur aus.

## Regressionen

- Die [Speicherverwaltung](../qa/storage.mjs) bestand 234 HTTP-Prüfungen. Die [Integritätsprüfung](../qa/integrity.mjs) bestand 221. Bei 101 Fehlern blieben die Details in Status und Export auf jeweils 100 begrenzt. Nach Wiederherstellung der Testdateien verlief die Abschlussprüfung fehlerfrei. Der [Browser-Test](../qa/integrity-browser.mjs) bestätigte den Start der Prüfung, den JSON-Bericht und die Benutzerführung bei allen drei Fenstergrößen.
- Die [Aktivitäten](../qa/activities.mjs) bestanden 203 HTTP-Prüfungen, die [Quellenvorschau](../qa/preview.mjs) 172 und die [POM-Abhängigkeiten](../qa/dependencies.mjs) 123. Abrufdiagnose und Quellenvorschau liefen gegen lokale Bestände.
- Der [Sicherungstest](../qa/backups.mjs) bestätigte 120 HTTP-Antworten und verglich die Prüfsummen von 155 Objekten in einem unabhängigen Ziel. Die beiden Sicherungen verwendeten Format 4 mit 7 und 14 Tagen Haltefrist für verwaiste Objekte. Die Gesamtprüfsummen und je 19 im Manifest hinterlegte Prüfsummen stimmten überein.
- Der [Oberflächentest](../qa/experience-browser.mjs) mit Admin- und Lesekonto umfasste 46 Seitenaufrufe und 76 Dialoge. In 160 Läufen von axe-core 4.14.1 wurden keine automatischen Verstöße gefunden. 76 Regelprüfungen zum Farbkontrast blieben maschinell unentschieden. Beim Aufräumen nach dem Lesekontotest wurde die Verbindung zurückgesetzt. Das temporäre Konto wurde über eine neue Verbindung entfernt und die Löschung über die Benutzerliste kontrolliert.
- Alle zwölf [Maven- und Gradle-Tests](../qa/maven/pilot.mjs) bestanden. Dazu gehörten Releases, Snapshots, Metadaten, CI-Meldung, Parent-POM, BOM, Plugin und der erneute Build mit abgeschalteter Quelle und leerem Maven-Cache. Der temporäre Testzugang wurde widerrufen.
- Der Start des wiederhergestellten Ziels bestätigte die Haltefrist von 14 Tagen, abgeschaltete Automatik, einen leeren Prüfstatus, Eigenschaften, Papierkorb, zwei Releases und den Snapshot zum Sicherungszeitpunkt. Die erneute Integritätsprüfung erfasste 155 von 155 Objekten und 67.227.381 Bytes ohne Fehler. Der JSON-Export entsprach dem Status.

## Auslieferung

Die QS verglich die Archive mit den [SHA-256-Prüfsummen](../release/SHA256SUMS-1.8.0.txt) und den Inventaren. Die 1.815 Dateien des entpackten Windows-Pakets stimmen mit dem ZIP überein. Das Linux-Paket enthält 1.130 reguläre Dateien und 159 interne Verknüpfungen. Die Prüfung umfasste Ausführungsrechte, Starter, Version, Laufzeit, JAR und 17 Webdateien. Nach der letzten sprachlichen Präzisierung in der README blieben JAR und Webdateien unverändert.

Der [Installationstest](../qa/package.mjs) mit dem endgültigen Windows-Paket bestand sowohl die Neuinstallation als auch das Update von 1.7.0 mit integriertem PostgreSQL 17. Der Windows-Diensthost lief dafür im Konsolenmodus. Die Prüfung umfasste Ersteinrichtung, Anmeldung, Stopp, Neustart und Programmdateien. Beim Update blieben POM, Eigenschaften, Build, Pfadberechtigungen, Sicherung und Haltefrist erhalten. Integritätsbericht und historische Abrufdiagnose waren auch nach dem Neustart unverändert abrufbar.

## Grenzen

Die Laufzeitprüfungen erfolgten unter Windows x64 mit isolierten Testdaten und integriertem PostgreSQL 17. Linux wurde statisch geprüft. Der Betrieb mit systemd und ein Rechnerneustart mit installiertem Windows-Dienst wurden nicht getestet. Eine vollständige manuelle Prüfung der Barrierefreiheit und ein Lasttest mit einem großen Produktionsarchiv stehen aus.

Depot liest das vollständige Archiv bei Vorschau und Ausführung. Das Zielvolume benötigt Platz für das einzelne Objekt und muss atomaren Dateiaustausch unterstützen. Externe Schreibzugriffe auf den Objektspeicher während der Reparatur werden nicht unterstützt. Der beschädigte Inhalt wird ohne separate Kopie ersetzt. Dateiaustausch und Datenbankabschluss bilden keine gemeinsame Transaktion. Bei unklarem Ausgang nach einem Abbruch den Bestand erneut prüfen.

