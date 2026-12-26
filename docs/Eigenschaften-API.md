# Depot 1.1 · Artefakteigenschaften und exakte Maven-Suche

[Suche](Eigenschaftensuche.png) · [Detailansicht](Eigenschaften.png) · [Editor](Eigenschaften-Bearbeiten.png) · [Betriebsanleitung](../README.md)

## Eine lokale Datei kennzeichnen

Beispiel für die Datei `com/firma/portal/1.0/portal-1.0.jar` im Repository `libs-release-local`. Die folgenden Befehle setzen eine laufende lokale Instanz und ein eigenes Konto mit Veröffentlichungsrecht voraus. curl fragt das Kennwort ab. Für ein internes Netzwerk die HTTPS-Adresse des eigenen Servers verwenden.

```sh
base=http://127.0.0.1:8181
item=libs-release-local/com/firma/portal/1.0/portal-1.0.jar
curl -fsS -u depot-ci -X PUT "$base/artifactory/api/storage/$item?properties=team=backend%7Cstage=qa,test&recursive=0"
curl -fsS -u depot-ci "$base/artifactory/api/storage/$item?properties"
curl -fsS -u depot-ci "$base/artifactory/api/search/prop?team=backend&stage=qa&repos=libs-release-local"
curl -fsS -u depot-ci "$base/artifactory/api/search/gavc?g=com.firma&a=portal&v=1.0"
curl -fsS -u depot-ci -X DELETE "$base/artifactory/api/storage/$item?properties=stage"
```

Der erste Aufruf setzt zwei Schlüssel. Eine erfolgreiche Änderung liefert HTTP 204. Die zweite Abfrage liefert die Eigenschaften und die URI der Datei. Beim Löschen von `stage` bleiben die anderen Schlüssel erhalten.

### Depot-API mit Konflikterkennung

1. `GET /api/v1/artifacts/detail?repo=libs-release-local&path=com/firma/portal/1.0/portal-1.0.jar` liefert neben den bisherigen Feldern `properties`, `propertyRevision` und `canAnnotate`. Die Revision gilt genau für diesen Dateistand.
2. `PUT /api/v1/artifacts/properties` mit `Content-Type: application/json` ersetzt den gesamten Satz. Die Beispielrevision muss durch den gerade gelesenen Wert ersetzt werden.

```json
{
  "repo": "libs-release-local",
  "path": "com/firma/portal/1.0/portal-1.0.jar",
  "revision": "c1aa2cf7-796c-48ed-879a-1ddc2afbd585",
  "properties": {
    "team": ["backend"],
    "stage": ["qa", "test"]
  }
}
```

3. Bei Erfolg liefert HTTP 200 die Felder `properties` und `revision`. Ein unverändert gesendeter Satz behält seine Revision. Ein leeres Objekt unter `properties` entfernt alle Schlüssel. Bei HTTP 409 die aktuellen Details neu laden, die Änderungen vergleichen und den Entwurf bewusst zusammenführen.
4. Über `GET /api/v1/artifacts?repo=libs-release-local&property=team&value=backend&q=portal&limit=20&offset=0` nach einer Eigenschaft und einem Pfadteil suchen. Ohne `value` genügt die Existenz des Schlüssels. `q` bleibt die bisherige Teilstring- bzw. Prüfsummensuche. Die Antwort enthält `total` und `items` mit den sichtbaren Treffern.

Ein Schlüssel beginnt mit einem ASCII-Buchstaben oder einer Ziffer, danach sind auch Punkt, Unterstrich und Bindestrich zulässig. Maximal 64 Zeichen je Schlüssel und 32 Schlüssel je Datei. Pro Schlüssel sind 1 bis 16 eindeutige Zeichenketten erlaubt. Jede umfasst 1 bis 256 UTF-16-Codeeinheiten ohne Steuerzeichen oder äußere Leerzeichen. Groß- und Kleinschreibung sind relevant. Die JSON-Anfrage ist auf 2 MiB begrenzt.

## Artifactory-Teilmenge

| Methode und Pfad unter `/artifactory/api` | Verhalten in Depot |
| --- | --- |
| [GET storage/{repo}/{path}?properties](https://docs.jfrog.com/artifactory/reference/getstorageitem) | Liest bei einer physischen Datei alle oder mit `properties=team,stage` ausgewählte Schlüssel. HTTP 404 bei fehlenden Treffern. Der normale Storage-Abruf ohne Parameter bleibt unverändert. |
| [PUT storage/{repo}/{path}](https://docs.jfrog.com/artifactory/reference/setitemproperties) | Ersetzt ausschließlich die in `properties` genannten Schlüssel. Mehrere Werte mit Komma, mehrere Zuweisungen mit vertikalem Strich oder Semikolon trennen. |
| [DELETE storage/{repo}/{path}](https://docs.jfrog.com/artifactory/reference/deleteitemproperties) | Entfernt die mit Komma getrennten Schlüssel in `properties`. |
| [GET search/prop](https://docs.jfrog.com/artifactory/reference/searchProperty) | Verschiedene Schlüssel werden mit UND kombiniert. Ein einzelner Wert muss in der Werteliste vorkommen. Ein leerer Wert oder ein einzelner Stern prüft die Existenz. Andere Sterne sind normale Zeichen. `repos` ist für die Repository-Auswahl reserviert. |
| [GET search/gavc](https://docs.jfrog.com/artifactory/reference/searchgavc) | Mindestens ein exaktes Suchfeld aus `g` (groupId), `a` (artifactId), `v` (Version), `c` (Classifier). Keine Platzhalter. Für zeitgestempelte Snapshots die Verzeichnisversion wie `2.0-SNAPSHOT` verwenden. |

Die Storage-Änderungen werden pro Datei serialisiert und verwenden keine clientseitige Revisionsprüfung. Bei konkurrierenden Änderungen desselben Schlüssels entscheidet die letzte Übernahme. Einzeldateien unterstützen optional `recursive=0`. Ordner, virtuelle Ziele, rekursive Änderungen und Schreiben in Remote-Caches sind ausgeschlossen. Werte mit Komma, Strich, Semikolon, Gleichheitszeichen oder Rückstrich in der PUT-Syntax zuerst mit Rückstrich maskieren und anschließend URL-kodieren. Für den einzelnen Wert `a,b` ergibt sich `properties=note=a%5C%2Cb`. Pluszeichen als `%2B` senden. Für lange oder komplexe Werte eignet sich die JSON-API.

Die beiden Suchrouten liefern höchstens 1.000 nach Repository und Pfad sortierte Speicher-URIs unter `results`. Mit `repos=repo1,repo2` auf physische Repositories einschränken. Die Suche liest lokale und bereits zwischengespeicherte Dateien und löst keine externen Downloads aus. Für virtuelle Ansichten den Repository-Filter der Depot-Suche verwenden. GAVC wertet das Maven-Pfadlayout aus, einschließlich zeitgestempelter Snapshots. Die letzte Dateiendung trennt den Classifier ab. Als zusammengesetzte Endungen berücksichtigt Depot zusätzlich `.tar.gz`, `.tar.bz2`, `.tar.xz`, `.jar.asc` und `.pom.asc`. Ungewöhnliche Dateinamen können mehrdeutig sein. Reine Classifier-Suchen können den gesamten sichtbaren Katalog durchlaufen.

## Rechte und Lebenszyklus

Leser der Datei sehen ihre Eigenschaften. Änderungen erfordern das Veröffentlichungsrecht für den konkreten lokalen Pfad. Technische Zugänge bleiben an ihre Schreibgrenzen gebunden. Die Werte sind für fachliche Kennzeichnungen vorgesehen. Keine Geheimnisse eintragen und sicherheitsrelevante Freigaben separat überprüfen. Das Ereignis `PROPERTIES` protokolliert Akteur, Zeitpunkt, Repository und Pfad.

Eine Kopie oder Build-Freigabe übernimmt den aktuellen Satz unter einer eigenen Revision. Änderungen zwischen Vorschau und Bestätigung verlangen eine neue Vorschau. Verschieben, Löschen und Wiederherstellen erhalten die Angaben auch im Papierkorb. Beim Austausch der Bytes eines Snapshots werden bisherige Angaben entfernt. Die Daten bleiben bei identischer erneuter Veröffentlichung erhalten. [Sicherungsformat 3](Sicherungs-API.md#archivversion-ab-depot-11) bewahrt die Werte auf. Nach der Wiederherstellung sind die Revisionen neu.
