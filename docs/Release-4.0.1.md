# Jarbor 4.0.1

Dieses Sicherheits- und Wartungsupdate wird allen Installationen von Jarbor 4.0.0 empfohlen.

## Änderungen

- Spring Security prüft schreibende Browsersitzungen zusätzlich mit einem sitzungsgebundenen CSRF-Token. Die Oberfläche übernimmt das automatisch. Die persönliche Anmeldung bleibt bei Benutzername und Passwort oder OIDC.
- Die Wiederherstellung von Sicherungen prüft Zielpfade und Verzeichnisse vor dem Schreiben zusätzlich.
- Aktivitäten und Abrufdiagnose prüfen die Seitengröße gemeinsam und verwenden eine geprüfte Zahlenumwandlung. Die bisherigen Grenzen für Seiten und Exporte bleiben bestehen.
- Das Setup akzeptiert den direkten Wechsel von 4.0.0 auf 4.0.1 sowie weiterhin das Update von 3.9.0 mit integriertem PostgreSQL 17.

## Installation und Update

Lade das passende Paket und `SHA256SUMS.txt` herunter. Die Archive enthalten Java und PostgreSQL und werden ohne externe Freigabesignatur bereitgestellt. Prüfe Herkunft und SHA-256 vor dem Entpacken. `SBOM.json` enthält die CycloneDX-Stückliste.

| Plattform | Paket |
| --- | --- |
| Windows x64 | `Jarbor-4.0.1-windows-x64.zip` |
| Linux x86-64 mit glibc | `Jarbor-4.0.1-linux-x64.tar.gz` |

Erstelle und prüfe vor dem Wechsel eine Sicherung. Stoppe Jarbor und die Datenbank vollständig und sichere Programm und Daten separat. Verwende das separat entpackte Setup von 4.0.1. Lade nach dem Neustart die Oberfläche neu und melde dich erneut an. Plane bei einer externen Datenbank die Sicherung und Umstellung separat.

[Installation](https://github.com/Mucumba77/Jarbor/blob/v4.0.1/docs/wiki/Installation.md) · [Update und Rückkehr](https://github.com/Mucumba77/Jarbor/blob/v4.0.1/docs/wiki/Update.md) · [Sicherheitshinweise](https://github.com/Mucumba77/Jarbor/security/policy)
