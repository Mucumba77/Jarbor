# Depot 1.6.0 · Abnahme

[Bedienung](../README.md) · [Speicher-API](Speicher-API.md) · [Sicherungs-API](Sicherungs-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.6.json) · [Prüfsummen](../release/SHA256SUMS-1.6.0.txt)

## Ziel und Abgrenzung

Abschnitt 8 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) und der [Funktionsabgleich](Funktionsabgleich-1.2.md) nennen eine Haltefrist für verwaiste Binärobjekte. Depot 1.6 schützt diese Inhalte standardmäßig sieben volle Tage ab dem Wegfall des letzten Verweises in aktiven Dateien und Papierkorb. Für bereits vorhandene Objekte ohne verlässlich bekannten Zeitpunkt beginnt die Frist bei der ersten Erfassung. Ein wiederverwendeter Inhalt verliert seine Vormerkung. Beim nächsten Wegfall aller Verweise beginnt die Frist erneut.

Ein endgültig geleerter Papierkorb lässt sich während dieser Frist nicht mehr wiederherstellen. Der Speicherplatz bleibt bis zu einer anschließenden Bereinigung belegt. Der angezeigte Fristablauf ist der frühestmögliche Löschzeitpunkt. Für die tatsächliche Löschung ist ein bestätigter oder automatischer Lauf erforderlich. Die Automatik ist bei Neuinstallation und nach einer Wiederherstellung ausgeschaltet.

## Prüfergebnisse der Speicherverwaltung

- Der TypeScript- und Vite-Build sowie Maven mit JDK 21 waren erfolgreich. 85 Java-Tests liefen ohne Fehler oder ausgelassene Tests. [Fristberechnung](../jarbor-server/src/test/java/dev/jarbor/artifacts/StoragePolicyTest.java) und [Archivversion](../jarbor-server/src/test/java/dev/jarbor/operations/BackupTest.java) gehören zur Testsuite.
- Die [Datenbank- und Dateisystemprüfung](../qa/OrphanRetention.java) bestand 85 zusätzliche Prüfungen mit isoliertem PostgreSQL 17 und echten Dateien. Geprüft wurden Fristgrenzen, Deduplizierung, Snapshot-Ersatz, erneuter Verweis, Rollback, kaskadierendes Löschen, Automatik und konkurrierender Zugriff. Bei fehlender oder falscher Speicherkennung blieb die Bereinigung gesperrt. Nach einem gezielt ausgelösten Dateisystemfehler meldete Depot keinen freigegebenen Platz. Für einen neuen Versuch war eine neue Erfassung mit voller Frist erforderlich.
- Die [HTTP-Prüfung](../qa/storage.mjs) bestand im Windows-Paket mit 234 Antworten. Sie umfasst Administrationsrechte, Fristen von 1 bis 3.650 Tagen, ungültige Werte, Bestätigung, veraltete Vorschauen, Kompatibilität älterer Clients, Quoten mit parallelen Uploads und das Zusammenspiel von Papierkorb und Dateiverweisen.
- Die API-Teilbeschreibung umfasst zwölf Operationen, davon sechs zur Speicherverwaltung. Die Schema-Stichprobe mit echten Antworten umfasste Speicherübersicht, beide Vorschauen, eine leere Papierkorbbereinigung sowie Repository-Vorschau, Aktivitäten, Abhängigkeiten und Abrufdiagnose.

## Bedienung

[Speicherübersicht](1.6/speicher.png) · [Fristen und Automatik](1.6/haltefrist.png) · [Vorschau](1.6/vorschau.png) · [Mobilansicht](1.6/mobil-vorschau.png)

Design und UI/UX prüften die [Bedienführung](design.md) mit der QS. Die Sichtprüfung in Chrome umfasste zehn Fenstergrößen zwischen 320 und 1.440 Pixeln Breite einschließlich Querformat 568 × 320. In der Entwicklung ergänzten simulierte Antworten für verschiedene Fristzustände die leeren und geschützten Testbestände. Die [Browserprüfung](../qa/storage-browser.mjs) lief im Paket bei 1.440, 390 und 320 Pixeln. Sie prüfte auch Friständerung mit Rücksetzung, den Konflikt HTTP 409 und die Tastaturbedienung.

Die Bilder stammen aus einer isolierten Installation des Windows-Pakets. Vier aufeinanderfolgende Veröffentlichungen eines Snapshots hinterließen drei verwaiste Objekte. Für den Test wurde der Erfassungszeitpunkt genau eines dieser Objekte im Testbestand um acht Tage zurückgesetzt. Übersicht und Vorschau wiesen 4,5 MiB für zwei geschützte Objekte und 1 MiB für ein löschbares Objekt aus. Auf dem Mobilgerät lag der Fokus auf **Abbrechen**. Ohne Bestätigung war **Endgültig löschen** gesperrt. Die Vorschau wurde abgebrochen.

## Update und Wiederherstellung

Der [Pakettest](../qa/package.mjs) umfasste Ersteinrichtung, Neustart und Update aus 1.5.0. POM, Eigenschaften, Build-Verweise, Pfadberechtigung und historische Abrufe blieben erhalten. Ein bereits verwaistes Objekt erhielt beim Update volle sieben Tage. Die Verlängerung auf 14 Tage blieb samt Ablaufzeitpunkt über einen weiteren Neustart erhalten. Eine Sicherung aus 1.5 ließ sich mit 1.6 in ein separates Ziel wiederherstellen.

Die [Sicherungsprüfung](../qa/backups.mjs) bestand mit 101 HTTP-Antworten. Die QS prüfte drei Archive des Formats 4 mit jeweils 18 Binärobjekten, die zugehörigen Prüfsummen und die gespeicherte Frist von 14 Tagen. Die Archive enthielten keine Erfassungszeitpunkte verwaister Objekte. Der Test verglich auch die Dateien der Wiederherstellung mit dem Sicherungsstand und schloss erst später veröffentlichte und bereits verwaiste Inhalte aus.

Die QS startete anschließend das erste wiederhergestellte Ziel separat. Über HTTP bestätigte sie die Haltefrist von 14 Tagen, die ausgeschaltete Automatik, null verwaiste Objekte, den Papierkorbeintrag und die gespeicherten Eigenschaften. Beide Releases und der zum Sicherungszeitpunkt gültige Snapshot wurden bytegenau verglichen. Für die Datei im Papierkorb lieferte der Maven-Endpunkt HTTP 404.

## Regression und Bedienbarkeit

- Die [Aktivitäten](../qa/activities.mjs) bestanden 203 HTTP-Prüfungen, die [Repository-Verwaltung](../qa/repositories.mjs) 141 und die [POM-Abhängigkeiten](../qa/dependencies.mjs) 123. Die [Abrufdiagnose](../qa/retrievals.mjs) umfasste 211 Antworten und die [Quellenvorschau](../qa/preview.mjs) 192, jeweils ergänzt um 34 Antworten mit lokaler HTTPS-Testquelle.
- Die Browserprüfungen deckten Anmeldung, Upload, Suche, Download, Benutzerverwaltung, Rollen, Sicherungen, Serverbetrieb, Repositories, Abrufdiagnose und Vorschau ab. Der [Rundgang](../qa/journeys-browser.mjs) umfasste zusätzlich die [Übersicht](1.6/uebersicht.png), den Sicherungszeitplan, die [Repository-Karte](1.6/verbindungen.png) und die [Modulansicht](1.6/mobil-module.png).
- Bei der [Bedienprüfung](../qa/experience-browser.mjs) mit Admin- und Lesekonto auf 1.366 und 320 Pixeln ergaben 46 Seitenaufrufe und 76 Dialoge in 160 Läufen von axe-core 4.14.1 keine automatischen Befunde. 77 Prüfungen zum Farbkontrast blieben maschinell unentschieden. Die vier zusätzlichen Prüfungen am Fristdialog und an der Vorschau für geschützte Objekte bei 1.440 und 320 Pixeln ergaben weder Verstöße noch unentschiedene Prüfungen. Die Stichproben ersetzen keine vollständige Prüfung der Barrierefreiheit.
- Die zwölf [Maven- und Gradle-Tests](../qa/maven/pilot.mjs) einschließlich Release, Snapshot, Parent-POM, BOM, Plugin und Wiederholung mit abgeschalteter Quelle und leerem Maven-Cache bestanden. Beim anschließenden Aufräumen brach die HTTP-Verbindung des Testskripts ab. Die QS hat den temporären Build-Zugang über eine neue Sitzung widerrufen und seine Entfernung bestätigt.

## Katalogprobe

Der [Katalogtest](../qa/maven-catalog.mjs) legte 2.500 kleine Testdateien mit fünf parallelen Clients in 8,391 Sekunden an. Die exakte und teilweise Suche nach einer Artifact-ID, der Fall ohne Treffer und die letzte Seite mit kombinierten Filtern lieferten die erwarteten Ergebnisse. Die Vorschau simulierte den Trefferverlust in zwölf virtuellen Gruppen und erhielt die Konfiguration unverändert.

In diesem Bestand waren 16 Objekte geschützt und keine löschbar. Bei elf Abrufen je Funktion über lokales HTTP betrug der Median für die Speicherübersicht 218,67 ms und für die Vorschau verwaister Objekte 222,30 ms. Mengen, Größen und Fristablauf blieben gleich. Die [Bestandsprüfung](../jarbor-server/src/main/java/dev/jarbor/operations/Cleanup.java) liest Verweise und durchsucht das Objektverzeichnis. Auch beim Start fällt ein Durchlauf an. Zeit und Speicherbedarf wachsen mit dem Bestand. Diese Stichprobe erlaubt keine Hochrechnung auf einen großen Produktionsbestand.

## Auslieferung und Grenzen

Die QS hat die SHA-256-Prüfsummen, beide Paketmanifeste und die installierbaren Dateien geprüft. Alle 1.815 Dateien in release/Depot (damals `release/Depot`) stimmen mit dem Windows-ZIP überein. Das Linux-Archiv enthält 1.130 reguläre Dateien und 159 interne Verknüpfungen. Dateimodi und Linkziele wurden geprüft. Beide Pakete enthalten dasselbe Server-JAR und alle 17 Dateien des Web-Builds.

Die Laufzeittests verwendeten temporäre Datenverzeichnisse unter Windows x64, das eingebettete PostgreSQL und den Windows-Diensthost im Konsolenmodus. Die Installation als Systemdienst mit Rechnerneustart und der Start unter Linux mit systemd wurden nicht geprüft. Vorhandene Installationen und Produktivdaten blieben unverändert.
