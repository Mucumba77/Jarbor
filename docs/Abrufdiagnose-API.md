# Historische Abrufdiagnose in Depot 1.4

## Woher kam die Datei?

Ein Build hat über `portal-public` eine Bibliothek bezogen. Die Reihenfolge der Mitglieder wurde inzwischen geändert. Um die damalige Quelle zu finden, öffne als Administrator **Betrieb → Abrufe**.

1. Suche nach der **Anfrage-ID** aus dem Antwortheader `X-Request-Id`. Bei einem passenden Maven-Fehler im Monitoring führt **Abruf prüfen** direkt zur Anfrage.
2. Ohne ID kannst du nach einem Teil des Pfads suchen, etwa `basis-core/1.6.0`. Unter **Weitere Filter** lassen sich Konto, Zeitraum, HTTP-Status und angefragtes Repository kombinieren.
3. Öffne den Dateinamen. Der **Suchweg** zeigt in Reihenfolge, welche Quellen Depot damals geprüft hat. Im Beispiel fand Depot die POM erst im zweiten Mitglied `libs-release-local`.
4. Über **Bericht speichern** lädst du genau diesen Vorgang als JSON herunter. Der Bericht enthält Namen, Pfade und Angaben zu Berechtigungen. Prüfe diese vor einer Weitergabe.

[Liste der Abrufe](1.4/abrufe.png) · [Suchweg im Detail](1.4/suchweg.png) · [Mobile Ansicht](1.4/mobil-abrufe.png)

**Abrufe anzeigen** in einem Repository filtert nach dem angefragten Repository. Dieselbe Aktion an einer Datei setzt Quelle und Pfad. So findest du auch Abrufe über andere virtuelle Repositories. Wenn eine Datei fehlte, gibt es meist keine Quelle. Suche dann nur nach Pfad und angefragtem Repository.

Seit 1.5 kannst du mit **Pfad im Editor prüfen** die [Repository-Vorschau](Repository-Vorschau-API.md) öffnen. Der Link erscheint nur, wenn die Identität des angefragten Repositorys noch übereinstimmt. Die Vorschau vergleicht die aktuelle Konfiguration mit deinem Entwurf. Die historische Diagnose bleibt unverändert.

## So liest du den Suchweg

- **Angefragtes Repository** bezeichnet den Einstieg des Clients. **Quelle** bezeichnet das physische Repository, aus dem Depot den Inhalt bezogen hat. Bei kombinierten Metadaten können mehrere Quellen beitragen.
- **Cache-Treffer** bedeutet, dass Depot eine bereits gespeicherte Kopie verwendet hat. **Nur Cache** kennzeichnet den Offlinebetrieb. **Veralteter Cache** weist auf einen Rückgriff auf ältere Daten hin. Ein Treffer im Negativcache gibt ein zuvor festgestelltes Fehlen wieder.
- Die Versionsmetadaten eines Snapshots können die Wahl der Quelle bestimmen. Eine solche Vorabfrage ist im Suchweg gekennzeichnet. Die Quelle der eigentlichen Datei kann dadurch von der ersten geprüften Quelle abweichen.
- Jeder Schritt enthält die damalige Repository-Instanz, Revision und eine zutreffende Freigabe oder Rolle. Es erscheinen nur tatsächlich durchlaufene Schritte. Bereits vor der Suche ausgeblendete Mitglieder fehlen. Die Angaben rekonstruieren keine vollständige frühere Rechtekonfiguration.
- `HEAD` fragt die Verfügbarkeit ab. Auch `304` überträgt keinen Dateiinhalt. Der Serverstatus allein belegt keinen vollständigen Empfang durch den Client. Bei Prüfsummen bezieht sich der SHA-256-Wert auf die Basisdatei.

## HTTP-Schnittstellen

Beide Routen erfordern Administrationsrechte. Das [OpenAPI-Dokument](OpenAPI-1.4.json) enthält die Antwortformate und die ergänzenden Schnittstellen für Aktivitäten und Abhängigkeiten.

```http
GET /api/v1/retrievals?repo=portal-public&source=libs-release-local&q=basis-core&limit=10
GET /api/v1/retrievals?status=404&method=HEAD
GET /api/v1/retrievals/{requestId}/export.json
```

Die Liste liefert `items` absteigend nach Eintrags-ID. Für die nächste Seite übernimm `next` als `before` und behalte die übrigen Filter bei. Bei `null` endet die Liste. Nutze für den Bericht die UUID aus `requestId`. Eine unbekannte oder abgelaufene Anfrage liefert beim Export HTTP 404.

| Parameter | Bedeutung |
| --- | --- |
| `requestId` | Vollständige UUID der Anfrage |
| `q` | Teil von Name, Anfrage-ID, Pfad, angefragtem Repository oder beitragender Quelle |
| `actor` | Teil des Kontonamens oder der Bezeichnung eines technischen Zugangs |
| `repo`, `source` | Exakte Schlüssel des angefragten Repositorys und einer beitragenden Quelle |
| `path` | Exakter relativer Pfad der Basisdatei ohne Prüfsummensuffix |
| `method`, `status` | `GET` oder `HEAD` und dreistelliger HTTP-Status |
| `outcome` | `LOCAL`, `REMOTE`, `CACHE`, `OFFLINE`, `STALE`, `MERGED`, `MISS`, `DENIED` oder `ERROR` |
| `from`, `to` | Zeitstempel in UTC, Beginn inklusive, Ende exklusiv. In der Oberfläche gelten lokale Kalendertage einschließlich des letzten Tags. |
| `limit`, `before` | 1 bis 100, standardmäßig 30. Für Folgeseiten die zurückgegebene ID verwenden. |

Jeder Parameter darf nur einmal vorkommen. Sonderzeichen im Pfad URL-kodieren, etwa `%2B` für ein Pluszeichen. Bei `outcome=MERGED` steht im Feld `source` der Wert `merged`. Der Filter `source` findet die einzelnen beitragenden Repositories. Das Feld `stale` kann auch bei einer veralteten Vorabfrage gesetzt sein.

## Umfang und Aufbewahrung

Depot erfasst ab 1.4 authentifizierte Maven-Abrufe mit gültigem Repository-Schlüssel und Pfad einschließlich Prüfsummen und Fehlversuchen. Abgewiesene Anmeldungen, frühere Downloads und Schreibvorgänge sind hier nicht enthalten. Für Änderungen gibt es **Aktivitäten**.

Der Verlauf liegt in PostgreSQL und übersteht Neustarts. Sichtbar sind höchstens 30 Tage und maximal die letzten 100.000 ID-Positionen. Bei hohem Durchsatz oder Lücken in der ID-Folge kann der Zeitraum kürzer sein. Dieselben Grenzen gelten für den Export. Eine stündliche Bereinigung entfernt verbliebene abgelaufene Einträge.

Die Diagnose ist von Depot-Sicherungen ausgenommen. Ein Fehler beim Speichern der Diagnose soll die Maven-Antwort unbeeinträchtigt lassen. Der Verlauf ist deshalb kein lückenloser Revisionsnachweis. Depot speichert hier weder Passwörter noch Tokenwerte, IP-Adressen, vollständige URLs, HTTP-Header oder freie Fehlermeldungen.
