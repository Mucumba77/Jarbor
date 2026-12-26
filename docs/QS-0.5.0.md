# Depot 0.5.0 · Abnahme des lokalen Piloten

Geprüft am 26. Dezember 2026 unter Windows x64. Der Pakettest startete über `Depot.cmd` mit den mitgelieferten Laufzeiten und einem eigenen leeren Datenverzeichnis. Die Ersteinrichtung erfolgte im Browser. Für das Update diente eine separate Kopie einer zuvor gestoppten Depot-0.4-Testinstanz.

## Ergebnisse der Artefaktverwaltung

| Prüfung | Beobachtung |
| --- | --- |
| Navigation | Der Baum berücksichtigt Pfadfreigaben, Seitenwechsel und die tatsächliche Quelle im virtuellen Repository. Die Dateidetails zeigen Herkunft und Prüfsummen. |
| Vorschau | Wurde zwischen Vorschau und Bestätigung eine Datei ergänzt oder die Versionsliste verändert, blieb die Aktion mit HTTP 409 ohne Wirkung. Ein Entzug der nötigen Freigabe wurde ebenfalls berücksichtigt. |
| Übertragung | Release 1.10 und Snapshot 2.10-SNAPSHOT ließen sich als ganze Version kopieren, verschieben, löschen und wiederherstellen. Der virtuelle Abruf folgte der neuen Quelle. Bei einer Wiederherstellung nach dem Verschieben blieb das Ziel bestehen. |
| Metadaten | Der Test reproduzierte zunächst eine veraltete Versionsliste nach einer Verschiebung. Nach der Korrektur lehnte Depot diese XML mit 409 ab. Die gültige Liste blieb unverändert. Auch die Entfernung der letzten Version und der zugehörigen Prüfsummen wurde geprüft. |
| Rechte | Lesen oder Schreiben alleine genügt nicht zum Löschen. Individuelle Konten benötigen dafür eine eigene oder gruppenbezogene Freigabe. Technische Tokens dürfen dieses Recht nicht ausüben. Der Entzug der Löschfreigabe blendete auch den entsprechenden Papierkorbeintrag aus. |
| Konflikte | Ein Release-Pfad im Papierkorb blieb gegen neue Veröffentlichungen geschützt. Eine neu belegte Snapshot-POM verhinderte die Wiederherstellung des gesamten Vorgangs. Die neue POM und der Papierkorbeintrag blieben erhalten. Ein Repository mit aktiver Papierkorbreferenz ließ sich nicht löschen. |
| Update und Neustart | Das Administratorkonto aus Depot 0.4 blieb nutzbar. Eine vorhandene Version mit zwei Dateien wurde entfernt und war anschließend nicht mehr abrufbar. Nach dem Neustart war derselbe Papierkorbeintrag vorhanden. Nach der Wiederherstellung stimmte der SHA-256-Wert der JAR beim Abruf über maven-public mit dem Ausgangswert überein. Eine aus dem Central-Cache lokal übernommene JAR war ebenfalls bytegleich. |

## Prüfumfang

- TypeScript, Vite, Maven clean verify und 18 Java-Tests erfolgreich.
- 1.570 HTTP-Prüfungen in neun Skripten. Davon 180 zur [Artefaktverwaltung](../qa/artifacts.mjs), 762 zum [Maven-Versionsablauf](../qa/maven/lifecycle.mjs), 57 zu Konten, 42 zu Zugriffen, 154 zu Rechten, 115 zu eingeschränkten Build-Zugängen, 141 zu Repositories, 87 zu Snapshots und 32 zu externen HTTPS-Quellen.
- 50 parallele Downloads aus einem anfangs leeren Cache lieferten dieselben Bytes. Die HTTPS-Testquelle prüfte auch die Zugangsdaten, das Zertifikatsprofil und den Proxy mit zwei CONNECT-Verbindungen.
- Zwei Maven- und Gradle-Durchläufe mit je 11 bestandenen Tests einschließlich Sammeltests. Maven 3.9.9 veröffentlichte Release und Snapshot. Gradle 8.14.3 nutzte pro Durchlauf drei frische Client-Caches. Der erste Lauf wiederholte den Maven-Build mit Parent-POM, BOM, Plugin und Snapshot ohne externen Abruf über central-proxy und mit erneut leerem Client-Cache. Der zweite Lauf verwendete ein gebundenes Token mit vier individuellen Freigaben.
- Chrome bei 1440 × 900 und emulierten 390 × 844 für Anmeldung, Konten, Upload, Suche, Download, Repository-Verwaltung, Rechte und Artefaktverwaltung. Für die [Artefaktverwaltung](../qa/artifacts-browser.mjs) zusätzlich 320 × 700 einschließlich Wiederherstellung und Download mit Bytevergleich. Designprüfung auch bei 320, 390 und 768 Pixeln Breite.
- Nach dem vollständigen Durchlauf wurden die Darstellung bis 380 Pixel Breite und die Anleitung präzisiert. Der Vergleich der beiden JARs bestätigte unveränderte Serverdateien und identischen JavaScript-Inhalt. Die vier Browserprüfungen und die 942 neuen HTTP-Prüfungen wurden am letzten Paket wiederholt. Wiederholungen sind in den Zahlen nur einmal enthalten.
- Beide [SHA-256-Werte](../release/SHA256SUMS-0.5.0.txt) und die Paketstruktur wurden geprüft. 1.811 entpackte Windows-Dateien stimmen mit dem ZIP überein. Das Linux-Archiv enthält 1.127 reguläre Dateien und 159 auflösbare interne symbolische Links. Ausführungsrechte, Java- und PostgreSQL-Laufzeiten sowie die Anwendung wurden kontrolliert.

## Grenzen

Linux wurde am Archiv geprüft. Eine Linux-Laufzeit stand nicht zur Verfügung. Die Tests sind keine Lastprüfung großer Bestände und keine Freigabe für öffentlichen Betrieb. Der Papierkorb gibt keinen Speicher frei. Die Wiederherstellung ersetzt keine Datensicherung. Bei Remote-Quellen umfasst eine Version nur den bereits vorhandenen Cache-Inhalt.

[Start und Betrieb](../README.md) · [Artefakt-API](Artefakt-API.md) · [Rechte-API](Rechte-API.md) · [Maven-Prüfungen](../qa/maven/README.md)

[Ordneransicht](Artefakte.png) · [Dateidetails](Datei.png) · [Vorschau](Vorschau.png)
