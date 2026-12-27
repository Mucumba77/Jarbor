# Jarbor 3.0.0 · Prüfbericht zum Teambetrieb

[Einrichtung und API](Teamfreigabe-API.md) · [OpenAPI](OpenAPI-3.0.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS-3.0.0.txt)

## Ergebnis und Grenzen

Die neuen Funktionen wurden lokal mit Testkonten, synthetischen Maven-Artefakten, selbst erzeugten Prüfberichten und einem isolierten OIDC-Testanbieter geprüft. **Die Freigabe für den Produktivbetrieb bleibt offen.** Voraussetzung sind die Abnahme mit dem Firmenanbieter und dem gewählten Scanner, ein Windows-Diensttest unter dem vorgesehenen Dienstkonto mit Rechnerneustart, die vereinbarten Zeit- und Verlustziele sowie ein Langzeittest mit repräsentativen Beständen. Die Pakete sind unsigniert.

## Anmeldung und Rechte

- 103 HTTP-Prüfungen mit elf Code-Austauschen gegen einen lokalen HTTPS-Testanbieter. Playwright hat die echte Startantwort mit dem Cookie-Speicher des Browsers abgerufen und die Zieladresse im Browser separat geöffnet. Die Zustimmungsseite des Anbieters war simuliert. Der automatische Wechsel zum echten Firmenanbieter ist noch zu prüfen. Discovery, Token-Austausch, JWKS, PKCE, Nonce, Signaturprüfung und Jarbor-Sitzungen liefen über die tatsächlichen Schnittstellen.
- Falsche Identitätsnachweise, ungültige Zuordnungen und unvollständige Anmeldungen blieben ohne Rechte. Eine gültige Anmeldung ohne passende Gruppe entzog der vorherigen Sitzung den Zugriff. Bei gelöschter lokaler Gruppe blieb die alte Sitzung auch nach Neuanlage gesperrt. Änderungen an Pfadrechten wurden in der aktiven Sitzung wirksam.
- 154 HTTP-Prüfungen zum Berechtigungssystem und 180 zu Artefaktoperationen bestanden. Die lokale Anmeldung bleibt auch bei aktiviertem OIDC erreichbar. Änderungen allein beim Identitätsanbieter werden bei Neuanmeldung oder spätestens mit Ablauf der lokalen Sitzung wirksam.

## Freigabe und Wiederherstellung

- Der endgültige lokale CI-Lauf umfasste 211 HTTP-Prüfungen zur Freigabe. Die Zahl der Anfragen kann je nach bereits eingerichteten Zielen variieren.
- Zwei gleichzeitige Änderungen derselben Ausgangsrevision konnten sich nicht überschreiben. Ein neuer Prüfstand machte eine ältere Freigabevorschau ungültig. Eine manuelle Sperre blieb nach einem neuen Bericht erhalten. Das Aufheben der Sperre überstimmte keinen negativen Bericht.
- Ein abgelehntes POM verhinderte auch die Veröffentlichung des zugehörigen JAR. Bei gemeinsamer Freigabe stimmten die Bytes und die SHA-256-Werte beider Dateien in Quelle und Ziel überein. Die spätere Sperre derselben Binärdatei wirkte über zwei Builds hinweg. Die bereits publizierte Datei blieb weiterhin lesbar.
- Direkte Uploads, Prüfsummen-Deploy, Kopieren, Verschieben und Wiederherstellen ins geschützte Ziel wurden abgelehnt. Die Berechtigungsprüfung erläutert den erlaubten Weg über Builds. Im Papierkorb weist Jarbor auf gesperrte Wiederherstellungen hin.
- Sicherungsformat 6 bewahrt beide Prüfstände und die ursprüngliche Bindung an Prüfrevision, Zielinstanz und Richtlinie. Geprüft wurden auch unveränderte Dateibytes und der Sperrstand nach Neustart und Rücksicherung. Webhooks blieben nach der Wiederherstellung bis zur Aktivierung pausiert. Die Freigabekonfiguration und die OIDC-Umgebung müssen separat verwahrt werden.

## Gestaltung und Bedienung

Design und UI/UX haben die Ansichten bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln geprüft. Die automatisierten Chrome-Läufe umfassen Tastaturführung, sichtbaren Fokus, axe-Prüfungen, abweichende Prüfsummen, doppelte JSON-Schlüssel, Zielwechsel, Revisionskonflikte, Sperre, erneute Prüfung, Freigabe und Papierkorb. In der schmalen Vorschau sind alle drei Aktionen gleichzeitig erreichbar. Ein vollständiger manueller Screenreader-Test steht aus.

[Anmeldung](3.0/1440-anmeldung.png) · [Mobil anmelden](3.0/390-anmeldung.png) · [Prüfung](3.0/1440-pruefung.png) · [Bericht importieren](3.0/1440-import.png) · [Sperre](3.0/390-gesperrt.png) · [Freigabe](3.0/1440-freigabe.png) · [Vorschau bei 320 Pixeln](3.0/320-freigabe.png) · [Papierkorb](3.0/390-papierkorb.png)

## Suche und Last

20.000 synthetische Maven-Pfade mit gemeinsamem Blob wurden unter Windows per HTTP in 27,09 Sekunden eingetragen. Die Werte beruhen auf jeweils 20 Messungen nach vier Aufwärmaufrufen. Beide Ergebnisseiten mit 10.000 und 20.000 Treffern wurden auf die erste Seite mit zehn Einträgen begrenzt. Die Trefferzahl bezieht sich auf den vollständigen Suchbereich.

| Abfrage | Treffer | Median in ms | p95 in ms |
| --- | ---: | ---: | ---: |
| GAV exakt | 1 | 1,13 | 1,57 |
| Fragment der artifactId | 1 | 2,24 | 2,59 |
| Fragment mit Pfadrecht | 1 | 2,14 | 2,54 |
| Nicht freigegebenes Fragment | 0 | 2,15 | 2,62 |
| Gruppen- und Dateifilter mit Pfadrecht | 10.000 | 10,70 | 11,60 |
| Breite Suche als Administrator | 20.000 | 9,72 | 10,39 |

Ein 60-Sekunden-Lauf im ersten 3.0-Teststand vor den letzten UI- und Berechtigungshinweisen verarbeitete auf Loopback über HTTP 59.749 Anfragen bei 16 parallelen Arbeitern und einer Begrenzung auf 1.000 Anfragen pro Sekunde. Es gab keine Fehler. Median 6,50 ms, p95 13,98 ms, p99 20,81 ms. Das sind lokale Stichproben. Sie belegen weder ein Durchsatzmaximum noch das Verhalten unter Dauerlast.

## Paket- und Regressionstests

- Der Web-Build und `mvn clean verify` mit JDK 21 bestanden. 145 Java-Tests, keine Fehler oder übersprungenen Tests. Die OpenAPI-Spezifikation wurde mit `openapi-spec-validator` geprüft.
- Der JavaScript-Integrationsteil des GitHub-Workflows lief lokal unter Windows mit dem mitgelieferten PostgreSQL. Fünf Durchläufe mit je acht parallelen Erstablagen, 95 HTTP-Prüfungen zu Remote-Quellen, Unterbrechung und Fortsetzung der Indexierung, Katalogsuche, 188 HTTP-Prüfungen zur Auswirkungsanalyse und die 14 Aufrufe des CI-Profils bestanden. Bei 50 gleichzeitigen Anfragen nach einer neuen Release-Datei wurde genau ein HTTPS-Abruf an der Testquelle gezählt. Hinzu kamen 244 HTTP-Prüfungen und 14 signierte HTTPS-Übertragungen für die Integrationen. Es gab keinen Lauf auf GitHub und keinen direkten Vergleich mit Artifactory.
- Beide Archivprüfsummen und sämtliche Einträge der internen Manifeste wurden mit unabhängiger Berechnung geprüft. Windows umfasst 1.817 Einträge, Linux 1.291 einschließlich 159 symbolischer Verknüpfungen. Die Server-JAR und README stimmen mit dem Arbeitsstand überein. Alle 29 Dateien des Web-Builds wurden in der JAR abgeglichen. Der Ed25519-Test verwendete nur temporäre Testschlüssel.
- Der Windows-Updateversuch mit eingebettetem PostgreSQL übernahm den 2.9.0-Testbestand, die Pfadrechte, Builds, Eigenschaften, POM-Informationen, Prüfplanung und Historie. Der Rückweg startete die alte Version mit einer separaten Rücksicherung. Die separate Windows-Neuinstallation, Ersteinrichtung, erneute Anmeldung und der Start über `Jarbor.cmd` waren erfolgreich. Der Windows-Dienststarter lief im Konsolenmodus. Der Windows-Rechner wurde nicht neu gestartet.

### Linux mit systemd

Das geprüfte Linux-Archiv wurde in einer isolierten Debian-12-VM mit QEMU-TCG, drei virtuellen CPUs, 3 GiB Arbeitsspeicher und ohne Netzwerkkarte entpackt. Nach `./jarbor/setup install /opt/depot` und `/opt/depot/service install` lief Jarbor mit eingebettetem PostgreSQL unter dem Dienstkonto `depot`. In der Test-VM war `DEPOT_RELEASE_REPOS=qa-releases` als systemd-Umgebungsvariable gesetzt.

1. Lokales Konto einrichten und ein lokales Release-Ziel anlegen. Den direkten Upload ins geschützte Ziel lehnte Jarbor mit HTTP 403 ab.
2. Dieselben Testbytes in `libs-release-local` veröffentlichen, einen Build registrieren und den zunächst fehlenden Prüfstand feststellen. Einen gültigen Testbericht importieren, die Vorschau bestätigen und die veröffentlichten Bytes sowie die Prüfrevision prüfen.
3. Das gesamte Gastsystem mit `systemctl reboot` neu starten. Die Boot-ID wechselte. Der Dienst startete automatisch. Vor und nach dem Neustart meldete systemd `ActiveState=active`, `User=depot` und `NRestarts=0`.
4. Der erste erfolgreiche Readiness-Abruf nach dem Neustart lag bei 159,78 Sekunden Gastlaufzeit ab Boot. Anmeldung, unveränderte Zielbytes, Prüfstand, geschütztes Ziel und Freigabezahl wurden erneut geprüft. Die Zeit enthält den Start des emulierten Betriebssystems und das Abfrageintervall. Sie ist kein Leistungswert für native Hardware. Ein kontrollierter Neustart belegt kein Datenverlustziel bei Ausfall.
5. Die bereits freigegebene SHA-256 nach dem Neustart manuell sperren. Für einen zweiten Build mit anderem Maven-Pfad und identischen Bytes meldete Jarbor `blocked` und lehnte die Vorschau mit HTTP 409 ab. Die erste Veröffentlichung blieb bytegleich abrufbar.

## Prüfungen wiederholen

Ausschließlich eine entbehrliche, lokal eingerichtete Testinstanz mit frischem Datenordner und eingebettetem PostgreSQL verwenden. Die Skripte legen Testdateien, Repositories, Sicherungen und Builds an. JDK 21, Node 24, Chrome, `playwright-core` und `axe-core` bereitstellen. Die Browserpakete müssen für Node auflösbar sein. Tests nacheinander ausführen.

- Server und Tests verwenden `DEPOT_RELEASE_REPOS=qa-gate-local,qa-gate-ui-local`, `DEPOT_DENIED_LICENSES=GPL-3.0-only` und `DEPOT_SCAN_DAYS=30`. Den Server mit `DEPOT_BIND=127.0.0.1` und `DEPOT_PORT=18559` starten. Die Tests benötigen `DEPOT_QA_FIXTURE=1`, den absoluten `DEPOT_DATA`-Pfad, `DEPOT_URL=http://127.0.0.1:18559` und das lokale Testkonto in `DEPOT_USERNAME` und `DEPOT_PASSWORD`.
- Nur für den OIDC-Test `DEPOT_PRIVATE_HOSTS=localhost:18444`, `DEPOT_OIDC_ISSUER=https://localhost:18444/oidc`, `DEPOT_OIDC_ORIGIN=http://127.0.0.1:18559`, `DEPOT_OIDC_CLIENT_ID=jarbor-qa`, `DEPOT_OIDC_CERTIFICATE=oidc.pem`, `DEPOT_OIDC_GROUPS={"engineering":"qa-oidc"}` sowie ein frisches, ausschließlich für diesen Test verwendetes `DEPOT_OIDC_SECRET` für Anbieter und Server einrichten. Der Testempfänger hört nur auf IPv4. Für diesen Lauf den Server mit `-Djava.net.preferIPv4Stack=true` starten. `node qa/oidc.mjs` erzeugt das Zertifikat temporär. Keine TLS-Prüfung abschalten.
- `node qa/gates.mjs`, `node qa/gates-browser.mjs`, `node qa/permissions.mjs`, `node qa/artifacts.mjs`, `node qa/load.mjs` und `node qa/scale.mjs` gegen die lokale Testinstanz ausführen.
- `JAVA_HOME` auf JDK 21 setzen. Die Ports 18299, 18444, 55438 und 55439 müssen frei sein. Nach dem Stoppen `node qa/webhook-recovery.mjs release/Jarbor/postgres target/depot.jar` für Neustart und Sicherung ausführen. Für Windows jeweils `node qa/package.mjs <3.0-Paket> <2.9-Paket>` und `node qa/package.mjs <3.0-Paket>` mit entpackten Testpaketen verwenden.
