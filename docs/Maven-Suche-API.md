# Depot 1.2 · Maven-Suche und Fundorte

[Suchmaske](Maven-Suche.png) · [Fundorte](Fundorte.png) · [Einbindung](Maven-Details.png) · [Artefaktverwaltung](Artefakt-API.md)

## Vom Deployment zur passenden URL

Unter **Artefakte → Maven-Filter** beispielsweise `portal` als artifactId eingeben und **Maven-Filter anwenden** wählen. Optional mit Version, Repository und Eigenschaft eingrenzen. **Alle Repositories** schließt alle lesbaren physischen Quellen ein. Die Auswahl einer virtuellen Gruppe grenzt die Suche auf deren sichtbare Kandidaten ein. Die Reihenfolge der Gruppenmitglieder entscheidet anschließend, welcher Kandidat über die Gruppen-URL abrufbar ist.

Eine Trefferzeile nennt das physische Repository. Die Dateidetails zeigen unter **Virtuelle Zugriffe** die jeweilige Quelle der Gruppe und unter **Weitere Ablageorte** die anderen physischen Vorkommen am selben Pfad. Beispiel aus der Abbildung [Fundorte](Fundorte.png) für `portal-api-1.2.0.jar` in `portal-releases`.

| Zugang | Ausgewählte Quelle | Bedeutung |
| --- | --- | --- |
| portal-public | portal-releases | Die ausgewählte Datei ist über diese Gruppe erreichbar. |
| portal-intern | portal-staging | Eine andere Datei hat Vorrang. Vor dem Einbinden den Inhalt prüfen. |
| portal-archiv | portal-archiv | Eigenständige Ablage mit gleicher SHA-256-Prüfsumme. |

Diese Vorschau liest den Katalog und löst keine externen Downloads aus. Ein Abruf kann den Remote-Cache aktualisieren oder eine bisher ungecachte Datei finden. Die Anzeige beschreibt den aktuellen Bestand. Für eine frühere Veröffentlichung sind die gemeldeten Build-Daten und ihre Prüfsummen maßgeblich.

## Unterschiede zwischen Veröffentlichungen

Ab 2.0 unter **Weitere Versionen** eine passende Datei auswählen und **Vergleichen** öffnen. Über **Alle Quellen und Snapshots** lassen sich auch dieselbe Version in verschiedenen Repositories und zeitgestempelte Dateien vergleichen. Die [Vergleichs-API](Versionsvergleich-API.md) beschreibt Versionsreihenfolge, Dateiprüfsummen, Eigenschaften und direkte POM-Abhängigkeiten.

## Erweiterte Filter ab 3.6

Über **Weitere Filter** lassen sich Dateiname, Ordner, Versionstyp, Herkunft, Speicherzeitpunkt und Dateigröße mit den bisherigen Kriterien kombinieren. Die [erweiterte Suche](Erweiterte-Suche.md) beschreibt die Parameter und die Sortierung für Dateien und Module.

## Suche per HTTP

Für die folgenden GET-Anfragen ein Konto mit Leserechten verwenden. Die Webanwendung verwendet eine Sitzung. Das Beispiel mit curl fragt das Kennwort interaktiv ab. Den Namen und die lokale Adresse an die Installation anpassen. Über das Netzwerk HTTPS verwenden.

```sh
curl -u leser --get 'http://127.0.0.1:8181/api/v1/artifacts' \
  --data-urlencode 'groupId=firma' --data-urlencode 'artifactId=porta' \
  --data-urlencode 'version=1.2' --data-urlencode 'extension=jar'
```

| Beispiel unter `/api/v1/artifacts` | Wirkung |
| --- | --- |
| `?q=:portal:` | Teil der artifactId, andere Felder offen |
| `?q=firma:porta:1.2:sour:jar` | Fünf unabhängige Fragmente in der Reihenfolge groupId, artifactId, version, classifier, extension |
| `?repo=portal-public&artifactId=portal-api&extension=jar&match=exact` | Exakte Artefakt-ID und Endung einschließlich Groß-/Kleinschreibung. Enthält auch JARs mit Classifier. |
| `?groupId=firma&property=stage&value=approved` | Kombination mit einer [Eigenschaft](Eigenschaften-API.md) |
| `?q=com.firma.portal&offset=0&limit=20` | Freitext in Pfad oder Gruppenname. Eine vollständige MD5-, SHA-1-, SHA-256- oder SHA-512-Prüfsumme ist ebenfalls möglich. |

Standard ist `match=contains`, ein Vergleich ohne Berücksichtigung der Groß-/Kleinschreibung. `match=exact` betrifft die Maven-Felder einschließlich der Kurzform in `q`. Leere Positionen in der Kurzform sind offen. Freitext, Koordinaten und Eigenschaften werden mit UND verknüpft. Die Antwort enthält `total` und `items`, sortiert nach Speicherzeit absteigend, Repository und Pfad. `offset` beginnt bei 0, `limit` hat den Standard 50 und das Maximum 200. Rechte werden vor der Zählung und der Seitenauswahl angewendet.

Unbekannte oder mehrfach gesetzte Parameter führen zu HTTP 400. Ein Feld umfasst 1 bis 512 ASCII-Buchstaben, Ziffern oder Zeichen aus `_+@.~-`. Die Endung beginnt ohne Punkt. Pluszeichen als `%2B` kodieren. `q` erlaubt maximal 511 Zeichen. Es gibt keine Joker oder regulären Ausdrücke. Der [GAVC-Adapter](Eigenschaften-API.md) behält seine eigenständige exakte Suche.

## Details und Versionen

`GET /api/v1/artifacts/detail?repo=portal-releases&path=com/firma/portal/portal-api/1.2.0/portal-api-1.2.0.jar` verwendet das physische Repository des Treffers. Die Antwort ergänzt die bisherigen Dateidetails.

| Feld | Inhalt |
| --- | --- |
| `maven` | groupId, artifactId, version, classifier und extension. Ohne Classifier ist dieser leer. Bei nicht erkannten Pfaden ist das Objekt null. |
| `pomPath` | Relativer Pfad der lesbaren, gespeicherten POM derselben Quelle, sonst null. Bei zeitgestempelten Snapshots bleiben Zeitstempel und Buildnummer erhalten. |
| `locations` | Je Eintrag repo, type, source, state und sha256. Der ausgewählte Speicherort steht zuerst. |
| `buildLinks` | Bis zu zehn sichtbare [Build-Verweise](Build-API.md) mit id, name, number und role. Rollen sind output, dependency und promotion. Abgleich über Repository-Identität, Pfad, Größe und SHA-256. |

| state | Bedeutung |
| --- | --- |
| selected | Ausgewählte Quelle direkt oder über eine Gruppe |
| identical | Andere Quelle mit gleicher SHA-256-Prüfsumme |
| different | Derselbe Pfad hat anderen Inhalt |
| merged | Die Gruppe führt Metadaten zusammen. Keine einzelne Quelle oder Prüfsumme. |
| unavailable | Die Gruppe hat einen Kandidaten, liefert ihn aber nach den Snapshot-Regeln nicht aus. Quelle und Prüfsumme bleiben leer. |

`GET /api/v1/artifacts/versions` verwendet dieselben Parameter repo und path sowie optional offset und limit (Standard 10, maximal 100). Antwort mit total und items aus version, path, sha256 und created. Pro anderer Version erscheint der zuletzt gespeicherte lesbare Treffer derselben Gruppe, Artefakt-ID, Endung und desselben Classifiers im selben Repository. Die Reihenfolge folgt der Speicherzeit. Eine Zeitreihe aller Snapshot-Builds ist daraus nicht ableitbar.

## Technische Grundlage

Die Felder werden aus dem [Maven-Repository-Layout](https://maven.apache.org/repositories/layout.html) abgeleitet. Bei [entfernten Snapshots](https://maven.apache.org/repositories/remote.html) ist die gesuchte Version die Verzeichnisversion wie `1.2-SNAPSHOT`. Depot liest dafür weder POM-Inhalte noch Fremdindizes aus. Bei Classifiern mit Punkten zählt in der Regel der letzte Punkt als Beginn der Endung. Depot erkennt zusätzlich tar.gz, tar.bz2, tar.xz, jar.asc und pom.asc als zusammengesetzte Endungen. Unübliche Pfade bleiben über Pfad und Prüfsumme auffindbar.

Den abgeleiteten Index erstellt Depot bei der ersten Übernahme eines Depot-Katalogs oder nach Rücksicherung stapelweise. Der GIN-Index unterstützt exakte Koordinaten. Fragmentabfragen können einen großen Teil des sichtbaren Katalogs lesen. Für große Datenmengen empfiehlt sich eine Messung mit den eigenen Suchmustern.
