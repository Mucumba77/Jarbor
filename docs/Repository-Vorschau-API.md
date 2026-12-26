# Repository-Vorschau in Depot 1.5

## Eine geänderte Suchreihenfolge prüfen

Ein Build spricht `portal-public` an. Zwei Mitglieder enthalten eine gleichnamige POM. Wenn du das zweite Mitglied an die erste Stelle setzt, kann sich der Inhalt unter derselben Maven-Adresse ändern.

1. Öffne als Administrator unter **Repositories** den Editor von `portal-public`. Alternativ kannst du unter **Betrieb → Abrufe** einen Abruf öffnen und **Pfad im Editor prüfen** wählen. Dabei wird nur der Pfad übernommen. Depot öffnet den Editor über diesen Link nur für dieselbe Repository-Identität.
2. Verschiebe die gewünschte Quelle nach oben. Öffne **Auswirkungen prüfen**. Trage den relativen Pfad ein, falls er noch leer ist. Die Eingabetaste im Pfadfeld startet die Vorschau.
3. Vergleiche **Aktuell** und **Mit Entwurf**. Im Beispiel wechselt die Quelle von `portal-releases` zu `libs-release-local`. **Anderer Inhalt** weist darauf hin, dass sich dabei auch die SHA-256-Prüfsumme ändert. Unter **Suchweg** siehst du die einzelnen Prüfungen und beide Prüfsummen.
4. Bearbeite den Entwurf und prüfe erneut oder verwirf ihn mit **Abbrechen**. Nur **Änderungen speichern** bzw. **Anlegen** übernimmt ihn.

[Aus einem Abruf einsteigen](1.5/uebernahme.png) · [Vorschau](1.5/vorschau.png) · [Suchwege vergleichen](1.5/vergleich.png) · [Mobile Ansicht](1.5/mobil-vorschau.png)

Bei einer physischen Quelle beginnt die Liste mit dem bearbeiteten Repository. Danach folgt jede virtuelle Gruppe, in der diese Quelle Mitglied ist. Ändert sich eine Gruppe nicht, kann zum Beispiel bereits eine frühere Quelle die Datei liefern. Bei einem neuen Repository gibt es noch keine gespeicherte Vergleichsseite.

## Was die Vorschau aussagen kann

Die Prüfung vergleicht **heutige Einstellungen und Entwurf** auf demselben Katalogstand mit Administrationsrechten. Der frühere Suchweg und die Rechte des damaligen Kontos stehen in der [Abrufdiagnose](Abrufdiagnose-API.md). Für individuelle Rechte verwende die Berechtigungsprüfung.

- Die Simulation berücksichtigt Aktivierung, Gruppenpräfixe und Ausschlüsse, private Namensräume, Offlinebetrieb und Reihenfolge der Gruppenmitglieder. Für Snapshots kann die Versionsmetadatei die Quelle festlegen.
- Die Vorschau liest den Katalog ohne externe Verbindung. Sie erzeugt weder einen Maven-Abruf noch einen Cache-Eintrag. Ohne aktuellen Cache kann eine echte Anfrage eine andere Quelle verwenden. Das gilt auch bei einem späteren lokalen Treffer hinter einer ungeprüften Quelle.
- Gespeicherte Cache-Fristen gelten für beide Seiten. Neue Fristen, Zugangsdaten, Netzwerkfehler, Negativcache und Wartezeiten werden nicht simuliert. Den tatsächlichen Verbindungsaufbau prüft **Verbindung testen** separat.
- Bei kombinierten Metadaten zeigt Depot die beteiligten Quellen. Es liest keine Binärdateien, setzt kein XML zusammen und prüft keine Größen- oder XML-Fehler beim späteren Zusammenführen. Für Prüfsummenpfade gilt der Hash der Basisdatei.
- Die Vorschau reserviert weder den Inhalt noch die Konfiguration. Weitere Veröffentlichungen oder Änderungen sind jederzeit möglich. Für das Speichern gelten weiterhin die vollständigen Prüfungen des Repository-Editors.

## API

`POST /api/v1/repositories/preview` erfordert Administrationsrechte und `Content-Type: application/json`. Die Sitzung im Browser benötigt den üblichen Header `X-Depot-UI: 1`. Für Skripte ist die Anmeldung per HTTP Basic möglich. Die Schnittstelle nimmt keine URL-Parameter an. Die [OpenAPI-Teilbeschreibung](OpenAPI-1.5.json) enthält Ein- und Ausgabeformate.

```json
{
  "path": "de/beispiel/portal/basis-core/1.6.0/basis-core-1.6.0.pom",
  "repository": {
    "key": "portal-public",
    "type": "virtual",
    "revision": 1,
    "enabled": true,
    "offline": false,
    "members": ["libs-release-local", "portal-releases", "libs-snapshot-local", "central-proxy"],
    "includes": [],
    "excludes": []
  }
}
```

Übernimm bei Bearbeitung die aktuelle `revision` aus `GET /api/v1/overview`. Bei Neuanlage entfällt nur dieses Feld. Übermittle ausschließlich die gezeigten Felder. Für lokale und externe Quellen ist `members` leer. Das Feld `offline` darf nur bei externen Quellen wahr sein. Der relative Pfad umfasst bis zu 1.500 Zeichen plus optional `.md5`, `.sha1`, `.sha256` oder `.sha512`.

Die Antwort enthält `path`, `checksum` und `items`. Jedes Element vergleicht `before` und `after`. Bei `uncertain: true` weist mindestens ein Schritt auf einen fehlenden Online-Cache (`REMOTE_UNKNOWN`) oder eine abgelaufene Frist (`EXPIRED`) hin. `metadata: true` kennzeichnet eine Vorabfrage.

| Änderung | Bedeutung |
| --- | --- |
| `NEW` | Noch keine gespeicherte Konfiguration, `before` ist null |
| `UNCHANGED` | Identisches Ergebnis einschließlich der geprüften Schritte |
| `ROUTE` | Anderer Suchweg oder Status, kein festgestellter Inhaltswechsel |
| `CONTENT` | Die beiden Einzeldateien haben verschiedene SHA-256-Werte |
| `LOST` | Ein bisheriger Treffer entfällt im lokalen Vergleich |
| `FOUND` | Neuer Treffer im lokalen Vergleich |
| `SOURCES` | Geänderte Beiträge oder Reihenfolge bei kombinierten Metadaten |

Ungültige Eingaben ergeben HTTP 400, ein unbekanntes Repository bei angegebener Revision HTTP 404. Bei HTTP 409 ist die Revision veraltet oder der Schlüssel einer Neuanlage bereits belegt. Lies die aktuelle Konfiguration erneut. Die Übersicht enthält unter `repositoryIds` für Administratoren die Zuordnung von Schlüsseln zu Instanz-UUIDs. Andere Rollen erhalten dort ein leeres Objekt.
