# Depot 0.6.0 · Artefakte und Papierkorb

Alle Pfade in diesem Dokument beginnen unter `/api/v1`. Für HTTP Basic ein Depot-Konto verwenden. Die Webanwendung verwendet eine Sitzung und für Änderungen zusätzlich `X-Depot-UI: 1` bei gleicher Herkunft. Anfragen mit JSON benötigen `Content-Type: application/json`. Diese Operationen gehören zur Depot-API.

Seit Depot 1.1 unterstützen Dateidetails, Suche, Kopie und Papierkorb [Eigenschaften je Datei](Eigenschaften-API.md).

Seit Depot 1.2 lassen sich [Maven-Fragmente, virtuelle Zugriffe und weitere Ablageorte](Maven-Suche-API.md) direkt aus der Dateiansicht prüfen.

Seit Depot 2.3 zeigt die [Verwendungsanalyse](Verwendungsanalyse-API.md), welche Builds die ausgewählte Datei als Eingabe melden und welche POMs ihre Maven-Koordinaten direkt referenzieren. Seit 2.4 lassen sich über `view=transitive` auch die Pfade indirekt verwendender Projekte abrufen.

Seit 2.5 beschränkt `GET /artifacts?mainPom=true` die Suche auf Haupt-POMs. Die [Maven-Auflösung](Maven-Aufloesung-API.md) unter `POST /artifacts/resolution` prüft die gewählte Version und den wirksamen Projektgraphen.

## Vom Verzeichnis zur Datei

Seit 2.2 liefern die Dateidetails `pomPath` und `pomSha256` für die lesbare Haupt-POM derselben Veröffentlichung. Beide Felder sind sonst `null`. Der [POM-Quelltext](POM-Quelltext-API.md) lässt sich mit dem physischen Repository, dem Pfad und der Prüfsumme lesen.

| Abruf | Ergebnis |
| --- | --- |
| `GET /artifacts/tree?repo=maven-public&path=com/firma` | Direkte Kinder, Ordner zuerst. Ohne path beginnt die Liste an der Wurzel. Ein Eintrag enthält name, path, folder und bei Dateien item samt physischer Quelle. |
| `GET /artifacts?repo=libs-release-local&q=com.firma:portal:1.0` | Suche nach Pfadteil, Maven-Koordinaten oder vollständiger MD5-, SHA-1- oder SHA-256-Prüfsumme. |
| `GET /artifacts/detail?repo=libs-release-local&path=com/firma/portal/1.0/portal-1.0.jar` | item mit Größe, Zeitpunkt und Prüfsummen, letzte bekannte Herkunft über actor und action, verfügbare Aktionen canCopy und canRemove sowie versionPath, coordinates und versionOnly. |

Für Ordner und Suche enthalten Antworten `total` und `items`. Seiten beginnen bei `offset=0`, die Seitengröße `limit` beträgt 1 bis 200. Parameter URL-kodieren. Pfade sind relativ, ohne führenden oder abschließenden Schrägstrich. Der Baum zeigt gespeicherte Dateien und lädt keine entfernten Verzeichnisse nach. Bei einem virtuellen Treffer für Details und Aktionen den Wert aus `item.repo` verwenden. Die verbindliche Prüfung des Ziels erfolgt in der Vorschau und erneut beim Ausführen.

## Eine Veröffentlichung verschieben

Im Beispiel existiert ein zweites lokales Repository `freigabe`, das Releases akzeptiert. Zuerst eine Vorschau mit `POST /artifacts/preview` anfordern.

```json
{
  "action": "move",
  "repo": "libs-release-local",
  "path": "com/firma/portal/1.0/portal-1.0.jar",
  "scope": "version",
  "targetRepo": "freigabe"
}
```

Die Antwort liefert `revision`, `count`, `bytes`, `paths` und `warnings`. Anzahl und Byteumfang gelten für die gesamte Auswahl. Die Liste zeigt maximal 100 Pfade. Nach Prüfung denselben JSON-Body um das Feld `revision` aus der Antwort ergänzen und an `POST /artifacts/apply` senden. Der Server prüft Auswahl, betroffene Versionslisten, Repository-Konfiguration, Zielbelegung und aktuelle Rechte erneut. Das Ergebnis enthält `count` und `trashId`. Bei einer Kopie ist die ID null.

| action | Quelle | Ziel und Berechtigung |
| --- | --- | --- |
| copy | Lesbare lokale Datei oder bereits im Remote-Cache vorhandene Datei | Lokales Ziel mit Veröffentlichungsrecht |
| move | Lokales Repository mit Löschrecht | Lokales Ziel mit Veröffentlichungsrecht |
| delete | Lokales Repository mit Löschrecht | targetRepo und targetPath weglassen |

- Für `scope=file` ist `targetPath` optional. Ohne Angabe bleibt der Pfad erhalten. Ein neuer Dateiname ändert keine eingebetteten Koordinaten. Eine einzelne Datei kann eine Maven-Veröffentlichung unvollständig machen.
- Für `scope=version` ebenfalls eine Datei im Maven-Layout auswählen. Depot bearbeitet alle Dateien direkt in ihrem Versionsordner. Es gibt keine rekursive Ordneroperation. Bei Kopie und Verschieben muss das Versionsverzeichnis am Ziel frei sein. Die Pfade bleiben gleich. Ein Remote-Cache enthält unter Umständen nur einen Teil der Veröffentlichung.
- Snapshots mit eigenen Versionsmetadaten erfordern die ganze Version. Prüfsummendateien und Maven-Metadaten lassen sich nicht als einzelne Aktion auswählen. Depot aktualisiert für betroffene Versionen selbst die übergeordnete Versionsliste. Dies kann auch oberhalb des freigegebenen Präfixes geschehen und erteilt keine allgemeinen Schreibrechte auf diesen Ordner. Ist weder an der Quelle noch am Ziel eine Versionsliste vorhanden, legt Depot sie am Ziel nur für ganze Versionen an. Bei der Wiederherstellung wird eine ursprünglich vorhandene Versionsliste wieder ergänzt.
- Das Recht `remove` für individuelle Konten und Gruppen umfasst Lesen, Löschen und Wiederherstellen. Administratoren haben dieses Recht. Technische Tokens können es nicht ausüben. Siehe [Rechte-API](Rechte-API.md).

## Wiederherstellen

1. `GET /trash?offset=0&limit=50` liefert sichtbare Vorgänge mit `id`, `repo`, `path`, `actor`, `deleted`, `action`, `count`, `bytes` und den ersten 100 Dateipfaden in `paths`. Optional mit `q` nach Repository, ursprünglichem Pfad oder Benutzer suchen.
2. Mit `POST /trash/{id}/restore` ohne Body den gesamten Vorgang wiederherstellen. Die Antwort enthält die Anzahl und eine leere `trashId` (null). Alle Dateien kehren an die ursprünglichen Pfade zurück. Nach einer Verschiebung bleibt das Ziel bestehen.
3. Bestehende Dateien werden nicht überschrieben. Bei einer Kollision bleibt der Vorgang im Papierkorb. Ein Release-Pfad dort bleibt bis zur Wiederherstellung oder endgültigen Löschung reserviert. Nach dem Leeren lässt sich am gleichen Release-Pfad nur identischer Inhalt veröffentlichen. Bei Snapshots kann eine zwischenzeitliche Veröffentlichung das Wiederherstellen verhindern. Auch ein sonst leeres Repository mit Papierkorbeinträgen bleibt geschützt.
4. Nur Administratoren dürfen den Papierkorb über die [Speicher-API](Speicher-API.md) endgültig leeren. Die automatische Bereinigung ist anfangs ausgeschaltet. Ein endgültig entfernter Vorgang lässt sich nicht mehr wiederherstellen.

## Fehlerbehandlung

| HTTP | Vorgehen |
| --- | --- |
| 400 | Eingabefelder, Pfade, Umfang und vorgeschriebene Vorschau prüfen. |
| 401 / 403 | Anmeldung bzw. Rechte und Filter für die betroffenen Pfade prüfen. |
| 404 | Sichtbarkeit und Bestand der ausgewählten Datei oder des Vorgangs prüfen. |
| 409 | Zielbelegung, Versionsregel oder geänderten Stand prüfen. Eine neue Vorschau einholen und erneut bestätigen. |
| 503 | Aktivierung des Repositorys prüfen. |
| 507 | Belegung und Quote einschließlich Maven-Metadaten sowie verfügbaren Speicherplatz prüfen. Bei einer Quotenüberschreitung wird der Vorgang zurückgerollt. |

[Ordneransicht](Artefakte.png) · [Dateidetails](Datei.png) · [Vorschau](Vorschau.png) · [Start und Betrieb](../README.md)
