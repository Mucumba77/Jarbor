# Depot 1.9.0 · Einzelreparatur

[Integritätsprüfung](Integritaet-API.md) · [Sicherungen](Sicherungs-API.md) · [OpenAPI](OpenAPI-1.9.json)

## Wann eine Reparatur möglich ist

Im letzten [Prüfbericht](Integritaet-API.md) muss der Lauf den Status `completed` haben und der Befund unter den höchstens 100 Fehlerdetails stehen. Reparierbar sind `missing`, `size` und `checksum`. Bei `unreadable` oder `metadata` zuerst Speicherpfad, Zugriff und Katalog untersuchen. Nach Behebung der ersten Fehler eine neue Prüfung starten, um weitere Befunde zu sehen.

Die Reparatur wirkt direkt auf den lokalen Binärspeicher. Sie stellt ausschließlich die Bytes wieder her, deren Länge und SHA-256 der aktuelle Katalog vorgibt. Alle aktiven Dateien, Cache-Einträge und Papierkorbverweise mit diesem Hash nutzen anschließend den wiederhergestellten Inhalt. Depot legt keine zusätzliche Kopie des defekten Inhalts an. Eigenschaften, Zugriffsrechte, Versionen, Pfade und Papierkorbzuordnung bleiben unverändert. Die Reparatur löst keine externen Downloads aus.

Eine frühere Version mit anderer Prüfsumme, ein gelöschter Katalogeintrag oder eine vollständige Installation lassen sich damit nicht zurückholen. Für eine vollständige Wiederherstellung ein eigenes Ziel über die [Sicherungsverwaltung](Sicherungs-API.md) vorbereiten.

## Aufrufe

Nur Administratorkonten dürfen die beiden POST-Aufrufe ausführen. Für direkte API-Aufrufe HTTP Basic verwenden. Die Webanwendung verwendet eine Sitzung auf derselben Herkunft und den Header `X-Depot-UI: 1`. POST erwartet ein JSON-Objekt ohne zusätzliche Felder oder Query-Parameter. Der Aufruf wartet auf das Ergebnis. Zeitlimits von Client und Proxy an die Archivgröße anpassen.

### 1. Befund und Archiv wählen

`GET /api/v1/storage/integrity` liefert die Laufkennung `job.id` und die Befunde unter `job.issues`. Mit `GET /api/v1/backups` ein Archiv mit `available = true`, `valid = true` und vorhandenem Prüfzeitpunkt `verified` wählen. Wenn nötig das Archiv zuvor über `POST /api/v1/backups/{backupId}/verify` prüfen und den Abschluss des Auftrags abwarten.

### 2. Vorschau erstellen

`POST /api/v1/storage/integrity/{id}/repair/preview` erwartet zwei Felder. Für `sha256` die erwartete Objektprüfsumme aus dem Befund angeben. Für `backupId` die UUID des Archivs verwenden. Bei Erfolg liefert Depot HTTP 200.

| Feld | Bedeutung |
| --- | --- |
| revision | Einmalig nutzbare Kennung der Vorschau, höchstens 15 Minuten gültig |
| sha256, backupId, backupSha256 | Objektprüfsumme, Archivkennung und Prüfsumme des gesamten Archivs |
| bytes | Erwartete Objektgröße in Bytes |
| active, trash | Anzahl aller Verweise aus aktiven Dateien einschließlich Cache beziehungsweise aus dem Papierkorb |
| reason | Bestätigter Fehlergrund |
| paths | Bis zu zehn Beispiele mit repo, path und trash. Aktive Pfade stehen zuerst. Die Auswahl erfasst alle Verweise, auch über die Beispiele hinaus. |

Die Vorschau verändert keine Datei. Depot prüft den letzten Befund, die Speicherzuordnung, den aktuellen Zustand, die Referenzen und das ausgewählte Archiv. Die Prüfung umfasst die SHA-256 der gesamten ZIP-Datei und die Größe und SHA-256 des konkreten Eintrags. Der Backup-Index muss mit dem verifizierten Datenbankeintrag übereinstimmen.

### 3. Reparatur bestätigen

`POST /api/v1/storage/integrity/{id}/repair/apply` erwartet `sha256` und `backupId` aus der Vorschau, deren `revision` und die ausdrückliche Bestätigung `"confirm":"REPARIEREN"`. Bei Erfolg liefert HTTP 200 die Felder `sha256`, `bytes`, `active` und `trash`.

Die Vorschau ist an das Konto samt Kontorevision, den Bericht, das Objekt und das Archiv gebunden. Depot hält höchstens 128 Vorschauen im Arbeitsspeicher. Ein Neustart verwirft alle Vorschauen. Nach Annahme der Bestätigung ist die Kennung verbraucht, auch wenn eine spätere Prüfung die Ausführung verhindert.

Depot kontrolliert den aktuellen Zustand und die Sicherung erneut und schreibt den Inhalt in eine temporäre Datei auf demselben Volume. Für die letzte Prüfung und den atomaren Austausch benötigt es exklusiven Speicherzugriff. Die Prüfung umfasst alle aktuellen Verweise einschließlich Repository-Identität, Pfad und Papierkorbzuordnung. Eine Änderung der defekten Bytes bei gleicher Dateigröße wird erkannt. Bei einer fehlenden Datei darf der erwartete Hash-Unterordner neu entstehen. Der Dienst verlangt einen regulären Zielpfad und ein Dateisystem mit atomarem Austausch. Es gibt keinen schrittweisen Schreibvorgang in die Live-Datei.

### 4. Ergebnis kontrollieren

Der bisherige Bericht bleibt ein historischer Befund. Der Prüfverlauf hält die letzten 30 Endberichte zum Download bereit. Ein neuer manueller oder geplanter Start macht die bisherige Reparaturvorschau ungültig. Anschließend eine [Integritätsprüfung](Integritaet-API.md) starten und die betroffenen Pfade über die Maven-URL abrufen. Bei einem Verbindungsabbruch während der Ausführung den aktuellen Stand prüfen, bevor eine neue Vorschau erstellt wird.

## Fehler und Betrieb

| HTTP | Bedeutung |
| --- | --- |
| 400, 413 | Ungültige Eingabe oder Bestätigung beziehungsweise zu großes JSON |
| 401, 403 | Anmeldung oder Administratorrecht fehlt, Sitzung ungültig oder Herkunft unzulässig |
| 404 | Der Prüfbericht wurde ersetzt oder der Inhalt ist nicht unter den protokollierten Befunden |
| 409 | Ungeeigneter Befund, Archiv fehlt oder ist ungeprüft, Inhalt nicht enthalten, Prüfsummenfehler, geänderter Stand, ungültige Freigabe, laufende Übertragung oder Speicherproblem. Meldung lesen und bei Bedarf neu prüfen. |
| 503 nach dem Dateiaustausch | Der Dienst konnte den Datenbankabschluss nicht bestätigen. Integritätsprüfung neu starten und das Serverprotokoll prüfen. |

Der Dienst protokolliert bestätigte Aufträge und Ergebnisse über `REPAIR_REQUEST`, `REPAIR_OBJECT`, `REPAIR_FAILED` und gegebenenfalls `REPAIR_UNCONFIRMED`. In den [Aktivitäten](Aktivitaeten-API.md) können Administratoren nach Laufkennung, Objektprüfsumme oder Archivkennung suchen. Dateisystem und Datenbank bilden keine gemeinsame Transaktion. Bei einem Prozessabbruch zwischen Austausch und Protokollierung kann ein Auftrag ohne abschließendes Ereignis verbleiben.

Die Archivprüfung liest die vollständige ZIP-Datei pro Schritt. Auf dem Zielvolume zusätzlich freien Platz für das Objekt einplanen. Den Zugriff auf die Daten- und Sicherungsverzeichnisse auf vertrauenswürdige Prozesse begrenzen. Parallele externe Dateisystemänderungen sind kein unterstützter Betriebsmodus.
