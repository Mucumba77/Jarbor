# Depot · Rundgang durch die neue Oberfläche

[Erster Start](UX/first.png) · [Übersicht](UX/overview.png) · [Mobil](UX/mobile.png) · [Bedienbarkeit und QS](UX-QS.md)

Die Vorschau baut auf Depot 1.2.0 auf. Die Fachfunktionen und Rechte des Servers bleiben erhalten. Die Beispiele zeigen eigens angelegte Testbestände. Die sichtbaren lokalen URLs gehören zu den Prüfservern.

## In fünf Minuten ausprobieren

1. **Ein Projekt verbinden.** In der Übersicht „Projekt verbinden“ öffnen. Eine virtuelle Gruppe wie `maven-public` kann mehrere Quellen bündeln. Maven oder Gradle auswählen und die Konfiguration kopieren. Der persönliche Zugang verwendet den Kontonamen und die Umgebungsvariable `DEPOT_PASSWORD`. Ein befristetes Token ist eine eigene Option für die CI. [Konfiguration ansehen](UX/integration.png)
2. **Die Herkunft einer Datei verstehen.** Unter Artefakte ein Fragment wie `:portal:` suchen. Ein Treffer zeigt das physische Repository. „Virtuelle Zugriffe“ nennt die Quelle der jeweiligen Gruppe. Bei abweichendem Inhalt zuerst den Pfad und die Prüfsumme abgleichen. [Suchergebnis](UX/find-artifact.png) und [Dateidetails](UX/package.png)
3. **Eine Datei veröffentlichen.** „Datei hochladen“ öffnen und „Aus Maven-Koordinaten“ auswählen. Die Vorschau zeigt vor dem Senden das lokale Repository und den vollständigen Zielpfad. Für eine Veröffentlichung mit allen Metadaten weiterhin Maven oder Gradle verwenden. [Zielpfad ansehen](UX/upload.png)
4. **Eine Aufgabe finden.** Mit Strg+K oder dem Suchfeld oben „Zugriff prüfen“ eingeben. Eingabe öffnet das Ziel, die Pfeiltasten wechseln den Treffer. Escape schließt den Dialog. Fehlt der Verwaltungszugriff, erscheint die Aufgabe nicht. Das Fragezeichen bietet Hilfe zur aktuellen Seite. [Schnellsuche](UX/find.png)
5. **Eine Störung eingrenzen.** Mit der Schnellsuche „Fehlerprotokoll“ ansteuern. Im Monitoring führt die Abschnittsleiste direkt zum Verlauf, den Zugriffen je Repository oder den Fehlern. Über den Repositorynamen lassen sich die Quelle und ihre Einbindung prüfen.

## Befunde und Entscheidungen des Teams

| Bereich | Hürde im Ausgangsstand | Was sich in der Vorschau ändert |
| --- | --- | --- |
| Einrichtung und Anmeldung | Nach der Ersteinrichtung standen vier leere Repositories im Raum. Der erste konkrete Arbeitsschritt fehlte. | Ein leerer Bestand bietet der Administration passende Einstiege für Projektanbindung und Upload. Die persönliche Anmeldung bleibt bei Benutzername und Passwort. |
| Navigation | Zwölf Ziele und eine wiederholte Seitenüberschrift beanspruchten Platz. Beim Seitenwechsel blieb der Tastaturfokus oft zurück. | Arbeitsbereich, Zugriff und Betrieb bilden drei Gruppen. Die Kopfzeile enthält Schnellzugriff und Hilfe. Der Fokus wandert nach einem Seitenwechsel zur Überschrift. |
| Repositories | Der Typfilter war in einer Liste versteckt. Zum Anzeigen von Dateien war ein Umweg über Details nötig. | Typ und Gesamtzahl je Typ sind auf dem Desktop direkt wählbar. Das Ordnersymbol führt zu den Dateien. Der Name öffnet die Details mit Gruppenmitgliedschaften und Konfiguration. [Beispiel](UX/repos-detail.png) |
| Artefakte | Ein vollständiger Maven-Pfad war beim Upload vorausgesetzt. Ein Wechsel zu einem Build konnte den Suchkontext kosten. | Zielpfad aus Einzelangaben, direkter Wechsel in den Ordner und Rückkehr zu Filtern und Seite in derselben Sitzung. Der flüchtige Verlauf ist auf zwölf Ansichten begrenzt. |
| Builds | Änderungen zwischen einem früheren Build und dem heutigen Dateiinhalt waren im Detail schwer zu finden. | Abweichungen lassen sich eingrenzen. Die Prüfsumme bleibt maßgeblich, bevor eine heutige Datei einem historischen Build zugeordnet wird. |
| Aktivitäten | Ein Pfad musste erneut eingegeben werden. | Bei geeigneten Ereignissen führt das Ziel zum aktuellen Bestand oder zur Repository-Konfiguration. Der Verlauf zeigt bis zu 60 Einträge. |
| Benutzer | Die Bedeutung des nächsten Schritts nach dem Anlegen eines Kontos war wenig sichtbar. | Direkte Wege zu Gruppen und Freigaben. Der Zugriff einer Person ist über das Schild am Konto überprüfbar. |
| Gruppen | Mitgliedschaft und Rechte lagen auf getrennten Seiten. | Direkte Wege zur Kontoanlage und zur Vergabe von Gruppenrechten. |
| Berechtigungen | Bei fehlenden Empfängern musste der richtige Einstieg gesucht werden. | Der Hinweis führt direkt zur Anlage eines Kontos oder einer Gruppe. Die Rechteprüfung ist als Aufgabe auffindbar. |
| Zugriffstokens | Die Oberfläche empfahl ein Token selbst für die erste persönliche Projektanbindung. | Persönlicher Zugang und Automatisierung sind getrennt auswählbar. Weder Passwort noch Tokenwert stehen im Beispielcode. |
| Speicher | Der Unterschied zwischen Rückholung und endgültiger Bereinigung war leicht zu übersehen. | Direkter Weg zum Papierkorb vor der Bereinigung und Sprung zu den Quoten. |
| Sicherungen | Verlauf und Aufträge liegen bei längeren Beständen weit auseinander. | Sprungziele für beide Bereiche und eine direkt aufrufbare Zeitplanbearbeitung. Eine Rücksicherung erstellt weiterhin eine separate Kopie. |
| Monitoring | Bei vielen Repositories verschwand das Fehlerprotokoll am Ende der Seite. | Die Abschnittsziele sind per Tastatur erreichbar. Die betroffene Quelle lässt sich aus der Statistik öffnen. |
| Serverbetrieb | Für ein Zertifikat oder ein Update musste man erst die passende Anleitung finden. | Die Schnellsuche führt direkt zur passenden Anleitung. Befehle werden weiterhin auf dem Server ausgeführt. |

## Gestaltung und Grenzen

Die Paketillustration der Anmeldung taucht in der Bestandsübersicht wieder auf. Petrol kennzeichnet die Navigation, Mint Auswahl und Aktionen. Orange markiert den aktuellen Bereich. Kritische Zustände erhalten zusätzlich Text. Bei schmalen Breiten werden Tabellen zu beschrifteten Einträgen. Das Menü behält das persönliche Konto im Zugriff.

Die Vorschau enthält eine Expertenprüfung und automatisierte Bedienprüfungen. Für die nächste Entscheidung sollte je eine Person aus Entwicklung, Build-Betrieb und Administration die fünf Aufgaben ohne Einführung ausführen. Dabei die Zeit bis zur ersten richtigen Aktion, Umwege, Fehlentscheidungen und benötigte Hilfe festhalten. Besonders wichtig ist, ob der Unterschied zwischen Ablageort, virtueller URL und Veröffentlichungsziel verständlich wird.
