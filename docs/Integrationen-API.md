# Jarbor 2.9 · Webhooks und CI

[Webhooks in der Oberfläche](2.9/1440-zustellung.png) · [OpenAPI](OpenAPI-2.9.json) · [Prüfbericht](QS-2.9.0.md) · [Betrieb](../README.md)

## Eine Pipeline mit einem Repository verbinden

Eine Pipeline soll eine neue JAR-Datei aus `libs-release-local` testen. Der Empfänger nimmt signierte HTTP-POST-Anfragen entgegen und entscheidet anhand von `repo` und `path`, ob er einen Auftrag annimmt. Eine Veröffentlichung kann mehrere Ereignisse für POM, JAR und weitere Dateien auslösen. Eine einzelne Nachricht sagt nichts über die Vollständigkeit des gesamten Builds aus.

1. Lege in der Umgebung des Jarbor-Prozesses `DEPOT_WEBHOOK_HOSTS=ci.example.org` fest. Starte Jarbor neu. Mehrere Einträge werden durch Kommas getrennt. Gib die Kombination aus Host und optionalem Port exakt so an, wie sie in der URL steht. Für interne Ziele muss derselbe Eintrag auch in `DEPOT_PRIVATE_HOSTS` stehen. Behalte bereits benötigte Listeneinträge bei. Ohne Freigabe bleibt der Versand ausgeschaltet.
2. Erzeuge für dieses Ziel einen eigenen zufälligen Signaturschlüssel, etwa 32 Zufallsbytes in Hexdarstellung. Hinterlege ihn im Geheimnisspeicher des Empfängers. Der eingegebene Text selbst ist der HMAC-Schlüssel. Jarbor decodiert weder Hex noch Base64.
3. Öffne als Administrator **Betrieb → Webhooks → Webhook einrichten**. Wähle das aktive lokale Repository und trage beispielsweise `https://ci.example.org/jarbor` ein. Alle Administratoren sehen die vollständige URL. Verwende keine Geheimnisse im Pfad. Optional kannst du ein vorhandenes PEM-Profil aus `certificates` auswählen. [Einrichtungsdialog](2.9/1440-einrichtung.png) · [Schmale Ansicht](2.9/390-einrichtung.png)
4. Hinterlege denselben Schlüssel und speichere. Der Webhook ist sofort aktiv. Kontrolliere über **Test senden** die Signaturprüfung und die Antwort des Empfängers. Das Ereignis `webhook.test` darf keinen Build starten.
5. Übertrage eine Testdatei. Prüfe [im Verlauf](2.9/390-zustellung.png) den Dateipfad, die ID und den HTTP-Status. Bei einer fehlerhaften Konfiguration kannst du den Webhook pausieren. Währenddessen werden keine neuen Ereignisse eingereiht. Bereits begonnene Anfragen können ankommen. Beim Aktivieren setzt Jarbor wartende Aufträge fort.

Es sind höchstens 20 Webhooks möglich. Pro Repository ist jede URL einmal zulässig. Verwende nur vertrauenswürdige Ziele, da alle erfassten Pfade und Prüfsummen dieses Repositories dorthin gelangen. Ein ungeeignetes Zertifikat, eine entzogene Hostfreigabe oder eine ungültige Signatur können den Empfang verhindern. Der Versand nutzt HTTPS direkt, ohne Proxy und ohne Weiterleitungen. Benutzerinformationen, URL-Parameter, Fragmente und relative Pfadsegmente sind unzulässig.

## Was genau gesendet wird

Ein erfolgreicher PUT einer neuen oder geänderten lokalen Datei erzeugt pro aktivem Ziel eine eigene UUID. Upload und Auftrag werden gemeinsam in PostgreSQL bestätigt. Ein wiederholter PUT derselben Bytes am selben Pfad erzeugt kein neues Ereignis. Ebenso ausgenommen sind Metadaten, Prüfsummenbegleitdateien, fehlgeschlagene Uploads, Remote-Cache, interne Kopier- und Verschiebevorgänge, Löschungen sowie Build-Freigaben. Der Prüfsummen-Deploy über HTTP zählt als PUT.

Das folgende Beispiel zeigt die Felder. Für die Signatur zählt die empfangene Bytefolge.

```json
{
  "id": "902164d1-1b1b-45ac-bffa-90ec24e33575",
  "type": "artifact.deployed",
  "created": "2026-12-27T18:35:31.123456Z",
  "repo": "libs-release-local",
  "path": "org/example/lib/1/lib-1.jar",
  "sha256": "c0ae8b850c7d1431b89aaf038c5b49502724af5fdc0bfa81a9e3cb805bb8af6a",
  "size": 87041
}
```

Bei `webhook.test` sind Pfad und SHA-256 leer und die Größe ist null Byte. Jarbor sendet keine Datei, Anmeldedaten oder Benutzernamen. Zum Download nutzt die Pipeline einen eigenen Lesezugang. Prüfe die empfangenen Bytes gegen die gemeldete SHA-256. Insbesondere Snapshots können bereits ersetzt worden sein.

### Signatur am Empfänger prüfen

Das folgende Beispiel für Node.js erwartet die kleingeschriebenen Header einer eingehenden Anfrage, den unveränderten Body als Buffer und den geheimen Text. Die Toleranz von fünf Minuten ist eine Beispielentscheidung für den Empfänger. Synchronisiere die Uhren der beteiligten Systeme.

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

export function verify(headers, rawBody, secret) {
  const id = headers['x-jarbor-event-id']
  const stamp = headers['x-jarbor-timestamp']
  const signature = headers['x-jarbor-signature']
  if (!Buffer.isBuffer(rawBody) || rawBody.length > 16384 ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
      !/^[0-9]{10}$/.test(stamp) || Math.abs(Date.now()/1000 - Number(stamp)) > 300 ||
      !/^sha256=[0-9a-f]{64}$/.test(signature)) return null
  const mac = createHmac('sha256', secret)
    .update(stamp + '.' + id + '.', 'utf8').update(rawBody).digest()
  if (!timingSafeEqual(mac, Buffer.from(signature.slice(7), 'hex'))) return null
  const event = JSON.parse(rawBody.toString('utf8'))
  return event?.id === id ? event : null
}
```

Prüfe anschließend den erwarteten Ereignistyp, das Repository und den Pfad. Speichere den Arbeitsauftrag und seine ID atomar mit einem eindeutigen Index. Bestätige erst danach mit HTTP 2xx. Bereits bekannte IDs kannst du bestätigen, ohne den Auftrag erneut auszuführen. Bewahre IDs mindestens für die mögliche Wiederholungszeit auf und berücksichtige ältere Sicherungen. Verlass dich nicht auf eine garantierte Reihenfolge oder einmalige Zustellung.

### Zustellung wiederholen

- HTTP 2xx bestätigt die Annahme durch den Empfänger. Den Abschluss eines CI-Jobs meldet dieses Protokoll nicht.
- Bei Verbindungsfehlern, HTTP 408, 429 oder 5xx plant Jarbor nach fünf und anschließend nach 30 Sekunden einen weiteren Versuch ein. Andere HTTP-Antworten beenden den Lauf. Der Verbindungsaufbau ist auf vier Sekunden und die HTTP-Anfrage auf acht Sekunden begrenzt. Jarbor speichert keine Antworttexte.
- Pro Ziel arbeitet ein eigener Sender. Der Auftrag bleibt bei einem Neustart in der Datenbank. Nach einem Prozessabbruch kann ein bereits versendeter Auftrag nach Ablauf der Reservierung von 60 Sekunden erneut erscheinen. Die angezeigte Zahl zählt abgeschlossene Versuche des aktuellen Laufs.
- **Erneut senden** beginnt für einen abgeschlossenen Auftrag einen neuen Lauf mit derselben ID und denselben Nutzdaten. Zeitstempel und Signatur werden bei jedem Versand berechnet. Die Oberfläche zeigt bis zu 50 aktuelle Ereignisse pro Ziel. Nach 30 Tagen endet die Zustellbarkeit auch pausierter Aufträge, die Daten werden stündlich bereinigt.
- Nach einer [Rücksicherung](Sicherungs-API.md) bleiben alle Ziele pausiert. Prüfe offene Zustellungen vor der Aktivierung. Zum Wechsel von Adresse oder Schlüssel einen neuen Webhook einrichten. Das Löschen entfernt auch den Verlauf und alle wartenden Aufträge dieses Ziels.

## Verwaltungs-API

Ein Administratorkonto mit HTTP Basic über HTTPS oder eine angemeldete Sitzung ist erforderlich. Bei schreibenden Sitzungsanfragen `X-Depot-UI: 1` verwenden. Den Schlüssel als JSON-Feld `secret` mit 32–128 sichtbaren ASCII-Zeichen ohne Leerzeichen senden. Jarbor verschlüsselt ihn mit dem bestehenden Verbindungsschlüssel und gibt ihn nicht zurück.

| Methode und Pfad unter `/api/v1/webhooks` | Ergebnis |
| --- | --- |
| GET | 200 mit `hosts`, `certificates` und `hooks` einschließlich Zustellungsverlauf |
| POST | 201 mit der Konfiguration. JSON-Felder `name`, `repo`, `url`, `secret` und optional `certificate` |
| PUT `/{id}` | 204 nach `{"enabled":false}` oder `{"enabled":true}` |
| DELETE `/{id}` | 204 nach Entfernen des Webhooks und seiner Aufträge |
| POST `/{id}/test` | 202 mit `id` des Testereignisses |
| POST `/{id}/retry/{eventId}` | 202 mit derselben Ereignis-ID. 409 bei laufendem Auftrag oder Pause, 404 bei fremder oder unbekannter ID |

Die Aktivitätsliste enthält die administrativen Aktionen mit IDs. Das Zustellprotokoll zeigt pro Ereignis den letzten Zustand. Für eine vollständige Historie aller Versuche muss der Empfänger ein eigenes Protokoll führen.

## CI-Profil für Artifactory

Als feste Vergleichsbasis dient **Artifactory Self-Managed 7.146.25**. Der Test orientiert sich an der [Versionsliste](https://docs.jfrog.com/releases/docs/artifactory-end-of-life) und der aktuellen JFrog-Dokumentation zu [Upload](https://docs.jfrog.com/artifactory/reference/deployartifact), [Prüfsummen-Deploy](https://docs.jfrog.com/artifactory/reference/deployartifactbychecksum), [Abruf](https://docs.jfrog.com/artifactory/reference/retrieveartifact), [Storage](https://docs.jfrog.com/artifactory/reference/getstorageitem) und [Prüfsummensuche](https://docs.jfrog.com/artifactory/reference/searchchecksum). Diese Seiten sind keine eingefrorene Spezifikation dieser Version. Der direkte Referenzlauf steht noch aus.

Die folgenden 19 Aufrufe bilden den lokalen Vertrag. Alle Pfade beginnen mit `/artifactory`. `A` und `B` stehen jeweils für einen Repository-Schlüssel und einen eigenen vollständigen Maven-Dateipfad. Die Pipeline verwendet einen auf das Ziel beschränkten Zugang.

| Nr. | Aufruf | Erwartetes Ergebnis |
| --- | --- | --- |
| 1 | GET `/api/system/ping` | 200 und Text `OK` |
| 2–3 | HEAD `/A`, danach PUT `/A/checksum` mit unbekannter SHA-256 | Jeweils 404 |
| 4–5 | PUT `/A` mit falscher SHA-256, danach GET `/api/storage/A` | 409, danach 404. Keine Datei angelegt |
| 6 | PUT `/A` mit vollständigem Body und `X-Checksum-Sha256` | 201 mit Ziel, Größe, Prüfsumme und Downloadadresse |
| 7–8 | HEAD und GET `/A` | 200, richtige Länge und `X-Checksum-Sha256`. HEAD ohne Body, GET bytegleich |
| 9–10 | GET `/api/storage/A` und GET `/A.sha256` | 200, konsistente Metadaten und SHA-256 |
| 11–13 | PUT `/B/checksum`, HEAD `/B/checksum`, GET `/B` | 201, 404, 200. Nur am echten Ziel liegen die ursprünglichen Bytes |
| 14 | GET `/api/search/checksum?sha256={hash}&repos={repo}` | 200 mit beiden Storage-URIs |
| 15–17 | GET `/api/search/gavc` im Testrepository mit Gruppe, Artefakt und Version, dann nur Artefakt, dann zusätzlich Classifier sources zur ersten Abfrage | 200 mit einer, zwei und null Storage-URIs |
| 18 | Erste GAVC-Abfrage mit `specific=true` | 200 mit Downloadadresse, Endung, Version und Classifier |
| 19 | Erste GAVC-Abfrage mit `X-Result-Detail: info` | 200 mit Dateidetails und SHA-256 |

Die neuen Aufrufe orientieren sich an der [GAVC-Dokumentation von JFrog](https://docs.jfrog.com/artifactory/reference/searchgavc). Jarbor durchsucht den lesbaren physischen Bestand einschließlich bereits gespeicherter Remote-Dateien. Die [CLI](CLI.md) nutzt die Standardform mit Storage-URIs.

Beim Prüfsummen-Deploy `X-Checksum-Deploy: true` und `X-Checksum-Sha256` mitsenden. Jarbor sucht ausschließlich lesbare Inhalte. Bei 404 die vollständige Datei am regulären Pfad hochladen. Der bisherige direkte PUT ohne das Suffix bleibt unterstützt. Jarbor akzeptiert auch SHA-1 und das allgemeine Feld `X-Checksum` für SHA-256 oder SHA-1. MD5 allein ist für einen Deploy nicht zugelassen. Bei gesetztem Deploy-Header wird das letzte Pfadsegment `/checksum` als Operation behandelt. Für eine Datei, die tatsächlich so heißt, den vollständigen Inhalt ohne diesen Header übertragen.

Verglichen werden die genannten Statuscodes, ausgewählte Header, Pfade, Nutzdaten und sichtbare Repository-Änderungen. Unterschiedliche Hostnamen, Zeitstempel, zusätzliche Felder und MIME-Varianten bleiben außerhalb des Vergleichs. Der Test umfasst weder sämtliche JFrog-APIs noch eine vollständige CLI-Kompatibilität. [Testanleitung](QS-2.9.0.md) · [CI-Hilfe in Jarbor](2.9/1440-hilfe.png)
