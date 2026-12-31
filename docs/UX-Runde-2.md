# Depot · Zweite Designrunde

Windows x64 (damals `release/UX-Runde-2/Depot-1.2.0-UX2-windows-x64.zip`) · Linux x64 (damals `release/UX-Runde-2/Depot-1.2.0-UX2-linux-x64.tar.gz`) · SHA-256 (damals `release/UX-Runde-2/SHA256SUMS.txt`) · [Prüfbericht](UX2-QS.md)

Die Vorschau basiert auf 1.2.0 und ergänzt die [erste Designrunde](UX-Rundgang.md). Die Bilder zeigen eine lokale Testinstallation mit Beispieldaten. Ein neuer Datenordner startet ohne diese Dateien und Builds.

## Start

Das Archiv in einen eigenen Ordner entpacken und in der Konsole unter Windows `Depot.cmd` oder unter Linux `./depot` starten. Die angezeigte lokale Adresse öffnen und ein Administratorkonto mit Benutzername und Passwort einrichten. Für den Test nur eine Instanz mit eingebettetem PostgreSQL gleichzeitig starten.

Ohne gesetztes `DEPOT_DATA` nutzt der Konsolenstart unter Windows `%LOCALAPPDATA%\Depot-UX2\data`, unter Linux `$XDG_DATA_HOME/depot-ux2/data` oder standardmäßig `~/.local/share/depot-ux2/data`. Ein vorhandenes `DEPOT_DATA` hat Vorrang. Für die Vorschau einen eigenen Testordner verwenden. Die Anleitung zur Dienstinstallation der regulären Ausgabe ist für diese Vorschau nicht vorgesehen.

## Übersicht

![Startseite mit Suche, Aufgaben und letzten Dateien](UX2/uebersicht.png)

Die Übersicht ist die Startseite nach der Anmeldung. Die Suche im dunklen Feld führt direkt in die Artefaktliste. Der Suchschlitz in der Kopfzeile öffnet weiterhin die globale Suche nach Aufgaben, Bereichen und Repositories über Strg+K.

- **Fragment suchen** mit `:portal:` für einen Teil der Artifact-ID oder `de.beispiel:portal:2.4` für mehrere Suchfelder. Über **Maven-Filter** lassen sich Gruppe, Artefakt, Version, Classifier und Dateiendung einzeln angeben.
- **Projekt verbinden** liefert die Konfiguration. **Datei hochladen** erscheint für beschreibbare aktive lokale Repositories. Aufgaben für Administrationskonten führen unter anderem zum Sicherungszeitplan. Aktive Warnungen rücken nach vorne.
- **Zuletzt gespeichert** öffnet die Dateidetails mit der erwarteten Prüfsumme. Ein Klick auf einen Build führt zum zugehörigen Bericht.

[Übersicht auf dem Smartphone](UX2/mobil-start.png)

## Verbindungen

![Virtuelle Gruppe und ihre Quellen in Suchreihenfolge](UX2/verbindungen.png)

Wähle die virtuelle Gruppe, über die dein Projekt Pakete bezieht. Die Liste zeigt die sichtbaren Quellen in ihrer Reihenfolge. Klicke auf eine Quelle, um zu sehen, in welchen Gruppen sie enthalten ist und an welcher Position. **Details** führt zur Konfiguration, **Artefakte** zum Inhalt. Die Auswahl ist als Link teilbar, Berechtigungen gelten für jeden Aufruf.

![Rückwärtsansicht einer lokalen Quelle](UX2/gruppen.png)

Die Karte zeigt die Konfiguration. Pfadregeln, deaktivierte Quellen und Snapshot-Metadaten beeinflussen den tatsächlichen Abruf. Bei einer konkreten Datei im Dialog **Virtuelle Zugriffe** prüfen. „Proxy aktiv“ beschreibt die Einstellung und enthält keine Aussage zur Erreichbarkeit.

## Abhängigkeiten

![Ein Maven-Modul mit seinen direkten Abhängigkeiten](UX2/abhaengigkeiten.png)

1. Über **Abhängigkeiten** eine POM nach Dateinamen, Pfad oder genauen Koordinaten wählen. Alternativ bei einer gespeicherten Datei mit zugehöriger POM **Abhängigkeiten anzeigen** öffnen.
2. Nach Namen, Koordinaten oder Scope filtern. **Ohne POM-Fundort** zeigt Einträge, zu denen kein sichtbarer Deskriptor gefunden wurde. Auf dem Smartphone lassen sich die Filter aufklappen.
3. Über **POM öffnen** dem gewünschten Fundort eine Ebene weiter folgen. Der Pfad oben führt zurück. Bereits besuchte Module sind als Rückverweis verlinkt. Unter **POM-Details** stehen Pfad, SHA-256 und Download bereit.

[Modulansicht auf dem Smartphone](UX2/mobil-module.png)

Depot liest die direkten Deklarationen der ausgewählten gespeicherten POM. Es berücksichtigt lokale Properties, Projektkoordinaten, die in der Datei genannten Elternkoordinaten und lokal verwaltete Versionen und Scopes. Profile, Parent-POMs, importierte BOMs, Versionsbereiche und Konflikte im vollständigen Build werden nicht aufgelöst. Die Ansicht zeigt die Ausschlüsse der jeweiligen Deklaration. Ein POM-Fundort sagt noch nichts über die zugehörige JAR aus. Maßgeblich für den tatsächlich verwendeten Stand bleibt der jeweilige Build. [Maven-Dokumentation zur Auflösung](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html)

### Schnittstelle

`GET /api/v1/artifacts/dependencies?repo=<physische-Quelle>&path=<URL-kodierter-Dateipfad>`

Die Antwort enthält `repo`, `path`, `sha256`, `groupId`, `artifactId`, `version`, `notes` und `dependencies`. Pro Abhängigkeit liefert Depot Koordinaten, `scope`, `type`, `classifier`, `optional`, `managed` für die lokal ergänzte Version, `exclusions`, `locations` und `more`. Der Ausgangspfad und die zugehörige POM müssen lesbar sein. Es gibt keine externen Downloads. Die Suche berücksichtigt nur sichtbare gespeicherte POMs. Pro Repository erscheint der zuletzt gespeicherte passende Deskriptor. Das Ausgangsrepository hat bei mehreren Fundorten Vorrang. Bis zu acht Fundorte werden ausgegeben, `more` weist auf weitere sichtbare Treffer hin.

Das Einlesen ist auf 2 MiB, 250 direkte Abhängigkeiten, 3.000 verwaltete Deklarationen sowie 100 Ausschlüsse pro Eintrag und 2.000 insgesamt begrenzt. Auch XML-Tiefe, Feldlängen und Platzhalterersetzung sind begrenzt. DOCTYPE, externe DTDs, Schemaabruf und XInclude sind deaktiviert. [JAXP-Sicherheitsleitfaden für Java 21](https://docs.oracle.com/en/java/javase/21/security/java-api-xml-processing-jaxp-security-guide.html)

Ein ungültiges Dokument führt zu HTTP 400, ein fehlender oder durch Pfadrechte verborgener Deskriptor zu 404, eine Überschreitung der Größen- oder Eintragsgrenzen zu 413.
