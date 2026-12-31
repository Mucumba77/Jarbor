# Gradle mit Kotlin DSL

## Auflösen

1. Wähle **Entwicklerportal → Gradle Kotlin → Pakete abrufen**. Suche eine JAR, zum Beispiel die mit [Maven](Maven.md) veröffentlichte `com.example:demo:1.0.0`.
2. Wähle das gewünschte Repository. Wenn eine virtuelle Gruppe andere Bytes liefern würde, prüfe den vorrangigen Treffer oder verwende die physische Quelle.
3. Lade `build.gradle.kts` in einen separaten Projektordner. Die Vorlage enthält den Zugriff und die ausgewählte Abhängigkeit. Setze die angezeigte Umgebungsvariable im Prozess von Gradle.
4. Führe für die Vorlage mit JAR `gradle resolveJarbor` aus. Ohne ausgewählte JAR prüft `gradle help` nur den Projektstart. In einem vorhandenen Projekt mit Wrapper nutze entsprechend `./gradlew` oder `.\gradlew.bat`.

## Bestehendes Projekt

Übernimm den Repository-Block an der Stelle, an der dein Projekt Repositories definiert. Bei zentraler Verwaltung kann das die Datei `settings.gradle.kts` sein. Für ein Java-Projekt mit der Konfiguration `implementation` sieht die Abhängigkeit so aus.

```kotlin
dependencies {
    implementation("com.example:demo:1.0.0")
}
```

Prüfe mit `./gradlew dependencyInsight --dependency demo --configuration runtimeClasspath` die tatsächlich gewählte Version. Für Mehrmodulprojekte wähle die Aufgabe im betroffenen Modul. Verwende im Netzwerk eine vertrauenswürdige HTTPS-Adresse.

## Veröffentlichen

Wähle die Portalaufgabe **Veröffentlichen**, ein lokales Ziel und die passenden Koordinaten. Prüfe die generierte Publikation und das Ziel vor `gradle publish`. Der Befehl schreibt in das Repository. Prüfe anschließend die Moduldateien und die zugehörige POM in Jarbor.

[Zurück zum Handbuch](Home.md)
