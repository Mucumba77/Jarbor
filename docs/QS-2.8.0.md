# Jarbor 2.8.0 · Auswirkungen einer Änderung

[Anleitung](Auswirkungsanalyse-API.md) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS.txt)

## Abnahme der Funktion

Die QS nutzte eigene Testdaten mit veröffentlichten JARs, Haupt-POMs, einer Eltern-POM, einer importierten BOM, Buildberichten und Konten mit unterschiedlichen Leserechten. Alle nachfolgend genannten Prüfungen liefen mit entbehrlichen Daten. Der Maven-Vergleich verwendete lokal verfügbare Werkzeuge.

| Szenario | Geprüftes Verhalten |
| --- | --- |
| Mehrere Projekte | Bis zu sechs verschiedene POMs, Ergebnisreihenfolge wie in der Auswahl. Direkter und indirekter Treffer mit auswertbarem Pfad, andere Version, Ausschluss und fehlende Abhängigkeit getrennt. |
| Konfiguration | Wechsel von Profil, Scope und Property ändert die Auswahl. Unbekannte Profile, ungültige Modelle, defekte und nicht auffindbare POMs liefern offene Fälle. Eltern-POM und BOM werden als Modellquelle erkannt. |
| Nachweise | Exakte Build-Eingaben getrennt von berechneten Treffern. Keine zusätzlichen Nachweise für Ausgabedateien oder gleiche Bytes an anderer Stelle. Verborgene Projekte, Zwischen-POMs und Buildberichte bleiben geschützt. |
| Nebenläufigkeit | Eigener Abbruch liefert HTTP 409. Eine fremde Identität kann die Prüfung nicht abbrechen. Doppelte aktive Prüf-ID wird abgelehnt. Entzug eines Leserechts während der Auswertung verhindert die Lieferung des Berichts. |
| Repository-Wechsel | In einer frühen Fassung verwarf eine parallel angelegte, unabhängige Quelle einen gültigen Bericht. Nach der Korrektur bleiben die Lesefilter und Instanzen der ursprünglich sichtbaren aktiven Quellen maßgeblich. Eine neue Quelle wurde während der Berechnung angelegt, ohne die sechs Ergebnisse zu verändern. |
| Snapshot | Zwei konkurrierende PUTs mit derselben Ausgangsprüfsumme wurden erst nach dem gleichzeitigen Eingang beider Uploads freigegeben. Einmal HTTP 201, einmal HTTP 412. Bytevergleich mit dem Gewinner, keine temporären Uploadreste. |
| Vorschau und Ausführung | Für Einzeldatei und ganze Version wurden die erwartete SHA-256, ein ungültiger Wert und ein veralteter Stand geprüft. Selbst mit einer aktuellen Vorschau-Revision scheitert eine alte Prüfsumme vor der Löschung. |

Der abschließende Lauf von `qa/impact.mjs` gegen das entpackte Windows-Paket bestand 183 HTTP-Prüfungen. Die Zahl variiert, da die QS während einer laufenden Prüfung wiederholt Abbruchanfragen einer anderen Identität sendet und auf die Indexierung wartet. Die Zahl ist kein Maß für die Anzahl fachlicher Testfälle. Der Test umfasst einen laufenden POM-Index und eine absichtlich pausierte Indexierung. Zeit- und Speichergrenzen wurden nicht bis zum Ressourcenversagen ausgereizt.

## Regression und Oberfläche

- Web-Build mit TypeScript und Vite sowie `mvn clean verify` mit JDK 21 erfolgreich. 135 Java-Tests ohne Fehler oder ausgelassene Tests. Die OpenAPI-Schemas für Auswahl, Bericht und Änderungsvorschau wurden gegen reale Anfragen und Antworten validiert.
- Die bisherige Verwendung bestand 236 HTTP-Prüfungen. Die Maven-Einzelauflösung bestand 215 HTTP-Prüfungen und stimmte in 21 Vergleichsfällen mit Maven 3.9.9 und dem Dependency Plugin 3.8.1 überein. Für die bestehende Artefaktverwaltung bestanden 180 HTTP-Prüfungen.
- Chrome mit 1440, 390 und 320 Pixel Breite. Die Auswirkungsanalyse wurde mit Mehrfachauswahl, Profilwechsel, Quelltext, Tastatursteuerung, Fokusrückgabe und axe-core geprüft. Geänderte Auswahl, konkurrierender Snapshot-Upload und fehlendes Upload-Modul wurden im Browser simuliert. Die HTTP-Prüfung verwendete für Hash-Konflikte und Abbrüche den echten Server. Auch die bisherigen Browserläufe zu Verwendung, Maven und Artefaktverwaltung bestanden in drei Fenstergrößen.
- Design und UX haben 15 Aufnahmen gesichtet. Kein horizontaler Überlauf. Bei langen Listen scrollt der Dialog vertikal. Bei 390 Pixel Breite war der untere Rand des fokussierten Profilfelds in einer gescrollten Aufnahme teilweise angeschnitten, der Inhalt blieb lesbar. Keine vollständige manuelle Screenreader-Abnahme.

## Pakete

Die SHA-256 beider Archive und die internen Manifeste wurden unabhängig geprüft. 1.815 Einträge unter Windows und 1.289 unter Linux stimmten. Alle 159 symbolischen Linux-Verknüpfungen blieben im Paket. Server-JAR und 27 Dateien des Web-Builds entsprachen dem lokalen Build. Der Signaturtest mit einem temporären Schlüssel war erfolgreich. Beide lokalen Testpakete sind unsigniert.

Die Windows-QS prüfte Neuinstallation, Neustart und Stopp über den normalen Starter und den Diensthost im Konsolenmodus. Nach dem Update von 2.7.0 auf 2.8.0 lieferten zwei übernommene Projekte unter Pfadrecht einen direkten und einen indirekten Treffer. Buildbericht, Indexabdeckung und Abrufhistorie blieben verfügbar. Der Test wurde nach einem weiteren Prozessstart wiederholt. Eine separate Rücksicherung konnte wieder mit 2.7.0 gestartet werden. Ein als LocalService registrierter Windows-Dienst mit Rechnerneustart wurde nicht geprüft.

### Dateiübertragung bei Formular-Content-Type

Der erste Testclient unter Debian sendete mit dem Python-Standardwert `application/x-www-form-urlencoded`. Beim anschließenden Gegenversuch unter Windows ergab ein solcher PUT HTTP 200 mit leerer Antwort und danach HTTP 404 für dieselbe Datei. Der Spring-Formularfilter hatte den Inhalt vor der Ablage ausgelesen. In der korrigierten Fassung behandelt Jarbor PUT unter `/artifactory/` unabhängig vom Content-Type als Dateidaten. Die Prüfung von Anmeldung, Rechten, Prüfsummen und Vorbedingungen bleibt aktiv.

Der abschließende Windows-Test übertrug eine Snapshot-Datei mit wörtlichem Pluszeichen, Prozentkodierung, Nullbyte, 0xff und Zeilenende mit `X-Depot-Expected-Sha256: missing`. Der Upload lieferte HTTP 201 und der GET HTTP 200 mit exakt denselben Bytes. Die Pakete wurden nach der Korrektur neu gebaut und geprüft.

### Linux unter Debian 12

Für den Linux-Test lief Debian 12 x86-64 in einer isolierten QEMU-VM ohne externes Netzwerk. Beim ersten Durchlauf ließ sich die Auswirkungsanalyse mit explizitem `application/octet-stream` ausführen. Nach der Filterkorrektur wurde das neu gebaute Linux-Archiv in der VM entpackt und Jarbor mit einem frischen Datenverzeichnis als temporärer systemd-Dienst unter dem Benutzer `depot` gestartet. Die Bereitschaftsprüfung und die Ersteinrichtung waren erfolgreich. Das Monitoring meldete 2.8.0.

Mit `application/x-www-form-urlencoded` lieferten alle vier PUTs HTTP 201. Übertragen wurden eine Testdatei mit JAR-Endung, ihre POM und zwei Projekt-POMs. Der Download der Testdatei war bytegleich. Die Auswirkungsanalyse meldete für das erste Projekt `selected` und für das zweite `absent`, ohne offene Fälle. Der Dienst war anschließend aktiv und hatte laut systemd keine Neustarts.

Dieser Funktionstest unter Emulation erlaubt keine Aussagen zur Geschwindigkeit unter nativen Linux-Bedingungen. Ein Linux-Update mit Rücksicherung und eine dauerhafte Dienstregistrierung waren nicht Bestandteil dieses Laufs.

## Wiederholung

1. Eine isolierte Testinstallation mit eingebettetem PostgreSQL, aktivem POM-Index, freiem Port 55438 und eigenem lokalem Administratorkonto vorbereiten. Node 24, JDK 21, Chrome, playwright-core und axe-core verwenden. `DEPOT_QA_FIXTURE=1`, `DEPOT_URL=http://127.0.0.1:<Port>`, den absoluten Datenpfad `DEPOT_DATA`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` setzen.
2. `node qa/impact.mjs` ausführen. Die QS legt Repositories, Artefakte und Buildberichte an und pausiert vorübergehend den POM-Index. Die ausgegebene `DEPOT_IMPACT_ID` in derselben Umgebung setzen und `node qa/impact-browser.mjs` starten. Weitere schreibende Tests separat ausführen.
3. `node qa/usage.mjs`, `node qa/resolution.mjs` und `node qa/artifacts.mjs` prüfen die bestehenden Funktionen. Für die Maven-Referenz `MAVEN_HOME` auf Maven 3.9.9 setzen und das Dependency Plugin 3.8.1 einschließlich Abhängigkeiten lokal bereitstellen. Die ausgegebenen IDs für `qa/usage-browser.mjs` und `qa/resolution-browser.mjs` übernehmen. Die Artefaktverwaltung mit `node qa/artifacts-browser.mjs` prüfen.
4. Den Testserver stoppen. Für die Paketprüfung die Ports 55438 und 55439 freihalten. `node qa/package.mjs <2.8-Ordner> <2.7-Ordner>` prüft das Update und die Rückkehr zur vorherigen Version. Ohne zweiten Ordner wird die Neuinstallation geprüft.

Der [manuell auslösbare Workflow](../.github/workflows/qa.yml) enthält jetzt auch `qa/impact.mjs`. Der JavaScript-Integrationsteil lief lokal unter Windows mit dem PostgreSQL des Pakets durch. Erfolgreich waren 5 × 8 parallele Erstablagen, 95 HTTP-Prüfungen für Remote-Repositories, Pause und Fortsetzung des Indexes über einen Neustart, die Maven-Katalogsuche und 179 HTTP-Prüfungen zur Auswirkungsanalyse. Ein CONNECT-Proxy war dabei nicht konfiguriert. Ein Lauf auf den GitHub-Runnern steht aus.
