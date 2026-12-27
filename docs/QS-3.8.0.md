# Jarbor 3.8.0 · Prüfbericht zum Entwicklerportal

[Bedienung](Entwicklerportal.md) · [OpenAPI](OpenAPI-3.8.json) · [Prüfsummen](../release/SHA256SUMS-3.8.0.txt) · [Roadmap](Roadmap.md)

**Lokaler Teststand.** Die Prüfungen liefen mit eigens angelegten Benutzern, Repositories und Testdaten in isolierten Instanzen. Die Archive sind unsigniert. Signaturprüfungen und Installationen verwendeten temporäre Testschlüssel.

## Einstieg und Projektauswahl

Der [Portaltest](../qa/portal38.mjs) bestand 45 HTTP-Prüfungen einschließlich Testdaten. Die QS prüfte die beiden Einstiege über die Projekteinrichtung und die Dateidetails sowie den direkten Aufruf über die Hauptnavigation. Das Portal nutzt die vorhandene Übersicht, die JAR-Suche und die Dateidetails. Neue Serverberechtigungen oder ein Datenbankschema waren dafür nicht erforderlich.

| Prüfung | Beobachtung |
| --- | --- |
| Quellen und Rechte | Nicht sichtbare Repositories, deaktivierte Quellen und Pfade außerhalb der erteilten Berechtigung standen für die Auswahl nicht zur Verfügung. Lesezugriff, kurzzeitige Freigabe und Rechteentzug wurden mit einem eigenen Testkonto geprüft. |
| Virtuelle Gruppe | Zwei physische Repositories enthielten unter demselben Pfad unterschiedliche Bytes. Die nachrangige Datei wurde für die Vorlage über die virtuelle URL abgewiesen. |
| Verlinkte JAR | Nach fehlerhaftem Link oder abweichender Prüfsumme wurde die Vorlage gesperrt. Die Wiederholung nach simuliertem HTTP 503 funktionierte. |
| Koordinaten | Die Auswahl einer Quellen-JAR behielt den Classifier. Bei einem zeitgestempelten Snapshot enthielt das Beispiel die Basisversion. |
| Zugang | Lokale Konten verwenden standardmäßig den eigenen Namen und einen Verweis auf DEPOT_PASSWORD. Der technische Zugang verwendet DEPOT_TOKEN. Eine simulierte Firmenanmeldung bot ausschließlich die technische Variante an. Die QS prüfte für dieses Szenario die Oberfläche, keinen externen Identitätsanbieter. |
| Veröffentlichungen | Eigene Vorlagen für Release-, Snapshot- und gemischte lokale Ziele. Für das geschützte Testziel blieb die direkte Veröffentlichung trotz Schreibrecht gesperrt. Die Oberfläche verwies auf die Freigabe unter Builds. |

Ein zusätzlicher isolierter Test der Vorlagenfunktionen prüfte 48 unzulässige Eingaben in vier Koordinatenfeldern, mehrdeutige Gradle-Versionen, das Repository `central`, technische Zugänge, identische Kopien und abweichende Prüfsummen. Für den Repository-Schlüssel `central` verwenden Maven-Server und Projekt die ID `jarbor-central`.

## Prüfung der heruntergeladenen Dateien

Der Browser verglich Kopiertext und Downloads mit der Vorschau. Anschließend wurden die sechs heruntergeladenen Dateien für Lesen und Veröffentlichen in zwei neue Verzeichnisse kopiert. Für die Funktionsprüfung wurde eine frische Jarbor-Instanz mit denselben Repository-Namen, dem gleichen Testbenutzernamen und einem neuen, ausschließlich zur Laufzeit bereitgestellten Passwort eingerichtet.

Maven 3.9.9 und Gradle 8.14.3 liefen mit JDK 21 unter Windows. Beide verwendeten separate Arbeitsverzeichnisse und lokale Paketablagen. Maven konnte für Werkzeuge auf den vorhandenen Plugin-Cache zurückgreifen. Die neu erzeugte Test-JAR enthielt eine eindeutige Testkennung. Die Quell- und Ziel-Repositories lagen auf der Loopback-Adresse des Testservers.

| Werkzeug | Abruf | Veröffentlichung |
| --- | --- | --- |
| Maven | `mvn -s settings.xml dependency:resolve` lud die JAR. Der Bytevergleich mit dem Testobjekt bestand. | `mvn -s settings.xml deploy` erzeugte einen neuen Snapshot im gewählten Ziel. |
| Gradle Kotlin | `gradle resolveJarbor` lud dieselbe JAR. Auch hier stimmten die Bytes überein. | `gradle publish` veröffentlichte einen weiteren Snapshot. |

Beim ersten Versuch meldete Maven mit `dependency:tree` einen erfolgreichen Lauf, obwohl lediglich die POM im neuen Cache lag. Daraufhin wurde der vorgeschlagene Befehl auf `dependency:resolve` geändert. Alle vier Prüfungen wurden mit dem finalen JAR und den daraus heruntergeladenen Dateien wiederholt. Die Beispielprojekte belegen den direkten Bezug von `com.firma.versand:paket-client:4.1.0` und die Veröffentlichung von `com.example:jarbor-demo:1.0.0-SNAPSHOT`. Eigene Mirror-Einstellungen, Firmen-Proxys und externe Identitätsanbieter waren an diesem Test nicht beteiligt.

## Darstellung und Bedienung

[Maven](3.8/1440-maven.png) · [Gradle Kotlin](3.8/1440-gradle.png) · [Veröffentlichung am Tablet](3.8/768-publizieren.png) · [Telefon](3.8/390-gradle.png) · [Langer Dateiname](3.8/320-lang.png)

Design und UI/UX begutachteten die Ansichten bei 1440 × 900, 768 × 1024, 390 × 844 und 320 × 680 Pixeln. Nach der ersten Runde wurden der mobile Sprung zur Vorlage, der Ordnerlink, der Freigabehinweis und die Markierung der Abhängigkeit im Code ergänzt. Weitere Browserprüfungen mit verzögerten simulierten Antworten bestätigten, dass alte Suchergebnisse und Dateidetails nach Repository-, Such- oder Berechtigungswechsel verworfen werden.

In 13 axe-Läufen des Portals wurden keine Verstöße gemeldet. Neun Farbkontrastprüfungen der scrollbaren Codeansicht blieben automatisch unentschieden. Für die ergänzend geprüften CSS-Farbpaare des Codes lag das geringste Kontrastverhältnis bei 7,31 zu 1.

## Build und Regression

TypeScript, Vite und Maven `clean verify` mit JDK 21 bestanden. Alle 171 Java-Tests liefen ohne Fehler oder Auslassungen. OpenAPI wurde mit openapi-spec-validator geprüft. Echte Antworten der Endpunkte für Übersicht und Dateidetails entsprachen den neuen Teilschemata.

Die lokale Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) deckte unter anderem Remote-Cache, paralleles Veröffentlichen, Monitoring, POM-Index, einen Katalog mit 2.500 Modulen, Auswirkungsanalyse, CI-Vertrag, Webhooks, Freigaben, Konfigurationswechsel und zeitgesteuerte Wartung ab.

Der [anwendungsweite Browsertest](../qa/experience-browser.mjs) umfasste 40 Seitenaufrufe und 64 Dialoge. In 123 Läufen meldete axe keine Verstöße. 37 Kontrast- und Beschriftungsprüfungen blieben maschinell unentschieden. Die Zusatzprüfung lokalisierte die beiden unklaren Beschriftungen beim Laden der Benachrichtigungsglocke. Sichtbar war „…“, der zugängliche Name lautete „Benachrichtigungen“. Der geprüfte Hilfetext des Entwicklerportals bei 320 Pixeln hatte laut Browserfarben 7,40 zu 1 Kontrast. Eine vollständige manuelle Abnahme steht aus.

Die zusätzlichen Browserprüfungen für Serverbetrieb, Artefaktverwaltung, Maven-Suche, erweiterte Suche, Modul-Explorer und Abhängigkeitsgraph bestanden ebenfalls. Für die drei letztgenannten Funktionen meldeten zusammen 37 axe-Läufe keine Verstöße oder offenen Prüfungen.

## Paketprüfung

Die unabhängige Archivprüfung bestätigte die SHA-256-Werte und Manifeste mit 1.829 Einträgen unter Windows und 1.303 unter Linux. Beide Archive enthalten das getestete JAR mit 39 Webdateien und je 13 Dateien unter `docs/`. Die Prüfung umfasste auch die Ausführungsrechte und 159 Linux-Verknüpfungen. Der [Signaturtest](../qa/release-signature.mjs) und elf [negative Installationsfälle](../qa/signed-update.mjs) bestanden.

## Windows

Der [Pakettest](../qa/package.mjs) bestätigte die Neuinstallation, den Start über `DepotService.exe` im Konsolenmodus und über `Jarbor.cmd`, die Abweisung eines falschen Prüfschlüssels und das signierte Update von 3.7.0 auf 3.8.0. Vor und nach einem Neustart lieferten die übernommenen POMs unter eingeschränktem Pfadrecht den erwarteten Abhängigkeitsgraphen mit passenden SHA-256-Werten. Auch die separate Rücksicherung auf 3.7.0 bestand.

Beim [Wiederanlauf](../qa/restart.mjs) dauerte es vom geplanten Stopp bis zum bestätigten Abruf 5,435 Sekunden. Nach dem erzwungenen Abbruch des Java-Kindprozesses waren es 5,712 Sekunden einschließlich des kontrollierten Stopps des Testclusters durch das Testwerkzeug. Das bestätigte Artefakt blieb jeweils unverändert. Die Einzelmessungen erlauben keine Aussage über einen unbeaufsichtigten Wiederanlauf.

## Linux

Die vom Netz getrennte Debian-12-VM startete in QEMU mit einer emulierten CPU und 3.4.0. Der unabhängige Prüfer bestätigte Testsignatur und Prüfsumme vor dem Dienststopp und beim direkten Update auf 3.8.0. Seine temporären Dateien lagen wegen des begrenzten Plattenplatzes in `/dev/shm`. Die Installation prüfte die letzte Sicherung und behielt die vorherigen Programmdateien bei.

Nach dem Update lief der Dienst auf Port 8181 unter dem Benutzer `depot`. systemd meldete `active`, `enabled` und `NRestarts=0`. Anmeldung, Wartungspläne, Prüfsumme des übernommenen 32.768 Byte großen Artefakts, Sicherung und die erweiterte Suche wurden bestätigt. Die Übersicht, die JAR-Suche und die Dateidetails lieferten das erwartete Repository, die Maven-Koordinaten und den passenden SHA-256-Wert der ausgewählten Quelle. Die über HTTP geladene JavaScript-Datei des Portals stimmte per SHA-256 mit der Paketdatei überein.

Der Dienst stoppte erfolgreich und hinterließ keine PostgreSQL-PID-Datei. Danach fuhr die VM herunter. Der Betriebssystemstart erfolgte mit 3.4.0. Geprüft wurde der anschließende Dienststart mit 3.8.0 innerhalb desselben Systemstarts.

## Grenzen

Die [Betriebsabnahme](Betriebsabnahme.md) bleibt offen. Ausstehend sind ein registrierter Windows-Dienst mit Rechnerneustart, ein natives Linux-Zielsystem, die Klärung der [JVM-Abstürze unter mehrthreadiger QEMU-Emulation in 3.4](QS-3.4.0.md#linux), Dauerlast im Zielnetz, eine vollständige manuelle Kontrast- und Screenreaderprüfung und die Signatur mit einem echten Freigabeschlüssel. GitHub Actions und der Vergleich gegen einen externen Artifactory-Server wurden in diesem Durchlauf nicht ausgeführt.
