# Builds, Freigaben und Webhooks

## Vom CI-Lauf ins Release-Repository

1. Lege für die Pipeline einen eigenen Zugang mit Schreibrecht für den Projektpfad im lokalen Staging-Repository an. Halte die Freigabe für das Ziel getrennt.
2. Veröffentliche JAR, POM und gegebenenfalls Classifier mit Maven oder Gradle. Ein erfolgreicher Dateiupload allein sagt noch nichts über die Vollständigkeit des Builds aus.
3. Öffne **Builds → CI einrichten**. Übernimm das passende Bash- oder PowerShell-Beispiel und setze einen stabilen Build-Namen sowie eine eindeutige Laufnummer ein. Melde die ausgewählten Ausgaben und die verwendeten Abhängigkeiten.
4. Öffne den Lauf und vergleiche die gemeldeten Ausgaben mit dem aktuellen Bestand. Kläre abweichende oder fehlende Dateien vor der Freigabe. Prüfe Ziel, Berechtigungen und den Umfang der Freigabe.
5. Öffne die freigegebene Datei über **Artefakte**. Prüfe die Prüfsumme und den Verweis zurück zum Build. Damit lässt sich später unterscheiden, welcher Lauf eine Datei erzeugt oder verwendet hat.

## Ein Ereignis an die CI senden

Plane den Empfänger so, dass er doppelte Zustellungen verarbeiten kann. Eine POM und die zugehörige JAR können eigene Ereignisse auslösen. Wenn der Auftrag einen vollständigen Build benötigt, prüfe dessen Status vor dem Start.

Der Zielhost muss in `DEPOT_WEBHOOK_HOSTS` zugelassen sein. Für interne Ziele ist zusätzlich `DEPOT_PRIVATE_HOSTS` relevant. Verwende nur die benötigten Hosts und Ports. Bestehende Einträge müssen erhalten bleiben. Richte pro Ziel einen eigenen Signaturschlüssel ein und hinterlege ihn geschützt im Empfänger.

Prüfe am Empfänger die Signatur vor der Verarbeitung nach der [Integrationsreferenz](https://github.com/Mucumba77/Jarbor/blob/v4.0.0/docs/Integrationen-API.md). Kontrolliere anschließend den Zustellverlauf. Behebe die Ursache einer fehlgeschlagenen Zustellung, bevor du sie wiederholst.

[Zurück zum Handbuch](Home.md)
