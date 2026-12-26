# Depot 1.4.0 · Abnahme

[Bedienung](../README.md) · [Abrufdiagnose](Abrufdiagnose-API.md) · [OpenAPI-Teilbeschreibung](OpenAPI-1.4.json) · [SHA-256](../release/SHA256SUMS-1.4.0.txt)

## Historische Abrufdiagnose

Die zentrale Prüfung galt einer Änderung der Repository-Reihenfolge nach dem Download. Die Detailansicht und der JSON-Bericht müssen weiterhin die ursprüngliche Quelle, die damalige Reihenfolge und die beim Zugriff gültige Revision zeigen.

- [HTTP-Tests](../qa/retrievals.mjs) mit 211 Antworten und [lokaler HTTPS-Quelle](../qa/remote.mjs) mit 34 weiteren Antworten. Geprüft wurden GET, HEAD, 304, Prüfsummen, verweigerte und fehlende Dateien, deaktivierte Repositories, Konto und technischer Zugang, Pfadfreigaben, Rechteentzug, Filter, Seitenwechsel bei neuen Abrufen und Einzelbericht. Für Remote-Quellen kamen Cache, Negativcache, Offlinebetrieb, Wiederholung, veraltete Daten sowie 409, 429 und 502 hinzu.
- Die QS fand bei der Entwicklung zwei Fehler. Bei allgemeinen Metadaten mit nur einem Treffer musste die Quelle auch nach einem späteren Fehlschlag erhalten bleiben. Die Suche nach einer eckigen Klammer durfte keine Treffer aufgrund der internen JSON-Darstellung liefern. Beide Fälle sind korrigiert und getestet.
- [Aufbewahrung](../qa/RetrievalRetention.java) auf PostgreSQL 17 in einer temporären Tabelle mit anschließendem Rollback. Bei 100.001 Datensätzen waren höchstens 100.000 sichtbar. Ein 30 Tage alter Eintrag blieb verfügbar. Eine Sekunde über der Grenze fehlte er in Liste und Export. Abschließend wurde die Bereinigung geprüft.
- [Chrome-Test](../qa/retrievals-browser.mjs) bei 1.440, 390 und 320 Pixeln für Administratoren sowie bei 320 Pixeln mit einem Lesekonto. Geprüft wurden Einstiege, Filter, Suchweg, Prüfsummen, Fehler, Rückkehr zur Liste, leere Ergebnisse, Bericht und Zugriffsschutz. [Desktop](1.4/abrufe.png) · [Suchweg](1.4/suchweg.png) · [Mobil](1.4/mobil-abrufe.png)

Die JSON-Antworten des Windows-Pakets für Abruflisten mit und ohne Datensätze, Einzelbericht, Aktivitäten und POM-Ansicht bestanden die Schemaprüfung mit Ajv. Beim CSV-Export wurden Inhaltstyp und Kopfzeile geprüft.

## Build und Regressionen

- TypeScript, Vite und Maven mit JDK 21. Alle 75 Java-Tests liefen erfolgreich, ohne übersprungene Tests. Das Backend des abschließenden Builds stimmte in allen 277 Archiveinträgen außerhalb der statischen Webdateien mit dem vor der Fokuskorrektur geprüften Paket überein.
- [Aktivitäten](../qa/activities.mjs) mit 203 HTTP-Antworten und [POM-Abhängigkeiten](../qa/dependencies.mjs) mit 123 HTTP-Antworten. Die optionale 10.000-Zeilen-Grenzprüfung für CSV aus 1.3 war in diesem Durchlauf ausgeschaltet.
- [Maven und Gradle](../qa/maven/pilot.mjs) mit zwölf bestandenen Tests. Uploads für Release und Snapshot, Metadaten, Parent-POM, BOM, Compiler-Plugin, Build-Bericht und Gradle-Auflösung mit frischen Client-Caches. Auch der erneute Maven-Build bei abgeschalteter Quelle und leerem Client-Cache gelang. Der temporäre Testzugang wurde widerrufen.
- Der Browserdurchlauf umfasste Anmeldung, Benutzer, Repositories, Rechte, Artefakte, Maven-Suche, Builds, Eigenschaften, Monitoring, Serverbetrieb, Sicherungen, Speicher, Aktivitäten und Abrufe. [Bedienbarkeit](../qa/experience-browser.mjs) bei 1.366 und 320 Pixeln mit Admin- und Lesekonto, insgesamt 46 Seitenaufrufe und 76 Dialoge. 160 Läufe mit axe-core 4.14.1 ergaben keine automatischen Befunde. 77 Einzelprüfungen zum Farbkontrast blieben maschinell unentschieden. Die Sichtprüfung ersetzt keine vollständige Prüfung auf Barrierefreiheit.

## Nachprüfung der Oberfläche

Beim ersten Durchlauf für Eigenschaften blieb die Prüfung eines doppelten Schlüssels bei 320 Pixeln hängen. Die unveränderte Wiederholung gelang. Bei 32 besonders schnellen Eingabefolgen ließ sich einmal ein verspäteter Fokuswechsel mit fehlerhaftem Feldinhalt reproduzieren. Die Oberfläche setzt den Fokus beim Hinzufügen und Entfernen jetzt direkt nach der DOM-Aktualisierung. Der [Regressionstest](../qa/properties-browser.mjs) prüft zusätzlich Feldwerte und Fokus nach der Eingabe, bei wiederholter Validierung und nach Löschen der letzten Zeile. Nach der Korrektur blieben 64 schnelle Eingabefolgen ohne Fokus- oder Wertfehler.

Mit dem neuen Web-Build wurden die Eigenschafts- und Abrufdialoge, der [Rundgang](../qa/journeys-browser.mjs) und die Pakettests wiederholt. Die umfangreiche axe-Prüfung erfolgte vor der Fokuskorrektur. Die [Übersicht](1.4/uebersicht.png), [Verbindungen](1.4/verbindungen.png), [Gruppenansicht](1.4/gruppen.png) und [Abhängigkeiten](1.4/abhaengigkeiten.png) zeigen Beispielbestände aus der separaten Testinstanz. [Mobiler Einstieg](1.4/mobil-start.png) · [Mobile Module](1.4/mobil-module.png)

## Installation und Grenzen

Die Tests verwendeten getrennte temporäre Datenverzeichnisse auf Windows x64. Es wurden weder eine vorhandene Installation noch Produktivdaten aktualisiert. Die Windows- und Linux-Archive wurden gegen ihre SHA-256-Summen geprüft, die internen Manifeste mit 1.814 beziehungsweise 1.288 Prüfeinträgen nachgerechnet und die enthaltenen Webdateien mit dem Build verglichen.

Der [Pakettest](../qa/package.mjs) nutzte den Windows-Diensthost im Konsolenmodus. Nach dem Update von 1.3 blieben POM, Eigenschaften, Build, Pfadrechte, Sicherung und Aktivitäten erhalten. Ein früherer Abruf wurde nicht rückwirkend ergänzt. Ein neuer Abruf blieb über einen Neustart unverändert verfügbar. Die separate Neuinstallation mit Ersteinrichtung, Neustart, Anmeldung und Stopp gelang ebenfalls.

Die Installation als Windows-Systemdienst mit Rechnerneustart sowie der Linux-Betrieb unter systemd stehen noch aus. Der Grenztest zur Aufbewahrung misst keine Produktionslast. Die Diagnose ist zeitlich begrenzt, kann bei Speicherfehlern Lücken aufweisen und ist von Depot-Sicherungen ausgenommen.
