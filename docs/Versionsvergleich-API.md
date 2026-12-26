# Depot 2.0.0 · Maven-Versionsvergleich

[Bedienung](../README.md) · [Maven-Suche](Maven-Suche-API.md) · [OpenAPI](OpenAPI-2.0.json)

Ab Depot 2.1 zeigt die [Moduldateiliste](Moduldateien-API.md) auch andere Classifier und Dateitypen derselben Version. Der Versionsvergleich bleibt auf denselben Dateityp und Classifier beschränkt.

## Zwei Veröffentlichungen untersuchen

Unter **Artefakte** eine konkrete Datei öffnen. Unter **Weitere Versionen** zeigt **Dieses Repository** je anderer Version die zuletzt gespeicherte passende Datei. Über **Alle Quellen und Snapshots** lässt sich auch die gleiche Version in einem anderen Repository oder ein einzelner Snapshot-Build wählen. Beide Listen sind nach Speicherzeit sortiert. **Vergleichen** macht die geöffnete Datei zur Basis und die gewählte Datei zum Ziel.

Beispiel für `versand-core-1.9.jar` und `versand-core-1.10.jar` aus zwei Repositories

- Bei höherer Maven-Version und abweichender SHA-256 hat sich der katalogisierte Inhalt geändert. Der Vergleich sagt nichts über Binärkompatibilität aus.
- Bei gleicher SHA-256 können unterschiedliche Eigenschaften oder abweichende Begleit-POMs vorliegen. Diese Unterschiede erscheinen unabhängig vom Dateiinhalt.
- Im Abschnitt **Direkte Abhängigkeiten** zeigt der Filter **Geändert** beispielsweise einen Wechsel von Version 2.4 auf 2.5 zusammen mit einer Änderung von `compile` auf `runtime`. Ändert sich der Typ oder der Classifier, erscheint die bisherige Abhängigkeit als entfernt und die neue als hinzugefügt.

**Richtung tauschen** wechselt Basis und Ziel. **JSON laden** umfasst auch die ausgeblendeten Abhängigkeiten. Der Server prüft Leserechte und Datenstand erneut. Bei einer Änderung des Vergleichsergebnisses den Vergleich neu laden.

## Varianten finden

Alle Aufrufe sind GET-Anfragen unter `/api/v1/artifacts`. Eine angemeldete Sitzung, HTTP Basic oder einen gültigen technischen Zugang mit Leserecht verwenden. Beispiel für eine lokale Testinstanz mit interaktiver Kennworteingabe

```sh
curl -u leser --get 'http://127.0.0.1:8181/api/v1/artifacts/variants' \
  --data-urlencode 'repo=libs-release-local' \
  --data-urlencode 'path=com/firma/versand-core/1.9/versand-core-1.9.jar' \
  --data-urlencode 'q=1.10'
```

`GET /variants` benötigt die physische Quelle `repo` und den relativen `path`. Die optionale Suche `q` erlaubt bis zu 511 Zeichen ohne Steuerzeichen und sucht einen Teilstring in Repository, Versionsangabe oder Dateiname unabhängig von der Groß- und Kleinschreibung. Die Seitenauswahl erfolgt über `offset` ab 0 und `limit` von 1 bis 100, standardmäßig 10.

Die Antwort enthält `total` und `items`. Jedes Element hat `repo`, `path`, `version`, `sha256` und `created`. Maßgeblich sind identische groupId, artifactId, Classifier und Dateiendung. Die Basis selbst ist ausgenommen. Leserechte und Repository-Regeln greifen vor Zählung und Seitenteilung. Die Reihenfolge ist absteigend nach Speicherzeit, dann aufsteigend nach Repository und Pfad. Mehrere Seiten sind getrennte Abfragen und können durch neue Veröffentlichungen voneinander abweichen.

## Vergleich und Export

`GET /compare` und `GET /compare.json` erwarten jeweils sechs eindeutige Parameter. Beim Export liefert Depot zusätzlich den Header `Content-Disposition` mit einem Dateinamen.

| Basis | Ziel | Angabe |
| --- | --- | --- |
| repo | otherRepo | Physisches Repository |
| path | otherPath | Relativer Pfad einschließlich Dateiname |
| sha256 | otherSha256 | Erwartete Katalogprüfsumme, 64 kleine Hexadezimalzeichen |

Die Prüfsumme der Basis steht unter `item.sha256` in `GET /detail?repo=…&path=…`. Die Zieldaten kommen aus der Variantenliste. Alle Parameter einzeln URL-kodieren, auch Pluszeichen. In der Antwort beschreiben `base` und `target` die beiden Dateien, ihre Maven-Koordinaten und den jeweiligen POM-Status.

| Feld | Bedeutung |
| --- | --- |
| order | Maven ComparableVersion ordnet das Ziel relativ zur Basis als `higher`, `lower` oder `equal` ein. `1.0` und `1.0.0` können gleichwertig sein. Zwei Zeitstempel derselben SNAPSHOT-Verzeichnisversion sind ebenfalls gleichrangig. |
| sameContent | Vergleich der SHA-256-Prüfsummen im Katalog. Die JAR wird dafür nicht erneut gelesen. Für eine Prüfung der gespeicherten Bytes gibt es die [Integritätsprüfung](Integritaet-API.md). |
| sizeDelta | Größe des Ziels minus Größe der Basis in Bytes |
| properties | Nur abweichende Eigenschaften mit `key`, `before` und `after`. Eine leere Werteliste bedeutet, dass der Schlüssel auf dieser Seite fehlt. Die Reihenfolge der Werte ist unerheblich. |
| dependencies | Bei zwei auswertbaren POMs alle direkten Deklarationen mit `before`, `after`, `change` und `fields`. Bei fehlender Auswertbarkeit null. Eine leere Liste bedeutet, dass beide POMs keine direkten Abhängigkeiten angeben. |

**Zuordnung.** Die Identität einer Abhängigkeit bilden groupId, artifactId, Typ und Classifier. Bei mehrfachen Deklarationen ordnet Depot zuerst inhaltlich identische Vorkommen einander zu. Übrige Einträge desselben Schlüssels werden in Deklarationsfolge gepaart. Die Werte von `change` sind `added`, `removed`, `changed` und `unchanged`. Bei Änderungen benennt `fields` die betroffenen Felder aus `version`, `scope`, `optional`, `managed` und `exclusions`. `managed` betrifft die Übernahme der Version aus der lokalen dependencyManagement-Angabe. Die Reihenfolge der Ausschlüsse ist unerheblich.

**Grenzen.** Der Vergleich verwendet vorhandene Dateien aus lokalen Repositories und Remote-Caches. Es erfolgen keine externen Abrufe. Die beiden ausgewählten Dateien müssen verschieden sein. Für jede Seite sucht Depot nur im selben Repository nach der zugehörigen POM einschließlich des genauen Snapshot-Zeitstempels. Der Parser wertet lokale Eigenschaften und direkt hinterlegte Versionsverwaltung aus. Übergeordnete POMs, importierte BOMs, Profile und transitive Auflösung fehlen. Hinweise einschließlich unaufgelöster Variablen stehen unter `pom.notes`.

| pom.status | Aussage |
| --- | --- |
| ok | Länge und SHA-256 der POM wurden geprüft und das Modell gelesen. |
| unavailable | Keine sichtbare POM. Pfad und Prüfsumme der POM sind null. |
| invalid | Das XML ist keine lesbare Maven-POM. |
| tooLarge | Grenze überschritten, zum Beispiel 2 MiB oder 250 direkte Abhängigkeiten. |
| unreadable | Der katalogisierte Inhalt fehlt, kann nicht sicher gelesen werden oder stimmt nicht mit Größe und Prüfsumme überein. |

Jeder Aufruf liest einen konsistenten Katalogstand. Ein separater Export ist eine neue Abfrage. Die erwarteten Prüfsummen schützen vor einer Ersetzung der ausgewählten Dateien. Eigenschaften und POMs können unabhängig davon geändert werden. Die Weboberfläche vergleicht den Export mit dem angezeigten Ergebnis. API-Clients sollten dies bei Bedarf ebenfalls tun.

Fehlerhafte oder doppelte Parameter, virtuelle Quellen oder nicht passende Varianten ergeben HTTP 400. Ohne Anmeldung gilt 401, bei fehlender oder nicht sichtbarer Datei 404. Eine ersetzte Datei liefert 409, eine deaktivierte autorisierte Quelle 503. Ein fehlender POM-Vergleich führt bei gültiger Dateiauswahl weiterhin zu 200. Der Export enthält interne Pfade, Prüfsummen und Eigenschaften und sollte entsprechend vertraulich behandelt werden.
