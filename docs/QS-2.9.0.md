# Jarbor 2.9.0 · Prüfbericht zu Webhooks und CI

[Bedienung und CI-Vertrag](Integrationen-API.md) · [OpenAPI](OpenAPI-2.9.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS-2.9.0.txt)

## Ergebnis und Grenzen

Die lokale Abnahme des Jarbor-Vertrags, der Webhook-Zustellung und der Windows-Pakete ist bestanden. Unter Debian 12 wurde das Linux-Paket in einer isolierten VM mit einem HTTPS-Empfänger geprüft. Die 14 Pflichtaufrufe liefen gegen Jarbor. Für den direkten Vergleich mit **Artifactory Self-Managed 7.146.25** stand keine entsprechend eingerichtete Referenzinstanz zur Verfügung. Die Tests belegen keine vollständige Kompatibilität mit Artifactory oder einer konkreten Kundenpipeline.

## Funktionsprüfung

| Bereich | Geprüftes Verhalten |
| --- | --- |
| Verwaltung | Anmeldung, Administrationsrechte, Sitzungsschutz, Zielhost mit Port, HTTPS, Zertifikatsprofil, Schlüsselgrenzen und Ablehnung von Dubletten. Kein Schlüssel in Antwort, Nutzdaten oder Webhook-Headern. Aktionen sind in der Aktivitätsliste nur für die Administration sichtbar. |
| Auslöser | Zwei parallele identische Uploads ergaben ein Ereignis. Ein geänderter Snapshot und ein Prüfsummen-Deploy erhielten eigene Ereignisse. Verweigerte, unveränderte und konkurrierend abgewiesene Schreibzugriffe, Metadaten und Prüfsummendateien lösten keine Nachricht aus. |
| Unabhängigkeit | Ein HTTPS-Empfänger hielt seine Antwort zurück. Ein zweites Ziel konnte währenddessen ein anderes Ereignis abschließen. |
| Wiederholung | Beim Empfänger unabhängige HMAC-SHA256-Prüfung mit den unveränderten Bytes. Gleichbleibende UUID und Nutzdaten über Pause, Wiederanlauf und manuelle Wiederholung. Bei HTTP 307 keine Weiterleitung. Bei 429, 408 und 503 endete der Lauf nach drei Versuchen mit mindestens fünf und 30 Sekunden Abstand. |
| CI | Der Test prüfte im beschränkten Ziel Ping, Fehlerfälle, Upload, Datei- und Metadatenabruf, Prüfsummen-Deploy und SHA-256-Suche. HEAD ohne Body, Bytevergleich, Antwortheader und Speicherpfade geprüft. Fehlender Zielpfad und mehrdeutige Prüfsummenheader wurden nach der Durchsicht als zusätzliche Negativfälle aufgenommen. |
| Sicherungen | Format 5 und Abgrenzung zu den Formaten 1–4 geprüft. Die eigenständige Wiederanlaufprüfung startete eine Instanz mit einem nach HTTP 503 ausstehenden Ereignis neu. Der Empfänger bestätigte dieselbe Nachricht mit HTTP 204. Die separat rückgesicherte Kopie sendete erst nach manueller Aktivierung. Der ursprüngliche Schlüssel und dieselben Bytes ergaben auch dort eine gültige Signatur. |

Der abschließende Lauf von `qa/integrations.mjs` bestand **245 HTTP-Prüfungen mit 14 signierten HTTPS-Übertragungen**. Die Zahl der HTTP-Aufrufe hängt von den Statusabfragen während der Prüfung ab. Die Testdaten lagen ausschließlich in temporären Installationen.

## Oberfläche

Design und UI/UX prüften neun Aufnahmen aus Chrome bei 1440 × 940, 390 × 844 und 320 × 700 Pixeln. Der erste Browserlauf erforderte präzisere Selektoren für das Formular. Bei 320 Pixeln war zunächst der untere Rand des aktiven Schlüsselfelds abgeschnitten. Nach der Korrektur belegten die erneute Sichtprüfung und eine automatisierte Prüfung der Feldgrenzen, dass der Fokusrahmen vollständig sichtbar ist.

Die Bedienfolge umfasste Einrichten, Eingabefehler, Testereignis mit echtem HTTPS-Empfänger, Wechsel zwischen Zielen, HTTP 422 mit anschließender Wiederholung, Hilfe, Pause, Aktivierung und Löschen. Tastatur, Fokusrückgabe und axe-core bestanden in den geprüften Ansichten. Der Dialog scrollt auf kleinen Bildschirmen vertikal. Lange Adressen scrollen im einzeiligen Eingabefeld. Eine manuelle Screenreader-Prüfung und Tests auf physischen Mobilgeräten stehen aus.

[Einrichtung](2.9/1440-einrichtung.png) · [Zustellprotokoll](2.9/1440-zustellung.png) · [CI-Hilfe](2.9/1440-hilfe.png) · [390 Pixel](2.9/390-zustellung.png) · [320 Pixel](2.9/320-zustellung.png)

## Build, Regression und Pakete

- TypeScript und Vite sowie `mvn clean verify` mit JDK 21 erfolgreich. 138 Java-Tests ohne Fehler oder ausgelassene Tests. OpenAPI 3.0.3 mit `openapi-spec-validator` geprüft. Die 35 bisherigen Pfade bleiben erhalten, neun sind neu. Das Empfangsbeispiel aus der Anleitung wurde mit dem Ereignisschema, einer gültigen Signatur, geänderten Bytes, einem falschen Schlüssel und einem abgelaufenen Zeitstempel geprüft.
- 42 HTTP-Prüfungen zum Zugriff und 93 Antworten zur Sicherungsverwaltung bestanden. Der JavaScript-Integrationsteil des [manuellen Workflows](../.github/workflows/qa.yml) lief lokal auf Windows einschließlich 5 × 8 paralleler Erstablagen, 95 Remote-Prüfungen, 50 gleichzeitiger Abrufe mit einem einzigen HTTPS-Abruf, Indexpause und Neustart, Katalogsuche, 178 HTTP-Prüfungen der Auswirkungsanalyse und beider neuer CI-Tests. Kein CONNECT-Proxy und kein Lauf auf GitHub-Runnern.
- Beide Archivprüfsummen, 1.815 Windows- und 1.289 Linux-Manifesteinträge, darunter 159 symbolische Linux-Verknüpfungen, wurden unabhängig geprüft. Beide Archive enthalten dieselbe Server-JAR, die zugehörige README und alle 29 Dateien des Web-Builds. Der Ed25519-Test verwendete temporäre Testschlüssel und enthielt auch fehlerhafte Archive, Listen und Signaturen. **Die beiden bereitgestellten Archive sind unsigniert.**
- Windows mit integriertem PostgreSQL 17. Neuinstallation, Neustart und Stopp über Diensthost im Konsolenmodus und über `Jarbor.cmd` bestanden. Für das Update 2.8.0 → 2.9.0 wurden Testdaten einschließlich Projekten, Builds und Pfadberechtigungen angelegt. Nach erneutem Start blieben die Daten, das Ergebnis der Auswirkungsanalyse, die Abrufhistorie und der Prüfbericht verfügbar. Separate Rücksicherung und Betrieb mit 2.8.0 bestätigt. Kein registrierter Windows-Dienst mit Rechnerneustart.
- Linux unter Debian 12 x86-64 in QEMU ohne externe Netzwerkverbindung. Das Archiv lief als temporärer systemd-Dienst unter dem Benutzer `depot`. Der erste Test erwartete nach dem Kaltstart genau zwei Versuche. Jarbor meldete drei, von denen der Empfänger zwei mit HTTP 503 und 204 protokollierte. Der Grund für den zusätzlichen Versuch ist ungeklärt. ID, Signatur und Nutzdaten stimmten. Mit einer weiteren Datei bestand der gleiche Ablauf mit genau zwei Versuchen. Bytevergleich, identischer erneuter PUT, Prüfsummen-Deploy und manuelle Wiederholung bestanden. Der Dienst war anschließend aktiv und hatte laut systemd keine Neustarts. Kein nativer Lasttest, kein Linux-Update oder Rechnerneustart mit dauerhaft registriertem Dienst.

## Tests wiederholen

1. JDK 21, Maven 3.9, Node 24, Chrome, `playwright-core` und `axe-core` bereitstellen. Im Projekt `npm --prefix web run build` und `mvn clean verify` ausführen.
2. Ausschließlich in einer entbehrlichen lokalen Testinstanz mit eingebettetem PostgreSQL arbeiten. Vor dem Start `DEPOT_WEBHOOK_HOSTS` und `DEPOT_PRIVATE_HOSTS` jeweils auf `localhost:18444,localhost:18445` setzen. Die Ports für die temporären HTTPS-Empfänger freihalten. Den Server an 127.0.0.1 binden und ein eigenes Testkonto mit Administrationsrechten einrichten. Für den Test die IPv4-Schleife verwenden, wie im Workflow mit `-Djava.net.preferIPv4Stack=true`.
3. Im Testprozess `DEPOT_QA_FIXTURE=1`, `DEPOT_URL=http://127.0.0.1:<Port>`, den absoluten Datenordner `DEPOT_DATA`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` setzen. Nacheinander `node qa/ci-contract.mjs`, `node qa/integrations.mjs` und `node qa/integrations-browser.mjs` ausführen. Für den Browserlauf mit leerer Webhook-Liste beginnen. Repositories und Testdateien bleiben in der Wegwerfinstanz.
4. Den Testserver stoppen. Für die separate Wiederanlaufprüfung die Ports 18299, 18444, 55438 und 55439 freihalten. Mit `JAVA_HOME` und `DEPOT_QA_FIXTURE=1` den Befehl `node qa/webhook-recovery.mjs release/Jarbor/postgres release/Jarbor/depot.jar` starten. Danach die Paketprüfung mit `node qa/package.mjs <2.9-Ordner> <2.8-Ordner>` und anschließend ohne zweiten Ordner ausführen.
5. Für den optionalen Vergleich nur ein getrenntes lokales Artifactory-Testsystem der angegebenen Version mit einem beschreibbaren Maven-Repository `qa-jarbor-local` verwenden. Im Testprozess zusätzlich `JFROG_QA_FIXTURE=1`, `JFROG_QA_URL` als Origin mit 127.0.0.1 und eigenem Port sowie `JFROG_QA_TOKEN` aus dem Geheimnisspeicher setzen. `node qa/ci-contract.mjs --reference` prüft Version und Repository vor dem Schreiben auf dem Referenzsystem. Die beiden Testdateien verbleiben dort. Der Test bricht bei der ersten Abweichung ab.
