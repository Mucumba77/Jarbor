# Konten und Zugriffsrechte

## Welche Anmeldung passt?

| Benutzer | Zugang |
| --- | --- |
| Person im Browser | Benutzername und Passwort oder konfigurierte Firmenanmeldung |
| Lokaler Maven- oder Gradle-Build | Konto und Passwort über die Portalvorlage |
| Automatisierter Build | Eigener technischer Zugang mit begrenzten Rechten und Ablaufdatum |
| Administration | Persönliches Administratorkonto mit geprüftem Wiederherstellungsweg |

Bei der Firmenanmeldung bietet das Entwicklerportal für den Build die technische Variante an. Die Tokenvorlage nutzt `depot` als technischen Benutzernamen und liest `DEPOT_TOKEN` aus der Prozessumgebung. Die Kontovorlage liest `DEPOT_PASSWORD`. Werte gehören in den geschützten Speicher des CI-Systems.

## Beispiel für ein Projektteam

1. Erstelle persönliche Konten für die Mitglieder und fasse sie in einer Gruppe zusammen. Benutze die exakten Benutzernamen.
2. Vergib Leserechte für die benötigten Bibliotheken und begrenze das Schreiben auf den vorgesehenen Projektpfad, etwa `com/example/demo/` im Snapshot-Repository.
3. Teste mit einem normalen Mitglied die Suche und den Abruf über die gewünschte Gruppe. Prüfe in einem isolierten Testbestand zusätzlich, dass fremde Pfade und geschützte Ziele gesperrt bleiben.
4. Erzeuge für CI unter **Zugriffstokens** bei Bedarf einen befristeten, an das technische Konto gebundenen Zugang. Sichere den einmal angezeigten Wert. Prüfe mit der Identität des Builds, welche Repositories tatsächlich sichtbar sind.
5. Bei Rotation zuerst das neue Geheimnis einrichten und testen, anschließend den alten Zugang widerrufen. Prüfe nach einem Teamwechsel Gruppen und individuelle Rechte.

Bei einer OIDC-Anbindung teste die Firmenanmeldung mit einer zugelassenen und einer nicht zugelassenen Identität. Behalte einen geprüften lokalen Administrationszugang. Siehe [Systemkonfiguration und Rechte](API.md).

[Zurück zum Handbuch](Home.md)
