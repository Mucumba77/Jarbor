# Depot 1.9.0 · Speicherverwaltung

Seit 1.8 können Administratoren einzelne fehlende oder beschädigte Binärobjekte aus einem geprüften Sicherungsarchiv zurückholen. Die [Reparatur-API](Reparatur-API.md) verwendet die Kennung des letzten Prüfberichts.

## Integritätsprüfung

Die [Integritätsprüfung](Integritaet-API.md) vergleicht Größe und SHA-256 der referenzierten Binärobjekte mit dem Katalog. Sie läuft nach Zeitplan oder auf Anforderung unter `/api/v1/storage/integrity`. Während des Laufs bleiben die Übersicht und die Vorschau abrufbar. Die Ausführung einer Bereinigung und die manuelle Erfassung verwaister Objekte sind gesperrt. Die Automatik wartet bei gesperrtem Speicher bis zu einer Stunde nach dem geplanten Termin und überspringt ihn anschließend.

Alle Aufrufe unter `/api/v1/storage` benötigen ein Administratorkonto. Für Scripts ist HTTP Basic mit einem Depot-Konto möglich. Eine Browser-Sitzung benötigt bei Änderungen dieselbe Herkunft und `X-Depot-UI: 1`. POST und PUT erwarten JSON. Technische Build-Zugänge und die Freigabe `remove` reichen für keinen dieser Aufrufe aus.

## Haltefrist für verwaiste Inhalte

In Depot 1.6 sind das endgültige Entfernen von Papierkorbeinträgen und das Freigeben der Binärdaten zeitlich getrennt. Ein Inhalt ohne Verweis aus aktiven Dateien oder dem Papierkorb bleibt standardmäßig sieben volle Tage geschützt. Die Einstellung gilt für die gesamte Instanz, unabhängig vom Status der Automatik.

- Der Fristbeginn wird beim Wegfall des letzten Verweises in derselben Datenbanktransaktion erfasst. Eine erneute Verwendung hebt die Vormerkung auf. Wird ein Objekt wieder frei, beginnt die Frist von vorn.
- Unbekannte Objekte bleiben geschützt. Das kann nach einem Upgrade, bei abgebrochenen Veröffentlichungen oder parallelen Änderungen vorkommen. Maßgeblich ist dann die erste bestätigte Erfassung. Das Änderungsdatum der Datei spielt keine Rolle.
- Depot prüft den Bestand beim Start und in automatischen Läufen. Manuell startet `POST /api/v1/storage/observe` mit dem leeren JSON-Objekt `{}` die Frist für bisher unbekannte Objekte. Antwort 204. Der Aufruf entfernt keine Dateien und verlängert keine bereits laufende Frist. Die Übersicht und beide Vorschauen verändern keine Fristen.
- Eine Friständerung gilt auch für bereits erfasste Objekte. Eine kürzere Frist kann sie sofort löschbar machen. Die tatsächliche Entfernung erfolgt erst in einem bestätigten oder automatischen Lauf.

[Speicherübersicht](1.6/speicher.png) · [Fristen](1.6/haltefrist.png) · [Vorschau](1.6/vorschau.png) · [Mobile Ansicht](1.6/mobil-vorschau.png) · [OpenAPI](OpenAPI-1.9.json)

## Belegung abfragen

`GET /api/v1/storage` liefert die folgenden Felder. Größen sind ganze Bytezahlen.

| Feld | Bedeutung |
| --- | --- |
| activeBytes | Summe aller aktiven Dateigrößen einschließlich Maven-Metadaten und gespeicherter Remote-Dateien |
| trashBytes, trashCount | Summe der Dateigrößen und Anzahl der Papierkorbvorgänge |
| objectBytes | Summe der gespeicherten Binärdateien nach Deduplizierung, einschließlich verwaister Objekte |
| orphanBytes, orphanCount | Teilmenge ohne Verweis aus aktiven Dateien oder dem Papierkorb |
| freeBytes | Auf dem Dateisystem für Depot verfügbarer Platz |
| days, revision | Mindestalter des Papierkorbs für die Automatik, 0 bedeutet Automatik aus. Gemeinsame Änderungskennung beider Fristen |
| orphanDays | Haltefrist verwaister Objekte in Tagen, 1 bis 3.650 |
| eligibleCount, eligibleBytes | Bereits löschbare Objekte und ihre Größe |
| heldCount, heldBytes | Geschützte Objekte und ihre Größe einschließlich unbekannter Fristbeginne |
| untrackedCount | Geschützte Objekte, für die die Frist noch nicht gestartet wurde |
| nextEligibleAt | Frühester künftiger Ablauf als UTC-Zeitstempel. Ohne laufende Frist null. Kein geplanter Ausführungszeitpunkt |
| lastRun, lastResult | Zeitpunkt und Ergebnis des letzten automatischen Versuchs. Vor dem ersten Versuch sind dies null und ein leerer String. |
| repositories | Lokale und Remote-Quellen mit key, type, activeBytes, trashBytes, trashCount, quotaBytes und eigener revision für die Quote |

Zwei Pfade mit demselben Inhalt zählen doppelt zur logischen Belegung und einfach zum Binärspeicher. Die physische Angabe erfasst die Dateilängen im Objektverzeichnis. Datenbank, Protokolle, temporäre Uploads und Dateisystem-Overhead sind darin nicht enthalten. Während laufender Veröffentlichungen ist die Übersicht eine Momentaufnahme. Bei jedem Aufruf werden die Objektdateien gezählt.

## Lokale Quote ändern

`PUT /api/v1/storage/quota` verwendet die Revision des ausgewählten Repositorys aus der Speicherübersicht. Das folgende Beispiel setzt 10 GiB.

```json
{
  "repo": "libs-release-local",
  "quotaBytes": 10737418240,
  "revision": "<Revision des Repositorys aus der Speicherübersicht>"
}
```

Die Antwort ist 204. Null hebt das Limit auf. Der größte Wert ist 2⁵⁰ Byte. Die Quote zählt nur aktive Dateien des lokalen Repositorys. Ein Limit unterhalb der aktuellen Belegung ergibt 409. Neue Veröffentlichungen, Prüfsummen-Deploy, Kopien, Verschiebungen und Wiederherstellungen unterliegen der Quote. Änderungen an Maven-XML zählen mit. Bei HTTP 507 wegen einer Quote wird die Datenbankänderung zurückgerollt. Ein Maven-Build besteht aus mehreren HTTP-Anfragen, daher können zuvor erfolgreich hochgeladene Dateien erhalten bleiben.

## Papierkorb endgültig leeren

Zuerst den Inhalt mit `POST /api/v1/storage/preview` prüfen. Dieses Beispiel berücksichtigt ausschließlich Vorgänge des genannten Repositorys mit einem Alter von mindestens 30 mal 24 Stunden.

```json
{"mode":"trash","repo":"libs-snapshot-local","days":30}
```

- Für alle Repositories `repo` explizit auf den leeren String setzen. Zulässig sind 0 bis 3650 Tage, wobei 0 sämtliche Vorgänge des gewählten Bereichs erfasst.
- Für die separate globale Bereinigung verwaister Binärobjekte ausschließlich `{"mode":"orphans","repo":"","days":0}` senden.
- Die Antwort enthält `revision`, `count` für die Zahl der Vorgänge, `files`, `bytes` und maximal 100 Vorschauzeilen unter `items` mit repo, path, deleted und bytes. Bei der Papierkorb-Vorschau sind `objects` und `freeBytes` jeweils 0. `heldCount` und `heldBytes` nennen nur die dadurch neu verwaisenden Inhalte ohne weitere Verweise. Bei der Objektbereinigung enthalten `objects` und `freeBytes` die fällige Anzahl bzw. sofort freigebbare Größe. `heldCount`, `heldBytes`, `orphanDays`, `untrackedCount` und `nextEligibleAt` beschreiben den Schutz wie in der Übersicht. `days: 0` umgeht die Haltefrist nicht. Bei reiner Objektbereinigung sind die Vorgangszähler 0 und die Vorschauzeilen leer.

Nach bewusster Bestätigung mit demselben Konto `POST /api/v1/storage/apply` senden. Die Bestätigung gilt für **alle** betroffenen Vorgänge, auch bei mehr als 100 Treffern.

```json
{
  "mode": "trash",
  "repo": "libs-snapshot-local",
  "days": 30,
  "revision": "<Revision aus der Vorschau>",
  "confirm": "LÖSCHEN"
}
```

Die Antwort enthält `count` für die endgültig entfernten Vorgänge, `objects` für die entfernten Binärobjekte, `freeBytes` für deren Dateigrößen und `failed` für fehlgeschlagene Dateilöschungen. Auch bei HTTP 200 den Wert von `failed` prüfen. Die Antwort meldet zusätzlich die zurückgestellten Mengen unter `heldCount` und `heldBytes`. Depot prüft unter exklusivem Zugriff die Regeln, Auswahl, Bindung und Referenzen erneut. Bei einem Abbruch nach dem Commit oder fehlgeschlagener Dateilöschung beginnt für verbliebene Dateien bei der nächsten Erfassung vorsorglich eine neue Frist. Pfad- und Prüfsummenhistorie für den Release-Schutz sowie Ereignisse bleiben erhalten.

## Automatik einstellen

`PUT /api/v1/storage/retention` verwendet die globale Revision aus der Speicherübersicht. Zum Einschalten oder Ändern der Frist ist eine Bestätigung erforderlich.

```json
{"days":30,"orphanDays":7,"revision":"<globale Revision>","confirm":"AKTIVIEREN"}
```

Die Antwort ist 204. Für ausgeschaltete Automatik `days: 0` senden. Das Feld `orphanDays` kann für ältere Clients entfallen, die Haltefrist bleibt dann unverändert. `confirm: "AKTIVIEREN"` ist bei aktiver Automatik oder einer Änderung der Haltefrist erforderlich. Eine Bestätigung mit `days: 0` lässt die Automatik ausgeschaltet.

Ab 3.3 enthält der Speicherstatus auch `cleanupSchedule` und `cleanupNext` (Zeitstempel oder `null`). Die Aufbewahrung akzeptiert zusätzlich gemeinsam `frequency`, `time` und `weekday`. Ohne diese drei Felder bleibt der [Wartungsplan](Wartung-API.md) erhalten.

Die automatische Bereinigung läuft je nach Plan stündlich, täglich oder wöchentlich. Sie entfernt fällige Papierkorbeinträge und bereits zuvor verwaiste, ausreichend alte Objekte. Die Freigabe von Binärobjekten ist auch möglich, wenn kein Papierkorbeintrag abgelaufen ist. Es gibt keine automatische Löschung aktiver Releases, Snapshots oder Cache-Dateien.

## Betrieb und Fehlerfälle

| HTTP | Behandlung |
| --- | --- |
| 400 | Pflichtfelder, Wertebereich, Bestätigung und Repository-Typ prüfen. |
| 401 / 403 | Erneut anmelden bzw. Administratorrechte prüfen. |
| 404 | Das Repository ist nicht vorhanden. |
| 409 | Bei Konflikten den Stand neu lesen und eine neue Vorschau prüfen. Bei offenen Anfragen später erneut versuchen. Bei abweichender Speicherkennung den zusammengehörigen Sicherungsstand überprüfen. |
| 507 | Quoten und verfügbaren Speicher prüfen. |

Depot verwendet einen exklusiven Wartungszugriff während der Ausführung. Ein laufender Upload oder Download kann den Start verhindern. Neue Dateioperationen warten während der Bereinigung. Der nächste automatische Versuch erfolgt im folgenden Intervall. Bei großen Beständen den Zeit- und Arbeitsspeicherbedarf für die vollständige Objektprüfung berücksichtigen.

Immer genau eine Instanz mit zusammengehörigem Datenverzeichnis und Datenbank betreiben. Vor dem Upgrade im gestoppten Zustand vollständig sichern. Seit 0.6 bindet `objects/.depot-store` den Binärspeicher an die Datenbank. Die Kennung schützt vor einer Verwechslung, kann aber keine zeitlich inkonsistente Sicherung erkennen. Bei einer Wiederherstellung müssen die Datenbank und alle Dateien denselben Sicherungsstand haben.

[Artefakt-API](Artefakt-API.md) · [Start und Betrieb](../README.md)
