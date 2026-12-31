# Depot 0.9.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Der Paketlauf erfolgte mit Depot.cmd (damals `release/Depot/Depot.cmd`), den mitgelieferten Laufzeiten und einem eigenen leeren Datenverzeichnis. Update, Dateiaustausch, Löschtests und Wiederherstellungen erfolgten ausschließlich in isolierten Testbeständen.

## Build-Informationen und Freigabe

| Prüfung | Beobachtung |
| --- | --- |
| Registrierung | Reale Release-Ausgaben, Snapshot-Verweise, Abhängigkeiten, serverseitiger Akteur und Zeitpunkt geprüft. Ein abweichender Hash, doppelte Pfade und ungültige Kennungen wurden abgewiesen. Bei konkurrierenden Meldungen mit derselben Kombination von Name und Nummer gelang genau eine Registrierung. |
| Zugriffe | Ein eingeschränktes Konto und daran gebundene technische Zugänge verloren nach Rechteentzug die Sichtbarkeit einschließlich Zählern und Suchtreffern. Ein nicht mehr lesbares Freigabeziel verschwand aus dem Verlauf. Die serverseitige Prüfung erfasst auch abgeleitete Versionslisten außerhalb eines engen Schreibpräfixes. |
| Integrität | Nach Austausch einer Testdatei gegen gleich viele Bytes anderen Inhalts verweigerten Vorschau und Bestätigung die Freigabe. Nach endgültiger Löschung und Neuanlage des Repositorys mit gleichem Schlüssel, Pfad und Inhalt blieb die alte Referenz als fehlend markiert. |
| Historie | Entfernte Dateien, Wiederherstellung und ersetzte Snapshots wurden abgebildet. Die ursprüngliche Größe und Prüfsumme blieben erhalten. Ein Build mit Snapshot-Ausgaben ließ sich nicht als Release freigeben. |
| Vorschau | Belegte Zielversionen und veränderte Ziel- oder Quotenrevisionen führten zum Konflikt. Nach Rechteentzug zwischen Vorschau und Bestätigung fand keine Freigabe statt. Zwei gleichzeitige Bestätigungen derselben Vorschau ergaben einmal 200 und einmal 409 sowie einen einzelnen Freigabeeintrag. |
| Transaktion | Bei einer Quote, die nur für die Nutzdaten reichte, führte die zusätzliche Maven-Versionsliste zu HTTP 507. Dateien, Metadaten und Freigabe blieben im Ziel aus. Bei Erfolg entsprachen JAR und POM den ursprünglichen Bytes. Abhängigkeiten und nicht gemeldete Dateien wurden ausgelassen. |
| Oberfläche | Die [Browser-QS](../qa/builds-browser.mjs) bei 1440 × 900, 390 × 844 und 320 × 680 prüfte Suche, lange Namen, Module, Detail, Vorschau, Zielwechsel, Bestätigung und belegte Ziele. Die visuelle Prüfung umfasste auch 768 px. Nach Korrektur kleiner Bildschirmgrößen und der Tastaturbedienung kehrte der Fokus bei Zurück zur Zielauswahl und bei Escape zum auslösenden Element zurück. |

## Sicherungen und Update

- Eine Kopie des gestoppten Depot-0.8-Testbestands startete unter 0.9 mit zunächst leerer Build-Historie. Ein vorhandenes Release-JAR ließ sich über maven-public mit passender SHA-256 abrufen. Eine im Format 1 erstellte Sicherung ließ sich prüfen und in ein unabhängiges Ziel wiederherstellen.
- Im neuen Archivformat 2 sind die drei Tabellen für Builds, Dateiverweise und Freigaben enthalten. Der Test verglich 60 wiederhergestellte Binärobjekte einzeln mit ihren SHA-256-Werten. Die Java-Tests prüfen die Zuordnung zwischen Archivversion und erlaubten Tabellen.
- Nach dem Start der wiederhergestellten Instanz über Depot.cmd waren alle sechs vor der Sicherung erfassten Läufe vorhanden. Die vollständige Detailantwort eines freigegebenen Builds entsprach dem gesicherten Stand. Beide Dateien des Freigabeziels wurden erneut heruntergeladen und anhand der gemeldeten SHA-256-Werte geprüft.

## Regression und Pakete

- Web-Build mit TypeScript und Vite sowie Maven clean verify bestanden. Alle 43 Java-Tests liefen erfolgreich, darunter fünf neue [Build-Tests](../jarbor-server/src/test/java/dev/jarbor/builds/BuildReportTest.java) und der zusätzliche Formatvergleich.
- Insgesamt 2.150 gezählte HTTP-Prüfungen im Paketlauf. Die bisherigen zehn Skripte umfassen 1.767 Prüfungen, das Monitoring 124, die [Build-QS](../qa/builds.mjs) 171 und die Sicherungs-QS 88. Die Zahl der Statusabfragen für Sicherungsaufträge ist laufzeitabhängig.
- Acht Chrome-Skripte deckten die Weboberfläche ab. Die kleinen Fenstergrößen waren emuliert. 50 parallele Cache-Abrufe übermittelten identische Daten. Der Quellentest prüfte Basic, Bearer, Zertifikatsprofil und Proxy.
- Zwei [Maven- und Gradle-Läufe](../qa/maven/README.md) mit Maven 3.9.9 und Gradle 8.14.3 bestanden mit je zwölf Tests einschließlich Sammeltests. Beide meldeten das tatsächlich veröffentlichte Release mit JAR, POM und Compiler-Plugin über die Build-Info-Teilmenge. Die Prüfsummen entsprachen den lokal berechneten Werten. Der erste Lauf wiederholte den Maven-Build bei abgeschalteter Quelle und leerem Client-Cache. Der zweite verwendete vier eingeschränkte Freigaben. Das Testkonto wurde entfernt.
- Beide [SHA-256-Werte](../release/SHA256SUMS-0.9.0.txt) bestätigt. Alle 1.811 entpackten Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv umfasst 1.127 reguläre Dateien und 159 auflösbare interne symbolische Links. Ausführungsrechte, Java- und PostgreSQL-Laufzeiten, 99 Anwendungsklassendateien, 38 Bibliotheken und elf UI-Dateien wurden geprüft. Keine Testdaten oder Schlüsseldateien in den Paketen.

## Grenzen

Linux wurde statisch geprüft. Eine Linux-Laufzeit war auf dem Testrechner nicht eingerichtet. Ein mehrtägiger Lasttest, sehr große Build-Historien und eine vollständige JFrog-CLI-Integration sind offen. Die CI meldet die Dateiliste ausdrücklich. Eine Freigabe überträgt ausschließlich die genannten Release-Ausgaben und dient nicht als Nachweis bestandener Tests oder einer vertrauenswürdigen Herkunft.

[Start](../README.md) · [Build-API](Build-API.md) · [Sicherungs-API](Sicherungs-API.md) · [Historie](Builds.png) · [Detail](Build-Detail.png) · [Freigabe](Build-Freigabe.png)
