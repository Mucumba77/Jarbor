# Jarbor 3.6 · Maven-Module

## Ein Modul finden

1. **Artefakte → Maven-Module** öffnen. Alternativ über „Suchen und öffnen“ nach „Maven-Module“ suchen.
2. Im Suchfeld zum Beispiel `com.firma:invoice-client` eingeben. Für exakte Treffer im Maven-Filter Group-ID und Artifact-ID eintragen und **Exakt** wählen. Optional ein Repository und eine Eigenschaft auswählen.
3. Die Zeile des Moduls öffnen. Jede Zeile darunter steht für eine Version in einem physischen Repository. Zwei Quellen für dieselbe Version ergeben zwei Zeilen. Die Anzahl unterschiedlicher Versionen bleibt dabei eins.
4. Den Dateinamen wählen, um Details und virtuelle Zugriffe zu sehen. Das Vergleichssymbol öffnet den Versionsvergleich. Über das Ordnersymbol gelangst du zu den Dateien im physischen Repository. Dort gilt die vorherige Suche nicht. Mit Zurück im Browser kehrst du zur Auswahl zurück.

Enter und Leertaste öffnen und schließen die Modulzeile. Escape innerhalb der aufgeklappten Zeile schließt sie und setzt den Fokus zurück. Beim Wechsel zwischen Dateien und Modulen bleiben die Filter erhalten. Jarbor merkt sich die Suche und die zuletzt gewählte Modulzeile vorübergehend im Arbeitsspeicher. Ein Neuladen der Seite übernimmt nur die Ansicht, das Repository und gegebenenfalls den Ordner aus der URL.

## Die Zahlen lesen

Die Modulansicht verwendet die gespeicherten Dateien mit erkennbaren Maven-Koordinaten. Alle Zähler berücksichtigen nur lesbare Dateien, die zu den aktuellen Filtern passen. Ein Filter auf `sources` kann die angezeigte Zahl der Versionen und Quellen verringern. Dateien ohne Maven-Koordinaten und Maven-Metadaten findest du in der Dateiansicht.

„Zuletzt gespeichert“ bezieht sich auf die jüngste passende Datei. Der zuletzt gespeicherte Stand kann auch eine ältere Maven-Version sein. Bei zeitgestempelten Snapshots zählt die Verzeichnisversion, etwa `1.0-SNAPSHOT`. Eine Zeile wählt aus den Treffern zuerst eine JAR ohne Classifier, danach eine POM ohne Classifier, sonst eine andere Datei. Innerhalb derselben Priorität gewinnt die jüngste Speicherung, bei Gleichstand der Pfad in aufsteigender Reihenfolge. Die angezeigte Zeit kann daher von der Speicherzeit der ausgewählten Datei abweichen.

Bei virtuellen Repositories erscheinen die sichtbaren physischen Kandidaten. Welche Quelle für einen konkreten Pfad Vorrang hat, zeigen die Dateidetails. Die Ansicht liest ausschließlich den Katalog und veranlasst keine Downloads. Die Anzahl der Quellen sagt nichts über identische Dateiinhalte aus. Zum Prüfen die SHA-256-Werte vergleichen.

## HTTP-Schnittstelle

`GET /api/v1/artifacts/modules` akzeptiert die [Filter der Dateisuche](Maven-Suche-API.md) einschließlich `mainPom`. Die Antwort enthält `total` vor der Seitenauswahl und `items`. Standard sind `offset=0` und `limit=50`, höchstens 200 Einträge pro Seite. Die Standardreihenfolge ist absteigend nach letzter Speicherung, dann aufsteigend nach Group-ID und Artifact-ID bzw. Version und Repository. Jede Anfrage liest einen konsistenten Datenstand. Zwischen zwei Seiten können sich Bestand und Berechtigungen ändern.

| Anfrage | Inhalt je Treffer |
| --- | --- |
| `?repo=maven-public&artifactId=invoice` | `groupId`, `artifactId`, Anzahl unterschiedlicher `versions` und `sources`, Anzahl `files`, Zeitpunkt `created` |
| `?repo=maven-public&artifactId=invoice&moduleGroup=com.firma&moduleArtifact=invoice-client` | `version`, physisches `repo`, Anzahl `files`, Zeitpunkt `created`, ausgewählter `path` und `sha256` |

`moduleGroup` und `moduleArtifact` immer gemeinsam übergeben. Die zusätzliche Auswahl ist exakt und berücksichtigt Groß- und Kleinschreibung. Für dieselbe Ergebnismenge alle ursprünglichen Filter erneut senden. Ungültige, unbekannte oder doppelte Parameter führen zu HTTP 400. Eine gültige Auswahl ohne lesbare Treffer liefert eine leere Liste.

[Erweiterte Suche](Erweiterte-Suche.md) · [OpenAPI 3.6](OpenAPI-3.6.json) · [Moduldateien](Moduldateien-API.md) · [Versionsvergleich](Versionsvergleich-API.md)
