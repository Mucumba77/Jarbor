# Bereitschaft, Messwerte und Störungen

## Zwei schnelle Prüfungen

```sh
curl -fsS http://127.0.0.1:8181/api/v1/health/live
curl -fsS http://127.0.0.1:8181/api/v1/health/ready
```

Diese Beispiele gelten für den lokalen Standardstart. Passe die Basisadresse nach der HTTPS-Einrichtung an.

| Beobachtung | Bedeutung und nächster Schritt |
| --- | --- |
| Beide melden `200` und `up` | Der Prozess antwortet und die Bereitschaftsprüfung ist erfolgreich. Ergänze einen bekannten authentifizierten Download. |
| Live erfolgreich, Ready meldet `503` | Prüfe Datenbank, Zuordnung des Objektverzeichnisses, Zugriff auf das Dateisystem und freien Platz. |
| Kein HTTP-Ergebnis | Prüfe den Prozess, die gebundene Adresse, den Port und die Serverprotokolle. Berücksichtige auch Zeitüberschreitungen. |

## Entwicklung im Zeitverlauf

Öffne als Administrator das Monitoring und wähle den Zeitraum der Störung. Vergleiche Fehlerraten und Antwortzeiten mit dem Datenbankpool und parallel laufenden Wartungsaufträgen. Der Endpunkt `GET /api/v1/monitoring/history?range=24h` liefert Zeitpunkte und Intervalllänge für den letzten Tag.

Für Prometheus steht `GET /api/v1/monitoring/metrics` bereit. Plane den authentifizierten Zugriff wie in der [Monitoring-Referenz](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Monitoring-API.md). Wähle Grenzwerte anhand normaler Messungen im eigenen Betrieb und prüfe die Reaktion bei einem kontrollierten Test.

Die Bereitschaftsprüfung liest keine vollständige Sammlung aller Objekte. Für gespeicherte Dateien gibt es die [Integritätsprüfung](Sicherung-und-Wartung.md).

[Zurück zum Handbuch](Home.md)
