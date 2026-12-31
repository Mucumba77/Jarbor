# Bedienbarkeit und Barrierefreiheit

Der [Browserlauf](../qa/experience-browser.mjs) prüft in Chrome die erreichbaren Seiten eines angemeldeten Kontos. Die Vergleichsbasis ist das Windows-Paket 1.2.0 auf einer lokalen Testinstanz. Die überarbeitete Oberfläche läuft für den Vergleich über Vite mit derselben API. Alle Tests nutzen fiktive Bestände.

## Vergleich vom 26. Dezember 2026

| Oberfläche und Rolle | Bildschirmbreiten | Seitenaufrufe | Geprüfte Dialoge | axe-Läufe | Befunde |
|---|---|---:|---:|---:|---:|
| Depot 1.2.0, Administration | 1.366 und 320 px | 24 | 22 | 54 | 38 |
| Neue Oberfläche, Administration | 1.366, 320, 768, 1.050 und 1.051 px | 60 | 120 | 220 | 0 |
| Neue Oberfläche, Lesezugriff | 1.366 und 320 px | 8 | 14 | 36 | 0 |

Ein Seitenaufruf entspricht einer Hauptansicht pro Bildschirmgröße. Die Dialogspalte zählt separat geöffnete Fach-, Passwort- und Hilfedialoge. Die Schnellsuche, eingeblendete Filter und unterschiedliche Zustände derselben Ansicht fließen in die axe-Läufe ein. Ein Befund zählt je Prüfschritt, Auflösung und Regel. Derselbe Profilbutton kann dadurch auf mehreren Seiten erscheinen.

### Ausgangslage

- Bei 22 Seitenwechseln blieb der Tastaturfokus außerhalb des Inhalts. Am schmalen Bildschirm fehlten zusätzlich der programmatisch erkennbare Öffnungszustand des Menüs und die Fokusrückgabe nach dem Passwortdialog.
- Die übrigen 14 Befunde betrafen die zugänglichen Namen im Profil und bei deaktivierten Einträgen des Artefaktbaums. Der sichtbare Text fehlte teilweise im Namen für Sprachsteuerung und Screenreader.
- Weder die Dokumentbreite noch die geöffneten Dialoge liefen an den beiden geprüften Breiten horizontal über.

### Ergebnis der Überarbeitung

Bei 1.366 und 320 px traten die zuvor gemessenen Fokus- und Beschriftungsprobleme nicht mehr auf. Auch die neuen Ansichten mit Projektanbindung, Schnellzugriff und Hilfedialogen zeigten in den geprüften Zuständen keine automatisiert erkannten Regelverletzungen. Bei 1.050 px ließ sich das ausklappbare Menü per Tastatur bedienen. Bei 1.051 px waren die gleichen Ziele über die feste Seitenleiste erreichbar. Das Lesekonto konnte weder über die Navigation noch über die Schnellsuche die Benutzerverwaltung öffnen.

Ein zusätzlicher Durchlauf bei 1.366 und 320 px prüfte alle sieben Abschnittssprünge unter Speicher, Sicherungen und Monitoring. Alle 14 Sprünge erreichten die zugehörige Überschrift mit sichtbarem Tastaturfokus. Dieser Wiederholungslauf ist in der Tabelle nicht doppelt gezählt.

### Prüfumfang

| Aufgabe | Abnahme |
|---|---|
| Navigieren | Seitenüberschrift, aktiver Link, Fenstertitel, Sprung zum Inhalt, Fokus nach dem Wechsel, Menü mit Tab, Umschalt+Tab und Escape. |
| Rollen unterscheiden | Zwölf Ziele für Administratoren, vier für Lesende. Geprüft werden Navigationslinks, Hilfen, sichtbare Aktionen und die Rückleitung von einem direkten Aufruf der Benutzerverwaltung. |
| Bestand verstehen | Repositoryanzahl und Summe der physischen Dateien und Größen gegen die Antwort von `/api/v1/overview`. Virtuelle Gruppen erhöhen diese Summe nicht. Globale Speicherverwaltung nur mit Administrationsrechten. |
| Projekt verbinden | Nur aktive Quellen, Vorauswahl der virtuellen Quelle, Maven- und Gradle-Beispiele für Konto und CI, Repository-URL und Variablen statt Passwortwert. Veröffentlichungsziel nur für freigegebene lokale Quellen. |
| Suchen und öffnen | Strg+K, Fokus im Suchfeld, Pfeiltasten und ausgewähltes Ziel, Escape, Eingabe, Browser-Zurück, leere Trefferliste und Aufruf eines Formulars ohne Wiederholung beim Neuladen. |
| Änderungen vorbereiten | Dialoge öffnen und abbrechen. Die Upload-Vorschau erzeugt einen Maven-Pfad aus Testdatei, Gruppe, Artefakt, Version und Classifier. Das Skript sendet die Testdatei nicht ab. |

## Wiederholung

Erforderlich sind Node 24, Chrome, `playwright-core` und `axe-core` im lokalen Modulpfad oder in `NODE_PATH`. Die eingerichtete Testinstanz muss auf Loopback erreichbar sein. `DEPOT_URL`, `DEPOT_USERNAME` und `DEPOT_PASSWORD` stammen aus der jeweiligen isolierten Testumgebung.

```powershell
$env:DEPOT_QA_FIXTURE = '1'
$env:DEPOT_UX_BASELINE = 'guided'
node qa/experience-browser.mjs
```

Für den ursprünglichen Stand 1.2.0 den Wert von `DEPOT_UX_BASELINE` auf `1` setzen. Diese Messung erwartet zwei Navigationsbereiche und protokolliert alte Auffälligkeiten, ohne neue Funktionen aufzurufen. Mit `DEPOT_UX_BREAKPOINTS=1` kommen 768, 1.050 und 1.051 px hinzu. Für den Rollenvergleich das Skript einmal mit einem Administrationskonto und einmal mit einem Lesekonto aufrufen.

Der Browser blockiert fremde HTTP-Ziele und schreibende Anfragen außer der eigenen Anmeldung und Abmeldung. Der Test legt keine Konten oder Repositories an. Das für den Rollenvergleich separat erstellte temporäre Lesekonto wurde anschließend entfernt und die Entfernung per API überprüft.

## Grenzen

Die Automatik verwendet axe-core 4.14.1 mit den Regelgruppen der WCAG-Stufen A und AA bis 2.2. In den 256 Läufen der neuen Oberfläche blieben 74 Bewertungen der Regel `color-contrast` maschinell unentschieden. Die Zahl enthält Wiederholungen und gibt keine Anzahl bestätigter Kontrastfehler an. Eine vollständige Konformitätsprüfung einschließlich tatsächlicher Screenreader, Sprachsteuerung, Kontrast auf wechselnden Hintergründen sowie physischer Touchgeräte steht aus.

Die Auflösungen sind CSS-Pixel in Chrome. Der Lauf prüft die angezeigten Konfigurationsbeispiele. Echte Builds und schreibende Arbeitsabläufe gehören zu den [Maven- und Gradle-Tests](../qa/maven/pilot.mjs) und den jeweiligen Fachprüfungen.

## Paketabnahme der UX-Vorschau

Das Windows-Paket (damals `release/UX-Vorschau/Depot-1.2.0-UX-windows-x64.zip`) wurde in getrennten Testordnern gestartet. Nach dem Web-Build bestanden 62 Java-Tests und alle elf bisherigen Chrome-Skripte für Konto und Anmeldung, Repositories, Berechtigungen, Artefakte, Maven-Suche, Builds, Eigenschaften, Monitoring, Serverbetrieb, Sicherungen und Speicher. Der zusätzliche UX-Lauf am gepackten Server umfasste 24 Seitenaufrufe und 48 Dialoge bei 1.366 und 320 px. Von 88 axe-Läufen meldete keiner eine Regelverletzung. 33 Einzelbewertungen zum Kontrast blieben maschinell unentschieden. Die [Ersteinstiege](UX/first.png) in einem leeren Bestand öffneten die Projektanbindung und den Upload. Auch die [schmale Ansicht](UX/first-mobile.png) passte bei 320 px.

Eine gesonderte Stichprobe für die von axe nicht zuverlässig aufgelösten Hintergründe aus Farbverläufen und Pseudoelementen nutzte 320, 390, 768, 1.051 und 1.366 px. Für den Vergleich wurden die tatsächlichen Vordergrundfarben und die gerenderten Hintergrundpixel innerhalb der Textbereiche bei ausgeblendeter Schrift verwendet. Die kleinsten beobachteten Kontrastverhältnisse betrugen 5,87 zu 1 für den Bestandsbereich und 6,65 zu 1 für die Seitenleiste der Übersicht. Diese Stichprobe deckt weder sämtliche Dialogzustände noch alle Seiten ab.

Die Prüfsummen (damals `release/UX-Vorschau/SHA256SUMS.txt`) beider Vorschauarchive stimmen. Die internen Manifeste mit 1.814 Windows- und 1.288 Linux-Einträgen sowie die gebündelten Webdateien wurden nachgerechnet bzw. mit dem Build verglichen. Das Linux-Paket wurde statisch geprüft. Die Konsolenstarter verwenden ohne gesetztes DEPOT_DATA separate Standardordner. Die Vorschau ist für den lokalen Konsolenbetrieb gedacht. Der Versionsstand im Server bleibt 1.2.0. Es wurde kein Systemdienst installiert.

[Rundgang mit Beispielen](UX-Rundgang.md)
