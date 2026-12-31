# Depot · Gestaltungsentwurf nach 2.0

Die dunkle Oberfläche ist seit [Version 2.1](QS-2.1.0.md) in den regulären Paketen enthalten. Diese Seite dokumentiert die frühere Vorschau.

40 lokale Ansichten (damals `output/Depot-Entwurf/index.html`) · Lokaler Start (damals `output/Depot-Entwurf/README.md`)

## Ziel und Entscheidungen

Die Oberfläche soll die drei häufigsten Fragen schnell beantworten. Wo liegt eine Veröffentlichung? Wie binde ich sie ein? Was hat sich geändert? Der Schwerpunkt ergibt sich aus den bisherigen Anforderungen und der fachlichen Durchsicht. Eine Nutzungsstudie mit eurem Team steht aus.

| Bereich | Entscheidung |
| --- | --- |
| Anmeldung und Einrichtung | Benutzername und Passwort bleiben vorn. Die eigene Vektorzeichnung verbindet das Depot-Signet mit dem geschichteten Repository und dem Paket. Auf kleinen Geräten bleibt Platz für die Eingabe. |
| Übersicht und Navigation | Artefakte stehen direkt nach der Übersicht. Die Suche im Arbeitsbereich ist für Dateien gedacht, Strg + K öffnet die anwendungsweite Suche. Auf Wunsch lässt sich die Navigation auf Symbole verkleinern. |
| Artefakte und Vergleich | Baum, Suchfeld, Maven-Koordinaten und Eigenschaften arbeiten zusammen. Der Vergleich öffnet sich aus der Trefferzeile, die Basis bleibt erkennbar. Blau und Mint begleiten die Beschriftungen „Basis“ und „Ziel“. |
| Repositories und Verbindungen | Das Verbindungsdiagramm ist aus dem Bestandsüberblick erreichbar. Ein ausgewähltes Repository lässt sich aus der Dateiansicht direkt mit einem Projekt verbinden. |
| Builds, Abhängigkeiten und Aktivitäten | Kompakte Listen für Zeitfolgen, ein gerichteter Graph für Beziehungen. Repository-Namen, Dateipfade und Versionsangaben bleiben im Kontext. |
| Benutzer, Gruppen, Berechtigungen und Zugriffstokens | Die gemeinsame Gruppe „Zugriff“ trennt die Verwaltung persönlicher Konten, Gruppen und technischer Zugänge. Prüfen, Erteilen und Widerrufen bleiben getrennte Aktionen. |
| Speicher, Sicherungen und Monitoring | Die Abschnittsnavigation am Desktop bleibt beim Scrollen sichtbar, markiert die Position und führt auf Wunsch zum Seitenanfang zurück. |
| Abrufe und Serverbetrieb | Die historische Abrufentscheidung und die aktuelle Serverkonfiguration bleiben eigene Ansichten. Technische Pfade und Befehle verwenden eine nichtproportionale Schrift. |

[Grundfarben](../web/src/styles.css) und [gemeinsame Bedienflächen](../web/src/desk.css) gelten auch für nachgeladene Bereiche. Graphit trennt Navigation, Arbeitsfläche und Details. Apricot kennzeichnet das Hauptziel, Mint einen erfolgreichen Zustand, Gelb einen Hinweis und Rot eine Gefahr. Zustände haben zusätzlich Text oder Symbole. Die Depot-Zeichnung (damals `web/src/DepotScene.tsx`) ist dekorativ. Tabellen und Dialoge behalten den Platz für Daten und Aktionen.

## Abnahme des Entwurfs

- TypeScript, Vite und Maven mit 107 Java-Tests erfolgreich. Die JAR der Vorschau enthält denselben Web-Build wie die geprüfte Oberfläche. Die ausgelieferten 2.0-Archive bleiben separat.
- Die [Designprüfung](../qa/design-review.mjs) erfasste in Chrome 87 Zustände bei 1440, 390 und 320 Pixeln. Ein zu dunkler Ereignistitel wurde korrigiert. Der zweite Durchlauf ergab keine gemeldeten Kontrast-, Überlauf-, JavaScript- oder HTTP-Fehler. Bei den 153 zusätzlichen Kontraststichproben lag das Minimum bei 7,40:1. Dieser Wert gilt für die Stichprobe.
- Der [Bedienungstest](../qa/experience-browser.mjs) lief im Windows-Vorschaustart mit Administrator- und Lesekonto. 46 Seitenaufrufe und 76 Dialoge ergaben 158 axe-Läufe ohne automatisch festgestellte Verstöße. Bei 41 Regelprüfungen blieb die automatische Bewertung des Farbkontrasts offen. Die Tests ersetzen keine vollständige Prüfung mit Screenreader und echten Nutzern.
- Vergleich, Maven-Suche, Artefaktverwaltung und Eigenschaften wurden zusätzlich mit den jeweiligen Browser-Skripten bei drei Breiten geprüft. Die 161 HTTP-Prüfungen zum Versionsvergleich bestanden.
- Die Galerie enthält 120 Bildschirmaufnahmen aus zwei lokalen Testinstanzen. Die Daten sind fiktiv, für die Pfadangaben von Server und Sicherungen wurden Beispielverzeichnisse verwendet. Der Ersteinrichtungsstatus wurde für die Aufnahme simuliert und beim Start der eigenen Vorschau separat geprüft. Alle 120 Bilder, Größenumschaltung, Zoom und Vorwärts- und Rückwärtsnavigation wurden in Chrome geprüft.

Die Galerie ist offline nutzbar. Die Windows-Vorschau ist ein lokaler Entwicklungsstand, kein neues signiertes Installationspaket. Ein Linux-Lauf und eine Abnahme auf physischen Mobilgeräten wurden für diesen Entwurf nicht durchgeführt.
