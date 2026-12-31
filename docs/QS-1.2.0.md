# Depot 1.2.0 · Abnahme von Maven-Suche und Fundorten

[Funktionsabgleich](Funktionsabgleich-1.2.md) · [Bedienung und API](Maven-Suche-API.md) · [Prüfsummen](../release/SHA256SUMS-1.2.0.txt)

Geprüft am 26. Dezember 2026 unter Windows x64 auf getrennten Depot-Testinstanzen mit eingebettetem PostgreSQL. Die QS hat die fachlichen Kriterien, die Rechteprüfung, die Datenhaltung und die Paketstruktur gegengeprüft. Design und UI/UX haben die Darstellungen und die Navigation im Browser abgenommen. Es wurden keine vorhandenen Kundeninstallationen bearbeitet.

## Funktionsprüfung

| Bereich | Ergebnis |
| --- | --- |
| [Maven-Suche](../qa/maven-search.mjs) | 167 geprüfte HTTP-Antworten im Paketlauf. Feldfragmente und exakte Vergleiche, Leerstellen in der Kurzform, Properties, Paginierung, Fehlerfälle, Umbenennen, Rückholung und Snapshot-POM geprüft. Eine Suche im leeren Cache verursachte keinen externen Abruf. |
| [Fundorte](Fundorte.png) | Die Reihenfolge virtueller Quellen, identische und abweichende Dateien, fehlende Snapshot-Varianten und geänderte Rechte stimmten mit den geprüften Downloads überein. Die Anzeige beschreibt nur den lesbaren Katalogstand am selben Pfad. |
| [Builds](../qa/builds.mjs) und [Zwei-Modul-Test](../qa/build-links.mjs) | 183 und 83 geprüfte HTTP-Antworten. Die Links berücksichtigen Dateiinhalt und Repository-Identität. Teilzugriff auf eine Freigabe und Widerruf von Rechten an Abhängigkeiten geprüft, auch mit bereits ausgegebenem gebundenem Token. |
| [Browser](../qa/maven-search-browser.mjs) | 1440, 390 und 320 px mit einfachen und kombinierten Filtern, Classifier, zusammengesetzter Endung, Seitenwechsel, Versionslinks, POM und Build-Navigation. Ein zwischenzeitlich geänderter SHA-256-Wert wurde im Browser simuliert. |
| [Gestaltung](design.md) | Bei 1190 px abgeschnittener Platzhalter korrigiert und um die Umbruchgrenze 1220 px erneut geprüft. Im endgültigen Paket bei 320, 390, 768, 1190 und 1440 px ohne horizontalen Seitenüberlauf. [Suche](Maven-Suche.png) und [Dateidetails](Maven-Details.png) zeigen fiktive Testdaten. |

## Update und Rücksicherung

- Der [Assistent](../jarbor-installer/src/main/java/dev/jarbor/setup/Setup.java) aktualisierte eine gestoppte Kopie von Depot 1.1.0. Alle 1.815 Dateien der aufbewahrten Programmversion stimmten mit dem 1.1-ZIP überein. Über den Windows-Diensthost im Testmodus wurden 397 aktive Pfade indiziert.
- Eine Sicherung aus 1.1 im Format 3 wurde geprüft, separat wiederhergestellt und gestartet. In beiden Beständen lieferte die Suche mit `artifactId=cor&groupId=firma&property=stage&value=approved` das frühere JAR. Seine Prüfsumme, Eigenschaften und Koordinaten stimmten. Ein freigegebener Build war über beide APIs lesbar. Auch virtuelle Downloads und die Zuordnung zu Quelle und Freigabeziel wurden geprüft.
- Eine weitere Sicherung nach 2.500 zusätzlichen Test-Deployments enthielt 2.589 Dateien einschließlich Papierkorb und 2.570 Objekte. Nach Prüfung und Rücksicherung meldete der Diensthost den ersten Stapel mit 500 und zum Abschluss 2.588 aktive Pfade. Vor dem Bereitschaftssignal war der Index vollständig. Die letzte Seite mit zehn von 2.500 Treffern und der exakte Treffer `mod-1234` einschließlich Download und SHA-256 wurden geprüft.
- Bei einer zusätzlichen Sicherung nach dem [Remote-Test](../qa/remote.mjs) erkannte Depot korrekt das fehlende temporäre Zertifikat. Die Testbereinigung entfernt jetzt zunächst die Referenzen der Offline-Testquellen unter Wahrung ihrer Cache-Identität und löscht anschließend das Testzertifikat. Der Nachtest mit 34 HTTP-Prüfungen sowie anschließender Sicherung und Archivprüfung bestand.

## Regression und Pakete

- TypeScript, Vite und Maven `clean verify` erfolgreich. 62 Java-Tests ohne Fehler oder Auslassungen, darunter sechs [neue Tests](../jarbor-server/src/test/java/dev/jarbor/artifacts/MavenCoordinatesTest.java).
- Elf Chrome-Skripte und 2.637 gezählte HTTP-Antworten in 16 Skripten im vollständigen Windows-Paketlauf. Davon 1.767 im bisherigen Grundumfang, 126 im Monitoring, 183 bei Builds, 223 bei Eigenschaften, 88 bei Sicherungen, 167 bei der Maven-Suche und 83 bei Build-Verweisen. Die Abfragen des Sicherungsfortschritts variieren. Die zusätzlichen Nachtests sind separat ausgewiesen.
- Zwei [Pilotläufe](../qa/maven/pilot.mjs) mit Maven 3.9.9 und Gradle 8.14.3 bestanden mit je zwölf Tests einschließlich Sammeltests. Release, Snapshot, Parent, BOM, Plugin, Build-Info, erneuter Build bei abgeschalteter Quelle und eingeschränkte Rechte geprüft. 50 parallele Cache-Anfragen ergaben identische Inhalte.
- Der [Pakettest](../qa/package.mjs) bestand mit Installation in einen neuen Ordner, Ersteinrichtung, Stopp, Neustart und erneuter Anmeldung. Über den Windows-Diensthost im Testmodus bestanden die [HTTPS-Prüfung](../qa/https.mjs) und erneut die 167 HTTP-Prüfungen zur Maven-Suche.
- Beiden Archiven entsprechen die veröffentlichten SHA-256-Werte und internen Dateilisten. Alle 1.815 Dateien des Windows-Ordners stimmen mit dem ZIP überein. Im Linux-Paket liegen 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Beide Pakete enthalten 113 Anwendungsklassen, 38 Bibliotheken und elf Webdateien. Laufzeiten sind Temurin 21.0.13.1 und PostgreSQL 17.12.

## Lokale Messungen und Grenzen

Der [Katalogtest](../qa/maven-catalog.mjs) veröffentlichte 2.500 synthetische Dateien über fünf parallele Clients in einem eigenen Repository. Die Tabelle zeigt den lokalen HTTPS-Lauf mit einer Administratorsitzung. Pro Suchfall gab es eine erste Anfrage und 30 weitere Messungen mit Prüfung der Ergebnisse.

| Suche | Erste Anfrage | Median danach | 95. Perzentil danach |
| --- | ---: | ---: | ---: |
| Exakte artifactId | 9,30 ms | 5,10 ms | 7,43 ms |
| Fragment mit einem Treffer | 4,77 ms | 4,01 ms | 5,52 ms |
| Fragment ohne Treffer | 3,81 ms | 2,94 ms | 4,12 ms |
| Drei Felder, letzte Seite | 5,71 ms | 5,12 ms | 5,81 ms |

Der gesonderte [Lasttest](../qa/load.mjs) mit gemischten lokalen und virtuellen HTTPS-Zugriffen erreichte 19.910 Anfragen in 20,01 Sekunden mit 16 Clients und ohne Fehler. 95 Prozent lagen bei höchstens 18,63 ms und 99 Prozent bei höchstens 27,40 ms. Der Treiber begrenzte den Lauf auf 1.000 Starts pro Sekunde.

Die Kurzläufe belegen keine Kapazität für große oder dauerhaft belastete Installationen. Eine Messung mit 100.000 Pfaden steht aus. Die Pakete sind unsigniert. Das Linux-Paket wurde statisch geprüft. Windows unter LocalService, Linux unter systemd, ein Rechnerneustart und ein langer Lasttest auf dem Zielserver bleiben offen. Bei großen Katalogen muss der Windows-Dienst den ersten Fortschritt einschließlich Schema- und Indexanlage innerhalb von 90 Sekunden melden. Danach verlängert gemeldeter Fortschritt die Frist.
