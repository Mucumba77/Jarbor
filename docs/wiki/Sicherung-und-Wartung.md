# Sicherung und Wartung

## Einen verwendbaren Rückweg schaffen

1. Halte vor einem Versionswechsel schreibende Jobs und Deployments an. Erstelle unter **Sicherungen** eine aktuelle Sicherung und lasse sie prüfen. Notiere Zeitpunkt und ID.
2. Bewahre ZIP und JSON-Index gemeinsam im Standardverzeichnis `backups` unter dem Datenordner auf. Lege zusätzlich eine geschützte Kopie außerhalb der Instanz ab.
3. Sichere die Instanzkonfiguration einschließlich `settings.json` sowie benötigte Zertifikate, Schlüssel und externe Konfigurationswerte getrennt und zugriffsgeschützt. Ein Datenarchiv allein reicht nicht für eine identische Betriebskonfiguration.
4. Plane für ein Upgrade zusätzlich eine vollständige Kopie des gestoppten Datenordners und des passenden Programms. Bei externer Datenbank ist eine konsistente Datenbanksicherung Teil des Plans.
5. Stelle zur Probe in ein separates Ziel wieder her. Vermeide konkurrierende produktive Jobs und Webhooks. Prüfe Anmeldung, Repository-Zuordnung, bekannte Prüfsummen, einen Build und ein eingeschränktes Konto. Dokumentiere Wiederanlaufzeit und Datenstand.

## Wartung im Alltag

Beginne die Bereinigung mit einer Vorschau. Prüfe betroffene Versionen, Aufbewahrung, Tag des letzten Zugriffs und [Verwendung](Abhaengigkeiten.md). Kontrolliere auch Papierkorb und Haltefrist, bevor du den erwarteten Speichergewinn einplanst.

Bei fehlenden oder beschädigten Dateien öffne den letzten abgeschlossenen Integritätsbericht. Wähle **Reparatur prüfen** und kontrolliere Quelle sowie erwartete Prüfsumme. Eine Einzelreparatur wirkt auf den laufenden Bestand. Prüfe den Befund anschließend erneut. Bei einer umfassenden Störung arbeite mit einem separaten Wiederherstellungsziel.

[Referenzen zu Sicherung, Speicher und Reparatur](API.md) · [Updateleitfaden](Update.md)

[Zurück zum Handbuch](Home.md)
