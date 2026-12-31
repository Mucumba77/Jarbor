# Depot 2.1.0 · Abnahme

[Bedienung](../README.md) · [Moduldateien](Moduldateien-API.md) · [OpenAPI](OpenAPI-2.1.json) · [Prüfsummen](../release/SHA256SUMS.txt)

## Ziel

Der [dunkle Entwurf](Design-Entwurf.md) ist die reguläre Oberfläche. Die Anwendung startet mit der persönlichen Anmeldung oder der lokalen Ersteinrichtung. Eine separate Vorschau ist nicht mehr erforderlich.

Als fachlichen Ausbau des Wegs „Entwicklung · Paket finden“ aus Abschnitt 9 des [Produktkonzepts](../output/pdf/Maven-Produktkonzept.md) haben wir die Dateien eines Maven-Moduls in der Graph- und Dateiansicht zugänglich gemacht. Beim Beispiel `de.werft:routenplaner:2.4.0` zeigt **Dieser Build** eine POM, die JAR, Quellen und Javadoc. **Alle Quellen** ergänzt die gleichnamige JAR aus `team-staging`. Beide sind über ihre Repository-Namen unterscheidbar.

## Oberfläche

| Schritt | Desktop | Mobil |
| --- | --- | --- |
| Abhängigkeiten öffnen | [Graph](2.1/graph.png) | [Graph](2.1/mobil-graph.png) |
| Veröffentlichung prüfen | [Dieser Build](2.1/moduldateien.png) | [Dieser Build](2.1/mobil-moduldateien.png) |
| Weitere Ablagen finden | [Alle Quellen](2.1/quellen.png) | [Alle Quellen](2.1/mobil-quellen.png) |
| Datei öffnen | [Details](2.1/datei.png) | [Details](2.1/mobil-datei.png) |

Die [Übersicht](2.1/uebersicht.png) und die Aufnahmen oben stammen aus dem Windows-Paket mit isolierten Beispieldaten. Design und UI/UX prüften die Einstiege, die Darstellung langer Namen und Snapshot-Zeitstempel sowie die Rückwege. Auf schmalen Bildschirmen können Koordinaten vor der Versionsnummer umbrechen. Der Repository-Link in der Artefaktliste ist klarer gekennzeichnet. Die Startillustration lässt bei mittleren Fensterbreiten Platz für die Suche.

- Die [Designprüfung](../qa/design-review.mjs) erfasste 87 Zustände in Chrome bei 1440, 390 und 320 Pixeln. Keine automatisch festgestellten Verstöße. Für einzelne Kontraste bleibt eine manuelle Bewertung erforderlich.
- Die [Prüfung der Benutzerführung](../qa/experience-browser.mjs) fand beim erstmaligen Nachladen der Build-Liste einen Fokusverlust. Nach der Korrektur bei 1366 und 320 Pixeln ergaben 32 Seitenaufrufe und 56 Dialoge mit Administratorrechten sowie 14 Seitenaufrufe und 20 Dialoge mit Leserechten keine automatischen Befunde. Von den Regelprüfungen in 162 axe-Läufen blieben 46 Kontrastbewertungen maschinell unentschieden. Die Stichproben an Suchauswahl, Monitoring und Repositorydialog waren unauffällig. Eine vollständige manuelle Kontrastprüfung steht aus.
- Der [Browsertest für Moduldateien](../qa/module-files-browser.mjs) lief bei 1440 × 900, 390 × 844 und 320 × 700. Geprüft wurden der Einstieg am Startmodul, an einer Abhängigkeit und an einer Datei, beide Suchbereiche, Seitenwechsel, Filter, Snapshot-Zuordnung, Dateidetails, Vergleich sowie Rückkehr mit Tastaturfokus. Die Browserprüfung simulierte 404, 409, 503 und den Wechsel einer Dateiprüfsumme.

- Im [Browsertest für Builds](../qa/builds-browser.mjs) wurden 51 zusätzliche Berichte je Fensterbreite angelegt. Bei 1440 × 900, 390 × 844 und 320 × 680 blieb der Fokus beim Filtern im Suchfeld, beim Blättern am Ergebnisstatus und beim Wechsel zwischen Liste und Details an der jeweiligen Überschrift. Nach einem simulierten HTTP 503 führte der Fokus zum Rückweg und nach erfolgreichem Wiederholen zum Build-Titel. Die Freigabe mit Vorschau wurde ebenfalls geprüft.

## Schnittstelle und Regression

- TypeScript, Vite und Maven mit JDK 21 erfolgreich. 110 Java-Tests ohne Fehler oder ausgelassene Tests. Die [neuen Tests](../jarbor-server/src/test/java/dev/jarbor/artifacts/ModuleFilesTest.java) prüfen zusammengesetzte Endungen, Classifier, physische Pfade und unterschiedliche Snapshot-Builds.
- Der [HTTP-Test](../qa/module-files.mjs) bestand im Paket 170 Prüfungen. Die Rechte und Pfadregeln wirken vor Trefferzahl und Seitenwahl. Auch der Widerruf von Rechten, unbekannte und doppelte Parameter, unterschiedliche Repository-Inhalte und Buildnummer 1 gegenüber 10 wurden geprüft.
- Für die Testveröffentlichung mit 14 Dateien in der Ausgangsquelle und 16 über alle Quellen wurden Gesamtantwort und Seiten zu drei Einträgen gegen die OpenAPI-Schemas geprüft. Die aneinandergefügten Seiten stimmten mit der jeweiligen Gesamtantwort überein.
- Abhängigkeiten (123 HTTP-Antworten), Vergleich (161) und Maven-Suche (167) bestanden. Die Browserprüfungen für Vergleich und Maven-Suche liefen bei drei Breiten.
- Alle zwölf [Integrationstests für Maven und Gradle](../qa/maven/pilot.mjs) bestanden, einschließlich Veröffentlichung von Release und Snapshot, leeren Client-Caches und erneutem Maven-Build bei abgeschalteter Quelle. Der temporäre Zugang wurde widerrufen.

## Auslieferung

Die unabhängige Paketprüfung bestätigte die SHA-256-Werte beider 2.1-Archive und der [2.0-Archive](../release/SHA256SUMS-2.0.0.txt). Alle 1.815 Dateien im ausgepackten Windows-Paket entsprechen dem ZIP. Das Linux-Paket enthält 1.130 reguläre Dateien und 159 auflösbare interne Verknüpfungen. Inventare, Rechte, Starter, Version, 179 Anwendungsklassen, 38 Bibliotheken und 19 Webdateien wurden kontrolliert. Testdaten und die separate Entwurfsgalerie sind nicht Teil der Pakete.

Die 179 Serverklassen im ausgelieferten JAR sind bytegleich mit dem ersten 2.1-Build der Integrationsprüfung. Die nachfolgenden Korrekturen betreffen ausschließlich die Weboberfläche. Die Tests für Builds und Moduldateien liefen auf dem endgültigen Windows-Paket.

Der [Windows-Pakettest](../qa/package.mjs) hat in einem temporären Verzeichnis ein 2.0.0-Paket installiert, mit Testdaten und geprüfter Sicherung ausgestattet und über den Installationsassistenten auf 2.1.0 aktualisiert. Der Dienststarter lief im Konsolentestmodus. Nach dem Update und einem weiteren Neustart waren Pfadrechte, Versionsvergleich, Moduldateien beider Test-POMs, Prüfplan, Berichte und historische Abrufe wie erwartet verfügbar.

Eine getrennte Neuinstallation von 2.1.0 bestand Ersteinrichtung, Stopp, Neustart und erneute Anmeldung. Die Prüfung nutzte keine vorhandene Nutzerinstallation.

## Grenzen

Die Laufzeitprüfung erfolgte unter Windows x64 mit integriertem PostgreSQL 17 in separaten Testverzeichnissen. Linux wurde statisch geprüft. Ein systemd-Lauf, ein Rechnerneustart mit installiertem Windows-Dienst und eine vollständige Prüfung mit Screenreader und physischen Mobilgeräten stehen aus. Die lokalen Pakete sind nicht codesigniert.

Sehr niedrige Fenster im Querformat wurden beim Blättern in der Build-Liste nicht geprüft. Bei langen Namensfiltern könnte die fokussierte Trefferzahl dort unter dem sichtbaren Bereich liegen. Bei sehr langsamer erster Übertragung der Build-Liste ist ein zwischenzeitlicher Fokuswechsel in die Kopfzeile nicht abgedeckt.

Die Moduldateiliste liest die sichtbaren Katalogeinträge. Bei Releases und einfachen Snapshots kann die Namenskonvention keine gemeinsame CI-Ausführung beweisen. Bei zeitgestempelten Snapshots werden Zeitstempel und Buildnummer abgeglichen. Der Suchbereich **Alle Quellen** umfasst lokale Repositories und den vorhandenen Remote-Cache.
