# Fehlerdiagnose

## Ein Build findet die JAR nicht

1. Notiere Zeitpunkt, verwendete Repository-URL, Maven-Koordinaten und, falls vorhanden, `X-Request-Id`. Entferne Geheimnisse aus Protokollen, bevor du sie weitergibst.
2. Führe [CLI](CLI.md) und Websuche möglichst unter derselben Identität wie der Build aus. Vergleiche die physische Quelle mit dem virtuellen Einstieg.
3. Prüfe zusätzlich Endung und Classifier. Bei Snapshots können Zeitstempel im Dateinamen und Basisversion im Verzeichnis voneinander abweichen.
4. Prüfe, ob Maven aus einem lokalen Cache oder einer anderen Quelle gelesen hat. Verwende die [Abrufdiagnose](Suche-und-Herkunft.md) für Anfragen, die Jarbor erreicht haben.

## Typische Symptome

| Beobachtung | Zuerst prüfen |
| --- | --- |
| `401` | Konto, Gültigkeit des Tokens, Maven-Server-ID und Umgebungsvariable im tatsächlichen Build-Prozess |
| `403` | Effektive Rechte von Benutzer, Gruppen und technischem Zugang für Ziel und Pfad |
| `404` | Pfad, Sichtbarkeit, Gruppenmitglieder, Filter, Snapshot-Metadaten und Zustand der externen Quelle |
| Schreiben abgelehnt | Lokales Ziel, Versionsregel, Schutz des Release-Ziels, Kontingent und vorhandene Version |
| Abweichende Prüfsumme | Abruf anhalten, vollständige Hashes vergleichen und Quelle sowie Zeitpunkt prüfen |
| TLS-Fehler | Name im Zertifikat, Gültigkeitszeitraum, vollständige Kette und Vertrauensspeicher des betroffenen Prozesses |
| Nach Neustart erscheint die Einrichtung | Startart, Dienstkonto und tatsächlichen Datenpfad mit der bisherigen Instanz vergleichen |
| Kein Serverstart | Belegten Port, Datenbankprotokoll, freien Platz und Rechte des Dienstkontos prüfen |

Bei einem unklaren Datenbankzustand keine PID-Datei löschen. Stelle zuerst fest, welcher Prozess welchen Cluster verwendet. Gehe bei einer fehlgeschlagenen Migration nach dem [Rückkehrplan](Update.md) vor.

[Zurück zum Handbuch](Home.md)
