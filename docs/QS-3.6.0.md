# Jarbor 3.6.0 · Prüfbericht zur erweiterten Suche

[Anleitung](Erweiterte-Suche.md) · [OpenAPI](OpenAPI-3.6.json) · [Prüfsummen](../release/SHA256SUMS-3.6.0.txt) · [Roadmap](Roadmap.md)

**Lokaler Teststand.** Die Ergebnisse beziehen sich auf isolierte Instanzen mit eigens angelegten Testkonten und Artefakten. Die [Betriebsabnahme aus 3.4](QS-3.4.0.md#linux) bleibt offen. Die Archive sind unsignierte Testpakete. Für die Funktionsprüfung wurden temporäre Ed25519-Schlüssel verwendet.

## Suchkriterien und Zugriffsrechte

Der [Suchtest](../qa/search36.mjs) kombinierte alle neun neuen Parameter mit Maven-Feldern und Eigenschaften. Geprüft wurden sowohl Dateien als auch Module und ihre aufgeklappten Quellen. In einer virtuellen Gruppe erschienen zwei passende Quelldateien derselben Version aus zwei physischen Repositories. Eine zusätzliche Eigenschaft begrenzte den Treffer auf eine einzige Quelle. Der Test bezog auch einen ähnlich benannten Nachbarpfad und den Entzug von Leserechten ein.

| Prüfung | Beobachtung |
| --- | --- |
| Ordner und Dateiname | Die Suche unterschied vollständige Pfadsegmente und ignorierte bei der Dateinamenssuche Treffer im Verzeichnisnamen. Unterstriche wurden wörtlich behandelt. |
| Versionstyp | Der zeitgestempelte Snapshot erschien unter seiner Verzeichnisversion. Dateien ohne Maven-Koordinaten zählten weder zu Releases noch zu Snapshots. |
| Herkunft | Der [Remote-Test](../qa/remote.mjs) fand vor dem ersten Abruf keinen Eintrag und danach die gespeicherte POM. Die Abfragen verursachten keinen weiteren Download. Bei 50 gleichzeitigen kalten GETs gab es genau einen Abruf an der HTTPS-Testquelle. |
| Größen | Die exakte Grenze von 2 KiB entsprach 2.048 Byte. Die Prüfung deckte auch 0, offene Grenzen, fehlerhafte Eingaben und die zulässige Obergrenze ab. |
| UTC-Tage | Ein zusätzlicher Integrationsversuch setzte die Speicherzeiten von vier hochgeladenen Testdateien direkt in einer isolierten PostgreSQL-Instanz. Die Suche am 29.02.2024 fand genau die Datei um 00:00:00 und die um 23:59:59,999999 UTC. Die beiden unmittelbar angrenzenden Zeitpunkte gehörten zum Vor- bzw. Folgetag. Der volle Jahresbereich 0001 bis 9999 funktionierte auf beiden Endpunkten. |
| Sortierung und Seiten | Der [Katalogtest](../qa/maven-catalog.mjs) erfasste 2.500 Module lückenlos auf 13 Seiten. Bei 1.000 kombinierten Treffern enthielt die letzte Namensseite ab Position 990 in beiden Ansichten die zehn erwarteten Einträge. |
| Fehler | Je Endpunkt wurden 30 ungültige Parameterkombinationen einschließlich explizit leerer Filter mit HTTP 400 abgewiesen. |

## Bedienung

[Filter am Desktop](3.6/1440-filter.png) · [Filter bei 320 Pixeln](3.6/320-filter.png) · [Dateitreffer](3.6/1440-dateien.png) · [Tablet](3.6/768-dateien.png) · [Modulansicht](3.6/390-modul.png)

Design und UI/UX begutachteten die tatsächlichen Ansichten bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Der erste Browsertest meldete zu kleine Ziele für die Ordnerlinks der Dateitreffer. Die Korrektur vergrößerte die Klickflächen am Desktop. Die größeren mobilen Ziele blieben erhalten.

Die QS prüfte die Übernahme des aktuellen Ordners, Einheitenwechsel, Fokus bei ungültigen Werten, Enter, Escape, das Entfernen einzelner und aller zusätzlichen Bedingungen, erneutes Laden nach simuliertem HTTP 503 sowie die Rückkehr aus einem Ordner. Der Browser behielt die Filter beim Wechsel zwischen Dateien, Modulen und Quellen bei. Die geprüften Suchwerte erschienen weder in der Adresszeile der Oberfläche noch im Verlaufszustand, lokalen Webspeicher oder Sitzungsspeicher. Die API selbst erhält die Kriterien über GET-Parameter.

Die erweiterte Suche und der [Modul-Explorer](../qa/explorer35.mjs) bestanden im finalen JAR jeweils zwölf axe-Läufe ohne Verstöße oder maschinell unentschiedene Prüfungen. Die bisherigen Browserprüfungen für Maven-Suche, Artefaktverwaltung und Serverbetrieb bestanden ebenfalls. Im [anwendungsweiten Test](../qa/experience-browser.mjs) mit 38 Seitenaufrufen und 62 Dialogen gab es bei 119 axe-Läufen keine gemeldeten Verstöße. 35 Kontrastprüfungen blieben maschinell unentschieden. Eine vollständige manuelle Kontrast- und Screenreaderprüfung steht aus.

## Build und Regression

TypeScript, Vite und Maven `clean verify` mit JDK 21 bestanden. Alle 165 Java-Tests liefen ohne Fehler oder Auslassungen. Die [neuen Java-Tests](../jarbor-server/src/test/java/dev/jarbor/artifacts/internal/persistence/AdvancedSearchTest.java) prüfen Standardwerte, die UTC-Tagesgrenze, Parameterbindung und ungültige Auswahl. Die OpenAPI-Datei wurde mit `openapi-spec-validator` validiert.

Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) deckte parallele Veröffentlichung, Remote-Cache, Monitoring, POM-Index, CI-Vertrag mit 14 Pflichtaufrufen, Auswirkungsanalyse, Webhooks, Freigaben, Konfigurationswechsel und zeitgesteuerte Wartung ab. Die Java-Klassen und Bibliotheken des lokalen Testlaufs stimmen mit beiden Paketen überein. Die abschließende Browserfolge lief auf dem finalen JAR mit separat angebundenem PostgreSQL.

Beide Archive enthalten dasselbe JAR, 38 Webdateien und elf Dateien unter `docs/`. Die unabhängige Python-Prüfung bestätigte die SHA-256-Werte und Manifeste mit 1.827 Einträgen unter Windows und 1.301 unter Linux sowie 159 Linux-Verknüpfungen und die Ausführungsrechte. Der [Signaturtest](../qa/release-signature.mjs) und elf [negative Windows-Installationsfälle](../qa/signed-update.mjs) bestanden.

## Windows

Der [Pakettest](../qa/package.mjs) prüfte die Neuinstallation und den Start über `DepotService.exe` im Konsolenmodus sowie über `Jarbor.cmd`. Beim Update lehnte der Prüfer zunächst den falschen Schlüssel ab. Danach gelang der signierte Wechsel von 3.5.0 auf 3.6.0. Vor und nach einem Neustart lieferten die kombinierten Filter mit eingeschränktem Pfadrecht genau eine Quelldatei mit passendem Pfad und SHA-256 sowie ein Modul mit einer Version und einer Datei. Die separate Rücksicherung auf 3.5.0 bestand.

Beim [Wiederanlauf](../qa/restart.mjs) dauerte es vom geplanten Stopp bis zum bestätigten Abruf 7,518 Sekunden. Nach dem erzwungenen Abbruch des Java-Kindprozesses waren es 7,433 Sekunden einschließlich des kontrollierten Stopps des Testclusters durch das Testwerkzeug. Das bestätigte Artefakt blieb jeweils unverändert. Die Einzelmessungen erlauben keine Aussage über einen unbeaufsichtigten Wiederanlauf.

## Linux

Die isolierte Debian-12-VM startete mit 3.4.0 unter QEMU mit einer emulierten CPU und ohne externes Netz. Der unabhängige Prüfer bestätigte die Testsignatur und Prüfsumme vor dem Dienststopp und erneut beim direkten Update auf 3.6.0. Wegen des begrenzten Plattenplatzes verwendete der Java-Prüfer `/dev/shm` für temporäre Dateien. Die Installation prüfte die letzte Sicherung und behielt die vorherigen Programmdateien bei.

Nach dem Update startete der Dienst unter `depot` auf Port 8181. systemd meldete `active`, `enabled` und `NRestarts=0`. Anmeldung, Zeitpläne, Artefaktprüfsumme und Sicherung wurden vor und nach dem Update bestätigt. Die kombinierte Suche fand in der Datei-, Modul- und Quellenansicht bei exakt 32.768 Byte jeweils einen Treffer und bei 32.769 Byte keinen. Pfad und SHA-256 der Quelle stimmten. Der Dienst beendete sich erfolgreich, ohne eine PostgreSQL-PID-Datei zu hinterlassen. Die VM fuhr anschließend herunter. Der Rechnerstart erfolgte noch mit 3.4.0. Für 3.6.0 wurde der Dienststart nach dem Update geprüft.

## Grenzen

Die Installation als registrierter Windows-Dienst mit Rechnerneustart und ein Update auf einem nativen Linux-Zielsystem stehen aus. Die [JVM-Abstürze unter mehrthreadiger QEMU-Emulation in 3.4](QS-3.4.0.md#linux) sind ungeklärt. Für eine Produktionsfreigabe fehlen außerdem die Abnahme im Zielnetz mit repräsentativem Datenbestand und Dauerlast sowie die Signatur mit einem echten Freigabeschlüssel. GitHub Actions und der Vergleich gegen einen externen Artifactory-Server wurden in diesem Durchlauf nicht ausgeführt.
