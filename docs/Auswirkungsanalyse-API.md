# Jarbor 2.8 · Auswirkungen prüfen

[Anleitung](../README.md) · [Maven-Auflösung](Maven-Aufloesung-API.md) · [OpenAPI](OpenAPI-2.8.json) · [Prüfbericht](QS-2.8.0.md)

## Vor einer Änderung

Du möchtest `seekarten-1.0.jar` durch Version 2.0 ablösen. Die Leitstelle verwendet diese Version direkt. Das Hafenportal bindet sie über den Routenplaner ein. Ob die Leitstelle nach dem Profilwechsel noch die alte Datei braucht, kannst du in einem zweiten Durchlauf prüfen.

1. Öffne unter **Artefakte** die betroffene Datei und wähle **Auswirkungen prüfen**. Den Einstieg findest du auch vor dem Verschieben oder Löschen und bei einem bereits belegten Snapshot-Pfad im Upload.
2. Suche die [Projekt-POMs](2.8/1440-auswahl.png) nach Namen, Pfad oder Maven-Koordinaten. Markiere bis zu sechs Einträge. Die Auswahl bleibt bei einer neuen Suche erhalten. Beachte bei gleichen Namen die physische Quelle und den Pfad.
3. Lass **Profile** zunächst leer, wähle als **Scope** die Einstellung **Alle** und starte **Auswahl prüfen**. Öffne im [Ergebnis](2.8/1440-ergebnis.png) den Eintrag des Hafenportals, um den indirekten Pfad zu sehen.
4. Über **Auswahl ändern** kannst du mit denselben Projekten und dem Profil `flotte` erneut prüfen. In den Testdaten wechselt die Leitstelle dadurch auf 2.0. Das Hafenportal bleibt betroffen. Für die Werft fehlt eine benötigte POM. Dieser Fall [bleibt offen](2.8/1440-offen.png).
5. Prüfe die Buildberichte unabhängig von der Modellrechnung. Entscheide erst danach über die Änderung. Auch wenn du eine ganze Version bearbeiten möchtest, beschreibt der Bericht ausschließlich die geöffnete Datei. Prüfe weitere Dateien separat.

[Ergebnis auf dem Smartphone](2.8/390-ergebnis.png) · [Warnung beim Ersetzen eines Snapshots](2.8/320-snapshot.png)

## Befunde lesen

| Anzeige | Status | Aussage |
| --- | --- | --- |
| Berechneter Treffer | `selected` | Maven wählt die Zielkoordinaten im gewählten Klassenpfad. Der Pfad kann direkte und indirekte Schritte enthalten. |
| Berechneter Treffer | `model` | Genau diese POM wurde als Modellquelle gelesen, etwa als Parent, als importierte BOM, als Deskriptor oder als Ausgangsprojekt. |
| Offenes Projekt | `incomplete` | Die POM ist nicht lesbar oder die Auflösung war unvollständig. Auch unbekannte Profile und technische Grenzen können das Ergebnis offenlassen. |
| Andere Auswahl | `different` | Maven wählt eine andere Version derselben Abhängigkeit. |
| Keine Auswahl | `absent` | Keine passende Abhängigkeit im untersuchten Klassenpfad. Andere Profile oder nicht ausgewählte Projekte bleiben möglich. |

Die Summe der berechneten Treffer und offenen Projekte kann kleiner sein als die Projektauswahl. Buildberichte werden separat gezählt. Sie melden genau diese Datei als Eingabe, geprüft gegen Repository-Instanz, Pfad, Größe und SHA-256. Ein Bericht zählt einmal, selbst wenn mehrere Module die Datei melden. Die Modellrechnung allein beweist weder einen Download noch die konkrete Quelle eines JARs. Bei einem Snapshot kann eine Basiskoordinate mehrere konkrete Builds betreffen.

## Schnittstelle

`POST /api/v1/artifacts/impact` arbeitet mit den Leserechten der aktuellen Anmeldung. Die Dateireferenzen stammen zum Beispiel aus `GET /api/v1/artifacts?mainPom=true` für die Projekte und der Artefaktsuche für das Ziel. Ersetze die beispielhaften Prüfsummen durch die tatsächlichen Werte.

```json
{
  "target": {
    "repo": "libs-release-local",
    "path": "de/werft/seekarten/1.0/seekarten-1.0.jar",
    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  },
  "projects": [
    {
      "repo": "libs-release-local",
      "path": "de/werft/hafenportal/1.0/hafenportal-1.0.pom",
      "sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    },
    {
      "repo": "libs-release-local",
      "path": "de/werft/leitstelle/1.0/leitstelle-1.0.pom",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
    }
  ],
  "profiles": ["flotte"],
  "properties": {},
  "scope": "all",
  "requestId": "8fd21bb8-ad87-4a2d-b95b-eb9b049cd829"
}
```

- Eine bis sechs verschiedene Haupt-POMs aus physischen Repositories. Eine gemeinsame Konfiguration mit bis zu 20 Profilen und 20 Maven-Properties. `!name` deaktiviert ein Profil. Die Bedeutung von `all`, `compile`, `runtime` und `test` sowie die Einschränkungen entsprechen der [Einzelprüfung](Maven-Aufloesung-API.md).
- `results` folgt der Eingabereihenfolge. Pro Projekt gibt es die Felder `project`, `status`, `selectedVersion`, `scope`, `steps`, `activeProfiles` und `issues`. `matchCount` zählt `selected` und `model`. `openCount` zählt ausschließlich `incomplete`. `buildCount` bezieht sich auf alle sichtbaren Nachweise zur Datei. `builds` enthält höchstens die zehn neuesten. Weitere Berichte sind über [Verwendung prüfen](Verwendungsanalyse-API.md) erreichbar.
- `restricted` kennzeichnet pfadbeschränkte Leserechte. `coverage` beschreibt die gesamte sichtbare POM-Indizierung. Offene, teilweise ausgewertete oder fehlerhafte Dateien im Index ändern die Zahl der manuell ausgewählten Projekte nicht. Die Berechnung liest die POMs direkt aus dem gespeicherten Bestand ohne externe Downloads.
- Die optionale UUID `requestId` erlaubt `DELETE /api/v1/artifacts/impact/{id}` zum Abbrechen. Dafür dieselbe Identität benutzen. Der Abbruchaufruf antwortet mit HTTP 204, auch bei unbekannter, fremder oder bereits abgeschlossener Prüfung. Die ursprüngliche Anfrage endet bei wirksamem Abbruch mit HTTP 409. Es wird kein Teilergebnis als vollständige Prüfung ausgegeben.
- Die Einzel- und Mehrfachprüfung teilen zwei Prüfplätze. Ein Auftrag prüft seine Projekte nacheinander. Pro Maven-Prozess gelten höchstens 30 Sekunden, für die Modellarbeit der Gruppe insgesamt 60 Sekunden. Ausstehende Fälle bleiben offen. Datenbankzugriffe, Prozessstart und Übertragung kommen hinzu.
- HTTP 400 signalisiert ungültige Auswahl oder Konfiguration. 401 und 403 betreffen die Anmeldung oder Rechte. 404 bedeutet, dass die Zieldatei nicht verfügbar ist. Eine fehlende oder verborgene Projekt-POM erzeugt dagegen ein offenes Ergebnis ohne zusätzliche Dateiinformationen. 409 erfordert eine neue Prüfung, etwa nach Änderungen der Eingaben oder Lesefilter. Bei 429 sind beide Prüfplätze belegt.

## Schutz zwischen Prüfung und Ausführung

Der Bericht ist eine Momentaufnahme. Vor der Antwort prüft Jarbor die Berechtigungen, die Lesefilter der zuvor sichtbaren aktiven Quellen und die Prüfsummen der lesbaren Eingangsdateien erneut. Zwischenzeitlich neu hinzugekommene Repositories ändern die Momentaufnahme nicht. Die transitive Auflösung wird dabei nicht erneut ausgeführt.

- `POST /api/v1/artifacts/preview` und `POST /api/v1/artifacts/apply` akzeptieren optional `expectedSha256`. Bei Abweichung liefert der Server HTTP 409. Bei Versionsaktionen bezeichnet der Hash die ausgewählte Ausgangsdatei. Die `revision` aus der Vorschau schützt weiterhin den gesamten geplanten Vorgang.
- Beim PUT einer gewöhnlichen Snapshot-Datei unter `/artifactory/{repo}/{path}` kann der Client den Header `X-Depot-Expected-Sha256` mit der bisherigen SHA-256 oder `missing` für eine Neuanlage senden. Die Prüfung erfolgt vor der Übertragung und erneut unter der Schreibsperre. HTTP 412 bedeutet, dass die Vorbedingung nicht mehr stimmt. Der Client muss den aktuellen Stand neu laden. Ungültige Werte, Release-Dateien, Prüfsummen und Metadaten mit diesem Header ergeben HTTP 400.
- Diese zusätzlichen Vorbedingungen setzt die Weboberfläche. Bestehende Clients ohne sie behalten das bisherige Verhalten. Die Prüfung ändert weder Berechtigungen noch die Unveränderlichkeit veröffentlichter Releases.
