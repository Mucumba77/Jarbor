# Jarbor 3.2 · Monitoring

[Dashboard](Monitoring.png) · [Meldungen](Meldungen.png) · [Betrieb](../README.md)

[Messverlauf](3.2/1440-verlauf.png) · [Grenzwerte](3.2/1440-grenzwerte.png) · [Prometheus](3.2/390-prometheus.png) · [OpenAPI](OpenAPI-3.2.json)

## Betriebsbereitschaft

Bei einer lokalen Installation lassen sich beide Prüfungen ohne Anmeldung durchführen.

```sh
curl -fsS http://127.0.0.1:8181/api/v1/health/live
curl -fsS http://127.0.0.1:8181/api/v1/health/ready
```

Der erste Aufruf prüft die HTTP-Erreichbarkeit des Prozesses unabhängig von Datenbank und Binärdaten. Der zweite fragt die Datenbank ab, prüft die gespeicherte Zuordnung des Objektverzeichnisses sowie Lese- und Schreibzugriff und verfügbaren Speicher. Erfolg liefert HTTP 200 und `{"status":"up"}`, eine fehlgeschlagene Bereitschaftsprüfung HTTP 503 und `{"status":"down"}`. Kein vollständiger Integritätstest der Dateien. Die Standardverbindung zur Datenbank kann bei Ausfall auf ein Timeout warten. Ein externer Beobachter sollte auch Zeitüberschreitungen und ausbleibende Antworten als Störung behandeln.

Nur GET über die lokale Adresse und einen lokalen Hostnamen ohne Forwarded oder X-Forwarded-For ist anonym zugänglich. Andere Zugriffe erfordern ein Administratorkonto. Bei Ausfall der Datenbank kann auch dessen Anmeldung scheitern.

## Messwerte

Alle folgenden Pfade beginnen mit `/api/v1/monitoring`. Anmeldung als Administrator per Benutzername und Passwort oder vorhandener Websitzung. Bei Websitzungen für Änderungen zusätzlich `X-Depot-UI: 1` und dieselbe Herkunft nutzen.

| Methode und Pfad | Ergebnis |
| --- | --- |
| GET auf dem Basispfad | Messzeit `time`, Version, Startzeit, Laufzeit, Bereitschaft, Ressourcen, Zähler, `series`, `repositories`, `errors`, `alerts`, `settings` und `performance` |
| POST /index | POM-Auswertung mit `{"paused":true}` pausieren oder mit `{"paused":false}` fortsetzen. Erfolg liefert HTTP 204. |
| GET /summary | `status` mit ok, warning oder critical und `unread` als Anzahl aktiver, noch unquittierter Meldungen |
| GET /history | Messverlauf der Instanz, optional mit `range` |
| GET /metrics | Prometheus-Textformat mit Typdeklarationen für Prozess, Speicher, globale Zähler und offene Meldungen |
| PUT /settings | Grenzwerte mit Revision ändern, bei Erfolg HTTP 204 |
| POST /alerts/{id}/ack | Aktive Meldung für alle Administratoren quittieren, bei Erfolg HTTP 204 |

### Leistung

[Desktop](2.7/1440-performance.png) · [Mobil](2.7/390-performance.png) · [OpenAPI](OpenAPI-2.8.json)

Das Objekt `performance` ist Teil der vollständigen Dashboard-Antwort. Kurzabfrage und Prometheus-Ausgabe verzichten auf die ausführliche Leistungsanalyse.

- `index.total` zählt physische Haupt-POMs. `pending` zählt noch offene Dateien. Von den bearbeiteten POMs sind `partial` nur teilweise ausgewertet und `failed` fehlgeschlagen. Solche Lücken sind bei der Verwendungsanalyse zu berücksichtigen.
- `index.paused` gilt für alle Repositories. Eine laufende Gruppe von höchstens 64 POMs darf abschließen. Während der Pause sind neue Dateien suchbar. Nach Fortsetzung holt der Dienst die offenen Auswertungen nach. Ein Neustart erhält die Pause. Diese betriebliche Einstellung ist kein Bestandteil einer exportierten Datensicherung. Wiederholte Anweisungen mit demselben Wert haben keine weitere Wirkung. Änderungen erscheinen als `PAUSE_INDEX` und `RESUME_INDEX` im Admin-Protokoll. Zusätzliche Felder oder ein falscher Datentyp ergeben HTTP 400.
- `requests` zählt protokollierte GET und HEAD im Fenster `windowMinutes` von 60 Minuten, begrenzt auf die letzten 100.000 Einträge der Abrufdiagnose. `cache` zählt nur erfolgreiche Antworten mit HTTP 2xx. Die Quote ist `hits / (hits + remote)`. Bei Nenner null gibt es keine Quote. `offline` und `stale` stehen separat. Lokale Dateien und zusammengeführte Metadaten zählen nicht zur Quote.
- `slowCount` zählt auch fehlerhafte Abrufe ab `slowThresholdMs` von 1.000 ms. `slow` enthält die fünf längsten, bei gleicher Dauer zuerst die jüngste Protokoll-ID. Die Diagnose öffnet über `requestId`. Der Kurzbericht enthält weder Pfade noch Konten oder Quell-URLs.

Das Dashboard aktualisiert sich alle 15 Sekunden, die Kurzabfrage alle 30 Sekunden. In ausgeblendeten Tabs ruhen die automatischen Abfragen. Hintergrundabfragen erhalten eine inaktive Sitzung nicht dauerhaft aufrecht. Der Server prüft auch ohne Browser etwa alle 30 Sekunden. Jede Messung bewertet den Zustand erneut. Das Dashboard aggregiert den aktiven Dateibestand aus der Datenbank. Die Kurzabfrage und die Prometheus-Ausgabe benötigen diese Summen nur für Repositories mit Quote.

- `started` und `uptimeSeconds` beziehen sich auf die JVM. `cpuPercent` misst den Prozess und kann bei fehlender Messung null sein. `threads` zählt aktive Plattformthreads. `heapBytes` und `heapMaxBytes` beschreiben den Java-Heap.
- `freeBytes` und `totalBytes` beziehen sich auf das Dateisystem des Objektspeichers. Bei ungültiger Zuordnung können beide null Byte melden. `storeReady` und `ready` beachten. `databaseMs` misst die Abfrage der Speicherzuordnung. `backupAt` ist der Erstellungszeitpunkt des neuesten verfügbaren, nicht als ungültig bekannten Archivs im Katalog oder null. Eine noch ausstehende Integritätsprüfung ist dabei zulässig.
- `requests`, `errors4xx` und `errors5xx` zählen abgeschlossene HTTP-Anfragen unter `/artifactory/` und `/api/v1/` einschließlich Anmeldung. Monitoring, Zustandsabfragen und statische Dateien bleiben ausgenommen. Unbehandelte Abbrüche können intern als 500 zählen, auch wenn bereits Antwortheader gesendet wurden. `series` liefert 60 Minuten in aufsteigender Reihenfolge inklusive der laufenden Minute. Vor dem Prozessstart gibt es keine Beobachtungen.
- Die Zähler je Repository umfassen Maven-Dateianfragen ab der Zuordnung zu einem bekannten Repository. Frühe Ablehnungen zählen nur global. Virtuelle Gruppen zählen die angefragte Gruppe einmal. `files` und `bytes` sind aktive logische Bestände, keine Messung der physischen Belegung. Neu angelegte Repositories erhalten eigene Zähler.
- `downloads` und `uploads` zählen erfolgreiche Maven-Dateiübertragungen einschließlich Metadaten. HEAD, HTTP 304 und separate Prüfsummen zählen nur als Anfragen. `sentBytes` und `receivedBytes` sind Nutzdaten ohne HTTP-Header. Ein erfolgreicher Upload per Prüfsumme zählt mit null empfangenen Bytes.
- `errors` umfasst die letzten 200 HTTP-Fehler, neueste zuerst. Das Feld `requestId` entspricht dem Antwortheader `X-Request-Id`. Enthalten sind feste Kurztexte, Methode, Bereich, Status, gegebenenfalls Repository, Zeitpunkt und Dauer. Das Protokoll speichert weder vollständige Pfade noch Parameter, Anfrageinhalte oder Zugangsdaten. Die regulären Serverprotokolle sind davon unabhängig.
- Prozesszähler, Live-Minutenverlauf und Fehlerliste beginnen nach einem Neustart neu. Der gespeicherte Messverlauf bleibt erhalten. `depot_up` bezeichnet die Betriebsbereitschaft. Die sieben Verkehrszähler haben das Präfix `depot_` und enden auf `_total`. Bei fehlender CPU-Messung entfällt `depot_process_cpu_percent`.

## Gespeicherter Messverlauf

`GET /api/v1/monitoring/history?range=24h` liefert `range`, den Abfragezeitpunkt `time`, die Intervalllänge `stepSeconds` und aufsteigend sortierte `points`. Ohne Angabe gilt 24h. Ein leerer, mehrfach angegebener oder unbekannter Zeitraum ergibt HTTP 400.

| range | Intervalle inkl. des laufenden | Länge |
| --- | ---: | --- |
| 1h | 60 | 1 Minute |
| 24h | 144 | 10 Minuten |
| 7d | 168 | 1 Stunde |
| 30d | 120 | 6 Stunden |

`time` eines Punkts ist der Intervallbeginn in UTC. `samples` zählt alle planmäßigen Messungen im Intervall. Pro Messgröße gilt der höchste verfügbare Wert. Diese Spitzen können zu unterschiedlichen Zeitpunkten aufgetreten sein. Bei null Messungen bleiben die Werte `null`. Fehlt nur ein bestimmter Wert wie die CPU-Auslastung während des gesamten Intervalls, bleibt nur dieses Feld `null`. Auch ein teilweise beobachtetes Intervall kann einen Wert haben.

- `heapPercent`, `diskPercent`, `cpuPercent` und `databaseMs` messen JVM-Heap, Dateisystembelegung, Prozess-CPU und die Dauer der Datenbankabfrage zur Speicherzuordnung.
- `requests5m` und `errors5xx5m` sind die jeweiligen Spitzen der gleitenden 300-Sekunden-Zähler (aktuelle und 299 vorherige Sekunden). Nach einem Neustart enthalten neue Beobachtungen nur Anfragen des neuen Prozesses. Die überlappenden Fenster nicht addieren.
- `alerts` zählt alle aktiven Meldungen, einschließlich der quittierten. Im Dashboard heißt diese Anzahl `activeAlerts`. Die eingezeichnete Grenze entspricht der heutigen Einstellung. Frühere Grenzwerte lassen sich daraus nicht ableiten.

Die erste Messung beginnt etwa 15 Sekunden nach dem Start. Zwischen zwei Prüfungen liegen etwa 30 Sekunden. Dashboard, Kurzabfragen und Prometheus lösen keine zusätzlichen Einträge aus. Daher kann eine kurzzeitige Warnung zwischen zwei Messungen im Meldungsverlauf stehen, ohne im Diagramm sichtbar zu sein. Jede planmäßige Speicherung entfernt Beobachtungen, die älter als 30 Tage sind. Bei einem Ausfall bleiben Lücken. Die Messdaten gehören zur Instanz und werden bei einer Rücksicherung auf ein neues Ziel nicht übernommen.

## Prometheus

`GET /api/v1/monitoring/metrics` liefert Text in Version 0.0.4. Beispiel für eine eigene [Prometheus-Konfiguration](https://prometheus.io/docs/prometheus/latest/configuration/configuration/). Bei vorhandener Konfiguration nur den Job unter `scrape_configs` ergänzen.

```yaml
scrape_configs:
  - job_name: jarbor
    scheme: https
    metrics_path: /api/v1/monitoring/metrics
    basic_auth:
      username: JARBOR_ADMIN
      password_file: /etc/prometheus/jarbor.password
    static_configs:
      - targets: ['jarbor.example.org:443']
```

Ziel, Zugang und ggf. Proxy-Pfad anpassen. Das lokale Administratorkonto hat umfassende Rechte. Die Passwortdatei nur dem vorgesehenen Dienst zugänglich machen. Vor dem Laden mit `promtool check config prometheus.yml` prüfen. In Prometheus zeigen `up{job="jarbor"}` den erfolgreichen Abruf und `depot_up{job="jarbor"}` die Betriebsbereitschaft an. Für den Ausfall auch fehlende Messreihen überwachen.

Neue Gauges ohne dynamische Labels, jeweils mit Präfix `depot_`

| Name | Bedeutung |
| --- | --- |
| `database_seconds` | Abfragedauer in Sekunden |
| `heap_percent`, `disk_percent` | Belegung in Prozent |
| `alerts_active` | Aktive Meldungen einschließlich quittierter |
| `http_requests_5m`, `http_errors_5xx_5m` | Anfragen und HTTP 5xx in den letzten fünf Minuten |
| `threshold_cpu_percent`, `threshold_database_seconds`, `threshold_http_requests_5m` | Konfigurierte Grenzen, 0 bedeutet aus |

### Datenbankpool ab 4.0

Spring Boot Actuator bindet die HikariCP-Messwerte an Micrometer. Jarbor gibt nur die folgenden aggregierten Serien im bisherigen Admin-Export aus. Der Export enthält keine Poolnamen, URLs oder anderen dynamischen Labels. Fehlende Messwerte werden ausgelassen. Es ist kein separater Actuator-Port erforderlich.

| Serie | Bedeutung |
| --- | --- |
| `depot_database_connections_active`, `_idle`, `_pending`, `_max` | Ausgeliehene und freie Verbindungen, wartende Anfragen und konfigurierte Höchstzahl |
| `depot_database_connection_acquire_count_total`, `depot_database_connection_acquire_seconds_total` | Anzahl und gesamte Wartezeit erfolgreicher Ausleihen |
| `depot_database_connection_usage_count_total`, `depot_database_connection_usage_seconds_total` | Anzahl und gesamte Dauer abgeschlossener Ausleihen |
| `depot_database_connection_timeouts_total` | Zeitüberschreitungen beim Bezug einer Verbindung |

Die Zähler gelten seit dem Start der jeweiligen Pools. Für eine mittlere Wartezeit im Beobachtungsfenster die Zunahme der Wartezeit durch die Zunahme der Ausleihen teilen. Bei null Ausleihen ist der Mittelwert nicht definiert.

## Schwellen und Meldungen

Vor PUT die `settings` aus der aktuellen Antwort lesen und deren Revision unverändert mitsenden. Beispiel mit Standardwerten und einer beispielhaften Revision

```json
{
  "revision": "cc9748d5-582e-4e51-9ad5-d81092e64199",
  "heapPercent": 90,
  "diskPercent": 90,
  "quotaPercent": 90,
  "failures": 3,
  "backupHours": 0,
  "cpuPercent": 0,
  "databaseMs": 0,
  "requests5m": 0
}
```

Ab 3.2 sind drei zusätzliche optionale Warnschwellen verfügbar. Der Dienst warnt ab Erreichen der jeweiligen Grenze. Null schaltet die Prüfung aus. Fehlt eines dieser Felder im PUT eines älteren Clients, bleibt sein Wert erhalten. Nur ganze Zahlen sind zulässig.

| Feld | Bereich bei aktivierter Warnung | Meldungscode |
| --- | --- | --- |
| `cpuPercent` | 1 bis 100 Prozent Prozess-CPU | `cpu` |
| `databaseMs` | 1 bis 60.000 Millisekunden | `database` |
| `requests5m` | 1 bis 1.000.000.000 Anfragen in fünf Minuten | `requests` |

Ganzzahlige Belegungsgrenzen von 1 bis 100 Prozent gelten ab Erreichen der Grenze. Die Quotenwarnung bezieht sich auf die jeweils konfigurierte [Repository-Quote](Speicher-API.md). `failures` erlaubt 1 bis 10.000 HTTP-5xx-Antworten im gleitenden Zeitfenster von 300 Sekunden. Bei `backupHours` von 1 bis 8.760 Stunden warnt Jarbor ab dem angegebenen Alter oder bei fehlender Sicherung. Null schaltet diese Prüfung aus. Ungültige Werte führen zu 400, eine überholte Revision zu 409.

Eine vollständig abgeschlossene [Integritätsprüfung](Integritaet-API.md) mit Befund erzeugt eine kritische Meldung `integrity`. Quittieren, Abbruch, Fehllauf oder Einzelreparatur heben sie nicht auf. Erst eine vollständige Prüfung ohne Fehler löst sie. Ein fehlgeschlagener Lauf oder verpasster Termin meldet `integrity_job` als Warnung, bis eine Prüfung vollständig abschließt. Der Zustand bleibt unabhängig von der Länge des Prüfverlaufs gespeichert.

Eine gestörte Speicherzuordnung oder das Erreichen der Fehlergrenze führt zu critical. Die übrigen Schwellen, der zuletzt abgeschlossene fehlgeschlagene Sicherungsauftrag und Fehler der letzten aktiven automatischen Bereinigung führen zu warning. Die höchste aktive Stufe gilt auch nach Quittierung. Der Wert ok bezeichnet einen Zustand ohne aktive Meldungen.

Quittieren erfasst Konto und Zeitpunkt. Ein zweiter Versuch oder ein inzwischen behobener Vorfall ergibt 409, eine unbekannte ID 404. Sobald die Ursache entfällt, setzt Jarbor `resolved`. Bei erneutem Auftreten entsteht eine neue ID. Grenzwerte, aktive Meldungen und die letzten 50 behobenen Vorfälle bleiben innerhalb der Instanz gespeichert. Ein [Wiederherstellungsziel](Sicherungs-API.md) startet mit eigener Überwachung. Die Aktivitäten enthalten `MONITOR_SETTINGS` und `ACK_ALERT`. Die Meldungen erscheinen in Jarbor. Für die Benachrichtigung bei einem vollständigen Dienstausfall ist eine unabhängige Überwachung erforderlich.
