# Jarbor · Produktroadmap

**Stand 3.9.0 · Teststand** · [Produktkonzept](../output/pdf/Maven-Produktkonzept.md) · [Funktionsabgleich 1.2](Funktionsabgleich-1.2.md) · [Bedienung](../README.md) · [Prüfbericht 3.9](QS-3.9.0.md)

Das Ziel ist ein selbst betreibbarer Repository Manager für Maven und Gradle unter Windows und Linux. Ein Team soll nachvollziehen können, welche Version ein Projekt verwendet, woher die Datei kam und ob eine Änderung andere Projekte betrifft.

## Umgesetzte Funktionen

| Version | Was Teams damit tun können |
| --- | --- |
| 0.2–0.5 | Lokale, entfernte und virtuelle Repositories einrichten, Dateien veröffentlichen und abrufen, Benutzer, Gruppen und Pfadrechte verwalten. |
| 0.6–0.9 | Speicher begrenzen, Daten sichern und wiederherstellen, den Betrieb überwachen, Builds und Freigaben nachvollziehen. |
| 1.0–1.2 | Installieren und aktualisieren, [Eigenschaften](Eigenschaften-API.md) pflegen, nach [Maven-Fragmenten](Maven-Suche-API.md) suchen und Fundorte vergleichen. |
| 1.3–1.5 | [Änderungen](Aktivitaeten-API.md) filtern und exportieren, [frühere Abrufe](Abrufdiagnose-API.md) erklären und die [Wirkung geplanter Repository-Änderungen](Repository-Vorschau-API.md) prüfen. |
| 1.6–1.9 | Haltefristen setzen, [Integrität prüfen](Integritaet-API.md), [einzelne Dateien reparieren](Reparatur-API.md) und Prüfläufe planen und vergleichen. |
| 2.0–2.2 | [Versionen vergleichen](Versionsvergleich-API.md), [Moduldateien](Moduldateien-API.md) öffnen und [POM-Quelltext](POM-Quelltext-API.md) durchsuchen. Ab 2.1 gehört das dunkle Design zur regulären Ausgabe. |
| 2.3–2.5 | [Builds, direkte und transitive Verweise](Verwendungsanalyse-API.md) finden. Für ein ausgewähltes Projekt die [wirksame Maven-Version](Maven-Aufloesung-API.md) mit Profilen, Properties und Scope bestimmen. |

Die Auflösung in 2.5 nutzt lesbare POMs einschließlich bereits gespeicherter Remote-Inhalte. Ein früherer Download, eine Deklaration und eine für ein Projekt errechnete Version sind unterschiedliche Belege. Ein fehlender Beleg ist keine Freigabe zum Löschen.

Seit **2.6** heißt das Produkt Jarbor. In **2.7** beschleunigen neue Indizes die Maven-Suche. Unter [Monitoring → Leistung](Monitoring-API.md) lässt sich die POM-Auswertung pausieren und fortsetzen. Cachetreffer und langsame Abrufe führen zur historischen Diagnose.

In **2.8** zeigt die [Auswirkungsanalyse](Auswirkungsanalyse-API.md), welche ausgewählten Projekt-POMs eine Datei nutzen können. In **2.9** informieren [signierte Webhooks](Integrationen-API.md) die CI über neue und geänderte Dateien in lokalen Repositories.

In **3.1** führt ein Assistent nach der ersten Kontoanlage durch Netzwerk, Zertifikate, Firmenanmeldung und Freigabeziele. In den [Einstellungen](Systemkonfiguration-API.md) lassen sich aktive und gespeicherte Werte vergleichen, Änderungen prüfen und ältere Stände erneut übernehmen.

In **3.2** bewahrt das [Monitoring](Monitoring-API.md) bis zu 30 Tage Messwerte auf. Neue Warnschwellen für CPU, Datenbanklaufzeit und HTTP-Anfragen führen direkt zum Verlauf. Prometheus kann Messwerte und Schwellen abfragen.

In **3.3** bündelt die [Wartung](Wartung-API.md) Sicherungen, Integritätsprüfungen und Bereinigungen. Der gemeinsame Verlauf zeigt auch versäumte Termine. Die automatische Bereinigung unterstützt Tages- und Wochenpläne.

In **3.4** ergänzt die [Betriebsabnahme](Betriebsabnahme.md) die Anleitungen unter Serverbetrieb. Setup prüft signierte Pakete vor dem Entpacken. Neue Tests messen die Wiederanlaufzeit und kontrollieren den automatischen Dienststart.

In **3.5** gruppiert der [Modul-Explorer](Modul-Explorer.md) die sichtbaren Maven-Treffer nach Group-ID und Artifact-ID. Pro Version und physischer Quelle führen die Treffer zu Details, Ordner und Vergleich. Die Dateisuche und die Modulansicht teilen sich die Filter.

In **3.6** erweitert die [Suche](Erweiterte-Suche.md) beide Artefaktansichten um Ordner, Dateiname, lokale oder zwischengespeicherte Quellen, Releases und Snapshots, UTC-Kalendertage und Größenbereiche. Die Reihenfolge lässt sich nach Speicherzeit oder Name ändern.

In **3.7** zeigt der [Abhängigkeitsgraph](Abhaengigkeitsgraph.md) die Versionsauswahl von Maven für ein einzelnes Projekt. Die Ansicht vergleicht konkurrierende Pfade und kennzeichnet mehrfache Verweise und geänderte Versionsvorgaben.

In **3.9** ergänzt die [Jarbor CLI](CLI.md) die Projektvorlagen um Befehle für einzelne Dateien. Das CI-Profil umfasst nun 19 Aufrufe einschließlich der GAVC-Suche.

In **3.8** verbindet das [Entwicklerportal](Entwicklerportal.md) eine ausgewählte JAR mit vollständigen Beispieldateien für Maven und Gradle Kotlin. Die Vorlagen berücksichtigen Quelle, Anmeldeart, Veröffentlichungsrechte und Versionsrichtlinie.

## Stand der Abnahme

Seit **3.0** sind [Firmenanmeldung und geschützte Releases](Teamfreigabe-API.md) optional verfügbar. Die technische Umsetzung ist lokal prüfbar. Die Freigabe für den Produktivbetrieb bleibt von der Betriebsabnahme abhängig.

| Ziel | Nutzen | Wann der Schritt abgeschlossen ist |
| --- | --- | --- |
| **2.6 · Jarbor und Betriebsabnahme** | Die Pakete heißen Jarbor. Die neue Oberfläche und der kompatible Wechsel von Depot sind umgesetzt. Die vollständige [Betriebsabnahme](QS-2.6.0.md) bleibt offen. | [Dienstabnahme](Serverbetrieb-API.md) auf Windows und Linux mit systemd samt Rechnerneustart, Update, Rücksicherung und Testbuild mit eingeschränkten Rechten. Wiederanlaufzeit und möglichen Datenverlust messen und mit den Betriebszielen vergleichen. Signaturen und Herkunft der Pakete vor externer Verteilung prüfen. |
| **2.7 · Große Bestände** | [Lokale QS für Suche, POM-Index und parallele Downloads](QS-2.7.0.md) bestanden. Messungen mit realen Beständen und Langzeittest stehen aus. | Indizierung unterbrechen und fortsetzen. Suchzeiten für GAV, Fragmente und Rechtefilter am repräsentativen Bestand dokumentieren. Bei 50 gleichzeitigen Anfragen auf dieselbe neue Release-Datei nur einen Abruf an der gesunden Quelle messen. Abbrüche dürfen keine Teildateien hinterlassen. |
| **2.8 · Auswirkungen einer Änderung** | [Auswirkungsanalyse](Auswirkungsanalyse-API.md) für bis zu sechs auswählbare Projekte vor dem Ersetzen, Verschieben oder Löschen. [Prüfbericht](QS-2.8.0.md). | Mehrere ausgewählte Projekt-POMs mit Profilen prüfen. Berechnete Treffer, Build-Nachweise und offene Fälle getrennt ausweisen. Bei fehlenden POMs, beschränkten Rechten oder abgebrochenen Prüfungen keine Entwarnung geben. |
| **2.9 · Schnittstellen und Automatisierung** | [CI-Vertrag und Webhooks](Integrationen-API.md) sowie [OpenAPI](OpenAPI-2.9.json). | [Lokal geprüft](QS-2.9.0.md) sind 14 CI-Aufrufe, Signatur, Wiederholung, Neustart und Rücksicherung. Der direkte Vergleich mit Artifactory Self-Managed 7.146.25 steht aus. |
| **3.0 · Freigabe für den Teambetrieb** | [Lokal geprüft](QS-3.0.0.md) sind OIDC mit Gruppen und Rechteentzug, importierte Befunde je SHA-256 sowie Freigabe und Sperre derselben Datei ohne Neubau. | Mit dem vorgesehenen Firmenanbieter und dem externen Scanner im Zielbetrieb prüfen. Die Betriebsabnahme aus 2.6 und 2.7 muss bestanden sein. |
| **3.1 · Systemkonfiguration** | [Assistent, Vorschau, Verlauf und Rücknahme](QS-3.1.0.md) mit externen Vorgaben und Neustart. | Vor einem Einsatz im eigenen Netz auch den vorgesehenen Anbieter, interne Zertifikate, Ports und tatsächliche Proxys prüfen. |
| **3.2 · Monitoring** | [Messverlauf, Warnungen und Prometheus](QS-3.2.0.md) mit Neustart und Messlücken. | Die Schwellen unter realer Last einstellen und die Überwachung aus dem Betriebsnetz einschließlich Ausfall des Dienstes abnehmen. |
| **3.3 · Wartung** | [Zeitpläne, Bereinigung und Verlauf](QS-3.3.0.md) mit Neustart und Update. | Zeitfenster und Aufbewahrung unter realer Last prüfen. |
| **3.4 · Betriebsabnahme** | [Signierte Updates, Wiederanlauf, Last und Dienstprüfung](QS-3.4.0.md) mit Protokollvorlage. | Auf den Zielsystemen mit eigenen Betriebszielen, Freigabeschlüssel, repräsentativem Datenbestand und Dauerlast abnehmen. |
| **3.5 · Artefakt-Explorer** | [Maven-Module, Versionen und physische Quellen](QS-3.5.0.md) mit pfadbeschränktem Zugriff. | Den [API-Vertrag](OpenAPI-3.5.json) und das Verhalten bei großen Beständen auch mit dem eigenen Katalog prüfen. |
| **3.6 · Erweiterte Suche** | [Filter kombinieren und Treffer sortieren](QS-3.6.0.md). | Mit dem eigenen Katalog die [Suchkriterien](OpenAPI-3.6.json), Rechte und Laufzeiten für die häufigsten Abfragen prüfen. |
| **3.7 · Abhängigkeitsgraph** | [Aufgelöste Pfade und Versionskonflikte vergleichen](QS-3.7.0.md). | [Projektgraphen](OpenAPI-3.7.json) mit den Profilen und Klassenpfaden der eigenen Builds abgleichen. |
| **3.8 · Entwicklerportal** | [Eine Bibliothek einbinden oder ein Projekt veröffentlichen](QS-3.8.0.md). | Die Vorlagen mit den eigenen Build-Werkzeugen und den im Zielnetz erlaubten Paketquellen prüfen. |
| **3.9 · CLI und CI** | [Terminalbefehle und GAVC-Antworten](QS-3.9.0.md) für Maven-Dateien. | Den Vergleich mit Artifactory Self-Managed 7.146.25 im freigegebenen Testnetz durchführen. |

Für jede Version prüft die QS den Funktionsumfang und die Regressionen. Bei Änderungen der Oberfläche kommen Design, UI/UX, Tastaturbedienung und Tests bei kleinen Fensterbreiten hinzu. Eine manuelle Kontrast- und Screenreaderprüfung bleibt offen.

## Name und Kompatibilität

**Jarbor** ist seit 2.6 der Produktname. Repository-URLs, API-Pfade, Dienstkennungen, Datenverzeichnisse und `DEPOT_*`-Variablen bleiben erhalten. Die früheren Abnahmeberichte beziehen sich weiterhin auf Depot. Die Umstellung enthält keine Marken- oder Domainprüfung.

## Später nach Bedarf

Generische Repositories, npm, OCI, NuGet, Objektspeicher, Replikation und Hochverfügbarkeit sind separate Ausbauentscheidungen. Die vollständige Abdeckung aller Artifactory-, AQL- und CLI-Funktionen ist nicht zugesagt. Die Altinstallation, ihre TLS-Diagnose und eine Bestandsübernahme bleiben außerhalb dieser Planung.
