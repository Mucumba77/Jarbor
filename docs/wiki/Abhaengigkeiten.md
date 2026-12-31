# Abhängigkeiten und Auswirkungen untersuchen

## Darf ich eine alte Version entfernen?

1. Suche die konkrete JAR und öffne **Verwendung prüfen**. Notiere Repository, Version, Classifier und Prüfsumme.
2. Beginne mit direkten Verweisen. Eine POM kann `demo` direkt nennen. Ein Build kann dieselbe Datei als Eingabe gemeldet haben. Unterscheide Deklaration und tatsächlich registrierte Eingabe.
3. Untersuche indirekte Verweise. Bei `shop → bestellung → demo` führt der Pfad über `bestellung`. Öffne dessen **POM-Quelltext** und prüfe Version, Scope, Ausschlüsse und optionale Abhängigkeiten.
4. Wähle **Verwendung prüfen → Maven** und suche die Haupt-POM von `shop`. Alternativ führt **Mit Maven prüfen** von einem Verweis zur vorausgewählten POM. Vergleiche die Auswahl für Compile und Test.
5. Überprüfe die Ergebnisse am betroffenen Projekt mit `mvn -s settings.xml dependency:tree` und den in der CI verwendeten Profilen. Berücksichtige private Repositories und die dort wirksamen Einstellungen.

Eine leere Liste kann durch fehlende POMs, fehlende Leserechte oder unvollständig gemeldete Builds entstehen. Prüfe die Abdeckung, bevor du über Aufbewahrung oder Löschung entscheidest.

## Zwei Releases vergleichen

Unter **Weitere Versionen** findest du andere Versionen mit passender Gruppe, artifactId, Dateiendung und Classifier. Öffne den Vergleich. Prüfe die beiden physischen Quellen, die POM-Änderungen und die Unterschiede der Dateien. Öffne **Moduldateien**, um JAR, Quellen, Dokumentation und POM gemeinsam zu betrachten.

Zur Klärung einer abweichenden Paketquelle gehe zurück zu [Suche und Herkunft](Suche-und-Herkunft.md).

[Zurück zum Handbuch](Home.md)
