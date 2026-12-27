# Jarbor 3.1.0 · Prüfbericht zur Systemkonfiguration

[Einrichtung und Rücknahme](Systemkonfiguration-API.md) · [OpenAPI](OpenAPI-3.1.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS-3.1.0.txt)

## Ergebnis und Grenzen

Die neue Konfiguration wurde auf isolierten Testinstanzen geprüft. Bei bestehenden Installationen ist die Einrichtung über den Browser optional. Gespeicherte Werte werden erst beim nächsten Dienststart übernommen. Eine Vorschau prüft die lokale Konfiguration. Erreichbarkeit, tatsächliche Zustellbarkeit und Firmenanmeldung müssen mit den Zielsystemen geprüft werden.

**Die Produktionsabnahme steht weiter aus.** Der Dienstbetrieb unter dem vorgesehenen Windows-Dienstkonto mit Rechnerneustart, die vereinbarten Zeit- und Verlustziele, Langzeittests an repräsentativen Beständen, die Abnahme mit dem Firmenanbieter und dem externen Scanner sowie die Paketsignatur bleiben offen. Die ursprüngliche Installation und eine Übernahme von Altbeständen waren nicht Bestandteil dieser Prüfung.

## Systemkonfiguration

Der Integrationsteil des GitHub-Workflows wurde lokal unter Windows mit Java 21, Node 24 und dem eingebetteten PostgreSQL ausgeführt. Er verwendet für die Konfigurationsprüfung eine zweite, unabhängige Instanz. In diesem Lauf ergaben die drei Phasen zusammen **108 HTTP-Prüfungen**. Je nach Laufzeit der Sicherung kann die Zahl der Statusabfragen variieren.

| Phase | Anzahl | Geprüftes Verhalten |
| --- | ---: | --- |
| Vorbereiten | 77 | Berechtigungen, Sitzung und Herkunft, externe Vorgaben, Eingabefehler, überholte Revision, konkurrierende Übernahme, einmal gültige Vorschau, Zertifikat, verschlüsseltes Geheimnis, Historie und Sichtbarkeit des Ereignisses |
| Nach erstem Neustart | 21 | Aktiver OIDC- und Proxy-Stand, sichtbares Zertifikat, gesperrter direkter Upload, Sicherung mit aktivem PEM und ohne Konfigurationsverlauf, vorgemerkte Rücknahme |
| Nach zweitem Neustart | 10 | Ursprünglicher Schutz- und Anmeldestand, lokaler Zugriff, erfolgreiche Ablage und weiterhin vorhandener Verlauf mit der erwarteten letzten Revision |

Zwei Vorschauen mit derselben Ausgangsrevision führten zu genau einer erfolgreichen Übernahme. Die andere wurde mit HTTP 409 abgewiesen. Ein fremder Browser konnte das Ticket weder anwenden noch für die legitime Sitzung verbrauchen.

Die Offlineprüfung des Windows-Pakets akzeptierte die gültige Testkonfiguration und erkannte einen fehlenden Verbindungsschlüssel, eine über die Umgebung geänderte Client-ID und ein abweichendes gleichnamiges PEM-Profil. Der API-Test bestätigt, dass das OIDC-Geheimnis weder in den Antworten noch im Klartext in der Konfigurationsdatei enthalten war.

## Oberfläche

Der erste Administrator gelangte nach der Kontoanlage in den Assistenten und konnte ihn ohne Änderung der Vorgaben abschließen. Chrome prüfte bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln die vier Bereiche, Eingabeprüfung, Abbruch, Übernahme, Rücknahme, Revisionskonflikte, Tastaturfokus und axe-Regeln. Die Sichtprüfung umfasste 24 Aufnahmen. Auf kleinen Geräten zeigen einzelne Eingaben nur den gerade sichtbaren Ausschnitt. Die Änderungsvorschau bricht lange Werte um. Ein manueller Screenreader-Test steht aus.

[Assistent](3.1/1440-assistent.png) · [Netzwerk](3.1/390-netzwerk.png) · [Zertifikate](3.1/390-zertifikate.png) · [Firmenanmeldung](3.1/1440-firmenanmeldung.png) · [Freigaben](3.1/1440-freigaben.png) · [Vorschau](3.1/1440-vorschau.png) · [Vorschau bei 320 Pixeln](3.1/320-vorschau.png) · [Verlauf](3.1/1440-verlauf.png)

## Regression und Pakete

- Web-Build und `mvn clean verify` bestanden mit 149 Java-Tests ohne Fehler oder übersprungene Tests. Neue Tests decken unter anderem die Rangfolge externer Einstellungen, den auf 25 Einträge begrenzten Verlauf, konkurrierende und externe Änderungen sowie PEM-Prüfung ab.
- Die validierte OpenAPI-Spezifikation enthält 60 Pfade und 68 direkte Operationen. Die bestehenden Pfade bleiben erhalten.
- Der lokale Workflow prüfte parallele Erstablagen, 95 HTTP-Anfragen zu Remote-Quellen, Neustart der Indexierung, Katalogsuche, 191 HTTP-Prüfungen zur Auswirkungsanalyse, 14 Aufrufe des CI-Profils, 245 HTTP-Prüfungen mit 14 signierten HTTPS-Übertragungen und 211 HTTP-Prüfungen für geschützte Freigaben. Bei 50 gleichzeitigen Anfragen nach derselben neuen Datei wurde die Testquelle genau einmal abgerufen. Der Lauf enthielt keinen direkten Vergleich mit einer Artifactory-Instanz.
- Die beiden Archivprüfsummen und die vollständigen internen Manifeste wurden unabhängig berechnet. Windows enthält 1.818 Einträge, Linux 1.292 einschließlich 159 symbolischer Verknüpfungen. Die Server-JAR, alle 32 Dateien des Web-Builds, die README und die Konfigurationsanleitung wurden abgeglichen. Der Signaturtest verwendete temporäre Testschlüssel. Die bereitgestellten Archive sind unsigniert.

### Windows-Paket und Anmeldung

- Das geprüfte Paket wurde frisch installiert und von Version 3.0.0 auf 3.1.0 aktualisiert. Der Wechsel übernahm die Testdateien, Pfadrechte, Eigenschaften, POM-Daten, Builds, Prüfpläne und Berichte. Ein erneuter Start mit `Jarbor.cmd` gelang. Für den Rückweg startete Version 3.0.0 mit einer separaten Rücksicherung. Der Windows-Dienststarter lief im Konsolenmodus. Ein Neustart des Windows-Rechners gehörte nicht zum Test.
- Der Wiederanlauftest prüfte Webhook-Wiederholung und Rücksicherung bei erhaltener Ereignis-ID und Signatur. Der Freigabenachweis blieb mit der ursprünglichen Prüfrevision verbunden, die spätere Sperre wurde bewahrt.
- Weitere 103 HTTP-Prüfungen mit elf OIDC-Code-Austauschen gegen einen lokalen Testanbieter und 57 Prüfungen für Konten, Rollen und Sitzungen bestanden. Der OIDC-Test verwendete die bisherige Dienstkonfiguration, isolierte HTTPS-Endpunkte und eine simulierte Zustimmungsseite. Er belegt keine Anmeldung beim realen Firmenanbieter.
- Die bisherigen Browserabläufe bei 1440 × 900 und 390 × 844 Pixeln prüften Anmeldung, Upload, Suche, Download, Tokens, Benutzer, Rollen, Passwortwechsel und Abmeldung einschließlich der neuen Ersteinrichtung auf dem Desktop.

### Linux-Paket und systemd

In einer isolierten Debian-12-VM mit QEMU-TCG ohne Netzwerkkarte wurde das geprüfte Archiv über `./jarbor/setup install /opt/depot` installiert und der Dienst mit `/opt/depot/service install` eingerichtet. Das erste lokale Administratorkonto änderte die Gültigkeit auf 14 Tage und schützte `libs-release-local`. Bis zum Neustart galt weiter der bisherige Wert von 30 Tagen. Die Datei `settings.json` gehörte dem Dienstkonto `depot` und hatte den Modus `0600`.

Die Offlineprüfung als Dienstkonto und `systemctl restart depot` waren erfolgreich. Nach erneuter Anmeldung waren die vorgemerkte Revision, 14 Tage Gültigkeit und das geschützte Ziel aktiv. Der direkte Upload wurde mit HTTP 403 abgelehnt. Die Rücknahme erzeugte eine dritte Revision mit 30 Tagen als vorgemerktem Wert. Der Dienst war vor und nach dem angeforderten Neustart aktiv und meldete jeweils null automatische Neustarts. Auf Linux wurde die Rücknahme vorgemerkt. Die tatsächliche Aktivierung der Rücknahme beim zweiten Neustart wurde unter Windows geprüft.

## Wiederholung

1. Nur für diesen Test einen frischen Datenordner und eine isolierte lokale Instanz mit eingebettetem PostgreSQL, JDK 21, Node 24, Chrome, `playwright-core` und `axe-core` verwenden. Den Server mit `DEPOT_BIND=127.0.0.1`, `DEPOT_PORT=18561` und `-Djava.net.preferIPv4Stack=true` starten. Keine weiteren Werte des Einstellungsbereichs in der Dienstumgebung vorgeben.
2. Im Testprozess `JAVA_HOME`, `DEPOT_QA_FIXTURE=1`, `DEPOT_URL=http://127.0.0.1:18561`, den absoluten `DEPOT_DATA`-Pfad und dedizierte Testwerte für `DEPOT_USERNAME` und `DEPOT_PASSWORD` setzen. `node qa/settings-browser.mjs setup` erstellt das erste Konto. Alternativ für den reinen HTTP-Lauf vorab ein lokales Administratorkonto mit diesen Testwerten einrichten.
3. `node qa/settings.mjs prepare` ausführen, die Instanz stoppen und mit unveränderten Startparametern neu starten. `node qa/settings.mjs restart` ausführen und erneut starten. Danach `node qa/settings.mjs verify` und `node qa/settings-browser.mjs` ausführen.
4. Der Test hinterlässt absichtlich Repositories, Testkonten, Prüfdaten, eine Sicherung und den Konfigurationsverlauf im isolierten Datenordner. Die Instanz anschließend stoppen. Die Pakettests verwenden eigene Testverzeichnisse.
