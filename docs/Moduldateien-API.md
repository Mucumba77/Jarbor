# Depot 2.1.0 · Moduldateien

[Anleitung](../README.md) · [OpenAPI](OpenAPI-2.1.json) · [Versionsvergleich](Versionsvergleich-API.md) · [Maven-Suche](Maven-Suche-API.md)

## Eine Veröffentlichung untersuchen

Unter **Abhängigkeiten** eine POM öffnen. **Moduldateien** steht am Startmodul und an jedem sichtbaren POM-Fundort bereit. Auch eine einzelne Maven-Datei ohne lesbare POM bietet unter **Artefakte** diesen Einstieg. Aus der Liste lassen sich Datei-URLs kopieren und Details öffnen. **Zurück zu Moduldateien** kehrt zu Quelle, Filter und Seite zurück. Beim Schließen der Liste bleibt die Ansicht des Abhängigkeitsgraphs erhalten.

## Schnittstelle

`GET /api/v1/artifacts/module-files` liest den Katalog in einer konsistenten Transaktion. Eine gültige Sitzung, HTTP Basic oder einen technischen Zugang mit Leserecht verwenden. Beispiel mit lokaler Kennworteingabe und Platzhaltern für die Referenz aus der Dateiansicht

```sh
curl -u leser --get 'http://127.0.0.1:8181/api/v1/artifacts/module-files' \
  --data-urlencode 'repo=libs-release-local' \
  --data-urlencode 'path=de/werft/routenplaner/2.4.0/routenplaner-2.4.0.jar' \
  --data-urlencode "sha256=$DEPOT_DATEI_SHA256" \
  --data-urlencode 'scope=all' --data-urlencode 'q=sources'
```

| Parameter | Bedeutung |
| --- | --- |
| repo, path | Erforderlich. Physische Quelle und relativer Pfad einer lesbaren Maven-Datei. |
| sha256 | Erforderlich. 64 kleine Hexadezimalzeichen aus `item.sha256` der Dateidetails oder dem POM-Fundort. |
| scope | `build` als Standard oder `all`. |
| q | Optionaler Teiltext im Dateinamen oder Repository, ohne Unterscheidung der Groß- und Kleinschreibung. Maximal 511 Zeichen ohne Steuerzeichen. |
| offset, limit | Start bei 0. Standardmäßig 10 Treffer, erlaubt sind 1 bis 100. |

**Dieser Build** verwendet denselben Pfadstamm im selben Repository. Bei `kern-1.0-20260120.081500-1.pom` gehört `kern-1.0-20260120.081500-1-sources.jar` dazu. Die Buildnummer 10 und eine ungestempelte SNAPSHOT-Datei gehören nicht dazu. Bei Releases und einfachen Snapshots ist nur die Zuordnung nach Dateinamen möglich.

**Alle Quellen** berücksichtigt jede lesbare physische Ablage mit gleicher groupId, artifactId und Version. Verschiedene Dateitypen, Classifier und Snapshot-Builds sind enthalten. Die Ausgangsdatei erscheint in beiden Ansichten, sofern sie zum Filter passt. Virtuelle Gruppen erzeugen keine Duplikate. Die Abfrage lädt keine externen Dateien nach.

**Antwort** mit `total` und `items`. Jedes Element enthält `repo`, `path`, `sha256`, `size` in Bytes, `created`, `classifier` und `extension`. Ohne Classifier ist der Wert leer. Die Ausgangsquelle steht zuerst, danach wird nach Repository und Pfad sortiert. Leserechte, Pfadregeln und Filter wirken vor Zählung und Seitenbildung. Ein Seitenwechsel liest den aktuellen Stand erneut.

Ungültige, doppelte oder unbekannte Parameter, virtuelle Ausgangsquellen und Dateien ohne Maven-Koordinaten ergeben HTTP 400. Ohne Anmeldung gilt 401, für fehlende oder unzugängliche Ausgangsdateien 404, bei geändertem Kataloghash 409 und bei deaktivierter zulässiger Quelle 503. Nach 409 die Ausgangsdatei erneut prüfen. Die SHA-256 bindet die ausgewählte Datei, nicht die gesamte Veröffentlichung. Die [Integritätsprüfung](Integritaet-API.md) prüft den physischen Inhalt.
