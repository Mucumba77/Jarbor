# Jarbor 3.3.0 · Prüfbericht zur Wartung

[Wartung und Zeitpläne](Wartung-API.md) · [OpenAPI](OpenAPI-3.3.json) · [Roadmap](Roadmap.md) · [Prüfsummen](../release/SHA256SUMS-3.3.0.txt)

Lokaler Teststand mit eigener Datenbank je Testszenario. Für die automatischen Bereinigungen wurden ausschließlich Wegwerfinstanzen und eigens erzeugte Testdaten verwendet.

## Funktionsprüfung

| Bereich | Ergebnis |
| --- | --- |
| Build | TypeScript und Vite erfolgreich. Maven `clean verify` mit JDK 21.0.13.1 und 157 bestandenen Tests, keine übersprungen. |
| Terminberechnung | Stündliche Intervalle, Sonntagsplan, Sommerzeitlücke und doppelte Stunde in Berlin, Neustart bei geänderter Zeitzone, Friständerung ohne Verschiebung des Termins und ältere Clients geprüft. |
| [Wartungs-API](../qa/maintenance.mjs) | 89 HTTP-Antworten vor dem Neustart und 17 danach geprüft. Darunter Rechte, unerlaubte Felderkombinationen im Zeitplan, Konflikte, Aktivierungsbestätigung, Übereinstimmung mit den Fachseiten und gespeicherter Verlauf. |
| Erweiterter Durchlauf | 89 und 138 HTTP-Antworten. Die tägliche Bereinigung lief zum tatsächlich eingestellten Termin. 101 zusätzliche bestätigte Läufe mit leerer Auswahl prüften die Grenze von 100 Einträgen. |
| [Speicher](../qa/storage.mjs) | 234 HTTP-Prüfungen bestanden. Eine veraltete Vorschau wurde abgelehnt. Daten mit verbleibenden Verweisen blieben geschützt. |
| [Integritätsplanung](../qa/integrity-plan.mjs) | 169 HTTP-Prüfungen bestanden. Tages- und Wochenplan, konkurrierende Revisionen, Abbruch, Alarm und Quittierung, geschützter Export sowie die Grenze von 30 archivierten Berichten nach 31 Prüfungen. |
| [Haltefrist und Wiederanlauf](../qa/OrphanRetention.java) | 95 Prüfungen mit isoliertem PostgreSQL. Die Tests setzen zwei fällige Zeitpunkte jeweils 30 Sekunden in die Vergangenheit. Sie prüfen unter anderem die Grenze von 168 Stunden, einen belegten Speicher, einen abgelaufenen Termin, die Erkennung eines unterbrochenen Laufs, die Vermeidung doppelter Ausführung und einen absichtlich ausgelösten Dateifehler mit sicherem Folgeversuch. |
| Wiederanlauf | Der Test initialisierte die Integritätsplanung mit einem überfälligen Termin und rief die Initialisierung ein zweites Mal auf. Der verpasste Prüftermin erschien genau einmal. Der nächste Termin lag in der Zukunft. Der verpasste Bereinigungstermin blieb erhalten. |
| API-Vertrag | OpenAPI 3.0.3 mit `openapi-spec-validator` geprüft. 68 Pfade und 76 Operationen. Die QS hat die Felder der Wartungsübersicht, der Pläne und Läufe, des Sicherungsauftrags und des Speicherstatus gegen Java abgeglichen. |

Die Testfolge aus [Jarbor QA](../.github/workflows/qa.yml) lief lokal auf Windows. Sie umfasste auch konkurrierende Veröffentlichungen, Remote-Cache, POM-Index, Monitoring, Suche, Auswirkungsanalyse, das CI-Profil, Webhooks, Freigaben und Systemkonfiguration. Ein Lauf auf den gehosteten GitHub-Runnern steht aus.

Der Workflow aktiviert für die Wartung `DEPOT_QA_MAINTENANCE_TIMER=1` und `DEPOT_QA_MAINTENANCE_LIMIT=1`. Für die lokale Wiederholung auf einer frisch eingerichteten, isolierten Instanz dieselben Variablen vor `node qa/maintenance.mjs restart` setzen. Der Test aktiviert eine echte Bereinigung. Für den Browsertest eine separate neue Testinstanz verwenden.

Für den separaten Java-Test `qa/OrphanRetention.java` mit JDK 21, `target/classes` und den Laufzeitabhängigkeiten des Projekts kompilieren. `DEPOT_PG_HOME` auf das absolute Verzeichnis der PostgreSQL-Installation mit dem Unterordner `bin` setzen, `DEPOT_QA_FIXTURE=1` aktivieren und `dev.depot.OrphanRetention` ohne Argumente starten. Der Test erzeugt seinen eigenen temporären Datenbankcluster.

## Bedienung

[Desktop](3.3/1440-wartung.png) · [Mobil](3.3/390-wartung.png) · [Wochenplan](3.3/1440-bereinigung.png) · [Mobile Bestätigung](3.3/390-bereinigung.png) · [Gleiche Startzeit](3.3/390-ueberschneidung.png) · [Parallel geänderter Plan](3.3/390-konflikt.png)

Der [Browsertest](../qa/maintenance-browser.mjs) lief in Chrome bei 1440 × 940, 768 × 1024, 390 × 844 und 320 × 700 Pixeln. Geprüft wurden Tastaturbedienung, Warnung bei gleicher Startzeit, erneute Bestätigung nach Änderung der Frist, veralteter Plan, manuelle Sicherung und Prüfung, Filter sowie der Wechsel zur Bereinigung und zurück. Design und UI/UX prüften zwölf Serveraufnahmen. Bei 320 Pixeln benötigt der Bereinigungsdialog vertikales Scrollen. Alle Aktionen blieben erreichbar.

Die 25 gezielten axe-Prüfungen der Wartung umfassten auch die beiden Startdialoge und den Versionskonflikt. Im 320-Pixel-Dialog lag das Feld „Wochentag“ nach der Eingabe der Frist außerhalb des sichtbaren Ausschnitts. Nach dem Scrollen war die zuvor unentschiedene Kontrastprüfung ohne Befund. Das Beschriftungspaar `#a6acb4` auf `#1a1d20` erreicht rechnerisch 7,4 zu 1.

Der [anwendungsweite Test](../qa/experience-browser.mjs) umfasste 38 Seitenaufrufe und 62 Dialoge bei 1366 und 320 Pixeln. 119 axe-Läufe meldeten keine Verstöße. Bei 34 Regelprüfungen konnte axe-core 4.14.1 den Kontrast nicht beurteilen. Eine vollständige manuelle Kontrast- und Screenreaderabnahme steht aus.

## Installationspakete

Beide x64-Pakete enthalten dasselbe JAR, 38 Webdateien, die Wartungsanleitung und die OpenAPI-Datei. Die QS verglich die internen Manifeste mit 1821 Einträgen unter Windows und 1295 unter Linux, kontrollierte die 159 Linux-Verknüpfungen, Ausführungsrechte und die externen SHA-256-Prüfsummen. Der Signaturtest mit einem temporären Schlüsselpaar einschließlich Negativfällen bestand. Die bereitgestellten Testpakete sind **unsigniert**.

**Windows.** Neuinstallation, Erstkonto, Start und Stopp über den Diensthost im Konsolenmodus und über `Jarbor.cmd`. Beim Update von 3.2.0 blieben die aktive stündliche Bereinigung mit bisheriger Revision, Sicherungsaufträge, Prüfberichte und Monitoring-Werte erhalten. Die deaktivierte Automatik blieb nach erneutem Start aus. Die Prüfung umfasste auch Maven-Auflösung, POM-Inhalte, Moduldateien, Pfadrechte und die separate Rücksicherung auf 3.2.0.

**Linux.** In einer isolierten Debian-12-VM unter QEMU ohne externe Netzwerkverbindung wurde Jarbor unter `/opt/depot` installiert und über systemd mit dem Konto `depot` gestartet. Nach der Ersteinrichtung waren alle drei Pläne ausgeschaltet. Der Test aktivierte einen wöchentlichen Bereinigungstermin um 04:12 Uhr in UTC mit 90 Tagen Papierkorbfrist und sieben Tagen Haltefrist. Ein manueller Lauf mit leerer Vorschau entfernte keine Objekte. Nach `systemctl restart depot` stimmten Plan einschließlich Revision und nächstem Termin sowie der Verlauf mit dem vorherigen Stand überein. Erneute Anmeldung und Versionsprüfung bestanden. systemd meldete `ActiveState=active` und `NRestarts=0`.

Die VM verwendete das Paket vor der abschließenden Dokumentationskorrektur. Der Vergleich aller Archiveinträge einschließlich Dateimodi und Linkzielen ergab ausschließlich Unterschiede in `README.md`, `docs/Wartung-API.md`, der ergänzten `docs/OpenAPI-3.3.json` und der internen Prüfsummenliste. Die Programmdateien waren bytegleich. Unter Windows wurde die gesamte Paketprüfung mit dem endgültigen Archiv wiederholt.

**Grenzen.** Die lokale Prüfung ersetzt keine Betriebsabnahme. Die Registrierung als Windows-Systemdienst, der Neustart der Betriebssysteme, das Linux-Update von 3.2, externe Datenbanken, reale Dauerlast und signierte Updates bleiben offen.
