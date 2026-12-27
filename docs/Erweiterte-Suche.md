# Jarbor 3.6 · Erweiterte Suche

## Ein konkretes Beispiel

Du möchtest wissen, in welchen Repositories die Quellarchive eines Moduls liegen. Die Suche soll nur lokale Releases ab 2 KiB berücksichtigen.

1. Öffne **Artefakte → Dateien** und wähle ein Repository oder eine virtuelle Gruppe aus. Für eine Suche über alle lesbaren Quellen lass **Alle Repositories** ausgewählt.
2. Öffne **Weitere Filter**. Trage unter **Ordner** beispielsweise `com/firma/versand` ein. Wenn du bereits im passenden Ordner bist, kannst du ihn über **Aktueller Ordner** übernehmen.
3. Gib unter **Dateiname enthält** den Wert `-sources.jar` ein. Wähle **Releases** und **Lokal**, dann **KiB** als Einheit und `2` als Minimum. Übernimm die Auswahl mit **Filter anwenden**.
4. Wechsle zu **Maven-Module**. Klappe ein Modul auf, um die passenden Versionen und ihre physischen Repositories zu sehen. Bei Bedarf begrenzt du die Auswahl über **Maven-Filter** auf eine bestimmte Artifact-ID oder über **Eigenschaften** auf freigegebene Dateien.

Die Kriterien gelten gemeinsam. Alle Bedingungen müssen auf dieselbe Datei zutreffen. Eine Datei mit der passenden Größe und eine zweite mit der gesuchten Eigenschaft reichen also nicht aus. In der Modulansicht beziehen sich auch die Zähler, die angezeigte Speicherzeit und die ausgewählte Datei nur auf die passenden Treffer.

## Kriterien bearbeiten

Die aktiven Kriterien stehen unter der Suchleiste. Entferne eine Bedingung über das Kreuz oder wähle **Weitere Filter entfernen**, um nur die erweiterte Auswahl zurückzusetzen. **Suche leeren** entfernt auch die freie Suche sowie Maven- und Eigenschaftsfilter. Escape verwirft Änderungen am offenen Formular. Enter wendet die Auswahl an.

Über das Ordnersymbol eines Treffers öffnest du den tatsächlichen Ordner mit allen lesbaren Einträgen. Zurück im Browser stellt die Suche innerhalb derselben laufenden Sitzung wieder her. Beim Neuladen bleiben die Filterwerte nicht erhalten. Jarbor legt sie weder in der Adresszeile der Oberfläche noch im lokalen Webspeicher ab. Die HTTP-Anfragen an die API enthalten die Werte als Abfrageparameter.

## Bedeutung der Filter und API-Parameter

Die folgenden Angaben gelten für `GET /api/v1/artifacts` und `GET /api/v1/artifacts/modules`. Für die Versionsliste zusätzlich `moduleGroup` und `moduleArtifact` und dieselben Suchkriterien übergeben. Jedes optionale Feld höchstens einmal angeben und ungenutzte Felder weglassen.

| Feld | Parameter | Wirkung |
| --- | --- | --- |
| Ordner | `folder` | Relativer Pfad ohne Repository, einschließlich Unterordnern. `org/test` trifft nicht auf `org/testing` zu. Großschreibung beachten. Ein abschließender Schrägstrich ist optional. Maximal 1.500 Zeichen ohne diesen Schrägstrich. |
| Dateiname enthält | `fileName` | Wörtliches Fragment im letzten Pfadsegment, unabhängig von Großschreibung. Bis zu 512 Zeichen aus Buchstaben A–Z, a–z, Ziffern und `_+@.~-`. Keine Platzhalter. Pluszeichen als `%2B` kodieren. |
| Versionstyp | `kind` | `release` oder `snapshot` berücksichtigt nur Dateien mit erkennbaren Maven-Koordinaten. Maßgeblich ist die Verzeichnisversion, auch bei zeitgestempelten Snapshots. Ohne Filter zeigt die Dateiansicht auch lose Dateien und Metadaten. |
| Herkunft | `source` | `local` für lokale Repositories, `remote` für bereits gespeicherte Dateien im Remote-Cache. In virtuellen Gruppen zählt die physische Quelle. Die Suche lädt nichts nach. |
| Gespeichert | `storedFrom`, `storedTo` | UTC-Kalendertage im Format `JJJJ-MM-TT`, jeweils inklusive. Das Enddatum umfasst auch den letzten Sekundenbruchteil des Tages. Die Trefferliste zeigt Speicherzeiten in der lokalen Zeitzone des Browsers. |
| Dateigröße | `minBytes`, `maxBytes` | Inklusive Grenzen pro Datei. Die Oberfläche rechnet ganze Byte, KiB, MiB oder GiB in Byte um. Die API erwartet ganze Byte von 0 bis 9.007.199.254.740.991. Für eine genaue Größe beide Grenzen gleich setzen. |
| Reihenfolge | `sort` | `newest` ist der Standard. `oldest` zeigt die ältesten Speicherzeiten zuerst. `name` sortiert Dateien nach Dateinamen und Module nach Artifact-ID, jeweils ohne Beachtung der Großschreibung. |

Bei Modulen sowie bei jedem Paar aus Version und Quelle zählt als Speicherzeit die jüngste passende Datei. Die Namenssortierung lässt die aufgeklappten Versionen in absteigender zeitlicher Reihenfolge. Die Sortierung bestimmt keine Rangfolge nach Maven-Versionsnummer. Bei gleichen Sortierwerten entscheiden Repository und Pfad, bei Modulen Group-ID und Artifact-ID, bei Versionen die Versionszeichenfolge und das Repository.

Einzelne Grenzen dürfen offenbleiben. Umgekehrte Bereiche, leere Werte der neuen Kriterien, unbekannte Felder und doppelte Parameter führen zu HTTP 400. Rechte und Filter werden vor Gruppierung, Zählung und Seitenauswahl angewendet. `offset` beginnt bei 0, `limit` hat den Standard 50 und das Maximum 200.

```http
GET /api/v1/artifacts/modules?repo=maven-public&folder=com%2Ffirma%2Fversand&fileName=-sources.jar&kind=release&source=local&minBytes=2048&sort=name
```

[Maven-Suche](Maven-Suche-API.md) · [Modul-Explorer](Modul-Explorer.md) · [OpenAPI](OpenAPI-3.6.json)
