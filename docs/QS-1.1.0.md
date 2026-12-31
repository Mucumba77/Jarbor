# Depot 1.1.0 · Abnahme von Eigenschaften und Suche

[Bedienung](../README.md#eigenschaften-vergeben-und-suchen) · [API-Beispiele und Grenzen](Eigenschaften-API.md) · [Prüfsummen](../release/SHA256SUMS-1.1.0.txt)

Geprüft am 26. Dezember 2026 unter Windows x64. Die Testinstanzen verwendeten separate Datenordner und eingebettetes PostgreSQL. Die fachliche Abnahme, das Update und die Wiederherstellung erfolgten mit Testdaten. Die QS hat die Berechtigungen, Konkurrenzfälle und Datenhaltung begleitend geprüft. Design und UI/UX haben die Arbeitsabläufe und die Darstellung im Browser geprüft.

## Neue Funktionen

| Prüfung | Beobachtung |
| --- | --- |
| [Eigenschaften](../qa/properties.mjs) | 223 gezählte HTTP-Prüfungen. Zwei gleichzeitige Änderungen derselben Revision ergaben einmal 200 und einmal 409. Ungültige Datentypen, doppelte Schlüssel und Werte, nachgestellte JSON-Objekte und Grenzüberschreitungen wurden abgelehnt. Identische Bytes an einem anderen Pfad behielten unabhängige Werte. |
| Rechte | Lesen, Veröffentlichungsrecht, eingeschränkte Konten, technische Zugänge, Schreibpräfix und Widerruf geprüft. Filter und Gesamtzahl bezogen sich auf sichtbare Pfade. |
| Artifactory-Teilmenge | GET, PUT und DELETE an Storage für Eigenschaften, maskierte Trennzeichen, mehrere Werte und Teiländerungen geprüft. Ergebnis-URIs aus der Eigenschafts- und GAVC-Suche aufgerufen. Unterscheidung zwischen 1.0 und 1.0.1, Sources-JAR und zeitgestempeltem Snapshot bestätigt. |
| Dateilebenszyklus | Veraltete Kopiervorschau abgewiesen. Kopie, Verschieben, Löschen und Rückholung einschließlich neuer Revisionen geprüft. Gleiche Bytes erhielten bestehende Eigenschaften, andere Snapshot-Bytes entfernten sie. |
| [Build-Freigabe](../qa/builds.mjs) | Eine Änderung nach der Vorschau verhinderte die Freigabe. Die neue Vorschau übernahm die Eigenschaften des JARs beim Bestätigen, die POM blieb ohne Eigenschaften. |
| [Browser](../qa/properties-browser.mjs) | Upload, Mehrfachwerte, Umlaute, Pluszeichen, Schlüssel mit JavaScript-Objektnamen, Leserechte, echter Änderungskonflikt, gezieltes Neuladen und Entfernen bei 1440, 390 und 320 px geprüft. Zusätzlich Sichtprüfung bei 768 px. Die Liste mit 16 Werten je Schlüssel ist per Tastatur scrollbar. Mobile Ansichten wurden emuliert. |

[Suche](Eigenschaftensuche.png) · [Detailansicht](Eigenschaften.png) · [Editor](Eigenschaften-Bearbeiten.png)

## Update und Wiederherstellung

- Der Assistent aktualisierte eine gestoppte Kopie von Depot 1.0.0 auf 1.1.0. Die 1.815 Dateien des aufbewahrten Programmordners stimmten mit dem alten ZIP überein. Nach dem Start waren die Repository-Daten und ein früher freigegebener Build über beide APIs lesbar. Ein altes JAR hatte zunächst keine Eigenschaften. Vor und nach dem Kennzeichnen stimmte seine SHA-256-Prüfsumme beim Download über `maven-public`.
- Ein Archiv aus 1.0 im Format 2 ließ sich mit 1.1 prüfen und separat wiederherstellen. Die [Formatprüfungen](../jarbor-server/src/test/java/dev/jarbor/operations/BackupTest.java) berücksichtigen auch Format 1. Ein vollständiger Lauf mit einer Instanz aus 0.7 oder 0.8 fand nicht statt.
- Die [Sicherungsprüfung](../qa/backups.mjs) kontrollierte 70 Objektprüfsummen. Eine aus Format 3 wiederhergestellte Instanz wurde zusätzlich gestartet. Der Mehrfachwert einer aktiven Datei blieb unter einer frischen Revision erhalten. Auch eine Datei aus dem wiederhergestellten Papierkorb erhielt ihre beiden ursprünglichen Werte zurück. Die Eigenschaftssuche unterschied Quelle und Kopie weiterhin korrekt.

## Regression und Auslieferung

- TypeScript, Vite und Maven `clean verify` erfolgreich. 56 Java-Tests ohne Fehler oder ausgelassene Tests. Die [neuen Tests](../jarbor-server/src/test/java/dev/jarbor/artifacts/PropertiesTest.java) decken unter anderem punktierte Classifier und die Trennung von Dateiliste und Eigenschaftsdaten ab.
- Zehn Chrome-Testskripte und 2.375 gezählte HTTP-Prüfungen im Windows-Paketlauf. Davon entfielen 1.767 auf die bisherigen zehn API-Szenarien, 126 auf Monitoring, 176 auf Builds, 223 auf Eigenschaften und 83 auf Sicherungen. Die Zahl der Statusabfragen bei Sicherungen ist laufzeitabhängig.
- Zwei Läufe mit Maven 3.9.9 und Gradle 8.14.3 bestanden mit je zwölf Tests einschließlich Sammeltests. Abgedeckt waren Releases, Snapshots, Build-Info, ein erneuter Build bei abgeschalteter Quelle und individuell eingeschränkte Rechte. 50 parallele Cache-Abrufe lieferten identische Ergebnisse.
- Beide Paketprüfsummen und internen Dateilisten stimmen. Alle 1.815 Windows-Dateien wurden mit dem ZIP verglichen. Das Linux-Paket enthält 1.130 reguläre Dateien, 97 Verzeichnisse und 159 auflösbare interne Verknüpfungen. Beide Pakete enthalten 107 Anwendungsklassen, 38 Bibliotheken und elf Webdateien. Keine Hinweise auf mitgelieferte Testdaten oder Zugangsdaten.
- Der [Pakettest](../qa/package.mjs) mit Installation in einen neuen Ordner, Ersteinrichtung, Stopp, Neustart, erneuter Anmeldung und Dateiprüfung war erfolgreich. Alle Testinstanzen wurden beendet.
- Im Testmodus des Windows-Diensthosts bestanden die [HTTPS-Prüfung](../qa/https.mjs) und ein zusätzlicher Durchlauf aller 223 Eigenschaftsprüfungen. Der [lokale Lasttest](../qa/load.mjs) verzeichnete 19.702 Anfragen in 20,01 Sekunden mit 16 Clients und ohne Fehler. 95 Prozent lagen bei höchstens 20,26 ms, 99 Prozent bei höchstens 29,31 ms. Der Treiber begrenzte den Test auf 1.000 Starts je Sekunde. Die Messung betrifft gemischte lokale Maven-Zugriffe und Dateidetails, keine Kapazitätsgrenze oder Messung einer großen Eigenschaftssuche.

## Betriebsgrenzen

Das Release ist unsigniert. Die Linux-Paketprüfung erfolgte statisch. Ein echter Windows-Dienst unter LocalService, systemd und ein mehrstündiger Lasttest auf dem Zielserver bleiben offen. Bei großen Katalogen für die erste Schemaerweiterung und Indexanlage ein Wartungsfenster einplanen. Die Artifactory-Teilmenge unterstützt einzelne Dateien und exakte Abfragen. Rekursive Änderungen, vollständiges AQL und eine Suche über ungecachte externe Bestände sind nicht enthalten.
