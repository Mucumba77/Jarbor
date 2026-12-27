# Jarbor 3.2.0 · Prüfbericht zum Monitoring

[Messverfahren und Prometheus](Monitoring-API.md) · [OpenAPI](OpenAPI-3.2.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS-3.2.0.txt)

## Einordnung

Lokaler Teststand für Windows und Linux. Die dauerhafte Historie enthält Stichproben. Sie kann kurze Ereignisse zwischen zwei Beobachtungen übersehen. Ein vollständiger Ausfall von Jarbor muss deshalb zusätzlich von außen erkannt werden. Die drei neuen Warnungen sind anfangs ausgeschaltet. Für den Einsatz im eigenen Netz sind passende Grenzen, Lasttests, ein echter 30-Tage-Betrieb und die produktive HTTPS-Strecke mit Prometheus noch zu prüfen.

## Dienst und Datenbank

- Web-Build und `mvn clean verify` mit JDK 21 bestanden. 152 Java-Tests ohne Fehler oder ausgelassene Tests. Neue Fälle prüfen die UTC-Intervallgrenzen, den Unterschied zwischen Messlücke und Nullwert, exakte Warnschwellen sowie das gemeinsame Zeitfenster für Anfragen und Fehler.
- Auf einer isolierten Windows-Instanz mit PostgreSQL hat die QS 126 bestehende Monitoring-Prüfungen sowie 84 HTTP-Prüfungen vor und 14 nach einem JVM-Neustart ausgeführt. Der lokale Durchlauf der GitHub-Workflow-Schritte ergab für die beiden neuen Phasen 90 und 20 Antworten. Die Anzahl hängt von den Warteabfragen bis zur nächsten Messung ab.
- Geprüft wurden anonyme und eingeschränkte Zugriffe, Sitzungsschutz, zulässige und unzulässige Zeiträume, doppelte `range`-Angaben, fehlende Messwerte, Maxima, neue Schwellen, alte PUT-Anfragen, überholte Revisionen und Warnungen von der Auslösung bis zur erneuten Meldung nach Behebung. Zusätzliche Abfragen erhöhten den gemessenen HTTP-Verkehr nicht.
- Für die Aufbewahrung wurden in einer Wegwerfinstanz 31 Tage Testdaten im 30-Sekunden-Abstand mit einer absichtlichen Lücke eingespielt. Nach der nächsten planmäßigen Speicherung blieben 86.388 Beobachtungen im Zeitfenster. Das ist ein Test mit künstlichen Zeitstempeln.
- Prometheus 3.5.0 unter Windows hat mit lokaler Basic-Anmeldung über Loopback 25 Jarbor-Metriken eingelesen. `promtool` prüfte die Testkonfiguration. Die Abfragen von `up` und `depot_up` ergaben jeweils 1. Geprüft wurden auch die Zeitangabe in Sekunden, die aktiven Meldungen, die Anfragen der letzten fünf Minuten und der Gesamtzähler.

## Bedienung

Chrome prüfte die neue Oberfläche bei 1440 × 940, 768 × 1024, 390 × 844 und 320 × 700 Pixeln. Geprüft wurden Intervallwechsel, ein simulierter HTTP-503-Fehler mit erneutem Laden, alle sieben Messgrößen, Tastatursteuerung, Tabelle, ungültige Grenzwerte, Speichern, Sprung von der Meldung zum Messwert, Fokus und beide Kopierfunktionen. Der Test fing den kopierten Text im Browser ab. Die echte Systemzwischenablage blieb unverändert. Axe meldete in den geprüften Bereichen keine Verstöße gegen die ausgewählten WCAG-Regeln. Eine manuelle Screenreader-Prüfung steht aus.

Der seitenübergreifende Tastaturtest zeigte bei 1366 und 320 Pixeln Fokusverluste auf drei nachgeladenen Seiten und im Ladedialog des Uploads. Die Korrektur setzt den Fokus beim Einblenden der Überschrift, solange er nicht bereits bei einem Bedienelement im Inhalt liegt. Im Ladedialog des Uploads erreicht Tab die Schaltfläche „Abbrechen“. Nach der Korrektur prüfte `node qa/experience-browser.mjs` alle 18 Seiten in beiden Breiten. 36 Seitenaufrufe, 60 Dialoge und 115 axe-Läufe lieferten keine bestätigten Befunde. Bei 32 Einzelprüfungen blieben Kontrast oder die Übereinstimmung von sichtbarer und zugänglicher Beschriftung maschinell unentschieden.

Die bisherigen Monitoring-Abläufe einschließlich Quittierung, Quoten und Fehlerdiagnose liefen bei 1440 × 900, 390 × 844 und 320 × 680 Pixeln. Die folgenden Bilder stammen vom Testserver. Im Diagramm sind künstliche Messwerte enthalten. Für die vollständige mobile Prometheus-Abbildung wurde die Höhe nach der Prüfung auf 1100 Pixel erhöht.

[Verlauf](3.2/1440-verlauf.png) · [Grenzwerte](3.2/1440-grenzwerte.png) · [Tabelle](3.2/768-tabelle.png) · [Prometheus](3.2/768-prometheus.png) · [Verlauf mobil](3.2/390-verlauf.png) · [Messlücke](3.2/320-verlauf.png) · [Prometheus mobil](3.2/390-prometheus.png)

## Regression und Pakete

Die lokale Ausführung der Workflow-Schritte prüfte parallele Erstablagen, 95 HTTP-Anfragen an Remote-Quellen, Neustart der Indexierung, Katalogsuche, 186 HTTP-Prüfungen zur Auswirkungsanalyse, 14 Aufrufe des CI-Profils, 246 HTTP-Prüfungen mit 14 signierten HTTPS-Übertragungen, 211 HTTP-Prüfungen zu geschützten Freigaben und 108 zur Systemkonfiguration. 50 gleichzeitige Abrufe einer neuen Release-Datei führten zu einem Abruf an der Quelle. Der Lauf enthielt keinen Vergleich mit einer externen Artifactory-Instanz.

Die OpenAPI-3.0.3-Datei wurde mit `openapi-spec-validator` geprüft. Sie beschreibt 65 Pfade mit 73 direkten Operationen. Die unabhängige Archivprüfung bestätigte beide SHA-256-Werte und die internen Manifeste mit 1.819 Windows- und 1.293 Linux-Positionen einschließlich 159 symbolischer Links. Die enthaltene JAR, alle 35 Webdateien, das Datenbankschema, die Anleitungen und die Startdateien wurden abgeglichen. Der Signaturtest nutzte temporäre Schlüssel. Die bereitgestellten Archive sind unsigniert.

### Windows

Frischinstallation, erneuter Start mit `DepotService.exe` im Konsolenmodus und Start über `Jarbor.cmd` bestanden. Für den Wechsel von 3.1.0 auf 3.2.0 wurden eigene Grenzen für Heap und HTTP-Fehler gespeichert. Nach Update und erneutem Start blieben die Grenzwerte und ihre Revision erhalten. Die drei neuen Felder waren ausgeschaltet. Bestehende Pfadrechte, POMs, Build-Nachweise, frühere Abrufe, Prüfplan und Integritätsberichte waren weiterhin verfügbar. Der Rückweg über eine separate Rücksicherung auf 3.1.0 gelang. Ein Windows-Rechnerneustart war nicht Teil des Tests.

### Linux

In einer isolierten Debian-12-VM mit QEMU-TCG ohne Netzwerkkarte wurden das Linux-Paket mit `./jarbor/setup install /opt/depot` und der Dienst mit `/opt/depot/service install` installiert. Ein lokaler Testadministrator setzte die Warnschwelle auf eine HTTP-Anfrage in fünf Minuten. Nach der Warnung und einer gespeicherten Beobachtung erfolgte ein Neustart mit `systemctl restart depot`. Die neue Startzeit, die erhaltene Schwelle, der frühere Messpunkt und die Prometheus-Ausgabe wurden geprüft. Der Dienst lief als `depot` mit `ActiveState=active` und `NRestarts=0`. Die VM wurde danach heruntergefahren.

Der VM-Lauf verwendete den Build vor der abschließenden Fokuskorrektur. Für die neu gepackte Version wurden alle 448 JAR-Einträge außerhalb des statischen Webverzeichnisses auf identischen Inhalt geprüft. Die letzte UI-Fassung wurde unter Windows im Browser geprüft. Das finale Linux-Archiv wurde unabhängig verifiziert und nicht erneut in der VM gestartet.

## Wiederholung

1. Frische, isolierte Instanz mit eingebettetem PostgreSQL, JDK 21, Node 24, Chrome, `playwright-core` und `axe-core` verwenden. Jarbor nur an `127.0.0.1` binden und ein lokales Administratorkonto mit Testdaten anlegen. Ausschließlich für diesen Test im Testprozess `DEPOT_QA_FIXTURE=1`, `DEPOT_URL`, den absoluten `DEPOT_DATA`-Pfad, `DEPOT_USERNAME` und `DEPOT_PASSWORD` setzen.
2. Ohne weitere Clients `node qa/monitoring-history.mjs prepare` ausführen, Jarbor vollständig beenden und mit demselben Datenordner starten. Anschließend `node qa/monitoring-history.mjs restart` ausführen. Bis zur zweiten Phase bleibt eine niedrige Anfrageschwelle aktiv.
3. Für die Oberfläche nacheinander `node qa/experience-browser.mjs`, `node qa/monitoring-history-browser.mjs` und `node qa/monitoring-browser.mjs` ausführen. Der zweite Lauf erstellt Aufnahmen unter `tmp/monitoring-review`. Der dritte hinterlässt absichtlich Testdaten. Die künstlichen Langzeitdaten sind für die Browserprüfung optional.
4. Für den externen Abruf `PROMETHEUS_HOME` auf das absolute Verzeichnis der vertrauenswürdigen Programme `prometheus` und `promtool` setzen und `node qa/prometheus.mjs` starten. Der Test verwendet nur Loopback und ein eigenes temporäres Datenverzeichnis.
5. Für die Paketprüfung `node qa/package.mjs <entpacktes-3.2-Paket>` ausführen. Für das Update den entpackten 3.1-Paketordner als zweites Argument angeben. Eigene lokale Testports und Datenordner verwenden.
