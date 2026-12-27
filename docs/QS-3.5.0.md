# Jarbor 3.5.0 · Prüfbericht zum Modul-Explorer

[Bedienung und API](Modul-Explorer.md) · [OpenAPI](OpenAPI-3.5.json) · [Prüfsummen](../release/SHA256SUMS-3.5.0.txt) · [Roadmap](Roadmap.md)

**Lokaler Teststand.** Die Ergebnisse beziehen sich auf isolierte Testinstanzen. Die [Betriebsabnahme aus 3.4](QS-3.4.0.md#linux) bleibt offen. Die Archive sind unsignierte Testpakete. Für die Installations- und Updateprüfungen wurde die Prüfsummenliste mit temporären Ed25519-Testschlüsseln signiert.

## Modul-Explorer

[Desktop](3.5/1440-module.png) · [Schmale Ansicht](3.5/320-module.png) · [Lange Namen](3.5/390-lang.png) · [Keine Treffer](3.5/768-leer.png)

Die [API- und Browserprüfung](../qa/explorer35.mjs) verwendete ein Konto mit eingeschränkten Pfadrechten, zwei physische Release-Repositories und ein virtuelles Repository. Ein Modul mit vier Versionen, zwei Quellen und acht Dateien lieferte fünf Kombinationen aus Version und Repository. Nach Entzug der zweiten Quelle waren nur noch vier Zeilen und sieben Dateien sichtbar. Ein gleichnamiges Modul einer anderen Gruppe blieb getrennt. Ein verborgener Nachbarpfad und eine Datei ohne Maven-Koordinaten veränderten die Zahlen nicht.

- Fragmente, exakte Groß- und Kleinschreibung, Prüfsummen, Classifier und Eigenschaften stimmten auf beiden Ebenen. Die Reihenfolge für die angezeigte Datei wurde mit Haupt-JAR, POM und weiteren Dateien geprüft. Zwei zeitgestempelte Snapshots ergaben eine Verzeichnisversion mit zwei Dateien.
- Ungültige, doppelte und unvollständige Parameter wurden abgewiesen. Über die Gesamtzahl hinaus blieb die Seite leer. Der [Katalogtest](../qa/maven-catalog.mjs) verglich alle 2.500 erwarteten Module auf 13 Seiten und fand weder Lücken noch Duplikate.
- Der Browser prüfte Direkteinstieg, Neuladen, Repository- und Ansichtswechsel, Blättern auf beiden Ebenen, Rückkehr aus dem Ordner zur zweiten Versionsseite, Dateidetails und Versionsvergleich. Bei einem simulierten Wechsel der SHA-256 blieb der Download im Detaildialog gesperrt. Eine fehlgeschlagene Versionsabfrage ließ sich erneut ausführen.
- Der Test kontrollierte die Fokusführung mit Enter, Leertaste und Escape. Die geprüften Such- und Eigenschaftswerte erschienen weder in der Adresszeile noch im Browser-Verlaufszustand oder im lokalen bzw. sitzungsbezogenen Webspeicher.

## Gestaltung und Bedienbarkeit

Design und UI/UX prüften die laufende Anwendung bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Eine doppelte Beschriftung der Modultasten führte im ersten axe-Lauf zu abweichenden zugänglichen Namen. Die Schaltflächen beziehen ihren Namen jetzt direkt aus dem sichtbaren Text. Der Suchhinweis wurde für schmale Bildschirme gekürzt.

Im letzten Durchlauf meldeten zwölf axe-Prüfungen des Explorers keine Verstöße und keine maschinell unentschiedenen Fälle. Die [anwendungsweite Prüfung](../qa/experience-browser.mjs) umfasste 38 Seitenaufrufe und 62 Dialoge. Bei 119 axe-Läufen gab es keine gemeldeten Verstöße. 33 Kontrastprüfungen blieben maschinell unentschieden. Eine vollständige manuelle Kontrast- und Screenreaderprüfung steht aus.

## Build und Regression

TypeScript und Vite sowie Maven `clean verify` mit JDK 21 bestanden. Alle 161 Java-Tests liefen ohne Fehler oder Auslassungen. Die OpenAPI-Datei wurde mit `openapi-spec-validator` geprüft. Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) deckte parallele Veröffentlichung, Remote-Cache, Monitoring, POM-Index, CI-Vertrag, Auswirkungsanalyse, Webhooks, Freigaben, Konfigurationswechsel und zeitgesteuerte Wartung ab. Der CI-Vertrag bestand 14 Pflichtaufrufe. Der Lauf verwendete lokal dieselben Java-Klassen und Bibliotheken wie die finalen Pakete. Die abschließenden Tests der Modulansicht und der anwendungsweiten Bedienung nutzten das finale JAR mit separat angebundenem PostgreSQL. Die bestehenden Browserprüfungen für [Maven-Suche](../qa/maven-search-browser.mjs) und [Artefaktverwaltung](../qa/artifacts-browser.mjs) bestanden zusätzlich mit eingebettetem PostgreSQL bei 1440, 390 und 320 Pixeln Breite.

Beide Archive enthalten dasselbe JAR, 38 Webdateien und zehn Dateien unter `docs/`. Eine unabhängige Python-Prüfung validierte die Prüfsummen und Manifeste mit 1.826 Einträgen unter Windows und 1.300 unter Linux, einschließlich der Prüfung von 159 Linux-Verknüpfungen und der Ausführungsrechte. Der [Signaturtest](../qa/release-signature.mjs) und elf [negative Windows-Installationsfälle](../qa/signed-update.mjs) bestanden.

## Windows

Der [Pakettest](../qa/package.mjs) installierte 3.5.0 neu und prüfte den Start über `DepotService.exe` im Konsolenmodus sowie über `Jarbor.cmd`. Im Updateversuch lehnte das Setup zuerst einen falschen Schlüssel ab. Danach gelang das signierte Update von 3.4.0. Mit dem eingeschränkten Testkonto zeigte der Explorer vor und nach erneutem Start genau ein Modul mit zwei Versionen, einer Quelle und drei Dateien. Beide POM-Pfade und ihre SHA-256-Werte stimmten. Die separate Rücksicherung auf 3.4.0 bestand.

Beim [Wiederanlauf](../qa/restart.mjs) vergingen vom geplanten Stopp bis zum bestätigten Abruf 6,358 Sekunden. Nach Abbruch des Java-Kindprozesses waren es 6,662 Sekunden einschließlich des kontrollierten Stopps des noch laufenden Testclusters durch das Testwerkzeug. Das geprüfte Artefakt blieb in beiden Fällen unverändert. Diese Einzelmessungen garantieren keine Wiederanlaufzeit.

## Linux

Eine isolierte Debian-12-VM mit systemd, eingebettetem PostgreSQL, einem virtuellen Prozessorkern und einthreadiger QEMU-TCG-Emulation startete aus einer Kopie des 3.4-Testbestands. Vor dem Update bestätigte der Test die Anmeldung, SHA-256 des gespeicherten Testartefakts, Wartungspläne und die vorhandene verifizierte Sicherung. Ein separater Prüfer validierte die Testsignatur vor dem Dienststopp und während des Updates erneut. Wegen des begrenzten freien Speicherplatzes im Gast nutzte der Prüfer `/dev/shm` als temporäres Java-Verzeichnis. Die Programmdateien wurden unter `/opt/depot` aktualisiert.

Nach dem Wechsel auf 3.5.0 bestätigte der Test erneut Anmeldung, Artefakt, Wartungspläne und Sicherung. Der neue Endpunkt lieferte das übernommene Modul `org.qa:restart` mit einer Version, dem erwarteten physischen Repository, Pfad und SHA-256. Die [systemd-Prüfung](../qa/linux-service.py) bestätigte den laufenden Prozess unter `depot`, den lokalen Port 8181 und `NRestarts=0`. Der reguläre Stopp beendete auch PostgreSQL. Die VM wurde danach heruntergefahren. Getestet wurde der Dienststart nach dem Update. Der Systemstart der VM selbst erfolgte noch mit 3.4.

## Grenzen

Die Installation als registrierter Windows-Dienst mit Rechnerneustart und ein Update auf einem nativen Linux-Zielsystem stehen aus. Die [JVM-Abstürze unter mehrthreadiger QEMU-Emulation in 3.4](QS-3.4.0.md#linux) sind ungeklärt. Für eine Produktionsfreigabe fehlen außerdem die Abnahme im Zielnetz mit repräsentativem Datenbestand und Dauerlast sowie die Signatur mit einem echten Freigabeschlüssel. GitHub Actions und der Vergleich gegen einen externen Artifactory-Server wurden in diesem Durchlauf nicht ausgeführt.
