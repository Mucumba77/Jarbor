# Jarbor 3.9.0 · Prüfbericht zu CLI und Maven-Suche

[CLI-Handbuch](CLI.md) · [OpenAPI](OpenAPI-3.9.json) · [CI-Profil](Integrationen-API.md) · [Prüfsummen](../release/SHA256SUMS.txt) · [Roadmap](Roadmap.md)

**Lokaler Teststand.** Die QS arbeitete mit isolierten Datenbanken, eigenen Testkonten und Repositories auf der Loopback-Adresse. Die vorbereiteten Installationsarchive sind unsigniert. Signaturtests verwenden temporäre Testschlüssel.

## CLI und Berechtigungen

Der [Prozesstest](../qa/cli39.mjs) startete die JAR-Variante 27-mal und prüfte zusätzlich 29 HTTP-Antworten. Der Client verwendet denselben Server und dieselben Zugangsrechte wie die Maven-Endpunkte. Für den Client ist keine eigene Datenbank erforderlich.

| Bereich | Geprüftes Verhalten |
| --- | --- |
| Aufruf | Hilfe, Version, fehlende Anmeldung, ungültige URL, unerlaubte Pfadsegmente, fehlende Koordinaten und fehlerhafte SHA-256 |
| Zugang | Benutzername mit Passwort, Lese- und Veröffentlichungsrechte über eingeschränkte Tokens, Rechteentzug und Widerruf. Keine Testgeheimnisse in den geprüften Ausgaben. |
| Übertragung | Upload und Detailantwort mit Größe und Prüfsumme, bytegleicher Download, Schutz eines bereits belegten Ziels und keine Teildatei bei Fehlern |
| Skripte | JSON-Antworten, Fehlermeldungen auf der Fehlerausgabe, Exitcodes 0 bis 5 |
| GAVC | Exakte Filter, zwei Classifier-Fälle, Detailantwort wie bei Storage, ungültige Kombinationen, benachbarte Pfadrechte, Erteilung und Entzug |

Die [Java-Tests zum Client](../jarbor-cli/src/test/java/dev/jarbor/cli/JarborCliTest.java) prüfen die Ablehnung ungeeigneter Serveradressen sowie das Verhalten bei einer Umleitung und bei fehlendem oder falschem SHA-256-Header. Der Client folgte der Umleitung nicht. Der Antwortinhalt erschien nicht in der Fehlermeldung. Nach den fehlerhaften Downloads war der Testordner leer.

## CI und Kompatibilität

Das [CI-Profil](../qa/ci-contract.mjs) bestand lokal mit 19 Aufrufen. Zu den bisherigen 14 kamen drei GAVC-Abfragen mit Storage-URIs, eine kompakte Antwort mit `specific=true` und die Dateiauskunft mit `X-Result-Detail: info` hinzu. Die bestehende Suche in [ArtifactSearch](../jarbor-server/src/main/java/dev/jarbor/artifacts/ArtifactSearch.java) bleibt für Rechte, Suchindex und Begrenzung zuständig. Die neuen Ausgabeformen verwenden dieselben Treffer. Die lokale API-Beschreibung bestand die OpenAPI-Prüfung.

Der direkte Abgleich mit Artifactory Self-Managed 7.146.25 steht aus. Die [Testanleitung](QS-2.9.0.md) beschreibt die Voraussetzungen für den getrennten Referenzlauf. Die Jarbor CLI hat eine eigene Befehlssyntax. Die lokale GAVC-Suche fragt keine Remote-Server ab und unterstützt keine virtuellen Suchziele oder die Detailoption `properties`.

## Darstellung und Bedienung

[PowerShell](3.9/1440-powershell.png) · [Linux](3.9/390-linux.png) · [Upload am Tablet](3.9/768-upload.png) · [Kleines Display](3.9/320-upload.png)

Design, UI/UX und QS prüften die Ansichten bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Nach dem ersten Durchlauf blieben die Optionsnamen beim Umbruch zusammen. Der [Browsertest](../qa/portal39.mjs) verglich den sichtbaren Befehl mit dem über eine simulierte Zwischenablage empfangenen Text und kontrollierte die Zeilenfragmente der Optionen. Auch der manuelle Kopierdialog, die Tastaturführung, eine simulierte Firmenanmeldung, geschützte Ziele, eine virtuelle Gruppe und unzulässige Direktlinks wurden geprüft. Die 12 axe-Läufe der CLI-Ansicht meldeten weder Verstöße noch offene Prüfungen.

Die Maven- und Gradle-Ansichten bestanden den [Portaltest](../qa/portal38.mjs) mit 13 axe-Läufen ohne Verstöße. Bei neun unentschiedenen Kontrastprüfungen der Codeansicht ergab die ergänzende Prüfung der verwendeten Farben mindestens 7,31 zu 1. Der [anwendungsweite Test](../qa/experience-browser.mjs) umfasste 40 Seitenaufrufe und 64 Dialoge. Bei 123 axe-Läufen gab es keine gemeldeten Verstöße und 35 maschinell unentschiedene Regelprüfungen. Auch die Anleitung für den Serverbetrieb wurde bei allen vier Fenstergrößen geprüft.

## Build und Regressionen

TypeScript, Vite und der Maven-Build mit JDK 21 bestanden. Alle 174 Java-Tests liefen ohne Fehler oder Auslassungen. Beim ersten Paketvergleich fand die QS 38 überzählige Webdateien aus früheren Builds im JAR. Der neue Abgleich in [package.py](../packaging/package.py) wies diese Fassung vor dem Archivieren ab. Beim Neubau in einem leeren Build-Verzeichnis entfielen genau diese 38 Dateien. Alle übrigen Dateiinhalte im JAR waren bytegleich.

Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) prüfte unter anderem parallele Erstablagen, Remote-Cache, Monitoring, POM-Index, Katalog mit 2.500 Modulen, Auswirkungsanalyse, Webhooks, Freigaben und Konfigurationswechsel. 50 gleichzeitige Abrufe desselben noch nicht gespeicherten Testobjekts führten zu einem HTTPS-Abruf an der Quelle. Alle 50 Antworten stimmten. Der anwendungsweite Browsertest und der Beginn der Regressionen liefen vor der Bereinigung der veralteten Webdateien.

Die zeitgesteuerte Bereinigung wurde tatsächlich ausgeführt. Vor dem Dienstneustart wurden 89 HTTP-Antworten und nach dem Neustart 145 Antworten zur Wartung geprüft.

## Pakete

Die unabhängige Archivprüfung bestätigte 1.831 Manifestpositionen unter Windows und 1.305 unter Linux einschließlich 159 Verknüpfungen. Beide Archive enthalten dieselbe Anwendung mit der SHA-256-Summe `e20fb1bdc334be7fadd79b6f9fdd8358f6c9da340ad500c56a0e0f7b01f4c69e`, genau 39 Webdateien und 14 Dateien unter `docs/`. Auch die beiden CLI-Startskripte und die Linux-Ausführungsrechte wurden geprüft.

## Windows

Die [Signaturprüfung](../qa/release-signature.mjs) und elf [negative Installationsfälle](../qa/signed-update.mjs) bestanden. Der Installer wies die ungültigen Pakete ohne Installationsreste ab.

Mit dem entpackten Paket und seinem Server liefen in PowerShell `ping`, `upload`, `info`, `download` und `search` auf einer isolierten Datenbank. Die Optionen für Adresse und Benutzer wurden explizit übergeben, das Passwort ausschließlich über die Umgebung. Die lokale Testdatei lag in einem Verzeichnis mit Leerzeichen. Alle 32.768 Bytes stimmten nach dem Download überein. Die Repository-Liste und die drei GAVC-Ausgabeformen wurden mit echten Antworten gegen die OpenAPI-Schemata validiert. Der Portaltest bestand mit dem bereinigten Paket erneut bei vier Bildschirmgrößen und zwölf axe-Läufen ohne Befund.

Der [Pakettest](../qa/package.mjs) bestätigte Neuinstallation, Start über `DepotService.exe` im Konsolenmodus und über `Jarbor.cmd` sowie das signierte Update von 3.8.0 auf 3.9.0 nach Ablehnung des falschen Prüfschlüssels. Die übernommenen POMs, Pfadrechte und Abhängigkeitsgraphen wurden vor und nach einem Dienstneustart geprüft. Die separate Rücksicherung auf 3.8.0 bestand. Die vollständige Folge von 27 Prozessen und 29 HTTP-Prüfungen bestand auch mit dem ausgelieferten `Jarbor-CLI.cmd` und dem JAR aus dem Paket.

Beim [Wiederanlauf](../qa/restart.mjs) dauerte es vom geplanten Stopp bis zum prüfsummenbestätigten Abruf 6,868 Sekunden. Nach dem erzwungenen Abbruch des Java-Kindprozesses waren es 7,410 Sekunden einschließlich des kontrollierten Stopps des Testclusters durch das Testwerkzeug. Das Testartefakt war in beiden Fällen vollständig. Dies sind Einzelmessungen und kein Nachweis für einen unbeaufsichtigten Wiederanlauf.

## Linux

Die vom Netz getrennte Debian-12-VM startete in QEMU mit einer emulierten CPU und 3.4.0. Der unabhängige Prüfer bestätigte die Testsignatur und Prüfsumme vor dem Dienststopp und beim direkten Update auf 3.9.0. Die temporären Dateien der Prüfung lagen wegen des begrenzten Plattenplatzes in `/dev/shm`. Das Update prüfte die letzte Sicherung und behielt die vorherigen Programmdateien bei.

Nach dem Update lief der Dienst auf Port 8181 als Benutzer `depot`. systemd meldete `active`, `enabled` und `NRestarts=0`. Anmeldung, Wartungspläne, Sicherung und SHA-256 des Bestandsartefakts wurden vor und nach dem Update geprüft. Die erweiterte Suche, die JAR-Auswahl und die Herkunftsangaben stimmten. Die über HTTP geladene Portaldatei war bytegleich mit der Datei im Paket.

Das installierte Skript `/opt/depot/jarbor-cli` fand mit `search` das übernommene Modul `org.qa:restart`. Anschließend lud `download` mit vorgegebener SHA-256-Summe das 32.768 Byte große Artefakt in ein separates Arbeitsverzeichnis. Sowohl die JSON-Ausgabe als auch der unabhängig berechnete Datei-Hash bestätigten den ursprünglichen Inhalt. Der Dienst stoppte erfolgreich ohne verbleibende PostgreSQL-PID-Datei. Danach fuhr die VM herunter. Der Systemstart erfolgte mit 3.4.0, der anschließende Dienststart mit 3.9.0 innerhalb desselben Systemstarts.

## Grenzen

GitHub Actions wurde nicht gestartet. Für eine [Betriebsabnahme](Betriebsabnahme.md) fehlen weiterhin der Test des registrierten Windows-Diensts mit Rechnerneustart, ein natives Linux-Zielsystem, die Klärung früherer [JVM-Abstürze bei mehrthreadiger QEMU-Emulation](QS-3.4.0.md#linux), Dauerlast im Zielnetz, eine vollständige manuelle Kontrast- und Screenreaderprüfung und die Signatur mit dem Freigabeschlüssel.
