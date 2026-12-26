# Repository-Verwaltung in Depot 0.6.0

Die Verwaltung liegt unter `/api/v1`. Für Maven-Clients bleibt `/artifactory/{key}/` der Zugriffspfad. Quoten für lokale Repositories gehören zur [Speicher-API](Speicher-API.md) und haben eine eigene Revision. Einen Überblick zur Installation, Anmeldung und Konfiguration bietet die [README](../README.md).

## Auswirkungen eines Entwurfs

Seit 1.5 vergleicht `POST /api/v1/repositories/preview` die gespeicherte Konfiguration und den Entwurf für einen Maven-Pfad. Die [Repository-Vorschau](Repository-Vorschau-API.md) beschreibt den Aufruf, die sieben Ergebnisarten und die Grenzen der lokalen Prüfung. Um eine externe Quelle tatsächlich zu kontaktieren, verwende den separaten Verbindungstest.

## Ablauf für eine externe Quelle

1. Mit einem Administratorkonto anmelden. Für direkte API-Aufrufe unterstützt Depot HTTP Basic mit Kontoname und Passwort. Die Weboberfläche nutzt die Sitzung mit dem Header `X-Depot-UI: 1` bei Änderungen. Standardmäßig ist der Server ausschließlich über den lokalen Rechner erreichbar.
2. `GET /api/v1/overview` liefert die verfügbaren Repositories, freigegebenen Hosts, Proxy-Adressen und Zertifikatsprofile. Die Felder heißen `repositories`, `allowedHosts`, `proxies` und `certificates`.
3. Vor dem Anlegen lässt sich die Quelle über `POST /api/v1/repositories/test` testen. Der folgende JSON-Body gibt die vollständige Testanfrage für einen öffentlichen POM-Pfad an.

```json
{
  "repository": {
    "key": "apache-team",
    "type": "remote",
    "url": "https://repo.maven.apache.org/maven2/",
    "auth": "none",
    "includes": ["org.apache"],
    "metadataSeconds": 120,
    "snapshotSeconds": 90,
    "negativeSeconds": 30,
    "timeoutSeconds": 15,
    "retries": 1,
    "staleOnError": false
  },
  "path": "org/apache/maven/maven-model/3.9.9/maven-model-3.9.9.pom"
}
```

Die Probe liefert `ok`, `status`, `elapsedMs` und `message`. Bei einem fehlgeschlagenen Verbindungsaufbau kann `status` den Wert 0 haben. Auch bei HTTP 200 für den API-Aufruf muss der Client das Feld `ok` auswerten. Der Test erzeugt keinen Cache-Eintrag.

4. Nur das innere Objekt `repository` als JSON-Body an `POST /api/v1/repositories` senden. Eine erfolgreiche Anlage liefert HTTP 201 sowie das gespeicherte Objekt mit der aktuellen `revision`.
5. Für `PUT /api/v1/repositories/apache-team` die vollständige Konfiguration einschließlich der beim Lesen erhaltenen Revision senden. Dabei bleiben `key` und `type` unverändert. Ausgelassene optionale Einstellungen werden auf ihre Standardwerte gesetzt. Die Antwort enthält die neue Revision.

## Felder und Steuerung

| Zweck | Angaben |
| --- | --- |
| Alle Typen | `key` beginnt mit einem Kleinbuchstaben, danach sind Kleinbuchstaben, Zahlen und Bindestriche erlaubt. Höchstens 63 Zeichen. `api` und `test` sind für neue Ziele reserviert. `enabled` ist standardmäßig wahr. `description` bis 240 Zeichen. `includes` und `excludes` sind Listen von Maven-Gruppenpräfixen. |
| Lokaler Speicher | `type` ist `local`. `policy` ist `release`, `snapshot` oder `mixed`. |
| Virtuelle Gruppe | `type` ist `virtual`. `members` ist die geordnete Liste von 1 bis 32 verschiedenen physischen Repository-Schlüsseln. |
| Externe Quelle | `type` ist `remote`. `url` benötigt eine zugelassene HTTPS-Adresse. `proxy` und `certificate` sind leer oder entsprechen exakt einem freigegebenen Eintrag. `offline` aktiviert den reinen Cache-Betrieb. |
| Anmeldung an der Quelle | `auth` ist `none`, `basic` oder `bearer`. Für `basic` ist `username` erforderlich. Das Passwort oder Bearer-Token nur im Feld `secret` senden. Bei unveränderter Identität hält ein leeres oder fehlendes `secret` das vorhandene Geheimnis. Der Wert wird nie zurückgegeben. `hasSecret` meldet Administratoren, ob Zugangsdaten vorliegen. |
| Status ändern | `PATCH /api/v1/repositories/{key}` erwartet etwa `{"revision":3,"enabled":false}` oder `{"revision":3,"offline":true}`. Die reine Offline-Umschaltung älterer Depot-Clients funktioniert auch ohne Revision. |
| Löschen | `DELETE /api/v1/repositories/{key}?revision=3` liefert 204. Das Repository muss leer und frei von Gruppenverweisen und aktiven, darauf beschränkten Schreibzugängen sein. Auch der zugehörige [Papierkorb](Artefakt-API.md) muss leer sein. |
| Fehler | 400 bei ungültigen Feldern, 403 bei fehlenden Rechten, 404 bei unbekanntem Ziel, 409 bei Konflikt. Nach einem Konflikt die Konfiguration neu lesen und Änderungen abgleichen. |

Die Antwort auf den Abruf einer Datei nennt mit `X-Depot-Source` das tatsächliche Repository oder `merged` für zusammengeführte Metadaten. `X-Depot-Cache: stale` kennzeichnet bei Störungen verwendete ältere Daten. Lokale Dateiinformationen über `/artifactory/api/storage/{key}/{path}` lösen keine externen Downloads aus.
