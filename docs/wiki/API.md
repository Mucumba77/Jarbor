# HTTP-API und Integrationen

## Den richtigen Zugang wählen

| Pfad | Zweck |
| --- | --- |
| `/artifactory/{key}/` | Maven- und Gradle-Zugriff über Repository-Schlüssel und Dateipfad |
| `/api/v1/` | Jarbor-Verwaltung, Suche und Betriebsdaten |
| `/api/v1/health/ready` | Bereitschaftsprobe |

Die Weboberfläche nutzt eine Sitzung. Änderungen aus der Websitzung benötigen dieselbe Herkunft und `X-Depot-UI: 1`. Für direkte Anfragen mit einem lokalen Konto unterstützt Jarbor HTTP Basic. Verwende im Netzwerk HTTPS und erteile nur die benötigten Rechte. Die [OpenAPI-Datei aus 3.9](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/OpenAPI-3.9.json) beschreibt einen Teil der API. Prüfe für den jeweiligen Einsatz die unten verlinkten Fachreferenzen.

## Beispiel mit curl

Die Befehle für Bash fragen das Passwort interaktiv ab. Ersetze `leser` durch dein Konto. Suche zuerst nach einem Fragment und frage danach den exakten Pfad aus einem passenden Treffer ab.

```bash
base=http://127.0.0.1:8181/api/v1
curl -fsS -u leser --get "$base/artifacts" \
  --data-urlencode 'artifactId=dem' \
  --data-urlencode 'extension=jar' \
  --data-urlencode 'limit=20'

curl -fsS -u leser --get "$base/artifacts/detail" \
  --data-urlencode 'repo=libs-release-local' \
  --data-urlencode 'path=com/example/demo/1.0.0/demo-1.0.0.jar'
```

Prüfe `total` und `items` in der Suche. Nutze bei mehr Treffern `offset` und `limit`. Für die Dateidetails benötigst du das physische Repository. Die Namen älterer Fachreferenzen spiegeln den Stand ihrer Einführung wider.

## Fachreferenzen

- [Abrufdiagnose](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Abrufdiagnose-API.md)
- [Aktivitaeten](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Aktivitaeten-API.md)
- [Artefakt](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Artefakt-API.md)
- [Auswirkungsanalyse](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Auswirkungsanalyse-API.md)
- [Build](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Build-API.md)
- [Eigenschaften](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Eigenschaften-API.md)
- [Integrationen](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Integrationen-API.md)
- [Integritaet](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Integritaet-API.md)
- [Maven Aufloesung](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Maven-Aufloesung-API.md)
- [Maven Suche](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Maven-Suche-API.md)
- [Moduldateien](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Moduldateien-API.md)
- [Monitoring](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Monitoring-API.md)
- [POM Quelltext](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/POM-Quelltext-API.md)
- [Rechte](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Rechte-API.md)
- [Reparatur](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Reparatur-API.md)
- [Repository](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Repository-API.md)
- [Repository Vorschau](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Repository-Vorschau-API.md)
- [Serverbetrieb](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Serverbetrieb-API.md)
- [Sicherungs](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Sicherungs-API.md)
- [Speicher](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Speicher-API.md)
- [Systemkonfiguration](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Systemkonfiguration-API.md)
- [Teamfreigabe](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Teamfreigabe-API.md)
- [Versionsvergleich](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Versionsvergleich-API.md)
- [Verwendungsanalyse](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Verwendungsanalyse-API.md)
- [Wartung](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Wartung-API.md)

[Zurück zum Handbuch](Home.md)
