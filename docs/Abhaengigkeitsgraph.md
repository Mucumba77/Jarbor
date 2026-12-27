# Jarbor 3.7 · Abhängigkeitsgraph und Versionskonflikte

## Warum kommt eine ältere Version ins Projekt?

Öffne **Abhängigkeiten** und wähle eine gespeicherte Projekt-POM. Unter **Direkt** kannst du wie bisher den einzelnen Deklarationen folgen. Wechsle zu **Graph & Konflikte** und klicke auf **Graph erstellen**. Bei großen Projekten grenzt **Versionskonflikte** den Baum auf die betroffenen Pfade ein.

Im folgenden Beispiel benötigt das Versandportal zwei Module. Beide fordern dieselbe Bibliothek an.

| Pfad ab versand-portal 1.0 | Maven-Auswahl |
| --- | --- |
| etiketten-service 1.0 → adresskern 2.1.0 | Gewählt |
| paket-client 1.0 → adresskern 2.3.0 | Verworfen |

Öffne den Eintrag **Verworfen**. Jarbor stellt beide Pfade ab dem Projekt gegenüber. In diesem Beispiel sind sie gleich lang. Der Etikettenservice steht in der Projekt-POM zuerst. Vertauscht man die beiden Deklarationen in diesem Beispiel, wählt Maven 2.3.0. Bei einer direkten Abhängigkeit von 2.3.0 ist der Weg über den Etikettenservice länger. Versionsbereiche und zentrale Versionsvorgaben können das Ergebnis beeinflussen. Die Pfadlänge allein erklärt daher nicht jede Entscheidung.

**POM von …** öffnet die POM des unmittelbar vorangehenden Moduls. **POM-Quelltext** öffnet die zur jeweiligen Version gehörende POM. Bei geerbten Abhängigkeiten oder importierten Stücklisten kann die eigentliche Vorgabe in einer weiteren POM stehen.

## Eine zweite Konfiguration prüfen

Öffne **Profile und Properties** und gib die gewünschten Profil-IDs mit Kommas getrennt ein. Mit `!` vor einer ID deaktivierst du das Profil. Maven-Properties gehören zeilenweise in das Feld **Properties**, etwa `region=ost`. Keine Zugangsdaten eintragen. Nach einer Änderung **Graph erstellen** erneut auswählen.

Im Beispiel importiert das Profil `ladenetz` die Stückliste `versand-bom`. Sie legt für beide Pfade 2.4.0 fest. Damit bleiben zwei Pfade, eine gewählte Version und kein Versionskonflikt. Der Filter **Versionssteuerung** zeigt die vom Resolver gemeldeten Änderungen von 2.1.0 und 2.3.0 auf 2.4.0. Bereits bei der Bildung des effektiven Modells eingesetzte Werte können ohne ursprüngliche Versionsangabe erscheinen.

Der Scope bestimmt den geprüften Klassenpfad nach der Versionsauswahl. Die [Regeln für Profile, Scope, Eltern-POMs, BOMs und sichtbare Quellen](Maven-Aufloesung-API.md) entsprechen der Einzelprüfung. Die Suche im fertigen Graphen läuft lokal. Die Ansicht zeigt bis zu 50 Treffer pro Seite mit benachbarten Vorfahren. Öffne den Eintrag für den gesamten Pfad.

## API

`POST /api/v1/artifacts/graph` erwartet JSON. Nutze als Projekt eine physische Haupt-POM aus der Artefaktsuche und ihre aktuelle SHA-256-Prüfsumme. Beispiel mit Platzhalter für die Prüfsumme:

```json
{
  "project": {
    "repo": "libs-release-local",
    "path": "com/firma/versand/versand-portal/1.0/versand-portal-1.0.pom",
    "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  },
  "profiles": ["ladenetz"],
  "properties": {},
  "scope": "runtime"
}
```

Prüfe zuerst `status`. Bei `incomplete` nennt `issues` das Problem. Eine leere Knotenliste und die Nullwerte der Zähler erlauben in diesem Fall keine Aussage über Abhängigkeiten oder Konflikte. Auch fehlende Leserechte für eine benötigte POM können die Auflösung verhindern. Ein vollständiger Graph bezieht sich auf den sichtbaren Bestand. Jarbor lädt keine externen Dateien nach und führt keinen Projektbuild aus.

Bei `complete` enthält `nodes` die Einträge in Breitensuche. Die laufende `id` beginnt mit 1 und gilt innerhalb dieser Antwort. `parentId: 0` bezeichnet das Projekt. Den Pfad erhältst du, indem du den Elternverweisen bis zur 0 folgst und die Reihenfolge umkehrst. `winnerId` kann auch auf einen späteren Eintrag zeigen. `pom` enthält die physische Quelle mit Pfad und Prüfsumme.

| Zustand | Bedeutung |
| --- | --- |
| `selected` | Im gefilterten Klassenpfad enthalten. Zählt für `dependencyCount`. |
| `conflict` | Maven hat auf einem anderen Pfad eine abweichende Version gewählt. `winnerId` verweist auf diese Auswahl. Jeder verworfene Pfad zählt für `conflictCount`. |
| `duplicate` | Gleiche Version über einen weiteren Pfad. Der Teilbaum wird nur an der gewählten Stelle aufgelöst. |
| `context` | Diese Zwischenstufe gehört zum dargestellten Pfad und liegt außerhalb des gewählten Klassenpfads. |

`constraint` enthält den effektiven Versionsbereich. Passende Kandidaten desselben Bereichs erzeugen für sich keinen Konflikt. `managedFrom` enthält eine abweichende Versionsangabe vor Anwendung der Versionsverwaltung. `managedCount` zählt diese Einträge unabhängig vom Zustand. Typ und Classifier gehören zur Unterscheidung der Varianten.

Ungültige Parameter ergeben HTTP 400, fehlende Anmeldung 401, ein fehlendes oder verborgenes Projekt 404 und eine geänderte Projekt-POM 409. Bei belegten Prüfplätzen folgt 429, bei deaktivierter Quelle gegebenenfalls 503. Die [Betriebsgrenzen der Maven-Prüfung](Maven-Aufloesung-API.md#betriebsgrenzen) gelten auch hier. Die Grenze von 20.000 besuchten Knoten schließt Bereichskandidaten und mehrfache Verweise ein. Bei Überschreitung wird kein Teilgraph ausgegeben.

[OpenAPI](OpenAPI-3.7.json) · [Prüfbericht](QS-3.7.0.md) · [Anleitung](../README.md)
