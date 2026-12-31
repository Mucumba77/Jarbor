# Artefakte suchen und die Quelle bestimmen

## Welches Suchfeld passt?

Unter **Artefakte** kannst du Maven-Filter kombinieren. Beginne breit und ergänze die Version erst, wenn du mehrere Treffer auseinanderhalten musst.

| Gesucht | Eingabe |
| --- | --- |
| Ein Teil der artifactId | Feld **artifactId** mit `dem` oder Suchausdruck `:dem:` |
| Alle Versionen einer Bibliothek | groupId `com.example`, artifactId `demo`, Vergleich exakt |
| Nur Quellen einer Version | Version `1.0.0`, Classifier `sources`, Endung `jar` |
| Alle Kopien einer bekannten Datei | Vollständige SHA-256-Summe als Freitext |
| Freigegebene Dateien | Eigenschaft `stage` mit Wert `approved`, sofern vom Team gepflegt |

Mit **Maven-Filter anwenden** startest du die Suche. Eine leere Version lässt das Feld offen. Exakter Vergleich berücksichtigt die Groß- und Kleinschreibung. Auch eine Sources-JAR hat die Endung `jar`. Prüfe deshalb den Classifier.

## Drei Fragen, drei Belege

1. **Wo liegt die Datei?** Öffne den Treffer. Die Zeile nennt das physische Repository. **Weitere Ablageorte** zeigt Vorkommen desselben Pfades. Vergleiche die SHA-256-Werte.
2. **Welche Adresse liefert sie heute?** Unter **Virtuelle Zugriffe** siehst du die Quellen der Gruppen. Wähle die Gruppe, deren vorrangige Quelle die gewünschten Bytes liefert. Eine gleichermaßen benannte Datei aus einer anderen Quelle kann abweichen.
3. **Was hat der Build damals erhalten?** Sichere den Antwortheader `X-Request-Id`. Ein Administrator sucht unter **Betrieb → Abrufe** nach dieser Anfrage-ID. Wenn kein historischer Eintrag vorliegt, lässt sich die damalige Quelle aus der heutigen Reihenfolge allein nicht belegen.

Beispiel für die lokale Datei nach dem ersten [Deployment](Maven.md) im Beispielprojekt.

```text
libs-release-local/com/example/demo/1.0.0/demo-1.0.0.jar
```

Wenn nur eine Prüfsumme vorliegt, beginne mit **Alle Repositories**. Ergebnisse hängen von den Leserechten ab. Zu den [Suchparametern und HTTP-Beispielen](API.md).

[Zurück zum Handbuch](Home.md)
