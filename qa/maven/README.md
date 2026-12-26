# Maven- und Gradle-Abnahme

Der Test veröffentlicht pro Lauf neue Pakete in `com.firma.qa`. Er verwendet ein zufälliges Suffix für die Artefakt-ID. Die Dateien bleiben im Repository. Nur auf einer isolierten Depot-Testinstanz ausführen.

Voraussetzungen sind Node.js 24, JDK 21, Maven 3.9.9 und Gradle 8.14.3. Beide Build-Werkzeuge müssen im PATH liegen. Der Dienst benötigt für den ersten Lauf Zugriff auf Maven Central. Für den Test ist kein npm-Installationsschritt erforderlich.

1. `DEPOT_URL` auf die Basisadresse des Testservers setzen. Standard ist `http://127.0.0.1:8181`. HTTP ist nur für Loopback zulässig.
2. Den Testschlüssel in `DEPOT_TOKEN` für den Prozess bereitstellen. Die Konfigurationsvorlagen lesen ihn aus der Umgebung.
3. Vom Projektstamm aus `node qa/maven/pilot.mjs` starten. Mit `--api-only` laufen nur die HTTP-Vertragsprüfungen.

Der erste Teil prüft Ping, anonym verweigerten Upload, Basic- und Bearer-Zugriff, unveränderliche Releases, HEAD, Prüfsummen, Storage-Informationen und Suche. Die Maven-Vorlage veröffentlicht danach ein Release und einen Snapshot. Seit 0.9 meldet der Test die tatsächlich gebauten Release-Dateien und das Compiler-Plugin per PUT auf /artifactory/api/build. Er prüft die Zuordnung anhand der SHA-256-Werte, die Unveränderlichkeit und die sichtbaren Module. Die Abfrage erwartet einen eindeutigen Treffer für das Plugin im Central-Proxy der Testinstanz. Maven lädt Plugins über den virtuellen Zugang. Die Versionsliste muss beide Versionen enthalten. Die aufgelösten JARs werden bytegenau mit den lokalen Builds verglichen.

Der Maven-Verbraucher kompiliert mit leerem Client-Cache und bezieht dabei eine eigene Parent-POM, die SLF4J-BOM, ein Compiler-Plugin und den zuvor veröffentlichten Snapshot. Mit `--offline-rebuild` wird die Kompilierung mit einem zweiten leeren Client-Cache wiederholt. Dafür sind zusätzlich DEPOT_QA_FIXTURE=1, DEPOT_USERNAME und DEPOT_PASSWORD des isolierten Testadministrators erforderlich. Diese Option schaltet central-proxy kurzzeitig auf „Nur Cache“ und hebt den Modus im Anschluss wieder auf. Nur auf einem lokalen Testsystem mit der ursprünglichen Reihenfolge in maven-public ausführen.

Gradle baut den Verbraucher zweimal für das Release und einmal für den Snapshot. Jeder Durchlauf nutzt einen eigenen leeren Client-Cache. Der Verbraucher lädt auch SLF4J aus der externen Quelle über Depot. Ein erfolgreicher zweiter Lauf allein belegt noch keine vollständige Offline-Verfügbarkeit.

Der Treiber erzeugt die Arbeitskopien in einem temporären Verzeichnis und ersetzt dort die Vorlagenfelder. Die Quelldateien unter `library` und `consumer` dienen als Testvorlagen.

## Individuelle Freigaben ab Version 0.4

`node qa/maven/scoped.mjs` benötigt die lokalen Testvariablen DEPOT_URL, DEPOT_USERNAME und DEPOT_PASSWORD des isolierten Testadministrators. Es erstellt ein individuelles Konto und ein daran gebundenes Token. Die lokalen Freigaben umfassen ausschließlich com/firma/qa. Für den virtuellen Zugang und den Central-Proxy erteilt der Test Leserechte. Der Test startet pilot.mjs in einem separaten Prozess mit dem technischen Zugang und frischen Build-Verzeichnissen. Nach dem Build widerruft er nacheinander einzelne Regeln, prüft die verbleibenden sichtbaren Metadaten, Prüfsummen und Dateien und entfernt die temporären Zugänge. Die Artefakte bleiben auf der Testinstanz erhalten.

## Versionsverwaltung ab Version 0.5

Mit `node qa/maven/lifecycle.mjs` die neuen Vorgänge gegen eine lokale, isolierte Instanz mit DEPOT_URL, DEPOT_USERNAME und DEPOT_PASSWORD prüfen. Das Skript erzeugt eigene lokale Repositories und eine virtuelle Gruppe. Es verwendet HTTP mit einer eigenen Browsersitzung und prüft Release, zeitgestempelten Snapshot, Metadaten, Prüfsummen, unzulässige Einzelaktionen, veraltete Vorschauen und Wiederherstellung bei einer Kollision. Die Testdaten verbleiben in der Instanz. Die getrennten Client-Prüfungen mit Maven und Gradle laufen weiterhin über `pilot.mjs`.
