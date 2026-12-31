# Aktivitäten in Depot 1.3

[Bedienung](../README.md) · [OpenAPI für die neuen GET-Endpunkte](OpenAPI-1.3.json) · [Implementierung](../jarbor-server/src/main/java/dev/jarbor/audit/Activities.java) · [HTTP-Prüfung](../qa/activities.mjs)

## Was wurde an einer Datei geändert?

In den Dateidetails **Aktivitäten anzeigen** wählen. Depot öffnet den Verlauf mit dem physischen Repository und dem vollständigen Pfad. Für alle Änderungen der Quelle den Pfadfilter entfernen. Die Schaltfläche in den Repository-Details setzt nur den Repository-Filter. Über **Weitere Filter** lassen sich Zeitraum und Name ergänzen. Von und Bis schließen den angegebenen Kalendertag in der lokalen Zeitzone des Browsers mit ein.

Ein Eintrag verweist auf den heutigen Bestand unter diesem Namen. Bei Umbenennung oder Verschieben können Einträge unter anderem Pfad liegen. Ein CACHE-Eintrag belegt das damalige Speichern. Daraus lässt sich weder jeder spätere Abruf noch die damals wirksame Auflösungsregel ableiten. Es gibt keine nachträgliche Rekonstruktion vergangener Downloads.

## GET /api/v1/activities

Authentifizierung mit der regulären Sitzung oder den bestehenden API-Zugängen. Der Server filtert vor dem Blättern. Administratoren sehen auch administrative Ereignisse und gelöschte Repositories. Andere Konten erhalten nur Dateiaktionen gemäß den aktuellen Leserechten, Präfixen und Repository-Regeln. Bei erneut vergebenem Repository-Schlüssel bleiben Ereignisse aus einem früheren Bestand diesen Konten verborgen. Für die Kompatibilität enthält `GET /api/v1/overview` weiterhin bis zu 60 Einträge.

| Parameter | Bedeutung |
| --- | --- |
| `q` | Teilstring in Akteur, Zielpfad, Repository, Aktionscode oder deutscher Bezeichnung, bis 511 Zeichen. |
| `actor` | Teil des Akteurs, bis 128 Zeichen. |
| `repo` | Genauer Schlüssel, maximal 63 Zeichen. |
| `path` | Exaktes Ziel, maximal 1.500 Zeichen. Ein Pluszeichen im Namen als `%2B` kodieren. |
| `action` | Aktionscode, z. B. `UPLOAD`, `CACHE` oder `PROPERTIES`. |
| `from`, `to` | ISO-Zeitpunkte mit Zeitzone. Beginn inklusive, Ende exklusive. |
| `limit` | 1 bis 100. Standard und Oberfläche verwenden 30. |
| `before` | Dezimale ID aus dem vorherigen Feld `next`. |

Alle Parameter sind optional und kombinierbar. Doppelte oder unbekannte Parameter sowie unbekannte Aktionscodes führen zu HTTP 400. Ein gültiger Code außerhalb der eigenen Sichtbarkeit liefert eine leere Liste. Die Freitextsuche und der Akteursfilter ignorieren Groß- und Kleinschreibung. Prozentzeichen und Unterstriche sind keine Platzhalter.

```http
GET /api/v1/activities?repo=libs-release-local&action=UPLOAD&from=2026-01-01T00%3A00%3A00Z&limit=30
```

Die Antwort enthält `items`, `next` und `actions`. Jeder Eintrag hat `id`, `time`, `actor`, `action`, `repo` und `path`. Die Zeichenketten-ID verhindert Rundungsfehler bei großen Zahlen. `actions` ordnet den für die Rolle vorgesehenen Codes ihre deutschen Bezeichnungen zu. Bei administrativen Änderungen kann das Feld `path` beispielsweise einen Kontonamen enthalten.

Die Ausgabe beginnt mit der höchsten ID. Für die nächste Seite dieselben Filter und zusätzlich `before` mit dem Wert von `next` senden. Bei `next: null` ist die letzte Seite erreicht. Ein neu gespeichertes Ereignis verschiebt die Folgeseite nicht. Änderungen der Leserechte gelten beim nächsten Aufruf wieder. Die Abfragen teilen sich keinen dauerhaften Datenbankschnappschuss.

## GET /api/v1/activities/export.csv

Nur für Administratoren. Es gelten dieselben Filter ohne `limit` und `before`. Die Abfrage ermittelt den vollständigen gefilterten Bestand zum Exportzeitpunkt. Wenn er 10.000 Zeilen überschreitet, meldet Depot HTTP 413 und gibt keine Teilmenge aus. In diesem Fall beispielsweise monatsweise exportieren.

Die CSV enthält UTF-8 mit BOM, Semikolon als Feldtrenner, UTC-Zeit und den Aktionscode. Alle Felder sind in Anführungszeichen eingeschlossen. Doppelte Anführungszeichen werden verdoppelt, Steuerzeichen durch Leerzeichen ersetzt und mögliche Tabellenformeln mit einem vorangestellten Apostroph als Text gekennzeichnet. Die Datei enthält auch Akteure, Bezeichnungen und Pfade. Das Bereinigen der Felder anonymisiert diese Daten nicht.
