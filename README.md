# Jarbor 4.0.1

Eigenständiger Maven-Repository-Manager für Windows und Linux im internen Netz. Die Startpakete enthalten die deutsche Weboberfläche, Eclipse Temurin 21, den Spring-Boot-Server und PostgreSQL 17.12. Beim ersten Start entstehen ein eigener Datenbestand und vier leere Repositories. Dein erstes Konto legst du direkt im Browser an. Für externe Maven-Quellen, Webhooks und die optionale Firmenanmeldung muss der jeweilige Dienst erreichbar sein.

**[Download 4.0.1](https://github.com/Mucumba77/Jarbor/releases/tag/v4.0.1)** · [Wiki](https://github.com/Mucumba77/Jarbor/wiki) · [Handbuch im Quellcode](https://github.com/Mucumba77/Jarbor/tree/v4.0.1/docs/wiki) · [Windows](#unter-windows-starten) · [Linux](#unter-linux-starten) · [Erste Schritte](#erste-schritte) · [Roadmap auf GitHub](https://github.com/Mucumba77/Jarbor/blob/main/docs/Roadmap.md)

Jarbor bündelt eigene Maven-Artefakte und externe Quellen in virtuellen Repositories. Suche nach Maven-Koordinaten, prüfe die Herkunft eines Downloads und verfolge direkte und transitive Abhängigkeiten über die Weboberfläche.

## Aus dem Quellcode bauen

Mit JDK 21, Maven 3.9 und Node.js 24 samt npm im Suchpfad im Projektverzeichnis ausführen.

| System | Build mit Tests |
| --- | --- |
| Windows (PowerShell) | `.uild.ps1` |
| Linux | `sh build.sh` |

Die Skripte installieren die Webabhängigkeiten aus der Lockdatei und bauen den Server unter `target/depot.jar`. Die Startpakete mit Java und PostgreSQL entstehen separat über `packaging/package.py`.

## Lizenz

Jarbor 4.0 steht unter der [Apache License 2.0](LICENSE). Für mitgelieferte Drittsoftware gelten die jeweiligen Lizenztexte. Die Startpakete enthalten zusätzliche Hinweise im Verzeichnis `licenses` und in den Laufzeitverzeichnissen.

## Neu in 4.0.1

Dieses Wartungsupdate ergänzt den Schutz schreibender Browsersitzungen, prüft die Zielpfade bei der Wiederherstellung und vereinheitlicht die Seitengrößenprüfung für Aktivitäten und Abrufe. Lade nach dem Update die Oberfläche neu. [Release-Hinweise](https://github.com/Mucumba77/Jarbor/releases/tag/v4.0.1)

## Neu in 4.0

Der Server verwendet Spring Boot, Spring Security, Hibernate und Flyway. Beim Wechsel von 3.9.0 oder 4.0.0 müssen Programm und Daten getrennt gesichert sein. Vor dem ersten Start die Hinweise zur Datenübernahme und zur [Betriebsabnahme](docs/Betriebsabnahme.md) lesen. Teste das Update zuerst in einer getrennten Umgebung. Die Archive von 4.0.1 werden mit SHA-256-Prüfsummen und ohne externe Freigabesignatur ausgeliefert. Die signierten Setup-Befehle setzen eine separat signierte Distribution voraus.

## Kommandozeile

Im **Entwicklerportal → Jarbor CLI** kannst du Befehle für PowerShell und Linux kopieren. Die Pakete enthalten die CLI und die passende Java-Laufzeit. Du kannst einen Server prüfen, Repositories auflisten, Maven-Koordinaten suchen, Details abrufen und einzelne Dateien übertragen. Der Downloadbefehl aus den JAR-Details prüft auch die bei der Auswahl angezeigte SHA-256-Summe.

[CLI und Beispiele](docs/CLI.md) · [Betriebsabnahme](docs/Betriebsabnahme.md) · [OpenAPI-Teilbeschreibung aus 3.9](docs/OpenAPI-3.9.json)

<details>
<summary>Funktionsverlauf von 1.4 bis 3.8</summary>

## Neu in 3.8

Wähle im **Entwicklerportal** ein Repository und eine JAR. Du kannst direkt aus den Dateidetails einsteigen. Jarbor stellt dir vollständige Beispieldateien für Maven oder Gradle Kotlin zusammen. Kopiere sie in ein eigenes Verzeichnis oder lade sie dort herunter. Mit Schreibrechten auf ein lokales Ziel kannst du auch Vorlagen für Veröffentlichungen erzeugen. Das Portal führt keine Builds oder Uploads aus.

[Entwicklerportal und API](docs/Entwicklerportal.md) · [Prüfbericht](docs/QS-3.8.0.md) · [OpenAPI](docs/OpenAPI-3.8.json)

## Neu in 3.7

Öffne unter **Abhängigkeiten** eine Projekt-POM und wähle **Graph & Konflikte → Graph erstellen**. Klappe einen als **Verworfen** markierten Eintrag auf, um die beiden Pfade von der Projekt-POM bis zu den konkurrierenden Versionen zu vergleichen. Mit Profilen, Properties und Scope kannst du verschiedene Projektkonfigurationen prüfen. Jarbor verwendet dafür die lesbaren POMs im Bestand.

[Abhängigkeitsgraph und API](docs/Abhaengigkeitsgraph.md) · [Prüfbericht](docs/QS-3.7.0.md) · [OpenAPI](docs/OpenAPI-3.7.json)

## Neu in 3.6

Unter **Artefakte → Weitere Filter** kannst du zum Beispiel alle lokal gespeicherten Release-Dateien eines Ordners ab 10 MiB suchen. Kombiniere die Auswahl mit Dateiname, Speicherzeitraum, Maven-Koordinaten und Eigenschaften. Beim Wechsel zu **Maven-Module** gelten die gleichen Filter. Die neue Sortierung unterstützt die Reihenfolge nach Speicherzeit oder Name.

[Erweiterte Suche und API](docs/Erweiterte-Suche.md) · [Prüfbericht](docs/QS-3.6.0.md) · [OpenAPI](docs/OpenAPI-3.6.json)

## Neu in 3.5

Unter **Artefakte → Maven-Module** fasst Jarbor Dateien mit derselben Group-ID und Artifact-ID zusammen. Klappe ein Modul auf, um die gespeicherten Versionen und ihre physischen Repositories zu sehen. Über den Dateinamen öffnest du die Details. Mit dem Ordnersymbol wechselst du zu den übrigen Dateien. Die Suche und die Maven- und Eigenschaftsfilter gelten auch in der Modulansicht.

[Modul-Explorer und API](docs/Modul-Explorer.md) · [Prüfbericht](docs/QS-3.5.0.md) · [OpenAPI](docs/OpenAPI-3.5.json)

## Neu in 3.4

Unter **Serverbetrieb → Betriebsabnahme** findest du die aktuellen Serverdaten neben den noch zu prüfenden Punkten. Die herunterladbare Vorlage enthält leere Felder für Betriebsziele, Messwerte und Nachweise. Für Windows und Linux zeigt Jarbor außerdem die Befehle für signierte Installationen und Updates an.

Das vertrauenswürdige Offline-Setup prüft die Ed25519-Signatur, die erwartete Version und den SHA-256-Wert des Archivs für die eigene Plattform vor dem Entpacken. Ein neuer Test für den Wiederanlauf misst die Zeit bis zum erfolgreichen Download mit eingeschränkten Rechten. Lokal erzeugte Testpakete bleiben unsigniert.

[Signierte Pakete und Betriebsabnahme](docs/Betriebsabnahme.md) · [Prüfbericht](docs/QS-3.4.0.md) · [OpenAPI](docs/OpenAPI-3.4.json)

## Neu in 3.3

Unter **Wartung** sehen Administratoren die Zeitpläne für Sicherungen, Integritätsprüfungen und Bereinigungen zusammen mit den nächsten Terminen in der Serverzeitzone. Änderungen gelten auch auf den bisherigen Seiten. Sicherungen und Prüfungen lassen sich direkt starten. Zum endgültigen Löschen führt Jarbor zur Vorschau im Speicherbereich.

Die automatische Bereinigung ist bei einer Neuinstallation ausgeschaltet. Sie kann stündlich, täglich oder wöchentlich laufen. Bereits aktive stündliche Pläne bleiben beim Update erhalten. Der Verlauf zeigt bis zu 100 aktuelle Vorgänge und lässt sich nach Aufgabe und Ergebnis filtern.

Die Pakete enthalten die Wartungsanleitung und die OpenAPI-Datei. Der Prüfbericht, Bildschirmaufnahmen und weiterführende Dokumente sind im Quellprojekt verfügbar.

[Wartung und Zeitpläne](docs/Wartung-API.md) · [Prüfbericht](docs/QS-3.3.0.md) · [OpenAPI](docs/OpenAPI-3.3.json)

## Neu in 3.2

Unter **Monitoring → Messverlauf** kannst du die Höchstwerte der letzten Stunde, 24 Stunden, sieben oder 30 Tage vergleichen. Die Daten bleiben bei einem Neustart erhalten. Eine Schraffur markiert Zeiträume ohne Messung. Wähle die Messgröße und bewege den Zeiger über das Diagramm. Per Tastatur erreichst du die Werte mit den Pfeiltasten sowie Pos1 und Ende. Die Tabelle zeigt zusätzlich die Anzahl der Messungen je Intervall.

Unter **Grenzwerte** kannst du Warnungen für Prozess-CPU, Dauer der Datenbankabfrage und HTTP-Anfragen in fünf Minuten aktivieren. Der Wert 0 lässt die jeweilige Warnung ausgeschaltet. Bei einer Warnung führt **Im Verlauf ansehen** direkt zur passenden Messgröße.

Unter **Monitoring → Prometheus** findest du die Adresse und eine kopierbare Konfiguration. Verwende für den Netzwerkzugriff HTTPS und verwahre das Passwort getrennt von der Konfiguration. Der Endpunkt erfordert Administrationsrechte.

[Messverfahren und Prometheus](docs/Monitoring-API.md) · [Prüfbericht](docs/QS-3.2.0.md) · [OpenAPI](docs/OpenAPI-3.2.json)

## Neu in 3.1

Unter **Betrieb → Einstellungen** verwaltest du Netzwerk, Zertifikatsprofile, Firmenanmeldung und Freigaben. Nach dem Anlegen des ersten Administratorkontos öffnet sich die geführte Einrichtung. Du kannst alle Vorgaben beibehalten oder den Assistenten später erneut starten.

1. Änderungen prüfen. Die Vorschau zeigt bisherige und neue Werte sowie Auswirkungen. Externe Vorgaben bleiben gesperrt.
2. Speichern und den Dienst zum geplanten Zeitpunkt neu starten. Bis dahin gilt der aktive Stand.
3. Den aktiven Stand im Browser kontrollieren. Unter **Verlauf** kannst du einen früheren Stand erneut prüfen und als neue Revision speichern.

Bei einer unterbrochenen Einstellungsänderung kann im Datenverzeichnis eine Datei nach dem Muster `.settings-*.pending` verbleiben. Diese Datei zusammen mit der bisherigen Konfiguration aufbewahren. Beim Neustart gleicht Jarbor die Revision mit dem Audit der zugehörigen Datenbank ab. Bei einem Konflikt die Zuordnung von Datenbank und Objektverzeichnis prüfen. Die vorbereitete Datei weder löschen noch selbst in `settings.json` umbenennen. [Details zum Wiederanlauf](docs/QS-Transaktionen-4.0.md)

**Vor einer Rücksicherung** die Instanzkonfiguration separat sichern. `settings.json` enthält den Verlauf und gegebenenfalls verschlüsselte Zugangsdaten. Die Datei ist kein Bestandteil des regulären Datenarchivs. Der Start mit einer fehlenden Konfiguration kann Freigabeschutz und Netzwerkeinstellungen verändern.

[Einrichtung und Rücknahme](docs/Systemkonfiguration-API.md) · [Prüfbericht](docs/QS-3.1.0.md) · [OpenAPI](docs/OpenAPI-3.1.json)

## Seit 3.0

**Teststand für den Teambetrieb.** Lokale Anmeldung und normale Repositories funktionieren weiter wie bisher. Die Betriebsabnahme steht noch aus.

- **Firmenanmeldung** über einen konfigurierten OpenID-Connect-Anbieter. Ordne dessen Gruppen vorhandenen Jarbor-Gruppen zu. Änderungen an lokalen Rechten wirken bei der nächsten Anfrage.
- **Builds → Prüfung** zeigt externe Schwachstellen- und Lizenzberichte je SHA-256. Administratoren können Berichte importieren und eine Datei für weitere Freigaben sperren. Jarbor führt selbst keine Scans aus.
- **Geschützte Ziele** über `DEPOT_RELEASE_REPOS` festlegen. Diese lokalen Repositories nehmen Dateien ausschließlich über die Build-Freigabe an. Zuerst in ein separates Repository hochladen. Jede Ausgabe einschließlich POM braucht einen gültigen Bericht. Eine spätere Sperre lässt bestehende Downloads verfügbar.

[Einrichtung und Beispiele](docs/Teamfreigabe-API.md) · [Prüfbericht](docs/QS-3.0.0.md) · [OpenAPI](docs/OpenAPI-3.0.json)

## Seit 2.9

**Deine Pipeline soll auf neue Artefakte reagieren?** Gib zuerst den HTTPS-Host in `DEPOT_WEBHOOK_HOSTS` frei und starte Jarbor neu. Öffne als Administrator **Betrieb → Webhooks**, verbinde ein lokales Repository mit dem Empfänger und wähle **Test senden**. Ohne Freigabe sind keine Ziele eingerichtet.

- Neue und geänderte Dateien lösen bei einem erfolgreichen PUT ein signiertes Ereignis aus. Identische Uploads, Maven-Metadaten und Prüfsummendateien bleiben ausgenommen. Der Empfänger prüft die HMAC-Signatur und verarbeitet jede Ereignis-ID nur einmal.
- Die Ansicht zeigt die letzten 50 Ereignisse je Ziel. Du kannst einen Webhook pausieren und eine abgeschlossene Zustellung wiederholen. Nach einer Rücksicherung sind alle Webhooks pausiert.
- Das CI-Profil beschreibt 19 Aufrufe für Upload, Prüfsummen-Deploy, Abruf und Suche. Der Referenzvergleich mit Artifactory Self-Managed 7.146.25 ist als separater Test vorbereitet.

[CI-Profil und Webhooks](docs/Integrationen-API.md) · [Prüfbericht](docs/QS-2.9.0.md) · [OpenAPI](docs/OpenAPI-2.9.json)

## Seit 2.8

**Welche Projekte könnten von einer Änderung betroffen sein?** Öffne unter **Artefakte** die betroffene Maven-Datei und wähle **Auswirkungen prüfen**. Wähle bis zu sechs Projekt-POMs. Nach **Auswahl prüfen** siehst du die berechneten Treffer, Buildberichte zur konkreten Datei und die Projekte, deren Auflösung offenbleibt. Du kannst dieselbe Auswahl mit anderen Profilen, Maven-Properties oder einem anderen Scope erneut prüfen.

- Der Einstieg ist auch vor dem Verschieben und Löschen sowie beim Ersetzen eines vorhandenen Snapshots im Browser verfügbar. Bei einer ganzen Version bezieht sich die Analyse nur auf die geöffnete Datei.
- Die Anwendung berücksichtigt direkte und indirekte Abhängigkeiten sowie tatsächlich als Modellquelle gelesene POMs. Sie nutzt dafür ausschließlich lesbare, bereits gespeicherte Dateien. Ein leerer Bericht gibt keine Änderung frei.
- Die Weboberfläche bindet die Vorschau und Ausführung an die SHA-256 der Ausgangsdatei. Beim Snapshot-Upload erkennt Jarbor auch eine konkurrierende Änderung während der Übertragung.

[Anleitung und API](docs/Auswirkungsanalyse-API.md) · [Prüfbericht](docs/QS-2.8.0.md) · [OpenAPI](docs/OpenAPI-2.8.json)

## Seit 2.7

- **Monitoring → Leistung** zeigt offene, teilweise ausgewertete und fehlgeschlagene Projekt-POMs. Administratoren können die Auswertung aller Repositories pausieren und fortsetzen. Ein laufender Stapel von bis zu 64 POMs darf abschließen. Die Pause gilt auch nach dem Neustart. Neue Artefakte bleiben über ihre Koordinaten auffindbar.
- Die Cachequote berücksichtigt erfolgreiche Treffer und Abrufe von der Quelle. Offline- und veraltete Antworten erscheinen daneben. Die fünf langsamsten Abrufe ab einer Sekunde führen zur Diagnose. Das Zeitfenster umfasst höchstens 60 Minuten und die letzten 100.000 protokollierten Anfragen.
- Die Suche nach Maven-Koordinaten und Pfaden nutzt zusätzliche PostgreSQL-Indizes. Beim ersten Start werden sie im Hintergrund aufgebaut. Dafür zusätzlichen freien Speicher und vorübergehend mehr I/O einplanen. Das integrierte PostgreSQL verwendet `pg_trgm`. Auf externen Datenbanken bleibt die Suche auch ohne diese Erweiterung verfügbar. Jarbor installiert sie dort nicht.
- Gleichzeitige Uploads desselben neuen Inhalts unter verschiedenen Pfaden teilen sich die Datei auch unter Windows zuverlässig.

[Prüfergebnisse und Grenzen](docs/QS-2.7.0.md) · [Monitoring-API](docs/Monitoring-API.md) · [OpenAPI](docs/OpenAPI-2.7.json)

## Seit 2.6

**Depot heißt jetzt Jarbor.** Öffne unter Windows `Jarbor.cmd` und unter Linux `./jarbor` im entpackten Ordner. Wähle beim ersten Start **Administratorkonto anlegen**. Bei einer bestehenden Installation zuerst die [Updateanleitung](#update-und-rückkehr-zum-vorherigen-stand) beachten. Ein bereits eingerichtetes Konto gilt weiter.

- Repository-URLs, Konten, Gruppen und technische Tokens bleiben gültig. Maven- und Gradle-Konfigurationen können unverändert bleiben.
- Die Starter `Depot.cmd` und `./depot` starten dieselbe Anwendung. Die bisherigen Datenpfade, Dienstkennungen, `depot.jar`, `DEPOT_*` und `X-Depot-*` bleiben kompatibel. Ein bestehender Dienst kann den alten Anzeigenamen behalten. Nicht neu registrieren und das Datenverzeichnis nicht umbenennen.
- **Serverbetrieb** zeigt die Version und Startart. Die API unter `/api/v1/operations` nennt zusätzlich das Produkt und die plattformspezifische Dienstkennung. Diese Angabe bestätigt keine Registrierung im Betriebssystem.

## Maven-Auflösung seit 2.5

### Welche Version wählt Maven?

1. Öffne unter **Artefakte** eine Datei und wähle **Verwendung prüfen → Maven**. Suche die Haupt-POM des Projekts nach Namen, Pfad oder Maven-Koordinaten. Alternativ führt **Mit Maven prüfen** von einem direkten oder indirekten Verweis zur vorausgewählten POM.
2. Wähle den Klassenpfad und bei Bedarf Profile und Maven-Properties. Zum Beispiel aktiviert `betrieb` ein Profil und `!betrieb` deaktiviert es. Gib Properties einzeln als `name=wert` ein. Verwende keine Geheimnisse.
3. **Auflösung prüfen** ermittelt für diese Konfiguration die wirksamen Projektabhängigkeiten. Die Anzeige nennt die gewählte Version und den Scope, zeigt den Pfad und ermöglicht es, beteiligte POMs zu lesen. Öffne **Aufgelöste Abhängigkeiten**, um weitere Module des Klassenpfads zu prüfen.
4. Eine andere Versionsauswahl kann durch eine übergeordnete POM, eine importierte BOM, Versionsverwaltung oder Konflikte zwischen verschiedenen Pfaden entstehen. Eine fehlende benötigte POM führt zum Ergebnis **Auflösung unvollständig**. Ein solcher Befund ist keine Zusicherung, dass die Datei entbehrlich ist.

Der Reiter verwendet Maven Model Builder 3.9.16 und Maven Resolver 1.9.27. Die Berechnung erfolgt auf Anforderung für ein Ausgangsprojekt und die sichtbaren gespeicherten POMs einschließlich des Remote-Caches. Sie lädt nichts nach, startet keine Plugins und verwendet keine lokalen Maven-Einstellungen. Sie prüft Koordinaten und den Abhängigkeitsgraphen. Ob eine bestimmte JAR tatsächlich heruntergeladen wurde, lässt sich daraus nicht ableiten. Dafür stehen die Abrufdiagnose und die CI-Buildberichte bereit.

Der Dienst startet hierfür bis zu zwei kurzlebige Java-Prozesse mit jeweils maximal 192 MiB Java-Heap. Die ausgelieferte Java-Laufzeit genügt. Die Zeitgrenze je Prozess beträgt 30 Sekunden. Das Konto des Dienstes muss die mitgelieferte Java-Laufzeit starten können. Dateibasierte Profile und lokale Systempfade werden als unvollständig gemeldet. Automatische JDK- und Betriebssystemprofile beziehen sich auf die Laufzeitumgebung des Prüfprozesses.

## Verwendungsanalyse seit 2.3 und 2.4

### Wer verwendet diese Datei?

1. Öffne unter **Artefakte** eine Datei und wähle **Verwendung prüfen**.
2. Unter **Buildberichte** findest du gemeldete Abhängigkeiten mit gleicher Repository-Instanz, gleichem Pfad, gleicher Größe und SHA-256. Öffne einen Bericht, um den betreffenden Lauf zu prüfen. Ausgaben und Freigaben zählen hier nicht als Verwendung.
3. **POM-Deklarationen** zeigt die sichtbaren Projektdateien, die diese Maven-Koordinaten direkt anfordern. Jede POM zählt einmal, auch bei mehreren Scopes. Über **POM-Quelltext** kannst du prüfen, wo die Versionsangabe steht. Beim Wechsel auf eine neue Version müssen feste Versionsangaben angepasst werden.
4. **Transitiv** zeigt indirekt betroffene Projekte. Klappe **Abhängigkeitspfad** auf, um vom Projekt über jede Zwischenstation bis zur ausgewählten Datei zu gelangen. Jeder Schritt nennt den Scope des Verweises. Öffne den **POM-Quelltext** des Projekts oder einer Zwischenstation, um die Deklaration zu prüfen. Die Suche filtert das Ausgangsprojekt.
5. Vor **Löschen** oder **Verschieben** einer einzelnen Datei zeigt die Vorschau alle drei Trefferzahlen. Bei einer ganzen Version jeden relevanten Bestandteil separat prüfen. Auch ohne Treffer kann eine Änderung Abrufe unterbrechen.

Beispiel für einen Versionswechsel. Das Hafenportal verwendet den Routenplaner, der wiederum Seekarten benötigt. In der Verwendung der Seekarten findest du den Routenplaner direkt und das Hafenportal unter **Transitiv**. Prüfe die Versionsangabe im Routenplaner und teste danach auch das Hafenportal.

Jarbor zeigt je indirekt verweisender POM einen der kürzesten gefundenen Pfade mit zwei bis acht Schritten. POMs mit direktem Verweis erscheinen nur im direkten Ergebnis. Unterwegs zählen weitergegebene compile- und runtime-Abhängigkeiten. Optionale Abhängigkeiten sowie test und provided können nur den Anfang bilden. Ausschlüsse gelten für die folgenden Schritte. Der Hinweis **Untergrenze** kennzeichnet begrenzte Suchen.

Jarbor wertet gespeicherte Haupt-POMs im Hintergrund aus, auch nach einem Update oder einer Wiederherstellung. **Aktualisieren** zeigt den neuen Stand. Die Anzeige nennt offene, fehlgeschlagene und teilweise ausgewertete POMs. Nur lesbare Daten sind berücksichtigt. Eine Deklaration belegt keinen Abruf aus einem bestimmten Repository, keinen konkreten Snapshot-Build und keine transitive Auflösung. Weitere Grenzen sind nicht gemeldete Builds, Eltern-POMs, importierte BOMs, Profile und dynamische Versionen.

## POM-Quelltext seit 2.2

### Eine POM lesen und durchsuchen

1. Öffne **Abhängigkeiten**. Wähle **POM-Quelltext** in der Trefferliste, am Startmodul oder an einem Fundort. Auch unter **Artefakte** führt der gleichnamige Knopf in den Dateidetails zur passenden POM im selben Repository.
2. Suche mit **Strg + F** etwa nach `<dependency>` oder dem Namen einer Property. **Eingabe** führt zum nächsten Treffer, **Umschalt + Eingabe** zum vorherigen. Die Suche umfasst alle Seiten. Der Zeilenumbruch lässt sich umschalten.
3. Unter **Pfad und SHA-256** prüfst du die genaue Datei. **Quelltext kopieren** übernimmt den gesamten Text, auch bei mehreren Seiten. **Zurück** oder **Esc** führt zum Ausgangspunkt.

Jarbor zeigt gespeicherte POMs bis 2 MiB. Der Quelltext enthält die veröffentlichten Angaben einschließlich Kommentaren und Platzhaltern. Externe Verweise werden nicht aufgerufen. Ist die Datei seit der Auswahl ausgetauscht worden, öffne sie nach dem Aktualisieren erneut.

## Moduldateien und Navigation seit 2.1

Die dunkle Oberfläche ist jetzt der Standard. Unter **Übersicht** findest du die Artefaktsuche, letzte Dateien und Builds. **Strg + K** öffnet die anwendungsweite Suche nach Seiten, Aktionen, Repositories und Dateien. Mit dem Symbol links oben neben dem Bereichsnamen kannst du die Navigation am Desktop verkleinern. Unter **Speicher**, **Sicherungen** und **Monitoring** bleibt die Abschnittsleiste am Desktop beim Scrollen erreichbar.

### Dateien eines Maven-Moduls finden

1. Öffne unter **Abhängigkeiten** eine POM. Wähle **Moduldateien** beim Startmodul oder an einem POM-Fundort. Der Einstieg steht auch unter **Artefakte** in den Details einer Maven-Datei bereit.
2. **Dieser Build** zeigt die lesbaren Dateien derselben Veröffentlichung im selben physischen Repository. Zu einer JAR findest du hier beispielsweise die POM, Quellen und Javadoc. Bei zeitgestempelten Snapshots müssen Zeitstempel und Buildnummer übereinstimmen.
3. **Alle Quellen** zeigt alle lokal verfügbaren Dateien mit exakt derselben groupId, artifactId und Version. Auch andere Snapshot-Builds und bereits geladene Remote-Dateien können erscheinen. Filtere nach dem Dateinamen oder Repository. Es erfolgt kein externer Abruf.
4. Öffne einen Treffer, um Herkunft, Prüfsummen und weitere Versionen zu prüfen. **Zurück zu Moduldateien** behält Filter und Seite bei. Wenn du die Liste schließt, gelangst du wieder zum Ausgangspunkt.

Die Liste beschreibt Dateien im Katalog. Sie belegt weder eine erfolgreiche CI-Ausführung noch die tatsächliche Abhängigkeitsauflösung in einem Projekt. Dafür gibt es **Builds** und die historische Diagnose unter **Abrufe**.

### Schnellere Wege

In der Artefaktliste öffnet das Vergleichssymbol die Versionsauswahl direkt. **Projekt verbinden** übernimmt das gewählte Repository. Im Repository-Überblick führt **Verbindungen** zu den virtuellen Gruppen und ihren Quellen.

## Versionsvergleich seit 2.0

### Zwei Maven-Versionen vergleichen

1. Öffne unter **Artefakte** eine Datei, zum Beispiel `versand-core-1.9.jar`. Unter **Weitere Versionen** siehst du die zuletzt gespeicherte Datei je anderer Version mit gleicher groupId, artifactId, Dateiendung und gleichem Classifier.
2. Wähle **Vergleichen** bei der gewünschten Version. Über **Alle Quellen und Snapshots** findest du auch dieselbe Version in einem anderen Repository und einzelne Snapshot-Builds. Suche nach Version, Repository oder Dateiname.
3. Die geöffnete Datei ist die Basis. **Richtung tauschen** wechselt Basis und Ziel. Maven-Reihenfolge, SHA-256 im Katalog und Größenänderung sind getrennt ausgewiesen. Beispielsweise liegt `1.10` nach `1.9`. Zwei als gleichwertig eingestufte Versionsnummern können unterschiedliche Inhalte haben.
4. Prüfe die Unterschiede bei Eigenschaften und direkten POM-Abhängigkeiten. Filtere nach Name, Wert oder Änderungsart. Bei Bedarf die unveränderten Abhängigkeiten einblenden. **JSON laden** exportiert den gesamten Vergleich. **Zurück zur Auswahl** führt zur vorherigen Liste.

Jarbor arbeitet mit bereits sichtbaren Dateien im lokalen Katalog und Remote-Cache. Bei Snapshots zählt die POM desselben Builds im selben Repository. Wenn eine POM fehlt oder nicht ausgewertet werden kann, bleibt der Datei- und Eigenschaftsvergleich verfügbar. Der Abhängigkeitsvergleich erfasst direkte Deklarationen einschließlich lokal verwalteter Versionen. Eltern-POMs, importierte BOMs, Profile und transitive Auflösung gehören nicht dazu. Für tatsächlich verwendete Abhängigkeiten die Build-Meldungen der CI prüfen.

## Prüfplan und Verlauf seit 1.9

Unter **Speicher → Integritätsprüfung** können Administratoren einen Prüfplan einrichten. Er ist zunächst ausgeschaltet. Wähle eine tägliche Prüfung oder einen Wochentag und stelle eine Uhrzeit mit möglichst wenig Betrieb ein. Jarbor zeigt den nächsten Termin in der Zeitzone des Servers an. Du kannst den Browser danach schließen.

- Der Dienst wartet bei einer laufenden Prüfung, Bereinigung oder Sicherung bis zu einer Stunde. Während eines Serverstillstands verpasste Termine holt Jarbor beim Neustart nicht nach. Ausschalten beendet keine laufende Prüfung.
- Der **Prüfverlauf** enthält die letzten 30 beendeten Läufe einschließlich abgebrochener und fehlgeschlagener Prüfungen. Jeder Bericht lässt sich als JSON herunterladen. Nur der aktuelle, vollständig abgeschlossene Lauf kann Grundlage einer manuellen Reparatur sein.
- Bei einem Befund führt eine Meldung im **Monitoring** zur Integritätsprüfung. Erst ein vollständig abgeschlossener Lauf ohne Befund hebt die Schadensmeldung auf. Verpasste Termine und fehlgeschlagene Läufe lösen eine eigene Warnung aus.
- Beim Update übernimmt Jarbor den letzten Bericht von 1.8. Ein separates Wiederherstellungsziel startet mit leerem Verlauf und ausgeschaltetem Prüfplan.

## Einzelreparatur seit 1.8

Unter **Speicher → Integritätsprüfung** können Administratoren ein einzelnes fehlendes oder beschädigtes Binärobjekt aus einer geprüften Sicherung wiederherstellen. Die Prüfung selbst verändert keine Dateien. Eine Reparatur erfolgt ausschließlich nach manueller Bestätigung.

1. Öffne im letzten vollständig abgeschlossenen Prüfbericht einen Befund zu einer fehlenden Datei, einer falschen Größe oder einer abweichenden Prüfsumme. Wähle **Reparatur prüfen**.
2. Wähle eine verfügbare, erfolgreich geprüfte Sicherung und öffne die **Vorschau**. Bei einer leeren Liste unter **Sicherungen** ein geeignetes Archiv prüfen. Das Archiv muss den Inhalt mit der erwarteten SHA-256 enthalten.
3. Vergleiche die Prüfsummen, Objektgröße und Anzahl der Verweise. Die Vorschau zeigt bis zu zehn Beispielpfade. Die Reparatur gilt für **alle** Verweise einschließlich Cache und Papierkorb. Jarbor ersetzt die beschädigten Bytes ohne zusätzliche Kopie. Metadaten, Eigenschaften und Papierkorbeinträge bleiben erhalten.
4. Gib **REPARIEREN** ein und wähle **Reparieren**. Die Vorschau gilt höchstens 15 Minuten für das anfordernde Konto. Die Prüfung des gesamten Sicherungsarchivs erfolgt sowohl bei der Vorschau als auch beim Ausführen und kann einige Zeit dauern.
5. Lade bei Bedarf den bisherigen JSON-Bericht herunter. Starte eine neue Integritätsprüfung zur Kontrolle. Der alte Bericht dokumentiert den damaligen Befund und bleibt im Prüfverlauf verfügbar, bis er aus den letzten 30 Läufen fällt.

Reparaturen erfordern freien Platz für eine temporäre Kopie des Objekts und ein Dateisystem mit atomarem Dateiaustausch. Bei parallel laufenden Übertragungen oder einer geänderten Auswahl kann Jarbor die Ausführung ablehnen. Prüfe in diesem Fall den aktuellen Zustand erneut. Unlesbare Pfade oder widersprüchliche Metadaten erfordern eine gesonderte Untersuchung.

## Integritätsprüfung seit 1.7

Unter **Speicher → Integritätsprüfung → Prüfung starten** kannst du den Inhalt des lokalen Binärspeichers mit dem Katalog abgleichen. Jarbor prüft Größe und SHA-256 aller referenzierten Inhalte einschließlich Remote-Cache und Papierkorb. Mehrfach verwendete Inhalte werden einmal gelesen. Bei einem Fehler siehst du einen Beispielpfad, die Anzahl der Verweise und die erwartete Prüfsumme. Verwaiste Objekte bleiben ausgenommen.

Der Lauf prüft den Bestand zum Zeitpunkt der Erfassung. Du kannst währenddessen weiterarbeiten und die Seite verlassen. Während der Prüfung ist die Bereinigung gesperrt. Die Prüfung kann erhebliche Lesezugriffe und temporären Platz in PostgreSQL erfordern. Plane sie bei großen Datenmengen außerhalb der Hauptlast. Jarbor lädt dabei keine Dateien aus externen Quellen und repariert keine Inhalte.

**JSON-Bericht** lädt das Ergebnis mit den ersten 100 Fehlerdetails herunter. Die Zähler umfassen alle geprüften Objekte. Ein neuer Lauf ersetzt die aktuelle Anzeige. Abgebrochene und fehlgeschlagene Läufe sind unvollständig. Der Bericht bleibt über einen Neustart erhalten. Nach einer Wiederherstellung im neuen Ziel die Prüfung erneut starten.

## Haltefrist seit 1.6

Unter **Speicher → Bereinigung** siehst du, wie viele verwaiste Binärobjekte noch geschützt sind, wann die nächste Haltefrist endet und welche Daten ein Bereinigungslauf jetzt entfernen kann. Ein Objekt ist verwaist, wenn weder eine aktive Datei noch der Papierkorb auf den Inhalt verweist. Jeder Inhalt zählt nur einmal, auch wenn vorher mehrere Dateien darauf verwiesen haben.

Die Haltefrist beträgt standardmäßig **sieben volle Tage**. Unter **Haltefrist ändern** kannst du 1 bis 3.650 Tage einstellen. Die Frist gilt auch bei manueller Bereinigung und bei abgeschalteter Automatik. Eine Verkürzung kann Objekte sofort zur Löschung freigeben. Änderungen der Frist erfordern die Eingabe von **AKTIVIEREN**. Der Schalter für die Automatik ist davon unabhängig.

Beim Update von Versionen vor 1.6 erhalten bereits verwaiste Objekte die volle Frist ab der ersten sicheren Erfassung. Plane zusätzlichen Platz für diese Übergangszeit und für ersetzte Snapshots ein. Das endgültige Leeren des Papierkorbs entfernt die Wiederherstellungsmöglichkeit sofort. Die Haltefrist für Binärdaten ist keine zusätzliche Wiederherstellungsfunktion.

## Repository-Vorschau seit 1.5

Unter **Repositories → Bearbeiten → Auswirkungen prüfen** vergleichst du als Administrator die aktuelle Konfiguration mit deinem Entwurf. Trage einen relativen Maven-Pfad ein, etwa `org/beispiel/app/1.0/app-1.0.jar`, und wähle **Vorschau anzeigen**. Bei einer physischen Quelle siehst du auch alle virtuellen Gruppen, die sie verwenden. Bei einer virtuellen Gruppe kannst du die Reihenfolge der Mitglieder ändern und vor dem Speichern die Suchwege vergleichen.

Jarbor unterscheidet einen Wechsel der Quelle bei gleichem Inhalt von einer abweichenden SHA-256-Prüfsumme. Es zeigt auch an, wenn eine Datei im lokalen Bestand nicht mehr auffindbar wäre. Aus den **Abrufdetails** kannst du den damaligen Pfad direkt in die Vorschau des heutigen Repositorys übernehmen, sofern dessen Identität noch übereinstimmt.

Die Vorschau prüft Aktivierung, Gruppenfilter, Mitglieder und den Modus **Nur Cache**. Sie ändert keine Konfiguration und kontaktiert keine externe Quelle. Die Berechnung verwendet die gespeicherten Cache-Fristen und die Sicht eines Administrators. Unbekannte oder veraltete Cache-Einträge können das Ergebnis eines späteren Downloads verändern. Nutze **Verbindung testen** separat für die Erreichbarkeit einer externen Quelle. Erst **Änderungen speichern** oder **Anlegen** übernimmt den Entwurf.

## Historische Abrufdiagnose seit 1.4

Unter **Betrieb → Abrufe** können Administratoren nachvollziehen, wie Jarbor eine Maven-Anfrage beantwortet hat. Die Suche akzeptiert die Anfrage-ID aus dem Antwortheader `X-Request-Id`, einen Pfad, ein Repository oder den Namen eines Kontos bzw. technischen Zugangs. **Weitere Filter** grenzt unter anderem die angefragte Gruppe, die tatsächliche Quelle, den Zeitraum, die Methode und den HTTP-Status ein. Bei der Quelle zählen auch Beiträge zu kombinierten Metadaten.

Öffne eine Zeile für den damaligen Suchweg. Bei einem Snapshot kann die erste Quelle mit passender Versionsmetadatei die weitere Suche festlegen. Eine Metadaten-Vorabfrage ist als eigener Schritt markiert. **Bericht speichern** lädt die ausgewählte Diagnose als JSON. Aus den Dateidetails, der Repository-Ansicht und dem Fehlerprotokoll führen direkte Wege zu den passenden Abrufen.

Die Aufzeichnung beginnt mit 1.4 und umfasst authentifizierte GET- und HEAD-Anfragen an Maven-Dateien mit gültigem Schlüssel und Pfad. Sie enthält erfolgreiche Antworten, Prüfsummen, 304-Antworten und Fehler. Die Datei-Prüfsumme bezieht sich bei einem Prüfsummenabruf auf die zugrunde liegende Datei. Eine erfolgreiche Auflösung ist kein Nachweis für die vollständige Verarbeitung beim Client.

**Speicherung und Datenschutz.** Die Diagnose enthält Personen- oder Tokenbezeichnungen, Pfade, Zugriffsregeln, Repository-Identitäten und Prüfsummen. Technische Zugänge erscheinen unter ihrem Anzeigenamen. Nur berechtigten Personen zugänglich machen. Jarbor speichert hier keine Anmeldewerte, Anfrageparameter, Quell-URLs oder IP-Adressen. Die Daten bleiben über Neustarts erhalten. Sichtbar sind höchstens die letzten 100.000 Einträge innerhalb von 30 Tagen. Eine stündliche Bereinigung entfernt abgelaufene Einträge. Die Diagnose gehört nicht zur Anwendungssicherung. Fehler beim Speichern der Diagnose werden protokolliert und können Lücken verursachen.

Für bestehende Installationen vor dem Wechsel den Abschnitt zum Update lesen. Die regulären Datenpfade bleiben erhalten. Die Testordner der Vorschauen `Jarbor-UX` und `Jarbor-UX2` werden nicht automatisch eingebunden. Ein explizit gesetztes `DEPOT_DATA` hat weiterhin Vorrang.

</details>

## Unter Windows starten

1. Das ZIP vollständig in einen beschreibbaren Benutzerordner entpacken und **Jarbor.cmd** öffnen. Das Konsolenfenster geöffnet lassen.
2. Nach der Startmeldung [Jarbor öffnen](http://127.0.0.1:8181/).
3. Beim ersten Aufruf selbst einen **Benutzernamen und ein Passwort** festlegen, das Passwort wiederholen und **Administratorkonto anlegen** wählen. Später genügt die Anmeldung mit diesen beiden Angaben. Die Daten bleiben unter `%LOCALAPPDATA%\Depot\data`.
4. Zum Beenden im Konsolenfenster Strg+C drücken. Vor dem Verschieben des Datenverzeichnisses auf den vollständigen Stopp warten.

Für Windows x64. Der PostgreSQL-Build kann die x64-Laufzeitbibliotheken von Microsoft Visual C++ benötigen. Falls ein Dienst nach einem harten Abbruch weiterläuft, zuerst den eigenen Cluster mit `postgres\bin\pg_ctl.exe status -D "%LOCALAPPDATA%\Depot\data\postgres"` in der Eingabeaufforderung prüfen. Niemals eine PID-Datei löschen. Bei nachweislich beendetem Jarbor und noch aktivem eigenen Cluster kann `pg_ctl.exe -D "<Clusterpfad>" -m fast -w stop` diesen beenden.

## Unter Linux starten

Für x86-64 mit glibc. Als normaler Benutzer ausführen.

```sh
tar -xzf Jarbor-4.0.1-linux-x64.tar.gz
cd jarbor
./jarbor
```

Die Daten liegen unter `~/.local/share/depot/data` oder `$XDG_DATA_HOME/depot/data`. Über [127.0.0.1:8181](http://127.0.0.1:8181/) das erste Administratorkonto wie unter Windows anlegen. Für einen entfernten Rechner über SSH einen lokalen Port an den Loopback-Port des Servers weiterleiten.

## Installation und Serverbetrieb

Unter **Serverbetrieb** sehen Administratoren Version, Startart, Verbindungsdaten, Zertifikatsablauf, Bereitschaft und den gespeicherten Prüfstatus der letzten verfügbaren Sicherung. Die Anleitungen für Windows und Linux liefern kopierbare Beispiele. Privilegierte Aktionen werden am Server ausgeführt.

### Signierte Installation oder Aktualisierung

Verwende das bereits vertrauenswürdige vollständige Setup des Zielstands aus einem separaten Ordner. Der öffentliche Schlüssel muss aus einer unabhängigen Quelle stammen. Die [Anleitung zur Betriebsabnahme](docs/Betriebsabnahme.md) enthält vollständige Befehle für beide Plattformen, die Sicherung und den Rückweg.

| Befehl | Wirkung |
| --- | --- |
| `verify-release <Paketordner> <Version> <Schlüssel>` | Prüft die signierte Paketliste und das eigene Plattformarchiv ohne Installation. |
| `install-signed <Paketordner> <Version> <Schlüssel> <Ziel>` | Prüft erneut, entpackt die verifizierte Kopie und installiert in einen neuen Ordner. |
| `update-signed <Paketordner> <Version> <Schlüssel> <Ziel> <Datenordner>` | Prüft erneut und aktualisiert die gestoppte Installation nach Prüfung der lokalen Sicherung. Lehnt ältere Versionen ab. |

### Installationsassistent für unsignierte Pakete

Prüfe vor der Ausführung die Herkunft und den SHA-256-Wert des Archivs anhand einer vertrauenswürdigen Kopie der Prüfsummen. Die Downloadpakete für 4.0.1 sind unsigniert. Entpacke sie in einen separaten, gegen fremde Schreibzugriffe geschützten Ordner. `Setup.cmd` unter Windows bzw. `./setup` unter Linux startet ohne Argumente einen Dialog. Für Skripte stehen vier Befehle bereit.

| Befehl | Wirkung |
| --- | --- |
| `verify` | Prüft die enthaltenen Dateien gegen `files.sha256`. Dies erkennt beschädigte Dateien, belegt aber keine Herkunft. Eigene Dateien außerhalb des Programmordners aufbewahren. |
| `install <Ziel>` | Installiert eine geprüfte Kopie in einen neuen absoluten Pfad unter einem vorhandenen Verzeichnis. |
| `check <Datenordner>` | Prüft die Serverkonfiguration einschließlich TLS offline. Umgebungsvariablen wie beim späteren Start verwenden. Freie Ports, Namensauflösung, Clientvertrauen und Dienstrechte separat prüfen. |
| `update <Programmordner> <Datenordner>` | Wechselt eine gestoppte Installation mit lokaler Sicherung auf den neuen Stand. Beide Pfade absolut angeben. |

### Als Dienst neu installieren

Beende zuerst eine laufende Konsole. Der Dienst legt einen eigenen Datenbestand an. Für die Ersteinrichtung einen vertrauenswürdigen Rechner und die lokale Adresse verwenden. Den ersten Administrator unmittelbar nach dem Start anlegen. Auf Mehrbenutzersystemen währenddessen andere lokale Zugriffe ausschließen.

Unter Windows x64 mit .NET Framework 4.8 und zulässiger Skriptausführung im entpackten Paket eine administrative PowerShell verwenden. Bei deaktivierten Windows-Kurznamen den PostgreSQL-Programmordner in einem Pfad mit ASCII-Zeichen installieren.

```powershell
.\Setup.cmd install "$env:ProgramFiles\Depot"
Set-Location -LiteralPath "$env:ProgramFiles\Depot"
.\DepotService.ps1 -Action Install
Get-Service Depot
```

Der Dienst **Depot** startet automatisch als LocalService. Der Installer erstellt ausschließlich einen neuen Ordner `%ProgramData%\Depot` mit Zugriff für Administratoren, SYSTEM und LocalService. Andere Prozesse unter diesem gemeinsamen Dienstkonto müssen vertrauenswürdig sein. Die Daten liegen darunter in `data`. Prüfe `service.log` (eine Vorversion ab 8 MiB) und `postgres.log`. Mit `Stop-Service Depot` anhalten, mit `Start-Service Depot` starten.

Unter Linux x64 mit glibc, systemd und useradd im entpackten Paket starten. Der Name `depot` muss für Benutzer und Gruppe frei sein, ebenso `/var/lib/depot`.

```sh
sudo ./setup install /opt/depot
cd /opt/depot
sudo ./service install
systemctl status depot.service
sudo journalctl -u depot.service -n 50
```

Die Unit verwendet das Systemkonto und die Gruppe `depot`, den Programmordner `/opt/depot` und das private Datenverzeichnis `/var/lib/depot`. Bei bereits eingerichteten Konten die mitgelieferte Unit vor einer manuellen Installation prüfen. Mit `sudo systemctl stop depot` anhalten und mit `sudo systemctl start depot` starten.

Prüfe in beiden Fällen lokal `GET /api/v1/health/ready` auf HTTP 200 und anschließend die Startart und den Datenpfad im Browser. Zur Entfernung der Dienstregistrierung im installierten Programmordner `.\DepotService.ps1 -Action Remove` bzw. `sudo ./service remove` ausführen. Daten, Programme und Linux-Konto bleiben erhalten. Die Neuinstallation verweigert vorhandene Datenordner. Eine erneute Registrierung mit vorhandenen Daten erfordert eine manuelle Prüfung und Einrichtung. Für Updates die Registrierung beibehalten.

### HTTPS aktivieren

1. Richte zuerst das Administratorkonto lokal ein. Wähle ein vertrauenswürdiges Serverzertifikat mit passendem DNS-Namen oder IP-Adresse im SAN. Lege im Datenordner unter `tls/server.p12` eine PKCS12-Datei mit genau einem privaten Schlüssel und der Zertifikatskette ab. Das einheitliche Kennwort für Datei und Schlüssel kommt einzeilig in `tls/password.txt`. Beide Dateien nur für das Dienstkonto und erforderliche Administratoren lesbar machen. Unter Linux dem Dienstkonto zuordnen und Modus 0600 verwenden.
2. Erstelle `server.properties` direkt im Datenordner als UTF-8 ohne BOM. Zulässig sind nur die drei gezeigten Schlüssel. Dieses Beispiel bleibt lokal.

```properties
bind=127.0.0.1
port=8443
tls=true
```

3. Prüfe mit `.\Setup.cmd check "$env:ProgramData\Depot\data"` oder `sudo -u depot ./setup check /var/lib/depot`. Nach einem Neustart die HTTPS-Adresse mit passendem Zertifikatsnamen im Browser und mit Maven testen. Für ein internes Netz gezielt die passende Server-IP setzen, den Netzwerkzugriff begrenzen und die URLs der Clients aktualisieren.
4. Jarbor unterstützt TLS 1.2 und 1.3. Bei ungültigem Schlüsselspeicher, abgelaufener Kette oder vorhandenem `tls`-Ordner ohne aktiviertes HTTPS bricht der Start ab. Zertifikate vor Ablauf erneuern, erneut prüfen und neu starten. Sichere `server.properties`, `tls` und Dienstkonfiguration separat geschützt. Sie gehören nicht zum Anwendungsbackup. Vor der Inbetriebnahme eines wiederhergestellten Datenordners erneut einrichten.

### Update und Rückkehr zum vorherigen Stand

**Datenübernahme für 4.0** · Flyway übernimmt ein leeres Schema oder einen geprüften Jarbor-3.9-Schemastand. Bei älteren Installationen zuerst mit der bisherigen 3.9.0-Version aktualisieren und eine geprüfte Sicherung erstellen. [Ablauf und Grenzen der Erstübernahme](docs/QS-Flyway-4.0.md)

Der neue Installer akzeptiert als Ausgangsstand die veröffentlichten Versionen 3.9.0 und 4.0.0 oder eine Wiederholung desselben neuen Stands mit integriertem PostgreSQL 17. Ältere Installationen zuerst mit dem bisherigen 3.9.0-Setup aktualisieren, anschließend 3.9.0 starten, prüfen und erneut sichern. Bei externem PostgreSQL den Wechsel einschließlich konsistenter Datenbanksicherung separat planen.

Frühere Entwicklungsstände mit der Nummer 3.9.0 und neuer Startklasse sind keine unterstützte Updatequelle. Das neue Setup prüft deshalb zusätzlich die Startklasse im JAR-Manifest. Verwende für die Installation und das Update ausschließlich ein unabhängig geprüftes vollständiges Setup desselben neuen Builds. Alte Prüfer können die Signatur prüfen, aber den Programmwechsel auf diesen Stand nicht durchführen.

1. Schreibzugriffe und Jobs anhalten. Aktuelle Sicherung unter **Sicherungen** erstellen und prüfen. ZIP und JSON-Index müssen im Standardverzeichnis `backups` unter dem Datenordner liegen. Beide zusätzlich geschützt separat aufbewahren.
2. Programm und Datenbank vollständig stoppen. Den gesamten Datenordner einschließlich versteckter Dateien im gestoppten Zustand separat sichern. Den tatsächlichen Programm- und Datenpfad aus **Serverbetrieb** verwenden. Der Assistent kann die Zuordnung dieser beiden Pfade und die Aktualität des letzten Backups nicht selbst feststellen.
3. Offene Einstellungsänderungen vor dem Wechsel mit dem bisherigen Dienst abschließen. Für die Vorprüfung und den ersten Start zusätzlich Zeit und freien Platz einplanen. Im separat entpackten neuen Paket mit ausreichenden Rechten `.\Setup.cmd update "$env:ProgramFiles\Depot" "$env:ProgramData\Depot\data"` oder `sudo ./setup update /opt/depot /var/lib/depot` ausführen. Unter der Datensperre prüft Setup die Konfiguration, die neueste lokale Sicherung und die Zuordnung zum Objektspeicher. Es startet den vorhandenen PostgreSQL-Cluster für Leseabfragen über Loopback, prüft Schema und Migrationshistorie und beendet ihn vor dem Austausch. PostgreSQL kann dabei Betriebsdateien schreiben. Die Migration erfolgt erst beim Dienststart. Unter Linux benötigt das Dienstkonto bei Ausführung mit sudo Zugriff auf die PostgreSQL-Programme des Prüfers und das Systemprogramm /usr/sbin/runuser muss verfügbar sein. Setup prüft eine bereitgestellte Kopie und behält die bisherige Installation im Nachbarordner mit Endung `.previous-<ID>`.
4. Unter Linux kann nach erfolgreichem Update `sudo /opt/depot/service refresh` die unveränderte Standard-Unit für systemd aktualisieren. Eigene Dienstdateien werden abgelehnt. Die Funktion startet den Dienst nicht.
5. Erst nach Erfolg neu starten. Bereitschaft, Version, Anmeldung, einen bekannten Download und die Prüfsumme kontrollieren. Für die Rückkehr beide Prozesse anhalten, fehlerhaften Stand separat aufbewahren und die vorherige Programmversion mit dem zugehörigen vollständigen Datenstand von vor dem Update wieder einsetzen. Spätere Änderungen müssen dann separat nachgeführt werden.

Technische Grundlagen sind die [HTTPS-Konfiguration von Spring Boot](https://docs.spring.io/spring-boot/how-to/webserver.html) und die [Dienststeuerung über ServiceBase](https://learn.microsoft.com/en-us/dotnet/api/system.serviceprocess.servicebase.onstop?view=netframework-4.8.1).

## Anmeldung und Konten

Die Ersteinrichtung ist einmalig über die lokale Adresse möglich. Sie legt ein Administratorkonto mit frei gewähltem Namen an. Vor der Ersteinrichtung den Dienst nur lokal unter eigener Kontrolle betreiben. Ein Konto kann 3 bis 40 Zeichen im Namen verwenden. Zulässig sind Buchstaben von A bis Z, Ziffern sowie nach dem ersten Zeichen Punkt, Unterstrich und Bindestrich. Namen sind unabhängig von der Großschreibung eindeutig. Das Passwort muss 12 bis 128 Zeichen lang sein. Kein Standardpasswort und kein Token zum Anmelden.

- Unter **Benutzer** können Administratoren Konten anlegen, die Rolle anderer Konten ändern und diese Konten löschen. Die Weboberfläche schlägt für neue Konten **Individuell** vor. Diese Konten starten ohne Zugriff auf Repositories. Das erste Konto bleibt bei der Ersteinrichtung ein Administrator.
- Das eigene Passwort lässt sich im Konto ändern. Andere Sitzungen dieses Kontos werden ungültig. Eine gelöschte Identität verliert bei der nächsten Anfrage den Zugriff. Unabhängige technische Zugriffstokens müssen bei Bedarf separat widerrufen werden.
- Die Weboberfläche verwendet ein HttpOnly-Sitzungscookie mit SameSite Strict und acht Stunden Inaktivitätszeit. Die Datenbank enthält gesalzene Passwortprüfwerte mit PBKDF2-HMAC-SHA256 und 600.000 Iterationen. Der Pilot bietet noch keine E-Mail-Zurücksetzung. Die Anmeldedaten sicher aufbewahren.

## Erste Schritte

- **Übersicht** öffnet nach der Anmeldung die Artefaktsuche, passende Aufgaben, zuletzt gespeicherte Dateien und Builds. **Projekt verbinden** liefert Einstellungen für Maven und Gradle. Die Anmeldung am persönlichen Konto verwendet Benutzername und Passwort.
- **Strg+K** öffnet die Suche nach Aufgaben, Bereichen und Repositories. Mit den Pfeiltasten einen Treffer auswählen, mit Eingabe öffnen und mit Escape schließen. Das Fragezeichen bietet Hilfe zur aktuellen Seite.
- **Repositories** zeigt Quellen, Pfade, Nutzdatenvolumen und die Auflösungsreihenfolge virtueller Gruppen. In einer Zeile die Details öffnen und den Beispielcode für Maven oder Gradle kopieren.
- Unter **Zugriffstokens** lassen sich befristete technische Zugänge für Builds erstellen und widerrufen. Den Wert beim Erstellen sicher speichern. Jarbor zeigt ihn nur einmal an. Über die Benutzerbindung kann der Zugriff auf die Freigaben eines individuellen Kontos begrenzt werden.
- **Artefakte** bietet eine Ordneransicht, Suche, Dateidetails, Upload, Download und einen Papierkorb. Ein einzelner Dateiupload erzeugt keine POM oder Versionsmetadaten. Für vollständige Veröffentlichungen Maven deploy verwenden.
- **Verbindungen** zeigt die sichtbaren Quellen einer virtuellen Gruppe in Suchreihenfolge. Eine Quelle auswählen, um deren Gruppen zu sehen. Für den tatsächlichen Fundort einer Datei die Dateidetails öffnen.
- **Abhängigkeiten** öffnet eine gespeicherte POM. Nach Modul oder Scope filtern und über **POM öffnen** zum nächsten Fundort gehen. Jarbor liest direkte Deklarationen und lokale Versionsvorgaben ohne externe Abrufe. Profile, Parent-POMs, importierte BOMs und Konflikte im vollständigen Build werden nicht aufgelöst.
- **Aktivitäten** durchsucht den gespeicherten Verlauf nach Person, Dateiname, Repository und Aktion. **Weitere Filter** grenzt unter anderem den Zeitraum nach lokalen Kalendertagen ein. Von einer Datei oder einem Repository führt **Aktivitäten anzeigen** direkt zur gefilterten Historie. Die Ziele verweisen auf den heutigen Bestand.
- Administratoren können bis zu 10.000 gefilterte Ereignisse über **CSV exportieren** herunterladen. Bei mehr Treffern den Zeitraum oder die übrigen Filter eingrenzen. Der Export enthält Kontonamen und Pfade. Nur berechtigten Personen zugänglich machen. Der Verlauf dokumentiert Änderungen. Er enthält weder ein vollständiges Abrufprotokoll noch eine revisionssichere Langzeitarchivierung.

| Schlüssel | Verwendung |
| --- | --- |
| libs-release-local | Unveränderliche Veröffentlichungen. Identische Bytes dürfen erneut gesendet werden. |
| libs-snapshot-local | Zeitgestempelte Entwicklungsversionen und veränderliche Metadaten |
| central-proxy | Speichert angefragte Dateien von Maven Central. Die Einstellung „Nur Cache“ unterbindet neue Abrufe. |
| maven-public | Virtueller Lesezugang zu den beiden lokalen Zielen und danach zum Proxy |

### Artefakte verwalten

1. Unter **Artefakte** ein Repository auswählen und einen Ordner öffnen oder nach einem Pfad, Maven-Koordinaten oder einer Prüfsumme suchen. Bei Remote-Quellen zeigt Jarbor die bereits gespeicherten Dateien. Eine virtuelle Gruppe zeigt die tatsächliche Quelle der ausgewählten Datei.
2. In den Dateidetails die Quelle, Größe und Prüfsummen prüfen. **Kopieren** übernimmt einen vorhandenen Stand aus einem lokalen Repository oder dem Remote-Cache in ein lokales Ziel. **Verschieben** und **Löschen** sind nur für lokale Quellen verfügbar.
3. **Einzeldatei** oder **Ganze Version** wählen. Für Maven möglichst die ganze Version übernehmen, damit JAR, POM und weitere Dateien zusammenbleiben. Jarbor berücksichtigt alle direkt im Versionsordner gespeicherten Dateien. Ein Remote-Cache kann unvollständig sein. Eine ganze Version behält ihren Pfad. Ein geänderter Einzelpfad ändert keine Koordinaten im Dateiinhalt. Snapshots mit eigenen Maven-Metadaten lassen sich nur als ganze Version bearbeiten.
4. In der Vorschau Ziel, Anzahl, Größe und Hinweise prüfen und dann bestätigen. Jarbor überschreibt keine vorhandenen Ziele. Bei einem Konflikt die Auswahl neu prüfen. Jarbor aktualisiert vorhandene Maven-Versionslisten und berechnet die Prüfsummen. Eine ganze Version erhält am Ziel bei Bedarf eine neue Versionsliste. Bei Einzeldateien ohne Liste auf beiden Seiten entsteht keine neue Liste.
5. Im **Papierkorb** lässt sich ein Vorgang vollständig am ursprünglichen Ort wiederherstellen. Bei einer Verschiebung bleibt das Ziel erhalten. Belegte Pfade verhindern die Wiederherstellung. Der Papierkorb belegt weiter Speicher. Bis zur Wiederherstellung oder endgültigen Löschung bleibt der Release-Pfad gesperrt. Danach darf im gleichen Repository ausschließlich derselbe Release-Inhalt erneut veröffentlicht werden.

### Maven-Artefakte finden und ihre Herkunft prüfen

1. **Artefakte → Maven-Filter** öffnen. Bei **Enthält** findet beispielsweise `portal` im Feld `artifactId` auch `portal-api`. Die Felder `groupId`, `artifactId`, `version`, `classifier` und `extension` lassen sich unabhängig und zusammen mit Repository, Freitext und Eigenschaften verwenden. **Exakt** vergleicht jedes ausgefüllte Feld einschließlich Groß- und Kleinschreibung. Endungen ohne führenden Punkt eingeben.
2. Als Kurzform im Suchfeld findet `:portal:` ein Fragment der Artefakt-ID. `firma:porta:1.2` sucht alle drei Fragmente in ihren jeweiligen Feldern. Bei zeitgestempelten Snapshots gilt die Verzeichnisversion, etwa `1.2-SNAPSHOT`.
3. Einen Treffer öffnen. **Virtuelle Zugriffe** zeigt, welche Gruppen für diesen Pfad welche Quelle auswählen. **Weitere Ablageorte** zeigt andere Repositories unter demselben Pfad. Jarbor vergleicht SHA-256 und kennzeichnet abweichende Inhalte. Gruppen sind schreibgeschützt. Die Vorschau berücksichtigt gespeicherte und lesbare Dateien. Externe Quellen werden erst bei einem tatsächlichen Abruf kontaktiert, dann kann die Auswahl abweichen.
4. Über **Weitere Versionen** gleichartige Dateien vergleichen, die passende POM herunterladen oder unter **Abhängigkeit einbinden** den Eintrag kopieren. **Zugehörige Builds** zeigt bis zu zehn sichtbare Verweise auf den konkreten Dateiinhalt. Für diese Zuordnung muss die CI Build-Informationen gemeldet haben.

Beim Wechsel auf 1.4 legt Jarbor die separate Tabelle für Abrufe an. Die Indizes für Aktivitäten werden seit 1.3 automatisch angelegt. Nach einem Update von einer Version vor 1.2 oder nach einer Rücksicherung erstellt Jarbor außerdem den Maven-Index aus den gespeicherten Pfaden. Neue Sicherungen verwenden ab 3.0 das Format 6. Vor einem Update ein Archiv mit der bisherigen Version für den Rückweg aufbewahren. Bei großen Katalogen Zeit und freien Speicher für die Datenbankindizes einplanen. Der Windows-Dienst verlängert seine Startfrist bei gemeldetem Fortschritt. Der Datenbankaufbau und der erste Stapel müssen innerhalb der ersten 90 Sekunden gelingen. Bei Bedarf den ersten Start mit gestopptem Dienst und identischen Einstellungen im Vordergrund durchführen.

### Eigenschaften vergeben und suchen

1. Unter **Artefakte** eine lokale Datei öffnen und im Abschnitt **Eigenschaften** auf **Bearbeiten** klicken. Lese- und Veröffentlichungsrecht für den Pfad sind erforderlich. Eigenschaften sind für alle Leser der Datei sichtbar. Keine Zugangsdaten eintragen.
2. Einen Schlüssel wie `team` mit einem Wert wie `backend` anlegen. Weitere Werte über **Wert hinzufügen** einzeln erfassen. Kommas im Eingabefeld bleiben Teil des Wertes. **Eigenschaften speichern** übernimmt alle Änderungen gemeinsam. Bei einem Konflikt den eigenen Entwurf vor dem Neuladen sichern.
3. In der Suchleiste **Eigenschaften** öffnen und den Schlüssel angeben. Ohne Wert findet Jarbor alle Dateien mit diesem Schlüssel. Mit Wert muss ein Eintrag exakt übereinstimmen, einschließlich Groß- und Kleinschreibung. Über **Filter anwenden** mit Repository, Text oder Prüfsumme kombinieren.
4. Eine Datei erlaubt bis zu 32 Schlüssel aus ASCII-Buchstaben, Ziffern, Punkt, Unterstrich und Bindestrich, beginnend mit Buchstabe oder Ziffer, höchstens 64 Zeichen. Je Schlüssel sind 1 bis 16 unterschiedliche Werte mit je 1 bis 256 Zeichen möglich. Steuerzeichen und äußere Leerzeichen sind ausgeschlossen.

Die Eigenschaften gelten je Repository und Dateipfad. Kopie, Verschieben, Freigabe und Wiederherstellung übernehmen die Werte als eigenständigen Stand. Neue Bytes an einem Snapshot-Pfad entfernen vorherige Eigenschaften. Erneute Übertragung desselben Inhalts erhält sie. Eine Eigenschaft wie `stage=approved` ist frei bearbeitbar und ersetzt keine autorisierte Freigabe. Für die eigenen Dateieigenschaften sind lokale Repositories vorgesehen. Prüfsummendateien und Maven-Metadaten verwaltet Jarbor selbst.

### Builds aus der CI melden und freigeben

1. Im Arbeitsbereich **Builds → CI einrichten** ein Beispiel für Bash oder PowerShell öffnen. In der Pipeline zuerst die Artefakte wie gewohnt per Maven oder Gradle veröffentlichen. Die Anmeldung an der Weboberfläche bleibt bei Benutzername und Passwort.
2. Pro Lauf einen eindeutigen Namen mit Build-Nummer und die Liste der Ausgaben und Abhängigkeiten übermitteln. Für jede Datei das physische Repository, den relativen Pfad und SHA-256 angeben. Jarbor prüft die Angaben gegen den Katalog. Die normale Maven-Veröffentlichung allein erzeugt keinen Build-Eintrag.
3. In **Builds** nach Name, Nummer, Modul, Pfad oder SHA-256 suchen. Die Detailansicht zeigt die damaligen Prüfsummen und den heutigen Dateistand. Der Verlauf desselben Namens führt zu den anderen Läufen. Benutzer sehen nur Builds, deren Ausgaben und Abhängigkeiten sie vollständig lesen dürfen.
4. Zum Freigeben ein zweites lokales Repository für Releases oder gemischte Versionen einrichten. **Build freigeben** öffnen, Ziel wählen, die aufgeführten Pfade in der Vorschau prüfen und die Freigabe bestätigen. Das Ziel muss für alle Ausgaben und die zugehörigen Maven-Versionslisten beschreibbar sein. Jarbor kopiert die gemeldeten Ausgaben unter demselben Pfad. Abhängigkeiten und weitere Dateien des Quellordners werden ausgelassen. Vorhandene Zielversionen werden nicht ergänzt oder überschrieben.
5. Unter **Freigaben** den Zielort und das ausführende Konto kontrollieren. Bei einem technischen Token steht dort dessen Name. Für die spätere Verwendung das Ziel in den passenden virtuellen Zugang einbinden. Snapshots lassen sich dokumentieren, für eine Freigabe muss die Pipeline eine Release-Version bauen.

Pro Lauf sind bis zu 1.000 Dateiverweise und 2 MiB JSON möglich. Build-Einträge sind unveränderlich. Sie bewahren keine gelöschten Binärdaten auf. Die CI entscheidet, welche Dateien sie meldet. Bei Freigabe prüft Jarbor die gespeicherten Ausgaben erneut einschließlich ihrer tatsächlichen SHA-256. Die Freigabe bewertet weder Testergebnisse noch die Vertrauenswürdigkeit einer Pipeline.

### Monitoring und Benachrichtigungen

Als Administrator **Monitoring** oder die Glocke öffnen. Das Dashboard aktualisiert sich im sichtbaren Tab alle 15 Sekunden. Es zeigt Betriebsbereitschaft, Prozess-CPU, JVM-Heap, Threads, Dateisystem, Datenbanklaufzeit und die letzte verfügbare Sicherung. Der HTTP-Verlauf umfasst die laufende und die 59 vorherigen Minuten. Für die Suche nach Fehlern die Anfrage-ID aus dem Antwortheader `X-Request-Id` verwenden. Die letzte Liste umfasst bis zu 200 HTTP-Fehler mit festen Kurztexten. Anfragen, Nutzbytes, Fehler und Übertragungen zählen seit dem Prozessstart. Der Bestand je Repository stammt aus der Datenbank.

Unter **Grenzwerte** die Warnschwellen einstellen. Ab Werk warnt Jarbor ab 90 % Heap-, Dateisystem- oder Quotenbelegung sowie ab drei HTTP-5xx-Fehlern in fünf Minuten. Bei aktivierter Altersprüfung warnt Jarbor auch bei fehlender oder zu alter Sicherung. Der Wert 0 deaktiviert diese Prüfung. Für das Alter zählen verfügbare, noch ungeprüfte oder erfolgreich geprüfte Archive. Die Integrität separat unter **Sicherungen** prüfen.

Die Glocke meldet offene Vorfälle innerhalb von Jarbor. **Quittieren** bestätigt die Kenntnisnahme für alle Administratoren. Die Warnung bleibt aktiv, bis die Ursache entfällt. Jarbor speichert Grenzwerte, aktive Meldungen und die letzten 50 behobenen Vorfälle in der Instanz. Ein neues Wiederherstellungsziel beginnt mit eigenen Standardwerten. Kein Versand per E-Mail oder Webhook. Für die Erkennung eines Serverausfalls die beiden lokalen Zustandsabfragen extern überwachen.

### Sicherungen und Wiederherstellung

Administratoren finden unter **Betrieb → Sicherungen** den Sicherungsordner, Zeitplan, Verlauf und die letzten 100 Aufträge. Es läuft immer nur eine Sicherung, Prüfung oder Wiederherstellung gleichzeitig. Der Browser kann nach der Auftragsannahme geschlossen werden. Den Server bis zum Abschluss laufen lassen.

1. **Jetzt sichern** erzeugt eine vollständige Sicherung. Jede Sicherung besteht aus einer ZIP-Datei und der gleichnamigen JSON-Datei mit SHA-256 und Umfang. Beide gemeinsam auf einen separaten, geschützten Datenträger sichern. Im Standardordner auf derselben Festplatte gehen Original und Sicherung bei einem Plattenausfall zusammen verloren.
2. **Prüfen** vergleicht Archiv und Index mit dem Katalog und kontrolliert die enthaltenen Dateien. Unter **Details** stehen SHA-256, Dateinamen und Anzahl der Dateien und Binärobjekte. Eine erfolgreiche Prüfung betrifft den geprüften Stand. Für eine belastbare Sicherung regelmäßig eine Wiederherstellungsprobe durchführen.
3. **Zeitplan bearbeiten** aktiviert eine tägliche Vollsicherung mit automatischer Prüfung zur angegebenen Serverzeit. Standardmäßig ist der Zeitplan aus. Ein während eines Serverstopps verpasster Termin wird nach dem Start einmal nachgeholt. Bei Fehlern den Auftrag prüfen und nach Behebung manuell sichern. Es gibt keine automatische Löschung alter Sicherungen. Freien Platz überwachen.
4. Eine geprüfte Sicherung mit **Wiederherstellen** öffnen. Umfang und Ziel prüfen und mit **WIEDERHERSTELLEN** bestätigen. Jarbor erstellt unter `DEPOT_DATA/restores/<Auftrags-ID>` einen eigenständigen Datenbestand mit frischem lokalem PostgreSQL. Die laufende Instanz bleibt unverändert. Für die Vorbereitung muss der lokale Port 55439 frei sein. Ausreichend Platz für Archivkopie, entpackte Daten und PostgreSQL vorsehen.
5. Über die **Startanleitung** den vollständigen Zielpfad kopieren. Für den Wechsel die laufende Instanz vollständig stoppen, für den neuen Start `DEPOT_DATA` auf das Ziel setzen und `DEPOT_JDBC` entfernen. Den bisherigen übergeordneten Datenordner unbedingt behalten. Für eine dauerhafte Trennung den vollständigen neuen Ordner einschließlich versteckter Dateien im gestoppten Zustand an einen eigenen, geschützten Ort kopieren und diesen Pfad verwenden. Unter Windows `Jarbor.cmd`, unter Linux `./jarbor` starten. Bei systemd die Diensteinstellungen entsprechend anpassen.
6. Mit einem Administratorkonto aus dem Sicherungsstand anmelden, Prüfsummen, Rechte und Remote-Quellen prüfen. Die Kopie enthält Konten, damals gültige Passwortstände und technische Tokens. Später widerrufene Tokens können wieder funktionieren, sofern sie noch nicht abgelaufen sind. Diese prüfen und bei Bedarf widerrufen. Sicherungszeitplan und automatische Speicherbereinigung sind in der Kopie ausgeschaltet. Erst nach der Abnahme neu einrichten.

**Wiederanlauf bei Verlust der ursprünglichen Instanz.** Dieselbe Jarbor-Version mit neuem Datenordner und privatem `DEPOT_BACKUPS` mit den gesicherten Dateipaaren starten. Ein temporäres Administratorkonto einrichten. Jarbor erkennt vollständige Paare am ursprünglichen UUID-Dateinamen. Herkunft und SHA-256 mit einer separat aufbewahrten vertrauenswürdigen Kopie vergleichen. Danach wie oben prüfen und wiederherstellen. Der Assistent importiert ausschließlich in eine neue lokale Datenbank.

**Inhalt und Schutz.** Gesichert werden die Jarbor-Tabellen für Repositories, Inhalte, Papierkorb, Konten, Gruppen, Rechte, Tokens, Speicherregeln, Build-Historie, Freigaben und Aktivitäten, referenzierte Binärobjekte einschließlich Cache, Zertifikatsprofile und Verbindungsschlüssel. Die ZIP-Datei ist **nicht verschlüsselt**. Wer sie lesen kann, kann auch hinterlegte Zugangsdaten rekonstruieren. Den Ordner ausschließlich für das Dienstkonto und autorisierte Sicherungsverantwortliche zugänglich machen. Nur eigene vertrauenswürdige Archive bereitstellen. SHA-256 belegt keine Herkunft. Es gibt keinen Browserdownload. Umgebungsvariablen, Diensteinstellungen, Sicherungsaufträge, ältere Archive, Sitzungen und verwaiste Objekte werden nicht übernommen. Betriebsparameter wie interne Maven-Gruppen, freigegebene Hosts und Proxys separat sichern.

Format 6 ab Jarbor 3.0 enthält auch die Prüfhistorie und die Freigabenachweise. Jarbor 3.0 liest die Formate 1 bis 6. Die geschützten Zielnamen, Lizenzregeln und OIDC-Einstellungen müssen vor dem Wiederanlauf separat eingerichtet werden.

Format 5 ab Jarbor 2.9 enthält zusätzlich Webhooks und die Zustellwarteschlange. Nach der Wiederherstellung bleiben alle Ziele pausiert. Das Archiv enthält verschlüsselte Signaturschlüssel und den zugehörigen Schlüssel für Verbindungen. Schütze es wie die produktiven Zugangsdaten. Die Versionen bis 2.8 können Format 5 nicht lesen. Jarbor 2.9 liest weiterhin die Formate 1 bis 4.

Format 4 ab Depot 1.6 enthält die Haltefrist. Archive der Formate 1 bis 3 bleiben lesbar. Für diese gilt nach Wiederherstellung die Vorgabe von sieben Tagen. Die Automatik ist nach der Wiederherstellung aus. Vor Format 3 fehlen Eigenschaften, bei Format 1 auch der Build-Verlauf. Jarbor vor 1.6 kann Format 4 nicht lesen. Bewahre die Sicherung aus der bisherigen Version für einen Rückfall auf.

Während einer Sicherung können Builds weiterarbeiten. Das Lesen des Datenbankstands und das Kopieren der Objekte können bei großen Beständen längere Zeit dauern. Jarbor hält die Hashliste im Arbeitsspeicher. Eine gleichzeitige Bereinigung kann ausfallen. Fehlende referenzierte Objekte und Zertifikatsprofile verhindern eine vollständige Sicherung. Nur ein fertig veröffentlichtes ZIP/JSON-Paar verwenden, niemals temporäre Dateien.

### Speicher verwalten

Unter **Betrieb → Speicher** sehen Administratoren aktive Dateien, Papierkorb, Binärspeicher und freien Platz auf dem Dateisystem. Die Größenangaben zählen Nutzdaten in Bytes. Identische Inhalte zählen pro Pfad zur Belegung, im Binärspeicher nur einmal. Die Übersicht kann bei laufenden Uploads vorübergehend abweichen.

- **Repository-Quoten** begrenzen die Summe der aktiven Dateien eines lokalen Repositorys einschließlich Maven-XML. Standard ist **Ohne Limit**. Mit **Bearbeiten → Limit setzen** eine ganze Zahl und die Einheit wählen. Bis zu 1 PiB sind zulässig. Die Quote darf die aktive Belegung nicht unterschreiten. Sie reserviert keinen Platz auf der Festplatte. Remote-Caches und der Papierkorb haben keine Quote.
- **Papierkorb leeren** erlaubt die Auswahl eines lokalen Repositorys oder aller Repositories und eines Mindestalters in Tagen. Null erfasst auch neue Einträge. Nach Bestätigung mit **LÖSCHEN** sind die gewählten Einträge endgültig entfernt. Binärobjekte mit weiteren Verweisen bleiben in Gebrauch. Bei den übrigen startet die Haltefrist, sodass dieser Schritt noch keinen Platz im Binärspeicher freigibt.
- **Verwaiste Objekte** zeigt alle sofort löschbaren und weiterhin geschützten Inhalte. Nur die löschbaren Objekte zählen zum voraussichtlich frei werdenden Speicher. Werden die Inhalte erneut verwendet, beginnt die Frist erst mit dem nächsten Verlust des letzten Verweises von vorn.
- **Haltefrist starten** erscheint für Objekte mit unbekanntem Fristbeginn, etwa nach abgebrochenen Veröffentlichungen. Jarbor prüft den Bestand und erfasst diese Dateien ohne Löschung. Auch beim Start und bei automatischer Bereinigung erfolgt die Erfassung.
- **Automatik einstellen** ist anfangs ausgeschaltet. Unter **Wartung** legst du fest, ob Jarbor stündlich, täglich oder wöchentlich prüft, welche Papierkorbvorgänge und verwaisten Binärobjekte ihre jeweilige Frist erreicht haben. Jeder automatische Lauf entfernt fällige Einträge ohne weitere Bestätigung.

Bei aktiven Übertragungen kann ein Bereinigungslauf ausfallen. Manuell die Vorschau erneut prüfen, die Automatik versucht es im nächsten Intervall. Während einer Bereinigung warten neu eintreffende Dateioperationen. Ein Lauf entfernt keine Objekte, die erst durch diesen Lauf verwaisen. Bei Dateisystemfehlern das Protokoll und die verwaisten Objekte prüfen. Das Entfernen ist keine sichere physische Datenvernichtung. Pfade, Prüfsummen zum Release-Schutz und Ereignisse können erhalten bleiben.

### Rechte für ein Team einrichten

1. Unter **Benutzer** ein Konto mit der Rolle **Individuell** anlegen.
2. Unter **Gruppen** eine Gruppe wie `entwicklung` anlegen und das Konto hinzufügen.
3. Unter **Berechtigungen → Freigabe erteilen** die Gruppe, ein Repository, den gewünschten Verzeichnispfad und die Zugriffsstufe wählen. Ohne Pfad gilt die Freigabe für das gesamte Repository. Alternativ sind direkte Freigaben für einzelne individuelle Konten möglich.
4. Über **Zugriff prüfen** ein Konto, ein Repository und einen konkreten Dateipfad wie `com/firma/team/demo/1.0/demo-1.0.jar` auswählen. Die Auskunft nennt die wirksamen Regeln und zulässigen Quellen. Sie führt keinen Download durch und garantiert keine Verfügbarkeit der Datei.

Beispiel für ein Team, das unter `com/firma/team` veröffentlicht und externe Abhängigkeiten über `maven-public` bezieht.

| Repository | Pfadpräfix | Zugriff |
| --- | --- | --- |
| libs-release-local | com/firma/team | Veröffentlichen |
| libs-snapshot-local | com/firma/team | Veröffentlichen |
| maven-public | leer | Lesen |
| central-proxy | leer | Lesen |

**Lesen** erlaubt Abrufe, Metadaten und Suche in den freigegebenen Pfaden. **Veröffentlichen** umfasst zusätzlich neue Dateien und die Aktualisierung von Maven-Metadaten. **Snapshots ersetzen** erlaubt außerdem das Ersetzen vorhandener Dateien in Snapshot-Verzeichnissen. Ein bereits veröffentlichtes Release mit abweichenden Bytes wird immer abgewiesen. Die Verwaltung von Konten, Gruppen, Regeln, technischen Zugängen und Repositories ist Administratoren vorbehalten.

- Direkte Freigaben und Gruppenfreigaben addieren sich. Für Lesen und Schreiben gilt die stärkste passende Freigabe. Es gibt keine negativen Benutzerregeln. Der Widerruf einer Regel nimmt keine Berechtigungen zurück, die eine andere Regel weiterhin erteilt.
- Ein Präfix ist ein relativer Verzeichnispfad mit Schrägstrichen. `com/firma/team` umfasst Dateien darunter, nicht das benachbarte `com/firma/team2`. Berücksichtige beim Veröffentlichen auch die übergeordneten Maven-Metadaten. Es gibt keine Platzhalter. Für dasselbe Konto bzw. dieselbe Gruppe ist pro Repository und Präfix eine Lese- oder Schreibfreigabe und zusätzlich eine Löschfreigabe möglich. Zum Ändern die Regel widerrufen und neu vergeben.
- **Löschen und wiederherstellen** umfasst Lesen und gilt für lokale Ziele. Administratoren haben dieses Recht. Individuelle Konten benötigen dafür eine eigene oder eine Gruppenfreigabe. Schreibzugriff allein erlaubt kein Löschen. Zum Verschieben zusätzlich das Veröffentlichen am Ziel erlauben. Technische Tokens dürfen weder löschen noch verschieben oder wiederherstellen.
- Ein virtueller Lesezugriff erfordert eine passende Freigabe für das virtuelle Repository **und** die jeweilige physische Quelle. Eine Freigabe auf der Quelle erlaubt auch den direkten Zugriff darauf. Die Repository-Filter und die Sperre interner Maven-Gruppen bleiben wirksam.
- **Lesezugriff**, **Schreibzugriff** und **Administrator** sind globale Rollen. Ihre Rechte sind unabhängig von Gruppen. Bei einem Update von Depot 0.3 bleiben bestehende Konten und technische Zugänge unverändert. Für eine Beschränkung vorhandener Konten die Rolle bewusst auf **Individuell** umstellen und die Mitgliedschaften prüfen.
- Der Rollenwechsel beendet bestehende Sitzungen des Kontos, löscht direkte Freigaben und widerruft gebundene Tokens. Gruppenmitgliedschaften bleiben bestehen. Die Löschung des Kontos entfernt auch die Mitgliedschaften. Beim Löschen einer Gruppe oder eines Repositorys entfallen die zugehörigen Freigaben.
- Änderungen an Gruppen und Regeln gelten ab der nächsten Anfrage, auch bei bestehender Anmeldung. Vor Veröffentlichung einer hochgeladenen Datei prüft Jarbor die Rechte erneut. Bereits begonnene Downloads werden nicht aktiv abgebrochen.
- **Gebundene Tokens** folgen den aktuellen Freigaben des individuellen Kontos. Die Tokenrolle und ein optionales Schreibziel mit Pfadpräfix können diese Rechte weiter einschränken. Ein Lesetoken kann nie veröffentlichen. **Ungebundene Tokens** haben wie in Depot 0.3 globalen Lesezugriff. Schreibziel und Präfix eines Tokens begrenzen nur Veröffentlichungen. Für CI ein eigenes individuelles Konto verwenden und das Token daran binden.

### Repositories verwalten

Als Administrator **Repositories → Bearbeiten** öffnen. Schlüssel und Typ bleiben fest. Beschreibung, Aktivierung und Gruppenfilter gelten für alle Typen. Bei lokalen Zielen steuert die Versionsregel künftige Uploads. In virtuellen Gruppen bestimmt die Reihenfolge die Priorität. Deaktivierte Ziele bleiben gespeichert, beantworten direkte Zugriffe mit HTTP 503 und werden innerhalb einer Gruppe übersprungen.

Die Listen für erlaubte und gesperrte Maven-Gruppen akzeptieren je bis zu 32 Präfixe in Punktnotation. `org.team` umfasst Untergruppen wie `org.team.xyz`. Die Gruppe `org.team2` ist eigenständig. Ein leerer Einschluss erlaubt alle Gruppen. Ausschlüsse haben Vorrang. Die Filter gelten für Pfade im Maven-Layout und ersetzen keine benutzerbezogenen Leserechte.

Ein leeres Repository kann nach Bestätigung seines Schlüssels gelöscht werden, sofern es in keiner virtuellen Gruppe verwendet wird, kein aktiver Schreibzugang darauf verweist und sein Papierkorb leer ist. Bei konkurrierenden Änderungen meldet Jarbor einen Versionskonflikt. Die Übersicht neu laden und die Änderung erneut prüfen.

### Externe Quelle einrichten

1. Den freigegebenen HTTPS-Host bei Bedarf vor dem Serverstart in `DEPOT_HOSTS` aufnehmen. Unter **Repositories → Repository anlegen** den Typ **Remote** wählen und die Basis-URL ohne Anmeldedaten eintragen.
2. Für private Quellen Benutzername und Passwort oder ein Bearer-Token des Zielservers hinterlegen. Die Browseranmeldung bei Jarbor verwendet weiterhin Benutzername und Passwort. Beim Bearbeiten lässt sich das gespeicherte Geheimnis ersetzen. Sobald der Cache Dateien enthält, sind URL, Anmeldeart und Benutzername festgelegt. Für eine andere Quelle ein eigenes Repository anlegen.
3. Bei Bedarf Proxy und Zertifikatsprofil auswählen. **Verbindung testen** ruft den relativen Testpfad per GET ab und prüft HTTP-Status, Inhaltstyp und Lesbarkeit des ersten Bytes. Der Test kontaktiert die Quelle auch bei „Nur Cache“, speichert dabei weder die Konfiguration noch die Datei und prüft keinen vollständigen Download.
4. Unter **Cache und Abrufe** die Fristen festlegen. Danach speichern und die Quelle bei Bedarf in die Suchreihenfolge einer virtuellen Gruppe aufnehmen.

| Einstellung | Standard | Zulässige Werte und Verhalten |
| --- | --- | --- |
| Metadaten | 120 s | 1 bis 86400 s für maven-metadata.xml |
| Snapshots | 120 s | 1 bis 86400 s für Dateien in Snapshot-Verzeichnissen |
| Fehlende Dateien | 30 s | 0 bis 3600 s für echte 404-Antworten. 0 deaktiviert diese Speicherung. |
| Zeitlimit | 30 s | 1 bis 120 s pro Lesevorgang. Verbindungsaufbau höchstens 10 s. |
| Wiederholungen | 1 | 0 bis 3 zusätzliche Versuche nach vorübergehenden Fehlern. Bei Retry-After über 2 s endet der aktuelle Versuch. Nach HTTP 429 merkt sich Jarbor die Wartezeit je Pfad bis zu einem Tag im Arbeitsspeicher. |
| Bei Störungen ältere Daten nutzen | Aus | Bei vorübergehenden Abruffehlern abgelaufene Dateien mit `X-Depot-Cache: stale` ausliefern. Keine Ersatzantwort bei 401, 403, 404, TLS-Prüffehler oder fehlerhafter Prüfsumme. |
| Nur Cache | Aus | Gespeicherte Dateien direkt liefern. Fehlende Dateien ergeben 404. |

Jarbor speichert Quellgeheimnisse mit AES-GCM verschlüsselt in PostgreSQL. Die Schlüsseldatei `connections.key` im Datenverzeichnis gehört zur Datenbank und muss zusammen mit ihr gesichert werden. Ein fehlender Schlüssel bei gespeicherten Geheimnissen verhindert den Start. Bei der Wiederherstellung das komplette gesicherte Datenverzeichnis einschließlich der Zertifikatsprofile verwenden.

### Maven anbinden

Für Builds am besten einen eigenen, befristeten Schlüssel in der Build-Umgebung als `DEPOT_TOKEN` bereitstellen. Dieses Beispiel in eine eigene settings.xml für den Test übernehmen. Maven mit `mvn -s settings.xml ...` starten. Ein Mirror mit dem Muster * umfasst auch Plugins. Zusätzliche Quellen müssen in der virtuellen Gruppe verfügbar sein. Snapshots bei Bedarf in einem Maven-Profil explizit aktivieren.

```xml
<settings>
  <servers>
    <server><id>maven-public</id><username>depot</username><password>${env.DEPOT_TOKEN}</password></server>
    <server><id>libs-release-local</id><username>depot</username><password>${env.DEPOT_TOKEN}</password></server>
    <server><id>libs-snapshot-local</id><username>depot</username><password>${env.DEPOT_TOKEN}</password></server>
  </servers>
  <mirrors>
    <mirror><id>maven-public</id><mirrorOf>*</mirrorOf><url>http://127.0.0.1:8181/artifactory/maven-public/</url></mirror>
  </mirrors>
</settings>
```

Für `mvn deploy` in der POM die beiden lokalen Ziele eintragen. Dazu ein Veröffentlichungstoken mit passendem Schreibbereich nutzen.

```xml
<distributionManagement>
  <repository><id>libs-release-local</id><url>http://127.0.0.1:8181/artifactory/libs-release-local/</url></repository>
  <snapshotRepository><id>libs-snapshot-local</id><url>http://127.0.0.1:8181/artifactory/libs-snapshot-local/</url></snapshotRepository>
</distributionManagement>
```

### Einstellungen

Unter **Betrieb → Einstellungen** kannst du Netzwerk, öffentliche Zertifikatsprofile, Firmenanmeldung und Freigaben konfigurieren. Die folgenden Umgebungsvariablen haben beim Start Vorrang. Dienstpfade, Datenbankverbindung und die serverseitigen TLS-Schlüssel bleiben in der Betriebsumgebung.

| Variable | Standard und Bedeutung |
| --- | --- |
| DEPOT_DATA | Absoluter privater Datenpfad. Die Startskripte wählen das Benutzerprofil. Beim direkten JAR-Start ist es ./data. |
| DEPOT_BACKUPS | Privater Sicherungsordner auf dem Server. Standard ist DEPOT_DATA/backups. Für einen abweichenden Speicherort einen absoluten Pfad angeben und bei systemd die Schreibbarkeit beachten. |
| DEPOT_PORT | 8181 |
| DEPOT_BIND | 127.0.0.1. Außerhalb der lokalen Adresse ist HTTPS erforderlich. |
| DEPOT_TLS | false. Mit true den HTTPS-Listener aktivieren. DEPOT_TLS, DEPOT_BIND und DEPOT_PORT haben Vorrang vor server.properties. |
| DEPOT_PRIVATE_GROUPS | com.firma. Vor dem ersten externen Abruf eigene interne Maven-Gruppen kommasepariert angeben. Für diese Gruppen fragt Jarbor keine externen Quellen an. |
| DEPOT_RELEASE_REPOS | Kommagetrennte Namen geschützter lokaler Freigabeziele. Ab Werk leer. |
| DEPOT_SCAN_DAYS | Gültigkeit ab Prüfzeit in Tagen, 1 bis 365, Standard 30. |
| DEPOT_DENIED_LICENSES | Kommagetrennte Lizenzkennungen, ab Werk leer. |
| DEPOT_OIDC_ISSUER | Ohne Eintrag ist die Firmenanmeldung deaktiviert. Weitere [OIDC-Einstellungen](docs/Teamfreigabe-API.md) einschließlich Gruppen und Zugangsdaten beachten. |
| DEPOT_HOSTS | repo.maven.apache.org,repo1.maven.org. Nur vertrauenswürdige HTTPS-Hosts ohne URL-Zugangsdaten zulassen. Keine Weiterleitungen. Abweichende Ports explizit als host:port angeben. |
| DEPOT_WEBHOOK_HOSTS | Standardmäßig leer. Kommagetrennte, exakte HTTPS-Ziele wie ci.example.org,ci.intern:8443. Keine URLs, Pfade oder Platzhalter. Freigabe unabhängig von DEPOT_HOSTS. |
| DEPOT_PRIVATE_HOSTS | Standardmäßig leer. Für interne Ziele zusätzlich zum Eintrag in DEPOT_HOSTS oder DEPOT_WEBHOOK_HOSTS die exakte Adresse wie repo.intern:8443 freigeben. Die Sperre interner Maven-Gruppen gilt weiterhin. |
| DEPOT_PROXIES | Standardmäßig leer. Kommaseparierte HTTP-Proxys für HTTPS-CONNECT im Format http://host:port ohne Anmeldedaten. Nur vertrauenswürdige Proxys zulassen. Der Proxy muss die Netzwerkregeln auch bei eigener DNS-Auflösung durchsetzen. |
| DEPOT_PG_HOME | PostgreSQL-Programmverzeichnis mit bin-Unterordner. Die Startpakete setzen den Pfad automatisch. |
| DEPOT_JDBC | Bei gesetzter URL wird kein lokaler Datenbankprozess gestartet. Beispiel jdbc:postgresql://127.0.0.1:5432/depot |
| DEPOT_DB_USER und DEPOT_DB_PASSWORD | Nur für die eigene externe PostgreSQL-Datenbank. Der Benutzer braucht Rechte zum Anlegen und Ändern der Tabellen, Sequenzen und Indizes. |

Für ein eigenes Zertifikatsprofil eine PEM-Datei mit den vertrauenswürdigen X.509-Zertifikaten unter `DEPOT_DATA/certificates` ablegen. Dateinamen aus Buchstaben, Ziffern, Punkt, Unterstrich und Bindestrich mit Endung `.pem` wählen. Das gewählte Profil ersetzt für diese Quelle den Java-Vertrauensspeicher. Die Prüfung des Hostnamens bleibt aktiv. Private Schlüssel gehören nicht in diesen Ordner.

Jeder Instanz ein eigenes Datenverzeichnis und eine eigene Datenbank zuweisen. Das gebündelte PostgreSQL bindet Port 55438 ausschließlich lokal. Überlappende Starts mit demselben Datenordner werden blockiert. Bei einem zweiten unabhängigen Server ist eine separate externe Datenbank erforderlich.

### API und Betriebsgrenzen

Maven und API-Clients können HTTP Basic mit Kontoname und Passwort oder ein separates Zugriffstoken per Basic oder Bearer verwenden. Die Weboberfläche nutzt Benutzername, Passwort und eine serverseitige Sitzung. Änderungen über die Websitzung benötigen den Header `X-Depot-UI: 1` und dieselbe Herkunft. Schreibzugriff ausschließlich auf lokale Ziele. Anfragen ab 1 GiB plus einem Byte oder Maven-Metadaten über 4 MiB werden abgewiesen. Die Fristen für Metadaten, Snapshots und fehlende Dateien sind je Quelle einstellbar.

| Pfad | Operation |
| --- | --- |
| /artifactory/{key}/{path} | GET, HEAD, PUT, ETag, Prüfsummen und einfacher Upload per X-Checksum-Deploy |
| /artifactory/api/system/ping | GET mit Anmeldung |
| /artifactory/api/repositories | GET mit type, packageType, limit und offset |
| /artifactory/api/storage/{key}/{path} | GET für gespeicherte Dateien und Ordner |
| /artifactory/api/storage/{key}/{path}?properties | GET für Eigenschaften einer physischen Datei. PUT mit properties=stage=qa%7Cteam=a,b setzt die genannten Schlüssel. DELETE mit properties=stage,team entfernt sie. Lokal, ohne Rekursion. |
| /artifactory/api/search/prop | GET mit Eigenschaftsnamen als Parametern, etwa ?team=backend&stage=qa. Mehrere Bedingungen müssen gleichzeitig erfüllt sein. |
| /artifactory/api/search/gavc | GET mit mindestens einem der exakten Filter g, a, v, c. Mit specific=true liefert GAVC kompakte Downloadangaben, mit X-Result-Detail: info stattdessen Dateidetails. Beide Suchen unterstützen repos mit kommaseparierten physischen Repositories und liefern maximal 1.000 Ergebnisse. |
| /artifactory/api/search/artifact | GET mit name und optional repos. Teilstrings, bis zu 1000 Ergebnisse. |
| /artifactory/api/search/checksum | GET mit sha256, sha1 oder md5 sowie optional repos |
| /api/v1/overview und /api/v1/artifacts | GET für die Übersicht und die Suche mit q, repo, property, value, groupId, artifactId, version, classifier, extension, match (contains oder exact), offset und limit |
| /api/v1/retrievals | GET für Administratoren mit requestId, q, actor, method, repo, source, path, status, outcome, from, to, before und limit. Für die nächste Seite next als before übergeben. |
| /api/v1/retrievals/{requestId}/export.json | GET für Administratoren. JSON-Bericht eines gespeicherten Abrufs einschließlich Suchweg. |
| /api/v1/activities | GET mit q, actor, repo, path, action, from (inklusive), to (exklusive), before und limit (1–100). Für die Folgeseite next als before übergeben. Die letzten 60 Ereignisse bleiben über overview verfügbar. |
| /api/v1/activities/export.csv | GET mit denselben Filtern ohne before und limit. Nur für Administratoren, UTF-8 mit BOM, Semikolon als Trennzeichen, Zeitstempel in UTC. HTTP 413 bei mehr als 10.000 Ergebnissen. |
| /api/v1/artifacts/dependencies | GET mit repo und path für die direkte Abhängigkeitsliste der zugehörigen POM aus einer physischen Quelle. Bis zu acht sichtbare POM-Fundorte pro Eintrag, maximal 2 MiB und 250 direkte Abhängigkeiten je POM. |
| /api/v1/artifacts/properties | PUT mit repo, path, revision aus propertyRevision der Dateidetails und properties als Objekt aus Schlüsseln und Wertelisten. Ersetzt alle Eigenschaften, {} löscht alle. Konflikt bei veraltetem Stand mit HTTP 409. |
| /api/v1/artifacts/tree und /api/v1/artifacts/detail | GET mit repo und path für die Ordneransicht bzw. Dateidetails |
| /api/v1/artifacts/variants | GET mit repo und path für vergleichbare Dateien in allen sichtbaren Quellen. Optional q, offset und limit. |
| /api/v1/artifacts/module-files | GET mit repo, path und sha256. scope=build für dieselbe Veröffentlichung oder scope=all für alle sichtbaren Dateien derselben Maven-Koordinaten. Optional q, offset und limit. |
| /api/v1/artifacts/pom-source | GET mit repo, path und sha256 der POM. Liefert den geprüften Text samt Kodierung und Originalgröße. Die Dateidetails liefern pomPath und pomSha256 für die zugehörige POM. |
| /api/v1/artifacts/resolution | POST mit project und target (je repo, path, sha256). Optional scope, profiles und properties. Liefert den Befund und die ausgewählten Abhängigkeiten. Für die Projektsuche GET /api/v1/artifacts mit mainPom=true. |
| /api/v1/artifacts/usage | GET mit repo, path und sha256 der Datei. view=builds für gemeldete Eingaben, view=poms für direkte Deklarationen oder view=transitive für indirekte Pfade. transitive=true ergänzt auch bei den anderen Ansichten die indirekte Trefferzahl und den Hinweis truncated. Optional q, offset und limit. |
| /api/v1/artifacts/compare und /api/v1/artifacts/compare.json | GET mit repo, path, sha256, otherRepo, otherPath und otherSha256 für Vergleich oder JSON-Download. |
| /api/v1/artifacts/versions | GET mit repo, path, offset und limit für weitere gespeicherte Versionen derselben Maven-Variante |
| /api/v1/artifacts/preview und /api/v1/artifacts/apply | POST mit action, repo, path, scope und ggf. targetRepo und targetPath. Beim Ausführen zusätzlich die revision aus der Vorschau senden. |
| /api/v1/trash und /api/v1/trash/{id}/restore | GET für den Papierkorb mit q, offset und limit. POST auf den Wiederherstellungspfad. |
| /api/v1/builds | GET mit q, name, offset und limit. POST mit name, number, artifacts und optional dependencies. |
| /api/v1/builds/{id} | GET mit Ausgaben, Abhängigkeiten und sichtbaren Freigaben. |
| /api/v1/builds/{id}/preview und /api/v1/builds/{id}/promote | POST mit targetRepo, zur Freigabe zusätzlich revision aus der Vorschau. |
| /artifactory/api/build | GET für Build-Namen, PUT für Build Info mit modules und SHA-256. Bei mehrdeutiger Zuordnung repo und path angeben. |
| /artifactory/api/build/{name} und /artifactory/api/build/{name}/{number} | GET für Laufnummern oder die modulweise Build-Info-Teilmenge. Keine Projektbereiche oder Vergleiche. |
| /api/v1/health/live und /api/v1/health/ready | GET für Prozess und Betriebsbereitschaft. Lokal ohne Anmeldung, sonst nur für Administratoren. |
| /api/v1/operations | GET für den Serverstand mit Pfaden, Startart, TLS und Sicherungsstatus. Nur für Administratoren. |
| /api/v1/monitoring | GET für das Dashboard. Alle Monitoring-Routen erfordern Administrationsrechte. |
| /api/v1/monitoring/summary und /api/v1/monitoring/metrics | GET für den Meldungszähler und Prometheus-Textmetriken. |
| /api/v1/monitoring/history | GET mit range (1h, 24h, 7d oder 30d) für gespeicherte Messwerte. |
| /api/v1/monitoring/settings | PUT mit revision, heapPercent, diskPercent, quotaPercent, failures und backupHours. Optional cpuPercent, databaseMs und requests5m. |
| /api/v1/monitoring/alerts/{id}/ack | POST zum Quittieren eines aktiven Vorfalls. |
| /api/v1/backups | GET für Verlauf, Zeitplan und Aufträge. POST für eine sofortige Sicherung. Nur Administratoren. |
| /api/v1/backups/schedule | PUT mit enabled, time im Format HH:mm sowie revision. |
| /api/v1/backups/{id}/verify und /api/v1/backups/{id}/restore | POST zur Prüfung bzw. zur Wiederherstellung mit sha256 und confirm gleich WIEDERHERSTELLEN. POST liefert 202, den Abschlussstatus über GET prüfen. |
| /api/v1/maintenance | GET für Zeitpläne und Verlauf der [Wartung](docs/Wartung-API.md). Nur für Administratoren. |
| /api/v1/storage | GET für Belegung, Quoten und Aufbewahrung. Alle Speicherendpunkte sind Administratoren vorbehalten. |
| /api/v1/storage/integrity | GET zeigt den letzten Lauf. POST mit {} startet die Prüfung. |
| /api/v1/storage/integrity/schedule | GET liest den Prüfplan. PUT mit revision, enabled, time und weekday speichert ihn. |
| /api/v1/storage/integrity/history und /api/v1/storage/integrity/history/{id}/export.json | GET liefert Zusammenfassungen oder einen einzelnen archivierten Bericht. |
| /api/v1/storage/integrity/{id}/cancel und /api/v1/storage/integrity/{id}/export.json | POST mit {} fordert den Abbruch an. GET auf export.json lädt den Bericht nach Ende des Laufs. |
| /api/v1/storage/integrity/{id}/repair/preview und /api/v1/storage/integrity/{id}/repair/apply | POST mit sha256 und backupId. Bei apply zusätzlich revision aus der Vorschau und confirm mit REPARIEREN. |
| /api/v1/storage/quota und /api/v1/storage/retention | PUT mit jeweiliger revision und quotaBytes je repo bzw. days für alle Repositories. Zum Aktivieren confirm mit AKTIVIEREN senden. |
| /api/v1/storage/preview und /api/v1/storage/apply | POST mit mode (trash oder orphans), repo und days. Zur endgültigen Ausführung zusätzlich revision aus der Vorschau und confirm mit LÖSCHEN senden. |
| /api/v1/repositories | POST für neue Ziele. Konfigurationen und Revisionen über GET /api/v1/overview lesen. |
| /api/v1/repositories/{key} | PUT mit vollständiger Konfiguration und revision. PATCH mit revision und enabled oder offline. DELETE mit ?revision=N. Nur Administratoren. |
| /api/v1/repositories/test | POST mit repository und path. Antwort enthält ok, status, elapsedMs und message. Nur Administratoren. |
| /api/v1/auth/* | GET status und POST setup, login, password, logout |
| /api/v1/users | GET und POST. PUT auf /{username} mit role und previousRole. DELETE auf /{username}. |
| /api/v1/groups | GET und POST. PUT auf /{name} mit revision. DELETE auf /{name}?revision=N. |
| /api/v1/permissions | GET und POST mit subjectType, subject, repo, prefix und level. DELETE auf /{id}. |
| /api/v1/permissions/check | POST mit username, repo und path für die Rechteauskunft. |
| /api/v1/tokens | GET, POST mit optionalem owner für die Benutzerbindung und DELETE auf /{id} durch Administratoren |

Die Artifactory-Routen bilden eine getestete Teilmenge für Maven und Gradle. Die vollständige API-Kompatibilität mit einer bestimmten JFrog-Version oder der JFrog CLI ist nicht geprüft. Virtuelle Gruppen kombinieren bis zu 32 physische Ziele. Der erste Treffer bestimmt eine Datei. Bei zeitgestempelten Snapshots bestimmt die erste Quelle mit Snapshot-Metadaten auch die Herkunft von POM, JAR und Klassifikatoren. Fehlende Dateien aus diesem Satz ergeben 404. Versionslisten und Plugin-Listen werden zusammengeführt. Bei parallelen lokalen Veröffentlichungen akzeptiert Jarbor für zehn Minuten die letzten 32 eingereichten XML-Prüfsummensätze je Pfad, jeweils nur vom ursprünglichen Absender. Ausgelieferte Prüfsummen gehören immer zu den gelieferten Bytes. Störungen brechen die Auflösung ab, sofern keine erlaubte Cache-Antwort möglich ist. Prüfsummen der Quelle werden validiert, soweit sie als unterstützte Header vorliegen. Selbst berechnete Prüfsummen sind kein Herkunftsnachweis.

**Betriebsgrenzen.** Einzelserver für vertrauenswürdige interne Netze. Keine öffentliche Freigabe, keine Mandantentrennung, kein Verzeichnisdienst und keine externen Identitätsanbieter. Die Anwendung bietet noch keine Hochverfügbarkeit. Die Speicherübersicht und die Suche nach verwaisten Objekten lesen den gesamten Objektbestand und halten die referenzierten Hashes im Arbeitsspeicher. Ersetzte Snapshots und unreferenzierte Binärdaten können Speicher belegen. Vor einem Update im gestoppten Zustand Datenverzeichnis und bei externer PostgreSQL-Instanz zusätzlich die Datenbank konsistent sichern. Die versteckte Datei `objects/.depot-store` gehört zur Datenbank und muss ab Version 0.6 in der Sicherung enthalten sein. Bei unklarer Zuordnung sperrt Jarbor die Bereinigung. Den zusammengehörigen Stand wiederherstellen und die Kennung unverändert lassen. Sicherung vor unbefugtem Zugriff schützen.

### Aus dem Quellcode bauen

Der aktuelle Quellstand verwendet [Spring Boot 4.2.1](docs/QS-Spring-Boot-4.2.md), [Spring Security 7.2.1](docs/QS-Spring-Security-4.0.md) und [Flyway für PostgreSQL](docs/QS-Flyway-4.0.md). Die [Repository-Verwaltung](docs/QS-JPA-Repositories-4.0.md), die [Identitätsverwaltung](docs/QS-JPA-Identity-4.0.md), das [Audit-Modul](docs/QS-JPA-Audit-4.0.md), die [Artefaktverwaltung](docs/QS-JPA-Artifacts-4.0.md), das [Maven-Modul](docs/QS-JPA-Maven-4.0.md), das [Build-Modul](docs/QS-JPA-Builds-4.0.md), das [Analyse-Modul](docs/QS-JPA-Analysis-4.0.md), das [Webhook-Modul](docs/QS-JPA-Webhooks-4.0.md), die [Konfiguration](docs/QS-JPA-Configuration-4.0.md) und [Betrieb und Wartung](docs/QS-JPA-Operations-4.0.md) verwenden Hibernate und Spring Data JPA. Die [Architekturtests](docs/QS-Architektur-4.0.md) laufen mit Spring Modulith und ArchUnit als Teil der Maven-Tests. Für die [Integrationstests mit PostgreSQL](docs/QS-PostgreSQL-4.0.md) startet `mvn -Ppostgres-it verify` zusätzlich eine isolierte Jarbor-Instanz mit Spring Boot Test und Testcontainers. Für den Build werden JDK 21, Maven 3.9, Node.js 24 und npm benötigt. Im Projektstamm `./build.ps1` oder `sh build.sh` ausführen. Die Skripte installieren zuerst die Web-Abhängigkeiten mit `npm --prefix web ci`. Anschließend baut `mvn clean verify` alle [fünf Module](docs/Modulstruktur-4.0.md) einschließlich der Oberfläche. Das ausführbare JAR liegt unter `target/depot.jar`. Den direkten JAR-Start mit DEPOT_PG_HOME oder DEPOT_JDBC konfigurieren.

Für einen gezielten CLI-Test genügt `mvn -pl jarbor-cli -am test`. Dafür sind weder Node.js noch PostgreSQL erforderlich. Nach dem vollständigen Build prüft `python qa/modules.py` mit Python 3.11 und dem JDK die Modulabhängigkeiten, die eingebetteten Webdateien und den CLI-Start aus einem leeren Verzeichnis.

Die Testpakete erstellt `python packaging/package.py --out target/qa-release` mit Python ab 3.11 und einem C#-Compiler (Framework csc.exe unter Windows oder mcs unter Linux). Das Skript lädt die festgelegten Laufzeitarchive von Eclipse Adoptium und PostgreSQL-Binärdateien aus dem Zonky-Projekt über Maven Central und prüft ihre SHA-256-Werte. Die Lizenztexte liegen unter licenses sowie im Laufzeitverzeichnis. Die Pakete sind lokale Testbuilds ohne Codesignatur.

### Signatur der Release-Archive

Für eine Freigabe mit einem extern verwahrten Ed25519-Schlüssel steht im Quellprojekt `packaging/release-signature.mjs` bereit. Der Befehl `node packaging/release-signature.mjs sign <Freigabeordner> 4.0.1 <privater-PEM-Pfad>` prüft beide Archive und signiert die unveränderte Prüfsummenliste. Den privaten Schlüssel nur auf dem Freigabesystem außerhalb des Projekts bereitstellen. Bereits vorhandene Signaturen werden nicht überschrieben.

Zur unabhängigen Kontrolle das Skript und den öffentlichen PEM-Schlüssel aus einer vertrauenswürdigen Quelle beziehen. Beide Archive, `SHA256SUMS.txt` und `SHA256SUMS.txt.sig` in einem Ordner bereitstellen. **Vor dem Entpacken** mit `node packaging/release-signature.mjs verify <Ordner> 4.0.1 <öffentlicher-PEM-Pfad>` prüfen. Bei einem Fehler abbrechen. Die Signatur betrifft die Paketliste mit den beiden Archiv-Hashes. Die lokalen Testpakete werden ohne Signatur erzeugt.

### Qualitätssicherung

Die Java-Tests laufen mit Maven. Für die zusätzlichen Prüfungen immer eine leere lokale Testinstanz und ein eigenes DEPOT_DATA verwenden. Sie legen Daten und Repositories an. DEPOT_URL auf die lokale Adresse setzen und für die Kontotests DEPOT_USERNAME und DEPOT_PASSWORD des isolierten Testadministrators als Prozessvariablen bereitstellen. Mit dem Browser-Test beginnen. Er kann die Ersteinrichtung übernehmen. Die Maven-Prüfung benötigt zusätzlich DEPOT_TOKEN mit Schreibrecht für beide lokale Ziele.

- `node qa/builds.mjs` und `node qa/builds-browser.mjs` prüfen Registrierung, Rechte, Historie und Freigabe. Mit DEPOT_QA_FIXTURE=1 vor den Sicherungstests ausführen. Die Build-Daten bleiben zur Wiederherstellungsprobe erhalten.
- `node qa/maven-search.mjs`, `node qa/build-links.mjs` und `node qa/maven-search-browser.mjs` prüfen Maven-Filter, Fundorte und Build-Verweise auf einer isolierten Testinstanz.
- `node qa/cli39.mjs` prüft CLI-Prozesse und GAVC-Antworten auf einer isolierten lokalen Instanz. Mit DEPOT_CLI_HOME das entpackte Paket prüfen. `node qa/portal39.mjs` prüft die passenden Terminalbefehle im Browser. [Testanleitung](docs/CLI.md)
- `node qa/properties.mjs` und `node qa/properties-browser.mjs` prüfen Eigenschaften, exakte Maven-Suche, Bearbeitungskonflikte und Zugriffsrechte auf einer isolierten Instanz mit DEPOT_QA_FIXTURE=1.
- `node qa/operations-browser.mjs` prüft die Anleitungen auf Desktop und Mobilgeräten. `node qa/https.mjs` benötigt eine lokale HTTPS-Testinstanz und eine vertrauenswürdige Test-CA über NODE_EXTRA_CA_CERTS. `node qa/load.mjs` misst den isolierten Betrieb ohne weitere Clients für 10 bis 300 Sekunden mit 2 bis 32 Clients (DEPOT_LOAD_SECONDS und DEPOT_LOAD_WORKERS). Alle drei erfordern DEPOT_QA_FIXTURE=1.
- Auf einer eigenen Testinstanz prüfen `node qa/maintenance.mjs prepare` und nach dem Neustart `node qa/maintenance.mjs restart` die Wartung. Für `node qa/maintenance-browser.mjs` eine separate, frisch eingerichtete Testinstanz verwenden.
- `node qa/monitoring-history.mjs prepare` und nach dem Neustart `node qa/monitoring-history.mjs restart` prüfen die Speicherung der Messwerte und Grenzwerte. `node qa/monitoring-history-browser.mjs` prüft die Oberfläche. Für einen lokalen Prometheus-Test siehe [Prüfbericht 3.2](docs/QS-3.2.0.md).
- `node qa/monitoring.mjs` und `node qa/monitoring-browser.mjs` seriell mit DEPOT_QA_FIXTURE=1 auf einer lokalen Wegwerfinstanz starten. Sie ändern Grenzwerte vorübergehend und erzeugen absichtlich HTTP-Fehler, Meldungen und Testbestände.
- `node qa/backups.mjs` und `node qa/backups-browser.mjs` nacheinander auf einer Wegwerfinstanz mit DEPOT_QA_FIXTURE=1, absolutem DEPOT_DATA, Standardsicherungsordner, ausgeschaltetem Zeitplan und freiem Port 55439 ausführen. Die Tests erzeugen vollständige Kopien. Vor dem HTTPS-Quellentest ausführen, da dieser sein temporäres Zertifikat nach dem Test entfernt.
- `node qa/storage.mjs` prüft Quoten, Parallelzugriffe und endgültiges Löschen in eigenen Test-Repositories. Mit DEPOT_QA_FIXTURE=1 prüft es zusätzlich die Haltefrist und die globale Objektbereinigung. Nur auf einem Wegwerfsystem und ohne parallele Tests ausführen.
- `node qa/storage-browser.mjs` prüft Quoten und Bereinigung mit Chrome bei ausgeschalteter Automatik.
- `node qa/integrity.mjs` simuliert Schäden an eigenen Testdateien im lokalen Objektspeicher. Ausschließlich seriell auf einer isolierten Wegwerfinstanz mit DEPOT_QA_FIXTURE=1, passendem DEPOT_DATA und ausgeschalteten Automatiken ausführen.
- `node qa/integrity-plan.mjs` prüft Zeitplan, Verlauf und Meldungen. Nur auf frischer isolierter Instanz mit einem Administrator, DEPOT_QA_FIXTURE=1 und lokalem DEPOT_DATA seriell ausführen. DEPOT_QA_INTEGRITY_TIMER=1 testet zusätzlich einen echten Termin. `node qa/integrity-plan-browser.mjs` prüft die Bedienung.
- `node qa/integrity-browser.mjs` prüft den Start und den JSON-Download in Chrome sowie die Bedienung bei simulierten Fehlern und Abbrüchen.
- `node qa/repair.mjs` prüft die Einzelreparatur an eigenen Testobjekten und einem eigenen Testarchiv. Nur seriell mit DEPOT_QA_FIXTURE=1 und lokalem DEPOT_DATA auf einer Wegwerfinstanz mit deaktivierten Automatiken ausführen. `node qa/repair-browser.mjs` simuliert Reparaturantworten im Browser.
- `node qa/artifacts.mjs` prüft die Artefaktverwaltung, Rechte, Konflikte und Wiederherstellung.
- `node qa/artifacts-browser.mjs` prüft die Bedienung mit Chrome auf Desktop- und Mobilgröße.
- `node qa/maven/lifecycle.mjs` prüft Versionsvorgänge, Versionslisten und Prüfsummen.
- `node qa/accounts.mjs` prüft die Sitzungs- und Kontoverwaltung.
- `node qa/permissions.mjs` prüft individuelle Freigaben, Mitglieder, Rechteentzug während eines Uploads, Rollenwechsel und gebundene Tokens.
- `node qa/permissions-browser.mjs` prüft die Rechteverwaltung in Chrome bei Desktop- und Mobilgröße.
- `node qa/maven/scoped.mjs` startet den Maven- und Gradle-Piloten mit einem eigenen Testkonto und vier eingeschränkten Freigaben. Der Test widerruft anschließend die Rechte und entfernt das Konto.
- `node qa/access.mjs` prüft Rollen, Pfadgrenzen, Release-Schutz und Widerruf.
- `node qa/cache.mjs` prüft parallele Abrufe, Offline-Modus und private Gruppen mit einem kleinen Artefakt aus Maven Central.
- `node qa/repo-browser.mjs` prüft die Repository-Verwaltung einschließlich Verbindungstest, Reihenfolge und Löschen mit Chrome und playwright-core.
- `node qa/repositories.mjs` prüft Verwaltung, Filter, Konfliktfälle, Zugangsdaten und Cache-Verhalten.
- `node qa/snapshots.mjs` prüft zusammengehörige Veröffentlichungen und parallele Versionslisten.
- `node qa/settings.mjs` prüft die Systemkonfiguration in drei Phasen mit zwei Neustarts. `node qa/settings-browser.mjs` prüft den Assistenten und die Bedienung. Die [Testvoraussetzungen für 3.1](docs/QS-3.1.0.md) beachten.
- `node qa/oidc.mjs`, `node qa/gates.mjs` und `node qa/gates-browser.mjs` prüfen Anmeldung, Gruppen, Prüfberichte und geschützte Freigaben auf einer [isolierten Testinstanz](docs/QS-3.0.0.md).
- `node qa/ci-contract.mjs`, `node qa/integrations.mjs`, `node qa/integrations-browser.mjs` und `node qa/webhook-recovery.mjs <PostgreSQL-Ordner>` prüfen getrennt das CI-Profil, die HTTPS-Zustellung, die Bedienung und den Wiederanlauf. Die [Testvoraussetzungen](docs/QS-2.9.0.md) beachten.
- `node qa/remote.mjs` benötigt JDK keytool und eine isolierte Instanz. Nur dafür zusätzlich localhost:18444 in DEPOT_HOSTS und DEPOT_PRIVATE_HOSTS freigeben. Für den CONNECT-Test DEPOT_PROXIES=http://127.0.0.1:18445 setzen. Im Testprozess DEPOT_QA_FIXTURE=1, dieselben Proxy-Einstellungen und den absoluten DEPOT_DATA-Pfad dieser Testinstanz verwenden. Das Skript erstellt und entfernt ein temporäres Zertifikatsprofil.
- `node qa/maven/pilot.mjs` führt Maven und Gradle aus. Details unter qa/maven/README.md im Quellcode.
- Für [Wiederanlauf, Last und signierte Pakettests](docs/Betriebsabnahme.md) eine eigene Wegwerfinstanz verwenden.
- `node qa/search36.mjs` und `node qa/explorer35.mjs` prüfen die erweiterte Suche, die Modulansicht und ihre API mit eingeschränktem Lesezugang in einer isolierten Testinstallation. Erfordert Chrome, `playwright-core`, `axe-core`, `DEPOT_QA_FIXTURE=1`, `DEPOT_URL` auf lokalem HTTP unter 127.0.0.1 sowie `DEPOT_USERNAME` und `DEPOT_PASSWORD` des Testadministrators. Test-Repositories und Artefakte bleiben in der Testinstanz erhalten.
- `node qa/package.mjs <neues Paket> [<veröffentlichtes 3.9.0> [<3.8.0>]]` verwendet getrennte entpackte Pakete. Ohne Zusatzargument prüft es die Neuinstallation. Mit 3.9.0 prüft es den Wechsel einschließlich Sicherung, Wiederherstellung und Neustart. Das dritte Argument testet die Ablehnung einer nicht unterstützten Version. Nur in einer isolierten Testumgebung mit `DEPOT_QA_FIXTURE=1` verwenden. Für den signierten Test zusätzlich `DEPOT_QA_SIGNED=1` und `DEPOT_QA_RELEASE` auf den absoluten Ordner der neuen Archive mit Prüfsummenliste setzen. `node qa/signed-update.mjs <neues Paket>` prüft die Signatur- und Ablehnungsfälle mit einem kurzlebigen Testschlüssel.
- `node qa/resolution.mjs` vergleicht die Klassenpfade mit dem offline ausgeführten Maven Dependency Plugin 3.8.1. Benötigt eine eigene lokale Testinstanz mit DEPOT_QA_FIXTURE=1, DEPOT_DATA, MAVEN_HOME, JAVA_HOME und dem bereits zwischengespeicherten Plugin. Mit der ausgegebenen DEPOT_RESOLUTION_ID prüft `node qa/resolution-browser.mjs` den Maven-Reiter.
- `node qa/transitive.mjs` prüft auf einer isolierten lokalen Instanz mit DEPOT_QA_FIXTURE=1 und DEPOT_DATA die Pfade und Rechte. DEPOT_TRANSITIVE_LIMIT=1 aktiviert die Belastungsfälle. Für `node qa/usage-browser.mjs` die ausgegebene DEPOT_TRANSITIVE_ID setzen. Für den direkten Browserlauf diese Variable wieder entfernen.
- `node qa/usage.mjs` prüft auf einer isolierten lokalen Instanz mit DEPOT_QA_FIXTURE=1 und DEPOT_DATA die Verwendung. Für `node qa/usage-browser.mjs` die ausgegebene DEPOT_USAGE_ID setzen. Für diese Prüfung werden Chrome, Playwright und axe-core benötigt.
- `node qa/pom-source.mjs` prüft die Textansicht auf einer isolierten lokalen Instanz mit DEPOT_QA_FIXTURE=1 und DEPOT_DATA. `node qa/pom-source-browser.mjs` prüft Suche, Kopie und Rückwege mit Chrome, Playwright und axe-core. Die Tests legen eigene Dateien und Repositories an.
- `node qa/preview.mjs` und `node qa/preview-browser.mjs` prüfen die Auswirkung eines Entwurfs auf den Suchweg. Für den zusätzlichen HTTPS-Test mit `DEPOT_QA_PREVIEW_REMOTE=1` gelten die Voraussetzungen von `qa/remote.mjs`.
- `node qa/retrievals.mjs` und `node qa/retrievals-browser.mjs` prüfen Abrufe und Oberfläche. Mit `DEPOT_QA_RETRIEVAL_REMOTE=1` führt der API-Test auch den lokalen HTTPS-Test aus. Es gelten dessen zusätzliche Voraussetzungen.
- `node qa/compare.mjs` prüft den Maven-Vergleich. Ausschließlich seriell auf einer isolierten Instanz mit DEPOT_QA_FIXTURE=1 und lokalem DEPOT_DATA bei ausgeschalteten Automatiken ausführen. Für `node qa/compare-browser.mjs` die ausgegebene DEPOT_COMPARE_ID setzen.
- `node qa/module-files.mjs` prüft auf einer isolierten lokalen Instanz mit DEPOT_QA_FIXTURE=1 und DEPOT_DATA die Moduldateiliste. Für `node qa/module-files-browser.mjs` die ausgegebene DEPOT_MODULE_ID setzen. `node qa/design-review.mjs` prüft die dunkle Oberfläche mit Chrome, Playwright und axe-core.
- `node qa/journeys-browser.mjs` benötigt eine eigene, unbenutzte Testinstanz. Auf einer weiteren Testinstanz nach der Ersteinrichtung `node qa/dependencies.mjs`, `node qa/experience-browser.mjs`, `node qa/activities.mjs` und `node qa/activities-browser.mjs` für die neuen Funktionen ausführen. Die UX-Prüfung benötigt zusätzlich axe-core. Die Test-ID des POM-Tests als DEPOT_QA_GRAPH aktiviert die Prüfung der Modulnavigation.
- `node qa/browser.mjs` prüft Chrome in Desktop- und Mobilansicht. Erfordert playwright-core und Chrome.
