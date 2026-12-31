# Depot · Gestaltung und Bedienung

## Depot 2.5 · Welche Version wählt Maven?

Der vierte Reiter **Maven** enthält keinen Zähler. Sein Ergebnis hängt vom Projekt und dessen Konfiguration ab. Der Projekteinstieg **Mit Maven prüfen** übernimmt den Treffer aus der vorherigen Liste. Wer dort keinen Treffer findet, kann eine andere Haupt-POM suchen. Erst **Auflösung prüfen** startet die Berechnung. Änderungen an Profilen, Properties oder Klassenpfad verwerfen den bisherigen Befund.

Die Ergebnisüberschrift benennt die Versionsauswahl oder die Grenze der Auswertung. Der Pfad, alle aufgelösten Abhängigkeiten und die gelesenen POMs lassen sich getrennt öffnen. Die Rückkehr aus dem Quelltext erhält die Auswahl. [Beispiel mit Profilwechsel](Maven-Aufloesung-API.md) · [Abnahme](QS-2.5.0.md)

## Depot 2.4 · Wie gelangt die Abhängigkeit ins Projekt?

Der Reiter **Transitiv** zeigt ausschließlich indirekte Verweise. Im geschlossenen Zustand stehen die Koordinaten der verwendenden POM, ihre Quelle, der Quelltextzugang und die Zahl der Schritte im Vordergrund. Aufklappen zeigt den [Weg zur ausgewählten Datei](2.4/390-pfad.png). Die Nummerierung gibt die Leserichtung vor. Scope und Dateityp gehören jeweils zum nächsten Verweis. Mit Esc kommt man aus dem Quelltext zur gleichen Station zurück.

Die [Vorschau](2.4/390-vorschau.png) ergänzt die Zahl indirekter POMs. Die Anzeige trennt eine begrenzte Pfadsuche von einer noch unvollständigen POM-Auswertung. [Beispiel und API](Verwendungsanalyse-API.md) · [Prüfbericht](QS-2.4.0.md)

## Depot 2.3 · Wer verwendet diese Datei?

**Verwendung prüfen** verbindet die Dateidetails mit Buildberichten und POM-Quelltext. Die zwei Listen zählen unterschiedliche Nachweise. Der aktive Reiter zeigt, welche Liste man durchsucht. Eine Warnung zur Vollständigkeit des POM-Index bleibt beim Filtern sichtbar. Der Quelltext öffnet sich im selben Dialog. Mit Esc kommt man zum gewählten Treffer zurück. Der Buildbericht öffnet sich separat.

Vor dem Verschieben oder Löschen einer einzelnen Datei zeigt die Vorschau beide Zahlen und einen Weg zu den Treffern. Auf schmalen Bildschirmen steht die Aktion unter dem jeweiligen Pfad. [Beispiel mit drei Projekten](Verwendungsanalyse-API.md) · [Abnahme und Ansichten](QS-2.3.0.md)

## Depot 2.2 · Eine POM lesen

**POM öffnen** navigiert im Abhängigkeitsgraphen. **POM-Quelltext** öffnet die konkrete Datei vor der aktuellen Ansicht. Im Dialog bleiben Repository, Dateiname, Größe und Zeichenkodierung zusammen. Pfad und Prüfsumme sind ausklappbar. XML-Namen sind blau, Kommentare graugrün. Eine hervorgehobene Zeilennummer, der markierte Teiltext und die Trefferposition zeigen den aktuellen Fund. Auf kleinen Bildschirmen wird der Text zunächst umgebrochen. Bei ausgeschaltetem Umbruch scrollt der Quelltext horizontal, die Zeilennummern bleiben am Rand.

[Ansichten und Abnahme](QS-2.2.0.md) · [Bedienung und Schnittstelle](POM-Quelltext-API.md)

## Depot 2.1 · Dunkle Oberfläche

Seit **Depot 2.1** gehört die dunkle Oberfläche zur regulären Anwendung. Die [Paketabnahme](QS-2.1.0.md) enthält Aufnahmen der ausgelieferten Fassung und des neuen Wegs vom [Abhängigkeitsgraph](2.1/graph.png) zu den [Moduldateien](2.1/quellen.png). Die frühere [Entwurfsdokumentation](Design-Entwurf.md) und die Bildergalerie (damals `output/Depot-Entwurf/index.html`) zeigen den Entwicklungsstand vor 2.1.

Die folgenden Abschnitte dokumentieren die bisherigen Fassungen.

Der [Stand für Depot 1.3](#depot-13--übersicht-und-änderungsverlauf) fasst die beiden Designrunden und den durchsuchbaren Änderungsverlauf zusammen.

Der Entwurf richtet sich an Entwickler, Build-Verantwortliche und Administratoren. Auf einen Blick soll erkennbar sein, in welchem Repository eine Datei liegt, welche Quelle sie liefert und worauf die nächste Aktion wirkt. Die folgenden Werte sind Entwurfsziele für den Piloten.

## Visuelle Identität

Das Signet (damals `web/public/depot.svg`) zeigt ein offenes D. Drei waagerechte Ebenen greifen das Stapeln von Paketen auf. Die mittlere Ebene steht leicht vor, die untere ist wie eine gefaltete Lasche abgesetzt. Die Wortmarke „Depot“ steht rechts daneben in Inter, 23 px, Gewicht 700. Signet in der Navigation 34 px, im Browser-Tab 16 px. Steht die Wortmarke daneben, ist das Signet für Screenreader dekorativ.

| Einsatz | Farbe | Text oder Akzent | Kontrast |
|---|---|---|---|
| Arbeitsfläche | `#F6F8F9` | `#122D32` | 13,62 zu 1 |
| Sekundärtext auf Weiß | `#FFFFFF` | `#50656B` | 6,15 zu 1 |
| Navigation | `#102E32` | `#FF9260` | 6,53 zu 1 |
| Aktive Navigation | `#20474A` | `#FFFFFF` | 10,19 zu 1 |
| Primäre Aktion | `#09695D` | `#FFFFFF` | 6,58 zu 1 |
| Erfolg | `#E3F3EB` | `#286359` | 6,06 zu 1 |
| Warnung | `#FFF4D8` | `#7B5000` | 6,42 zu 1 |
| Fehler | `#FFF1EA` | `#903019` | 7,25 zu 1 |

Die Kontraste gelten für die angegebenen deckenden Farbpaare. Kupferorange markiert die Marke und die aktive Navigation auf dunklem Grund. Für Aktionen auf Weiß dient Petrol. Dezente Trennlinien in `#DCE5E6` gliedern Tabellen. Begrenzungen interaktiver Felder sind kräftiger, etwa `#6E8587` auf Weiß. Der Tastaturfokus erhält einen 2 px starken, um 3 px versetzten Ring, auf Weiß in `#006C71`, auf Petrol in hellem Orange.

## Maßstab

- Inter Variable lokal laden. Titel 28/35 px, Gewicht 680. Zwischenüberschriften 17/24 px, Gewicht 630. Fließtext und Felder 14/21 px, Gewicht 430. Beschriftungen 12–13 px, Gewicht 560.
- Pfade, Koordinaten und Prüfsummen in einer System-Monospace-Schrift mit 12–13 px setzen. Zahlen in Tabellen rechtsbündig und mit gleich breiten Ziffern. Lange Werte im Detail vollständig umbrechen.
- Den Aufbau an einem 4-px-Raster ausrichten. Außenabstand 32 px am Desktop, 16 px auf Telefonen. Zusammengehörige Bedienelemente mit 8 px Abstand, Abschnitte mit 24–32 px. Felder mit 8 px Radius, große Flächen mit 12 px. Schatten für Dialoge und überlagerte Details reservieren.
- Lucide-Symbole mit 16–20 px und gleichbleibender Strichstärke. Festplatte für lokal, Wolke für extern, Ebenen für virtuell. Symbol und Typbezeichnung zusammen zeigen.

## Ansichten

**Anmeldung.** Links nimmt eine dunkle Fläche rund 43 Prozent der Breite ein. Ein kupferfarbenes Paket schwebt über versetzten isometrischen Ebenen. Rechts steht ein ungerahmtes Formular mit maximal 390 px Breite. Bei der Ersteinrichtung wählt der Administrator einen Benutzernamen und bestätigt das Passwort zweimal. Bei der nächsten Anmeldung genügen Benutzername und Passwort. Sichtbare Beschriftungen, passende Autovervollständigung und der Schalter zur Passwortanzeige unterstützen die Eingabe. Fehlermeldungen enthalten keine vertraulichen Werte.

**Arbeitsbereich.** Die seitliche Navigation ist 228–240 px breit. Aktive Ziele erhalten eine kontrastierende Hintergrundfläche und eine orange Markierung. Im Inhalt stehen Seitentitel und Hauptaktion vor allen weiteren Elementen. Echte Kennzahlen teilen sich eine horizontale Zeile. Die Repository-Liste ist die größte Fläche. Status, Größe und Aktivität kommen aus dem Dienst. Für unbekannte Werte steht ein Gedankenstrich, für einen gemessenen leeren Bestand eine Null.

**Tabelle und Detail.** Eine Zeile mit zwei Textzeilen ist 58–64 px hoch. Der Schlüssel ist ein erkennbarer Link oder Button. Die Aktion zum Kopieren der URL ist getrennt bedienbar. Im Detailbereich stehen Pfad, Quelle, Version und Prüfsumme in kopierbarer Form. Filter, Seite und Scrollposition nach dem Schließen bewahren. Der Fokus kehrt zur auslösenden Aktion zurück.

**Schmale Bildschirme.** Anmeldung auf Marke und Formular reduzieren. Die Navigation bleibt über einen beschrifteten Menüschalter erreichbar. Tabellen werden zu beschrifteten Zeilenblöcken, soweit die Inhalte sonst unleserlich würden. Pfade dürfen die Seite nicht verbreitern. Touch-Ziele auf mindestens 44 px auslegen.

## Prüfabläufe

| Zustand | Erwartetes Verhalten |
|---|---|
| Erster Start | Das leere Repository zeigt einen passenden nächsten Schritt. Keine erfundenen Artefakte oder Diagramme. |
| Suche ohne Treffer | Suchbegriff und Filter bleiben sichtbar. Ein Schritt setzt sie zurück. |
| Laden | Keine springenden Überschriften. Ein zweites Absenden ist gesperrt. |
| Erfolgreiches Kopieren | Kurzes Feedback direkt neben der Aktion. Bei gesperrter Zwischenablage kann der Wert manuell markiert werden. |
| Abgelaufene Anmeldung | Erneute Anmeldung anbieten. Einen fehlenden Zugriff separat als Berechtigungsproblem erklären. |
| Dienst nicht erreichbar | Ein verständlicher Hinweis und eine Wiederholen-Aktion erscheinen. Veraltete Werte werden kenntlich gemacht. |
| Tastatur | Sichtbarer Fokus, logische Reihenfolge, Escape schließt Überlagerungen, keine unerreichbare Aktion. |
| Lange Namen und Zoom | Bei 360, 768 und 1440 px sowie 200 Prozent Zoom sind Formular, Kernaktionen und vollständiger Pfad erreichbar. |

## Depot 0.3 · Entwurf für die Repository-Verwaltung

**Vom Überblick zur Änderung.** Die Tabelle bleibt der Einstieg. Der Repository-Schlüssel öffnet die Details mit der kopierbaren URL und den Beispielen für Maven und Gradle. Administratoren erreichen den Editor über „Bearbeiten“ in der Detailansicht oder direkt über das Stiftsymbol in der Zeile. Der zugängliche Name der Aktion enthält den Repository-Schlüssel. Auch bei einer langen Liste bleiben Suche, Filter und Scrollposition nach der Rückkehr erhalten.

**Aufbau des Editors.** Anlegen und Bearbeiten verwenden dasselbe Formular. Auf großen Bildschirmen ist der Dialog bis zu 720 px breit, mit 24 px Innenabstand. Im Kopf stehen Typ, Schlüssel und Betriebszustand. Beim Anlegen startet der Dialog mit der Typwahl. Bestehende, unveränderliche Angaben erscheinen als lesbarer Text. Den Inhalt gliedern kurze Überschriften, Abstand und feine Trennlinien. Nur zum Typ passende Abschnitte einblenden.

| Bereich | Aufbau und Verhalten |
|---|---|
| Lokal | Zulässige Versionen direkt auswählbar machen. Ein kurzer Satz erklärt, welche Veröffentlichungen die Auswahl erlaubt. |
| Remote · Verbindung | Die Quell-URL erhält die volle Breite. Direkt darunter stehen der Hinweis zu freigegebenen Hosts und die Wahl der Anmeldemethode. Nur die dafür benötigten Felder erscheinen. |
| Remote · Zugangsdaten | Gespeicherte Geheimnisse ausschließlich als Zustand „Gespeichert“ mit den Aktionen „Ersetzen“ und „Entfernen“ darstellen. Bei einem Wechsel des Ziels die Zugangsdaten neu bestätigen lassen. Die Bestätigung muss vor einer Testanfrage an das geänderte Ziel erfolgen. |
| Remote · Verbindungstest | „Verbindung testen“ als sekundäre Aktion im Verbindungsabschnitt anbieten. Den geprüften Stand und das Ergebnis direkt darunter als Text mit Symbol anzeigen. Nach Änderungen an URL oder Zugangsdaten das Ergebnis verwerfen. Ein Test speichert den Entwurf nicht. |
| Remote · Cache | Eine aufklappbare Zeile fasst Modus und Fristen zusammen. Zeitfelder benennen den jeweiligen Zweck und die Einheit. „Nur Cache“ bedeutet, dass gespeicherte Dateien weiter abrufbar sind und neue externe Abrufe ausbleiben. |
| Pfadregeln | Je ein beschriftetes Feld für erlaubte und ausgeschlossene Pfade. Ein konkretes Beispiel in der unterstützten Syntax sowie ein Satz zur tatsächlichen Regelreihenfolge helfen bei Überschneidungen. Die geschlossene Zeile zeigt die Zahl der Regeln. |
| Virtuell · Suchreihenfolge | Quellen als nummerierte Liste mit Typ-Icon und Schlüssel zeigen. Pfeile verschieben um einen Platz, das Kreuz entfernt eine Quelle aus der Gruppe. Nach dem Verschieben bleibt der Fokus auf der Quelle. Die neue Position wird vorgelesen. Im Auswahlfeld nur noch verfügbare Quellen anbieten. |

**Speichern und Korrekturen.** Eine Leiste am unteren Rand enthält „Abbrechen“ und „Änderungen speichern“. Sie bleibt bei langen Formularen erreichbar, ohne das letzte Feld zu verdecken. Fehler öffnen den zugehörigen Abschnitt und führen den Fokus zur ersten ungültigen Eingabe. Eingaben bleiben bei einem Serverfehler erhalten. Bei einem Versionskonflikt die betroffene Änderung erklären und Neuladen anbieten. Nur beim Verlassen eines geänderten Entwurfs nach dem Verwerfen fragen.

**Deaktivieren und Löschen.** „Deaktiviert“ erhält einen eigenen Textstatus in der Übersicht. Vor der Deaktivierung benennt der Dialog betroffene Zugriffe und Gruppen. „Wieder aktivieren“ ist direkt am Zustand erreichbar. Die Aktion „Repository löschen“ steht mit zusätzlichem Abstand am Ende der Verwaltung. Bei einer Sperre die Ursache und den nächsten Schritt angeben, etwa die betroffene virtuelle Gruppe. Erst wenn Löschen möglich ist, den vollständigen Schlüssel, die konkreten Folgen und ein Feld zur Bestätigung des Schlüssels anzeigen. Der Anfangsfokus liegt auf „Abbrechen“. Erst die exakte Eingabe gibt „Endgültig löschen“ frei.

**Mobil und Tastatur.** Auf schmalen Geräten nutzt der Editor eine Spalte mit 16 px Innenabstand. Lange Schlüssel und Quelladressen umbrechen. Bei wenig Platz stehen die 44 px großen Bedienelemente der Gruppenliste unter dem Schlüssel. Die Tastatur darf weder Fehlermeldung noch Speichern verdecken. Nach dem Schließen kehrt der Fokus zum Auslöser zurück, nach einem Löschen zur nächsten verfügbaren Zeile oder zur Listenüberschrift.

## Depot 0.4 · Entwurf für Benutzer, Gruppen und Berechtigungen

**Leitfrage.** Darf ein bestimmtes Konto eine Datei an diesem Ort veröffentlichen, und warum? Die Verwaltung trennt das Erteilen von Rechten von der Auskunft über ihre Wirkung. „Zugriff prüfen“ steht direkt bei den Berechtigungen. Der Einstieg über einen Benutzer übernimmt dessen Namen in das Prüfformular.

### Konten und Gruppen verwalten

Benutzer, Gruppen und Berechtigungen haben eigene, direkt erreichbare Ansichten. Die Navigation behält die vertraute aktive Markierung. Auf niedrigen Bildschirmen können auch die unteren Verwaltungseinträge und die eigene Kontofunktion erreicht werden. Zugriffstokens bleiben ein eigener Bereich für technische Zugänge.

| Ansicht | Inhalt und Bedienung |
|---|---|
| Benutzer | Name, Rolle, Gruppen und verfügbare Aktionen anzeigen. Das eigene Konto mit „Du“ markieren. Bei vielen Gruppen eine Kurzliste und eine zugängliche vollständige Liste anbieten. Die Rollenbeschreibung erklärt die tatsächliche Grundberechtigung. |
| Gruppen | Neben dem Namen die Zahl der Mitglieder zeigen. Im Editor eine durchsuchbare Liste mit Kontrollkästchen und der Anzahl ausgewählter Konten verwenden. Filtern erhält die Auswahl. „Keine Mitglieder“ und „Keine Treffer“ als unterschiedliche Zustände behandeln. |
| Berechtigungen | Pro Zeile Empfänger mit Typ, Repository, Pfadbereich und Aktionen nennen. „Benutzer“ und „Gruppe“ auch bei gleichen Namen unterscheidbar halten. Suche und Filter bleiben beim Wechsel zwischen Liste und Editor erhalten. |
| Zugriffstokens | Den Geltungsbereich in verständlichen Worten zeigen. Bei einer Bindung an ein Konto die betroffene Identität nennen, bei eigenständigen Rechten deren Umfang. Im Klartext angezeigte neue Tokens aus Prüfauskünften und Protokollen heraushalten. |

### Regeln bearbeiten

Im bis zu 720 px breiten Dialog folgt die Reihenfolge der Frage „Wer darf wo was tun?“. Der Empfänger steht oben, darunter folgen Repository und Pfad. Die letzte Gruppe enthält die zulässigen Aktionen mit kurzen Beschreibungen. Erweiterungen auf alle Pfade oder Repositories müssen vor dem Speichern eindeutig erkennbar sein.

**Pfadbeispiel.** Das Präfix ist ein relativer Verzeichnispfad. Unter `com/firma` liegt etwa `com/firma/demo/1.0/demo-1.0.jar`. Der Pfad `com/firmabc/demo/1.0/demo-1.0.jar` fällt außerhalb des Bereichs. Bleibt das Feld leer, erscheint unmittelbar am Feld „Gilt für das gesamte Repository“. Eingaben bleiben bei Korrekturen erhalten.

**Rollen und Wirkung.** „Eingeschränkter Zugriff“ (`scoped`) bündelt alle ausdrücklich erteilten Rechte des Kontos und seiner Gruppen. Mehrere passende Freigaben ergänzen einander. Globale Rollen sind deutlich als solche zu kennzeichnen. Engere Pfadfreigaben schränken ein globales Recht nicht ein.

| Aktion | Erklärung im Editor |
|---|---|
| Lesen | Erlaubt den Abruf im gewählten Bereich. Bei virtuellen Repositories ist Lesezugriff auf die virtuelle Gruppe und auf die liefernde Quelle erforderlich. |
| Veröffentlichen | Nur für lokale Repositories. Enthält Lesen und das Schreiben von Metadaten. |
| Snapshots ersetzen | Nur für lokale Repositories. Erlaubt zusätzlich das Ersetzen vorhandener Snapshots. Veröffentlichte Releases bleiben unveränderlich. |

**Vor dem Speichern.** Ein kurzer Satz fasst die beabsichtigte Änderung zusammen, etwa „Die Gruppe Entwicklung erhält Lesezugriff auf libs-release-local unter com/firma.“ Das Entfernen einer Regel kann weitere Zugriffswege über Gruppen oder Rollen bestehen lassen. Der Bestätigungsdialog benennt die konkrete Regel. Die anschließende Rechteauskunft zeigt die verbleibenden Zugriffswege.

### Zugriff nachvollziehen

Das Prüfformular fordert ein Konto, ein Repository und den konkreten relativen Dateipfad an. Es verwendet die gespeicherten Regeln des Servers. Die Prüfung verändert weder Berechtigungen noch Artefakte. Das Ergebnis erklärt die Zugriffsentscheidung unabhängig davon, ob die Datei existiert.

- Je Aktion stehen Symbol, Text und Begründung zusammen. Ein Häkchen mit „Erlaubt“ nutzt das bestehende Grün. „Verweigert“ erhält ein Sperrsymbol und eine gut lesbare Beschriftung. Die Herkunft nennt je nach Entscheidung Rolle, direkte Regel, konkrete Gruppe oder fehlende Freigabe.
- „Noch nicht geprüft“, „Wird geprüft“ und „Prüfung fehlgeschlagen“ bleiben vom fachlichen Ergebnis getrennt. Sobald eine Eingabe wechselt, verschwindet das vorige Ergebnis. Verspätete Antworten dürfen eine neue Prüfung nicht überschreiben.
- Für die Veröffentlichung zeigt die Zielauswahl nur zulässige Repositories. Pfadvorgaben stehen beim Zielpfad. „Keine Schreibziele für dieses Konto“ erklärt eine leere Auswahl und verweist auf die zuständige Administration.

**Abnahme.** Bei 320, 768 und 1440 px die Navigation, lange Pfade, mehrere Gruppen, eine Einzelregel und einen Fall ohne Freigabe prüfen. Auf schmalen Geräten stehen Aktionsname, Entscheidung und Herkunft als beschrifteter Block untereinander. Kontrollkästchen haben anklickbare Beschriftungen. Für Tastatur und Screenreader sind Fokusfolge, angesagte Prüfergebnisse, verständliche Fehler und der Rücksprung zum Ausgangspunkt entscheidend.

## Depot 0.5 · Entwurf für Artefakte und Papierkorb

**Orientierung.** Der Bereich „Artefakte“ bietet zwei direkt erreichbare Ansichten, „Dateien“ und „Papierkorb“. Der aktive Bereich ist mit Text, einer petrolfarbenen Markierung und einem programmatisch erkennbaren Zustand gekennzeichnet. Die primäre Aktion „Datei hochladen“ gehört zur Dateiansicht und setzt ein zulässiges Schreibziel voraus.

### Ordner und Suche

Auf breiten Bildschirmen teilen sich Baum und Dateiliste eine weiße Fläche. Eine feine senkrechte Linie grenzt den 240–260 px breiten Baum von der Liste ab. Rechts stehen Pfadnavigation, Suche und Ergebnisse. Die bestehende dunkle Hauptnavigation bleibt als Orientierung erhalten.

- **Repository-Baum.** Eine Wurzel je sichtbarem Repository trägt das bekannte Typ-Icon. Unterordner rücken je Ebene um 16 px ein. Eine helle Auswahlfläche mit petrolfarbener Kante kennzeichnet den aktiven Ordner. Der Pfeil öffnet oder schließt einen Zweig, der Name zeigt den Inhalt. Aufklappschalter erhalten einen eindeutigen Namen und `aria-expanded`. Ladezustand, Fehler und „Erneut versuchen“ stehen beim betroffenen Zweig.
- **Pfadnavigation.** Die Folge „libs-release-local › com › firma › portal“ zeigt den aktuellen Ort. Übergeordnete Segmente führen direkt zurück. Bei tiefen Pfaden bleiben Repository und aktueller Ordner sichtbar. Eine beschriftete Auswahl macht ausgelassene Segmente zugänglich.
- **Suche.** Der sichtbare Suchbereich benennt alle Repositories, ein einzelnes Repository oder den aktuellen Pfad, je nach tatsächlicher Anfrage. Bei Suchtreffern unterscheiden Repository und relativer Pfad auch gleichnamige Dateien. „Suche leeren“ behält die Ordnerwahl. Ein leerer Ordner, eine erfolglose Suche und ein fehlgeschlagener Abruf erhalten unterschiedliche Texte und passende Folgeaktionen.
- **Dateiliste.** Ordner und Dateien tragen unterscheidbare Symbole und zugängliche Namen. Dateiname und Pfad bilden die erste Spalte. Rechts folgen Größe, Zeit und die Aktion „URL kopieren“. Bei repositoryübergreifender Suche erhält die Herkunft eine eigene Spalte. Eine zweite Zeile zeigt lange Pfade gekürzt, im Detail sind sie vollständig lesbar und kopierbar.

### Detail und Dateiaktionen

Der breite Dialog zeigt den Dateinamen als Titel. Repository, vollständiger Pfad, Bezugs-URL und Herkunft stehen oben. Version, Größe und Speicherzeit folgen als beschriftete Werte. SHA-256 ist direkt sichtbar, weitere Prüfsummen können aufklappbar sein. „Herunterladen“ bleibt die primäre Aktion. „URL kopieren“ legt Text in die Zwischenablage. „Datei kopieren“ erzeugt am gewählten Ziel eine weitere Datei.

| Vorgang | Vor der Bestätigung | Nach dem Vorgang |
|---|---|---|
| Datei kopieren | Quelle schreibgeschützt zeigen. Ziel-Repository und vollständigen Zielpfad einschließlich Dateiname beschriften. | Den neuen Ablageort nennen. Die Quelle bleibt erhalten. |
| Datei verschieben | Quelle und Ziel gemeinsam anzeigen. Auf den Wegfall des bisherigen Pfads und mögliche Folgen für Builds hinweisen. | Den Zielpfad melden und die bisherige Liste aktualisieren. Die Quelle liegt zusätzlich im Papierkorb. |
| In den Papierkorb legen | Dateiname, Repository und Pfad nennen. Verdeutlichen, ab wann der bisherige Pfad nicht mehr verfügbar ist. | Erfolg ansagen und den Papierkorb direkt erreichbar machen. |
| Wiederherstellen | Den ursprünglichen Ablageort und den betroffenen Eintrag zeigen. | Erst nach Bestätigung durch den Server den Eintrag aus der Papierkorbliste entfernen. |

**Umfang und Vorschau.** Die Auswahl beginnt bei „Einzeldatei“. Wo unterstützt, erweitert „Ganze Version“ den Umfang auf die vollständige Maven-Version. Vor jeder der vier Aktionen zeigt die Vorschau die Gesamtzahl und bis zu 100 Pfadzeilen. Bei größeren Vorgängen steht dort beispielsweise „100 von 143 Dateien“. Die Bestätigung benennt den gesamten Umfang, etwa „143 Dateien verschieben“. Eine Änderung an Umfang oder Ziel verwirft die bisherige Vorschau.

**Konflikte und Bestätigung.** Ein Zielkonflikt blockiert die Ausführung. Seine Meldung steht auch dann über der Liste, wenn der betroffene Pfad außerhalb der ersten 100 Zeilen liegt. Identische Pfade, belegte Ziele und fehlende Rechte getrennt erläutern. Vor eingreifenden Änderungen liegt der Anfangsfokus auf „Abbrechen“. Bei laufender Anfrage ist doppeltes Absenden gesperrt. Nach Abschluss kehrt der Fokus zum Auslöser oder bei entfernter Datei zur nächsten Zeile zurück.

### Papierkorb und schmale Bildschirme

Der Papierkorb nennt Dateiname, ursprüngliches Repository, relativen Pfad, Zeitpunkt und Anlass. Gelöschte Dateien und Quellen verschobener Dateien bleiben bis zur Wiederherstellung erhalten. Eine endgültige Löschung ist nicht vorgesehen. „Wiederherstellen“ steht unmittelbar am Eintrag. Bei einer verschobenen Datei erläutert die Vorschau, dass die Datei am Verschiebeziel bestehen bleibt. Bei einem Konflikt muss die Ursache klar erkennbar sein, etwa „Am ursprünglichen Pfad liegt bereits eine Datei.“ Der Eintrag bleibt erhalten.

**Rechte.** „Löschen und wiederherstellen“ ist eine eigene Berechtigung. Der Verwaltungsbereich und die Rechteauskunft weisen sie getrennt vom Veröffentlichen und Ersetzen von Snapshots aus. Beim Verschieben sind sowohl die Quelle als auch das Ziel für die Rechteprüfung relevant.

Bei weniger als etwa 930 px verfügbarer Inhaltsbreite weicht die parallele Baumansicht einer schrittweisen Ordnernavigation. Der Weg zum Elternordner ist auch nach einer Suche erreichbar. Auf Telefonen folgen Quelle und Ziel vertikal aufeinander. Lange Pfade und Prüfsummen brechen vollständig um. Die Aktionsleiste lässt sich mit sichtbarer Bildschirmtastatur erreichen. Die Reihenfolge der 44 px großen Bedienelemente entspricht der Tastaturfolge.

**Abnahme.** Bei 320, 768 und 1440 px einen tiefen Pfad öffnen, zwei gleichnamige Treffer unterscheiden, die URL kopieren und den Detaildialog wieder verlassen. Im isolierten Testbestand Kopieren und Verschieben mit freiem sowie belegtem Ziel prüfen. Danach den Weg in den Papierkorb abbrechen, erneut öffnen, bestätigen und die Datei wiederherstellen. Abbruch, Konflikt und Erfolg müssen getrennt erkennbar sein.

## Depot 0.6 · Entwurf für die Speicherverwaltung

Dieser Abschnitt dokumentiert die ursprüngliche Speicherverwaltung. Ab Version 1.6 gilt für die Löschung verwaister Binärobjekte die [Haltefrist](#depot-16--haltefrist-für-verwaiste-binärobjekte).

„Speicher“ ist ein eigener Eintrag im Bereich „Verwaltung“ für Administratoren. Die Übersicht beantwortet drei Fragen. Wie viel Inhalt verwaltet Depot? Welche Repositories erreichen ihre Grenze? Was würde eine Bereinigung dauerhaft entfernen? Die normale Wiederherstellung bleibt beim Papierkorb unter „Artefakte“. Ab Version 0.6 ergänzt die Speicherverwaltung den in 0.5 beschriebenen Ablauf um eine gesonderte endgültige Bereinigung.

### Dateigrößen und Binärspeicher

Eine gemeinsame weiße Fläche enthält zwei beschriftete Gruppen mit je zwei Werten. Die Gruppen stehen am Desktop nebeneinander und auf schmalen Bildschirmen untereinander. Größen stehen als hervorgehobene Zahlen mit Einheit, die zugehörigen Mengen in der nächsten Zeile. Der Stand der Messung bleibt bei einer Aktualisierung erkennbar.

| Gruppe | Kennzahlen | Lesart |
|---|---|---|
| Dateien | Aktive Dateien und Dateien im Papierkorb | Die logische Größe zählt jede Datei an ihrem jeweiligen Pfad. Eine Kopie erhöht die Summe auch bei identischem Inhalt. |
| Binärspeicher | Eindeutige Binärobjekte und davon verwaiste Objekte | Gleiche Inhalte werden einmal gespeichert. Verwaist bedeutet, dass weder eine aktive Datei noch der Papierkorb auf diesen Inhalt verweist. Der Gesamtwert enthält diese Objekte. |

Ein kurzer Hinweis erklärt die Beziehung, etwa „Zwei identische Dateien mit je 10 MiB belegen zusammen 10 MiB im Binärspeicher.“ Die beiden Größenarten dürfen nicht zu einer Gesamtsumme oder in einem gemeinsamen Balken addiert werden. Ein fehlender Messwert bleibt als „Unbekannt“ gekennzeichnet.

### Repository-Quoten

Die Tabelle nennt pro lokalem Repository Schlüssel, aktuelle Nutzung, Limit und Auslastung. Für die Quote zählt die logische Größe aktiver Dateien einschließlich der Metadaten. Der Papierkorb wird nicht angerechnet. Eine feine petrolfarbene Leiste ergänzt die Prozentzahl. Bei Überschreitung bleibt die Zahl vollständig sichtbar, auch wenn der Balken bei 100 Prozent endet. „Ohne Limit“ steht anstelle eines künstlichen Nullwerts. Bei erreichter Grenze erscheint zusätzlich ein Texthinweis.

„Quote bearbeiten“ öffnet einen Dialog mit dem vollständigen Repository-Schlüssel und der aktuell angerechneten Größe. Eingabe und Einheit stehen beieinander. „Ohne Limit“ ist eine ausdrückliche Auswahl. Die Hilfe erklärt, welche Dateien die Quote belasten und was die Änderung für künftige Uploads bedeutet. Bei einer ungültigen Grenze erhält das Eingabefeld eine verständliche Fehlermeldung. Das Ändern einer Quote entfernt keine Dateien.

### Bereinigung und Bestätigung

**Vorschau.** Die Aktion „Bereinigung prüfen“ zeigt zuerst den ausgewählten Umfang, die Altersgrenze und das Ergebnis der Servervorschau. Die Mengen für Papierkorb und verwaiste Objekte stehen getrennt. Das logische Volumen entfernter Dateien ist keine Zusage über den frei werdenden Platz. Weiterhin referenzierte Inhalte bleiben belegt. Bei leerem Ergebnis entfällt die Bestätigung.

**Zwei getrennte Aktionen.** Eine manuelle Papierkorbbereinigung entfernt nur die gewählten Vorgänge und die dadurch frei werdenden Binärobjekte. Die separate Bereinigung bereits verwaister Objekte gilt für den gesamten Dienst. Reichweite und Konsequenz stehen direkt an der jeweiligen Aktion und erneut in der Vorschau.

**Endgültige Löschung.** Die Warnung „Diese Einträge lassen sich danach nicht wiederherstellen“ steht unmittelbar vor der ausdrücklichen Bestätigung. Den verlangten Bestätigungstext im sichtbaren Label angeben. „Abbrechen“ erhält den Anfangsfokus. Die rote Aktion wird erst nach gültiger Eingabe verfügbar. Änderungen am Umfang verwerfen Vorschau und Bestätigung. Bei einem Konflikt muss vor der Ausführung eine neue Vorschau erstellt werden. Nach Abschluss zeigt die Oberfläche die tatsächlich gelöschten Mengen und aktualisiert die Übersicht.

**Automatik.** Die Vorgabe ist „Aus“. Die manuelle Vorschau aktiviert keinen Zeitplan. Die Aufbewahrungsfrist von 1 bis 3650 Tagen gilt für Papierkorbvorgänge. Vor dem Einschalten steht am Schalter, dass Depot stündlich fällige Vorgänge und zusätzlich alle verwaisten Binärobjekte im gesamten Dienst löscht. Das Abschalten ist ohne Löschbestätigung erreichbar. Ein fehlgeschlagener Lauf erhält einen erläuternden Status und darf nicht als erfolgreicher Lauf ohne Treffer erscheinen.

**Abnahme.** Bei 320, 768 und 1440 px die Navigation, lange Repository-Namen, Eingaben mit Einheit und die Bestätigung per Tastatur prüfen. Die Anzeige mit identischen Dateiinhalten, einer verbleibenden Referenz, einer leeren Vorschau und einem Konflikt zwischen Vorschau und Ausführung vergleichen. Alle Warnungen und Werte sind auch ohne Farbe verständlich.

## Depot 0.7 · Entwurf für Sicherungen

„Sicherungen“ folgt unter „Verwaltung“ direkt auf „Speicher“. Die Seite richtet sich an Administratoren. Sie zeigt, welcher Datenstand zuletzt gesichert wurde, ob er geprüft wurde und wie man eine getrennte Kopie startet. Wer lediglich eine gelöschte Datei zurückholen möchte, findet diese Funktion weiterhin im Papierkorb unter „Artefakte“.

### Sofortsicherung und Zeitplan

„Jetzt sichern“ ist die einzige hervorgehobene Aktion im Seitenkopf. Eine gemeinsame Fläche darunter zeigt den letzten erfolgreichen Stand und den täglichen Zeitplan. Fehlt die erste Sicherung, erklärt ein kurzer Satz, wie sie angelegt wird. Ein fehlgeschlagener Abruf erhält einen eigenen Fehlerzustand mit „Erneut versuchen“. Während eines Laufs zeigt Depot die laufende Tätigkeit in Worten, sperrt doppelte Starts und meldet das Ergebnis für Screenreader. Ein Fehlschlag bleibt neben dem letzten erfolgreichen Stand erkennbar.

„Auftrag angenommen“ bestätigt lediglich den Eingang. Depot aktualisiert den Status bis zum Abschluss und ruft ihn auch nach einem Seitenwechsel wieder ab.

Der Zeitplan steht anfangs auf „Aus“. „Täglich“ öffnet die Eingabe für Stunden und Minuten im 24-Stunden-Format. Die Uhrzeit trägt direkt am Feld den Zusatz „Serverzeit“ und die Zeitzone des Servers. Bei aktivem Zeitplan nennt die Übersicht den nächsten Termin mit Datum, Uhrzeit und Zone, auch wenn der Browser in einer anderen Zeitzone läuft. Bei einer zwischenzeitlichen Änderung durch einen anderen Administrator zeigt Depot den Konflikt und liest die aktuellen Werte neu ein. „Jetzt sichern“ lässt den Zeitplan unverändert.

### Verlauf und Integrität

Der Speicherort auf dem Server steht als kopierbarer Pfad neben einem kurzen Arbeitsauftrag. „ZIP und zugehörige JSON-Datei gemeinsam extern sichern. Beide privat halten.“ Das Archiv enthält vertrauliche Daten. Die Weboberfläche bietet keinen Download an.

Die jüngste Sicherung steht oben. Datum, Uhrzeit und eindeutige Kennung identifizieren den Stand. Größe und Ergebnis der Integritätsprüfung erhalten eigene Spalten. „Prüfen“ bezieht sich immer auf die Sicherung in derselben Zeile. Die zugänglichen Namen der Zeilenaktionen enthalten die Kennung oder den Zeitpunkt. Auf schmalen Bildschirmen folgen die Werte mit ihren Bezeichnungen und anschließend die Aktionen untereinander.

Eine erfolgreiche Erstellung allein rechtfertigt kein grünes Prüfsiegel. „Ungeprüft“, „Prüfung läuft“, „Geprüft“ und „Prüfung fehlgeschlagen“ erhalten eindeutige Texte. Das Prüfergebnis nennt den Zeitpunkt. „Datei fehlt“ zeigt einen fehlenden Bestandteil auch nach einer früheren erfolgreichen Prüfung. Bei einer fehlgeschlagenen Prüfung bleibt die Auswahl erkennbar. Depot erklärt den Grund und bietet eine erneute Prüfung oder die Auswahl eines anderen Stands an. Fehlermeldungen enthalten weder Zugangsdaten noch Schlüsselmaterial.

### Wiederherstellung in ein neues Verzeichnis

Der Assistent zeigt die Schrittnummer, die aktuelle Aufgabe und durchgehend den Hinweis „Die laufende Instanz bleibt unverändert.“ Die aktive Instanz ist kein auswählbares Ziel.

| Schritt | Inhalt und Entscheidung |
|---|---|
| 1 · Sicherung prüfen | Datum, Kennung und Größe der ausgewählten Sicherung bleiben sichtbar. Für die Kopie muss die Sicherung verfügbar und erfolgreich geprüft sein. Solange ein anderer Auftrag läuft, ist der Start gesperrt. |
| 2 · Ziel bestätigen | Depot vergibt selbst ein neues Ziel unter `DEPOT_DATA/restores/<Job-ID>`. Vor der Bestätigung erklärt der Dialog, dass die Konten und gültigen Tokens des gesicherten Stands zurückkehren. Die automatische Bereinigung und der Sicherungszeitplan bleiben in der Kopie ausgeschaltet. Erst die Eingabe von `WIEDERHERSTELLEN` gibt die Aktion frei. |
| 3 · Kopie erstellt | Der Abschluss zeigt den vollständigen Zielpfad und „Kopieren“. Eine nummerierte Anleitung beginnt mit dem Stoppen des bisherigen Dienstes. Dann `DEPOT_DATA` auf das neue Verzeichnis setzen, `DEPOT_JDBC` entfernen und unter Windows `Depot.cmd` oder unter Linux `./depot` starten. |

Der Abschluss unterscheidet „Kopie erstellt“ von „Instanz gestartet“. Der Startpfad ist als auswählbarer Text in Festbreitenschrift lesbar. Visuelle Umbrüche verändern den kopierten Wert nicht. Wenn der Browser die Zwischenablage sperrt, lässt sich der Pfad manuell markieren. Der Fokus wandert beim Schrittwechsel zur neuen Überschrift und beim Schließen zurück zur gewählten Sicherung.

**Abnahme.** Auf 320, 768 und 1440 px den leeren und den gefüllten Verlauf ansehen. Mit abweichender Browserzeitzone die Serverzeit prüfen. Einen Prüffehler und eine falsche Bestätigung durchspielen. Mit der Tastatur eine Sicherung auswählen, vor dem Erstellen der Kopie abbrechen und denselben Stand erneut öffnen. In der isolierten Testinstanz die erfolgreiche Wiederherstellung bis zum separaten Startpfad prüfen. Lange Windows- und Linux-Pfade mit Leerzeichen müssen auch mobil vollständig lesbar und kopierbar bleiben.

## Depot 0.8 · Entwurf für Monitoring

„Monitoring“ bündelt die Betriebsdaten für Administratoren. Oben lässt sich erkennen, ob eine Störung vorliegt und wann Depot zuletzt gemessen hat. Darunter helfen Zeitverlauf, Datenverkehr und Fehlerprotokoll bei der Eingrenzung.

### Systemzustand und Meldungen

In der Kopfzeile des Arbeitsbereichs führt die Glocke direkt zu den Meldungen. Der zugängliche Name nennt den Systemzustand und die Anzahl ungelesener Meldungen. Depot ruft die Übersicht alle 15 Sekunden und den Zähler der Glocke alle 30 Sekunden ab. Die Monitoring-Seite zeigt den Gesamtzustand mit Text und Symbol, den Zeitpunkt der Messung mit Zeitzone sowie die Aktionen „Aktualisieren“ und „Grenzwerte“. Die Zeitangabe bezieht sich auf den Messwert. Ein erneuter Seitenaufruf verjüngt die Messung nicht.

Jede Meldung nennt den betroffenen Bereich, Beginn und Ursache. Bei einer Grenzwertverletzung stehen Messwert und Grenze in derselben Einheit nebeneinander. Die Ansichten „Offen“, „Quittiert“ und „Behoben“ trennen Handlungsbedarf und Verlauf. Eine Quittierung bestätigt die Kenntnisnahme. Die Störung bleibt aktiv, bis Depot die Erholung feststellt. Petrol, Gelb und Rotorange ergänzen die textlichen Zustände.

Ein fehlgeschlagener Abruf kennzeichnet vorhandene Werte als veraltet. Beim ersten Abruffehler fehlen noch Messwerte. In beiden Fällen bietet Depot „Erneut versuchen“ an. Bei verlorenen Zugriffsrechten verschwinden die geschützten Inhalte.

### Ressourcen und Zeitverlauf

Eine gemeinsame Fläche ordnet die aktuellen Werte nach ihrem Bezug. Prozess-CPU, JVM-Heap und Threads beschreiben die Anwendung. Beim Dateisystem stehen freier Platz und Gesamtkapazität gemeinsam. Datenbanklatenz, Betriebsdauer und Zeitpunkt der letzten Sicherung ergänzen das Bild. Zahl und Einheit bleiben zusammen. Eine schmale Leiste ergänzt Anteile mit bekannter Bezugsgröße. Ein Gedankenstrich mit erläuterndem Text markiert eine fehlende Messung, die Zahl Null einen tatsächlich gemessenen Nullwert.

Der Verlauf umfasst 60 Minuten mit einem Balken je Minute. Die Auswahl wechselt zwischen allen HTTP-Anfragen und den Teilmengen mit Status 4xx oder 5xx. Dadurch bleiben auch einzelne Fehler bei hohem Anfragevolumen sichtbar. Zeitmarken bleiben an beiden Rändern lesbar. Die Minutentabelle liefert dieselben Zahlen ohne Zeigegerät. Aktualisierungen erhalten Auswahl, Fokus und Scrollposition.

### Datenverkehr und Fehler

Die Tabelle nennt pro angefragtem Repository die Anfragen und übertragenen Daten **seit dem Serverstart**. Der Schlüssel bleibt links lesbar, Zahlen stehen rechtsbündig in gleich breiten Ziffern. Eine Anfrage über eine virtuelle Gruppe zählt einmal bei der Gruppe. Eine gemessene Null bei den übertragenen Daten kann auch bei vorhandenem Verkehr zutreffen. Ein kurzer Hinweis erklärt die Zählweise.

Das Fehlerprotokoll zeigt die **letzten 200 HTTP-Fehler**, beginnend mit dem neuesten Ereignis. Statusklasse, Bereich und Freitext grenzen die Auswahl ein. „Keine Treffer“ bei gesetzten Filtern bietet direkt das Zurücksetzen an. Die Zeile nennt HTTP-Status, Zeitpunkt, Methode, Bereich, Repository, feste Meldung und Dauer. Die Anfrage-ID lässt sich kopieren. Interne Dateipfade, vollständige Anfragen, Kopfzeilen, Zugangsdaten, SQL und technische Ausnahmetexte bleiben verborgen. Auf kleinen Bildschirmen werden Tabellen zu beschrifteten Einträgen. Lange Bezeichner brechen um.

### Grenzwerte und Abnahme

„Grenzwerte“ öffnet einen Dialog. Jedes Feld benennt die Messgröße, Einheit und Richtung der Auslösung. Ein kurzer Hilfetext nennt den Bezugszeitraum. Änderungen gelten nach „Speichern“. Bei ungültigen Werten steht die Fehlermeldung am betroffenen Feld. Automatische Messungen überschreiben keine laufende Eingabe.

**Abnahme.** Bei 320, 768 und 1440 px den Weg vom Meldungszähler zum betroffenen Bereich prüfen. Eine erste Messung, Nullverkehr, eine Messlücke, einen fehlgeschlagenen Abruf und lange Repository-Schlüssel vergleichen. Den Grenzwertdialog per Tastatur bedienen. Zeitmarken, Einheiten, Hinweise und Werte müssen ohne Farberkennung verständlich bleiben.

## Depot 0.9 · Entwurf für Builds

„Builds“ folgt im Arbeitsbereich auf „Artefakte“. Die Historie zeigt, welche Ergebnisse zu einem Build gehören und welche Abhängigkeiten er verwendet hat. Die Detailansicht macht sichtbar, ob die aufgezeichneten Ergebnisse heute noch für eine Freigabe zur Verfügung stehen.

### Historie und Navigation

Build-Name und Nummer bilden zusammen den Link zur Detailansicht. Die Nummer bleibt als Text erhalten, einschließlich führender Nullen. Zeitpunkt und Benutzer erklären, wann und von wem der Stand erfasst wurde. Die Zeile nennt die Anzahl der Artefakte und Abhängigkeiten, das Datenvolumen und die sichtbaren Freigaben. Auf schmalen Bildschirmen führen Name und Nummer jeden Eintrag an.

Die Suche berücksichtigt Name, Nummer, Modul, Pfad und SHA-256. „Weitere Builds von …“ sucht gezielt nach dem exakten Build-Namen. Eine Rückkehr aus dem Detail erhält die vorherige Suche. Wer einen Direktlink öffnet, erhält im Seitenkopf einen Weg zurück zur Historie.

Ein leerer Bestand verweist auf ein kopierbares CI-Beispiel für `POST /api/v1/builds`. Zugangsdaten kommen darin ausschließlich als Platzhalter vor. Eine Suche ohne Treffer bietet „Filter zurücksetzen“ an. Ein fehlgeschlagener Abruf bietet „Erneut versuchen“ an. Fehlende Berechtigungen dürfen weder durch Gesamtzahlen noch über Direktlinks oder Fehlermeldungen Rückschlüsse auf geschützte Builds zulassen.

### Ergebnisse und Abhängigkeiten

Eine kompakte Kopfzeile identifiziert den Build auch nach einem Wechsel der Detailansicht. „Artefakte“ und „Abhängigkeiten“ stehen in getrennten Bereichen. Modul, Repository, Pfad, Größe und SHA-256 beschreiben den aufgezeichneten Stand. „Verfügbar“, „Geändert“ und „Fehlend“ kennzeichnen den heutigen Zustand der referenzierten Datei. Die historische Prüfsumme ist vollständig lesbar und kopierbar.

Repository und relativer Pfad unterscheiden gleichnamige Dateien. Lange Maven-Koordinaten und Prüfsummen verwenden die vorhandene Festbreitenschrift und brechen bei Bedarf innerhalb eines Segments um. Beim Kopieren gelangen keine zusätzlichen Leerzeichen oder Zeilenumbrüche in die Zwischenablage. Auf Telefonen folgen Herkunft, Pfad, Zustand und Prüfsumme untereinander.

### Build-Promotion

Die Freigabe beginnt in der Detailansicht eines konkreten Builds. Name und Nummer bleiben im Dialog sichtbar. Die Vorschau benennt die Quell-Repositories, das lokale Ziel und die betroffenen Pfade. Sie erklärt die Wirkung vor der Bestätigung. „Depot kopiert die Release-Artefakte. Die Quelldateien bleiben erhalten. Abhängigkeiten werden ausgelassen. Vorhandene Dateien werden nie überschrieben.“ Bei längeren Listen steht die Anzahl der angezeigten Einträge neben dem Gesamtumfang.

Eine Änderung am Ziel verwirft die bisherige Vorschau. Fehlt ein Ergebnis, hat sich sein Inhalt geändert oder ist ein Zielpfad belegt, erklärt Depot den Grund am betroffenen Eintrag. Bei einem veralteten Prüfstand führt die nächste Aktion zurück zur Vorschau. Erst nach Erfolg zeigt der Freigabeverlauf das sichtbare Ziel, den verantwortlichen Benutzer, Zeitpunkt, Anzahl und Größe der kopierten Artefakte.

**Abnahme.** Bei 320, 768 und 1440 px zwei Builds gleichen Namens unterscheiden, einen Direktlink öffnen und aus dem Detail zur gefilterten Historie zurückkehren. Einen langen Pfad und die vollständige Prüfsumme per Tastatur erreichen. Fehlende und geänderte Dateien, ein neu angelegtes Repository mit gleichem Schlüssel, eingeschränkte Rechte und ein nach der Vorschau belegtes Ziel prüfen. Die erfolgreiche Freigabe im Verlauf nachvollziehen.

## Depot 1.0 · Entwurf für den Serverbetrieb

„Serverbetrieb“ steht in der Verwaltung nach „Monitoring“. Administratoren sehen oben den Zustand des laufenden Servers. Darunter führt die Seite durch die Arbeitsschritte auf dem Zielrechner. Der Hinweis „Die folgenden Schritte führst du auf dem Server aus“ steht vor der ersten Anleitung. Das Öffnen eines Abschnitts und das Kopieren eines Befehls ändern die Installation nicht.

### Laufende Instanz

Eine gemeinsame Fläche ordnet die Werte aus `GET /api/v1/operations` nach Aufgabe. Die Kopfzeile nennt die Betriebsbereitschaft und den Messzeitpunkt mit Zeitzone. Bei einem fehlgeschlagenen Abruf erscheinen ein verständlicher Hinweis und „Erneut versuchen“.

- **Installation.** Depot- und Java-Version, Betriebssystem und Startart als Konsole, Windows-Dienst oder systemd zeigen. Programm- und Datenpfad stehen getrennt und sind vollständig lesbar.
- **Verbindung.** Bindeadresse, Port und HTTPS-Zustand stammen vom Server. Das Ablaufdatum des Zertifikats erscheint nur bei vorhandenem Messwert. Eine Bindeadresse für alle Netzwerkschnittstellen eignet sich nicht als anklickbare Client-Adresse.
- **Datenhaltung.** Eingebettetes und externes PostgreSQL klar unterscheiden. Die letzte Sicherung erhält einen Zeitpunkt und einen separaten Prüfstatus. „Keine Sicherung“ unterscheidet sich von „Prüfung nicht bestätigt“.

### Anleitungen

Drei Schaltflächen wechseln zwischen „Dienst installieren“, „HTTPS einrichten“ und „Depot aktualisieren“. Die aktive Auswahl erhält die petrolfarbene Markierung aus der Build-Ansicht und `aria-pressed`. Für Beispiele ist das Betriebssystem des Servers vorausgewählt. Ein Wechsel der Plattform ändert nur die Anleitung. Jeder Schritt beginnt mit einem kurzen Arbeitsauftrag. Voraussetzungen und Warnungen stehen vor dem betroffenen Befehl. Die Abschlussprüfung beschreibt, woran sich der Erfolg erkennen lässt.

| Bereich | Was vor der Ausführung klar sein muss | Ergebnis prüfen |
|---|---|---|
| Dienst installieren | Welches Konto die Installation ausführt, unter welchem Konto Depot läuft und wo Programm, Daten und Sicherungen liegen. | Den vorgesehenen Dienst starten und Version, Port und verwendeten Datenbestand prüfen. |
| HTTPS einrichten | Welcher Servername im Zertifikat stehen muss, welche Dateien das Dienstkonto lesen darf und wie die Clients der Zertifikatskette vertrauen. | Die vorgesehene HTTPS-Adresse im Browser und mit einem Maven-Client ohne Ausnahmen für Zertifikatsfehler aufrufen. |
| Depot aktualisieren | Vor dem Wechsel aktive Aufträge abschließen, eine geprüfte Sicherung getrennt aufbewahren und den bisherigen Stand für die Rückkehr festhalten. | Nach dem Neustart Version und Erreichbarkeit prüfen. Ein bekanntes Artefakt aus dem erwarteten Repository abrufen. |

**Dienstinstallation.** Der Assistent im entpackten Paket richtet eine separate Installation mit frischem Datenbestand ein. Vor dem Start sieht der Benutzer den Unterschied zur bereits laufenden Konsole. Unter Windows gehören Programme nach `C:\Program Files\Depot` und Daten nach `C:\ProgramData\Depot\data`. Unter Linux sind die vorgesehenen Verzeichnisse `/opt/depot` und `/var/lib/depot`. Die Anleitung kennzeichnet diese Vorgaben als Ziele. Die tatsächlichen Pfade der aktuellen Instanz stehen weiterhin oben.

**HTTPS.** Die Schritte unterscheiden die Serverkonfiguration in `server.properties`, den Zertifikatsspeicher `tls/server.p12` und die geschützte Kennwortdatei `tls/password.txt`. Vor dem Neustart steht die lokale Vorprüfung. Ein erfolgreicher Start allein bestätigt noch kein Vertrauen des Maven-Clients in das Zertifikat.

**Update.** Der Paketassistent unterstützt Updates ab Depot 0.9 mit eingebettetem PostgreSQL. Bei einer externen Datenbank steht der Hinweis auf die Einschränkung unmittelbar vor dem betroffenen Schritt. Auf „Sicherungen“ verweisen und die weitere Anleitung lokal bereithalten, solange die Weboberfläche erreichbar ist. Der bisherige Dienst einschließlich der lokalen Datenbank muss sauber beendet sein, bevor das neue Programm auf die Daten zugreift. Eine Rückkehr erfordert die frühere Programmversion und den dazu passenden Datenstand.

### Befehle und kleine Bildschirme

Jedes Beispiel benennt die passende Shell und die benötigten Rechte. Die kopierbare Fassung behandelt Pfade mit Leerzeichen korrekt und enthält keine Zugangsdaten, privaten Schlüssel oder tatsächlichen Kennwörter. „Kopiert“ bestätigt nur den Inhalt der Zwischenablage. Bei blockiertem Zugriff bleibt der Befehl als auswählbarer Text verfügbar.

Auf Telefonen stehen Betriebswerte und Aufgaben untereinander. Lange Adressen, Pfade und Befehle bleiben vollständig zugänglich. Ein visueller Umbruch fügt beim Kopieren keine Zeichen ein. Zu jedem Schritt bleibt die Nummer sichtbar. Die Tastaturfolge führt von der Aufgabenauswahl über die Plattform zu den einzelnen Arbeitsschritten.

**Abnahme.** Bei 320, 768 und 1440 px die drei Anleitungen per Tastatur öffnen. Die Beispiele für Windows und Linux einschließlich Pfaden mit Leerzeichen prüfen. Bei einem Plattformwechsel die angezeigten Ist-Werte vergleichen. HTTP, HTTPS und nicht verfügbare Serverangaben unterscheiden. Ein manueller Schritt darf durch Anklicken oder Kopieren allein keinen Erfolgsstatus erhalten.

## Depot 1.1 · Entwurf für Artefakteigenschaften

Eigenschaften gehören zur Datei an ihrem jeweiligen Repository-Pfad. Zwei Kopien mit identischer Prüfsumme können unterschiedliche Eigenschaften tragen. Die Dateiansicht zeigt deshalb beim Lesen und Bearbeiten immer das Repository und den vollständigen relativen Pfad.

### Nach Eigenschaften suchen

„Eigenschaften“ öffnet neben der bestehenden Artefaktsuche eine zusätzliche Filterzeile. Die Felder „Schlüssel“ und „Wert (optional)“ haben sichtbare Beschriftungen. Ohne Schlüssel lässt sich kein Wert anwenden. Ein Hinweis am Wertfeld erklärt die beiden Sucharten.

| Schlüssel | Wert | Gesuchte Dateien |
|---|---|---|
| `team` | leer | Alle Dateien mit der Eigenschaft `team`. |
| `team` | `portal` | Dateien, bei denen einer der Werte von `team` dem Wert `portal` entspricht. |

Der Filter funktioniert auch ohne Textsuche. Bei aktiver Textsuche müssen beide Bedingungen zutreffen. Der Suchbereich und die angewendete Eigenschaft bleiben erkennbar, auch wenn die Eingabefelder zugeklappt sind. Eine eigene Aktion entfernt nur den Eigenschaftsfilter. Beim Wechsel der Kriterien oder des Repositorys beginnt die Trefferliste auf der ersten Seite. Ein leerer Trefferbestand zeigt, welche Kriterien sich aufheben lassen.

### Dateidetails und Bearbeitung

Die Detailansicht gruppiert alle Werte unter ihrem Schlüssel. Eine dezente Hintergrundfläche grenzt die einzelnen Werte voneinander ab. So bleibt ein Wert wie „Berlin, Hamburg“ als zusammengehöriger Text lesbar. Für eine Datei ohne Eigenschaften erscheint „Keine Eigenschaften hinterlegt“. Wer sie bearbeiten darf, kann aus diesem Zustand direkt die erste Eigenschaft anlegen.

„Bearbeiten“ wechselt innerhalb desselben Dialogs zum Editor. Jeder Schlüssel erhält eine Gruppe mit einem eigenen Feld pro Wert. „Wert hinzufügen“ ergänzt die aktuelle Gruppe, „Eigenschaft hinzufügen“ legt eine weitere an. Die Obergrenzen von 32 Schlüsseln je Datei, 16 Werten je Schlüssel und 256 Zeichen je Wert stehen dort, wo sie relevant werden. Entfernen-Aktionen benennen den betroffenen Schlüssel oder Wert auch für Screenreader. Das Löschen der letzten Eigenschaft bleibt als Änderung erkennbar, bis „Speichern“ sie übernimmt. „Abbrechen“ verwirft den Entwurf.

**Konflikte.** Hat sich die Datei oder ihr Eigenschaftensatz inzwischen geändert, bleibt der Entwurf bei einem Speicherkonflikt sichtbar. Vor „Neu laden“ erklärt ein Hinweis, dass die eigene Eingabe dabei verworfen wird. Depot überschreibt den neueren Stand nicht automatisch. Nach dem Speichern aktualisiert sich die Trefferliste. Passt die geänderte Datei nicht mehr zum Filter, bleibt der Filter bestehen.

### Tastatur und schmale Bildschirme

Bei 320 px folgen Schlüssel, Werte und Aktionen untereinander. Lange Werte brechen innerhalb der verfügbaren Breite um. Eingabefelder bleiben auch bei geöffneter Bildschirmtastatur erreichbar. Die Schaltflächen bieten mindestens 44 px hohe Ziele. Nach dem Hinzufügen erhält das neue Feld den Fokus, nach dem Entfernen das nächste passende Feld oder die zugehörige Hinzufügen-Aktion. Fehler stehen unmittelbar am betroffenen Feld.

**Abnahme.** Bei 320, 768 und 1440 px die Suche nach Schlüssel und nach einem von mehreren Werten prüfen. Kommas, Pluszeichen, Umlaute und einen langen Wert ohne Leerzeichen unverändert speichern und erneut öffnen. Identische Inhalte an zwei Pfaden, eine Datei mit reinem Lesezugriff und die Entfernung der letzten Eigenschaft prüfen. In zwei Sitzungen denselben Stand bearbeiten und beim zweiten Speichern den Konflikt sowie das bewusste Neuladen nachvollziehen.

## Depot 1.2 · Entwurf für Maven-Suche und Zugriffspfade

Im Bereich „Artefakte“ steht die Maven-Suche direkt neben „Eigenschaften“. Die bestehende Freitextsuche bleibt sichtbar. Ein Beispiel für den gemeinsamen Einsatz ist die Suche nach freigegebenen Quellarchiven einer Produktreihe. Dazu lassen sich ein Teil der `artifactId`, der Classifier `sources`, die Dateiendung `jar` und die Eigenschaft `stage = freigegeben` kombinieren.

### Nach einzelnen Maven-Feldern suchen

Die Beschriftungen stehen über den Feldern. Ein gemeinsames Beispiel erklärt die Bestandteile der Datei `portal-api-1.2.0-sources.jar` unter `com/firma/portal/portal-api/1.2.0/`.

| Feld | Beispiel | Bedeutung |
|---|---|---|
| groupId | `com.firma.portal` | Gruppe in Punktschreibweise |
| artifactId | `portal-api` | Name des Maven-Artefakts |
| Version | `1.2.0` | Versionsangabe der Koordinaten |
| Classifier | `sources` | Variante innerhalb der Version |
| Dateiendung | `jar` | Endung ohne führenden Punkt |

„Enthält“ ist vorausgewählt und ignoriert Groß- und Kleinschreibung. „Exakt“ vergleicht jedes ausgefüllte Feld vollständig und beachtet die Schreibweise. Der Hinweis steht an der Auswahl. So ist erkennbar, weshalb eine exakte Suche nach Version `1.0` die Version `1.0.1` ausschließt. Leere Felder schränken die Suche nicht ein.

Alle angewendeten Bedingungen müssen gemeinsam zutreffen. Suchbereich, Modus und aktive Kriterien bleiben bei zugeklapptem Filter erkennbar. Das Entfernen eines Maven-Filters erhält die übrigen Suchkriterien. Die Trefferliste beginnt nach jeder Änderung auf der ersten Seite. Bei ausbleibenden Treffern lässt sich die Suche gezielt lockern.

### Ablage und virtuelle Zugriffe

Das Dateidetail beginnt mit dem physischen Repository, dem relativen Pfad und der direkten URL. Ein lokales Repository und der Cache einer Remote-Quelle erhalten unterschiedliche Herkunftsangaben. Kopierschaltflächen benennen den jeweiligen Wert und das Repository. Längere Listen stehen unter eigenen aufklappbaren Überschriften für virtuelle Zugriffe und weitere physische Vorkommen.

Bei jedem virtuellen Zugriff stehen der Name der Gruppe, die aufgelöste physische Quelle und der Vergleich zur ausgewählten Datei beieinander. Maßgeblich ist der aktuelle Katalogstand ohne zusätzlichen Abruf externer Dateien. Jede Aussage bezieht sich auf den jeweiligen Pfad. Gleiche Dateinamen oder identische Koordinaten reichen für die Gleichheit des Inhalts nicht aus.

| Anzeige | Aussage für die Auswahl einer URL |
|---|---|
| Ausgewählte Datei | Diese physische Datei ist der Bezugspunkt des Vergleichs. |
| Gleicher Inhalt | Die SHA-256-Prüfsummen stimmen überein. Eigenschaften können pro Ablage abweichen. |
| Anderer Inhalt | Die Prüfsumme weicht ab. Ein sichtbarer Warnhinweis vor der URL macht dies auch ohne Farberkennung deutlich. |
| Im Katalog nicht verfügbar | Für diesen Zugriff kann Depot derzeit keinen entsprechenden Inhalt aus dem Katalog bestätigen. |
| Zusammengeführte Metadaten | Die virtuelle Gruppe bildet gemeinsame Maven-Metadaten. Eine einzelne Quelldatei beschreibt das Ergebnis nicht vollständig. |

Nur zugängliche Quellen, Gruppen und Pfade erscheinen in Liste, Anzahl und Linknamen. Die UI übernimmt die Auflösung und den Inhaltsvergleich vom Server. Beim Kopieren einer URL bleiben Sonderzeichen korrekt kodiert. Beim Kopieren des relativen Pfads bleibt dessen ursprüngliche Schreibweise erhalten.

### Abhängigkeiten und Build-Verlauf

Bei erkannten Koordinaten bietet das Detail kopierbare Angaben für Maven und Gradle an. Für Inhalte ohne zuverlässige Maven-Zuordnung bleiben Pfad und URL maßgeblich. Ist eine zugehörige POM verfügbar, lassen sich die Datei herunterladen und ihre URL kopieren. „Weitere Versionen“ nennt das physische Repository und zeigt Varianten mit gleichem Classifier und gleicher Dateiendung. Die zuletzt gespeicherten Dateien stehen oben.

Eine Liste mit bis zu zehn passenden Builds nennt Name, Nummer und Rolle der Datei als Ausgabe oder Abhängigkeit. Von einem Build aus führt „Dateidetails“ direkt zum Eintrag. Der historische SHA-256-Wert bleibt im Build sichtbar. Bei einem inzwischen geänderten Inhalt muss die Abweichung vor dem Öffnen erkennbar sein.

### Tastatur und schmale Bildschirme

Am Desktop stehen die beiden Bezeichner in der ersten Zeile, Version, Classifier und Dateiendung darunter. Auf kleinen Bildschirmen folgen die Eingaben in derselben Reihenfolge untereinander. Die Filterauswahl bleibt ohne horizontales Scrollen erreichbar. Im Detail brechen lange Pfade, URLs und Prüfsummen um. Der Umbruch verändert den kopierten Text nicht. Nach dem Schließen des Dialogs kehrt der Fokus zum auslösenden Treffer zurück.

**Abnahme.** Bei 320, 390, 768 und 1440 px die Filter mit Freitext und Eigenschaften kombinieren, einzeln entfernen und die Modi vergleichen. Punktierte Classifier und mehrteilige Endungen anhand bekannter Testdateien prüfen. Für denselben Pfad gleiche und abweichende Inhalte, den Vorrang einer anderen Quelle in der Gruppe, einen ungewissen Cache-Stand und eingeschränkte Leserechte vergleichen. Die kopierten Werte mit den angezeigten Zielen abgleichen. Von einem Build zur Datei und zurück navigieren.

## Depot 1.3 · Übersicht und Änderungsverlauf

Die beiden Designrunden bilden ab 1.3 die gemeinsame Oberfläche. Die früheren Entwürfe oben dokumentieren die Entwicklung. Für Startseite, Navigation und Aktivitäten gilt dieser Stand. Die Beispielbilder der beiden Runden sind im [ersten Rundgang](UX-Rundgang.md) und im [zweiten Rundgang](UX-Runde-2.md) zu finden.

### Einstieg und Arbeitsabläufe

Die **Übersicht** ist der Einstieg nach der Anmeldung. Die Suche **Artefakt finden** führt zum aktuellen Bestand. Über **Suchen und öffnen** in der Kopfzeile oder Strg+K sind Bereiche, Aufgaben und Repositories erreichbar. Die Pfeiltasten wechseln den Treffer. Eingabe öffnet das Ziel, Escape schließt den Dialog. Das Fragezeichen bietet Hilfe zur aktuellen Seite.

Aufgaben richten sich nach den Rechten und dem Serverzustand. Ein Projekt lässt sich mit Maven oder Gradle an eine virtuelle Gruppe anbinden. Wer auf ein aktives lokales Repository schreiben darf, kann eine Datei hochladen. Bei Eingabe der Maven-Koordinaten erscheint vor dem Senden der Zielpfad. Konfigurationsbeispiele verwenden Umgebungsvariablen für Zugangsdaten.

Die Administration erreicht über die Übersicht unter anderem den Sicherungszeitplan und offene Meldungen. Bei fehlgeschlagener Statusabfrage erklärt ein Hinweis, weshalb die Zahl der Meldungen fehlt. Zuletzt gespeicherte Dateien und Builds führen direkt ins Detail.

### Herkunft und Abhängigkeiten

Beide Diagramme teilen sich das Punktraster, das petrolfarbene Ausgangselement sowie helle Zielkarten. Pfeile zeigen die Richtung. Schmale Ansichten ordnen die Karten untereinander an. Beschriftete Links und Schaltflächen erlauben die Bedienung mit Tastatur und Touch.

- **Verbindungen** zeigt die sichtbaren Quellen einer virtuellen Gruppe in Suchreihenfolge. Der Wechsel zu einer lokalen oder externen Quelle zeigt die Gruppen und ihre jeweilige Position darin. Bei mehr als sechs Verbindungen lässt sich blättern. Deaktivierte Quellen und der Betrieb nur aus dem Cache sind ausgeschrieben. „Proxy aktiv“ benennt eine Einstellung. Die aktuelle Erreichbarkeit bleibt ungeprüft.
- **Abhängigkeiten** zeigt die direkten Deklarationen einer gespeicherten POM. Nach Auswahl eines Fundorts führt der nächste Schritt in das zugehörige Modul. Über den angezeigten Pfad geht es zurück. Abweichende Inhalte und fehlende POMs erhalten eigene Hinweise. Das Ergebnis des tatsächlichen Builds lässt sich im Build-Bericht prüfen. Depot führt in dieser Ansicht keine vollständige Maven-Auflösung durch.

„Virtuelle Zugriffe“ in den Dateidetails vergleicht den derzeitigen Katalogstand für einen einzelnen Pfad. Die Verbindungskarte zeigt die Gruppenkonfiguration.

### Aktivitäten

Der Verlauf ist über den Arbeitsbereich, die Repository-Details und die Dateidetails unter **Ablage und Herkunft** erreichbar. Der Einstieg über ein Repository setzt dessen Schlüssel als Filter. Der Einstieg über eine Datei ergänzt den vollständigen relativen Pfad. Auch nach einem Wechsel zur Liste bleibt erkennbar, welche Filter gelten.

- **Eingrenzen.** Das Suchfeld und die Auswahl der Aktion bleiben sichtbar. Unter **Weitere Filter** lassen sich ein Namensteil, der genaue Repository-Schlüssel und der vollständige Pfad kombinieren. Der Zeitraum umfasst den ersten und letzten Tag vollständig in der angegebenen lokalen Zeitzone. Liegt das Ende vor dem Beginn, erläutert eine Meldung die Korrektur. Der Fokus liegt auf dem Enddatum.
- **Vergleichen.** Die Liste zeigt Aktion, Ziel, ausführendes Konto und Zeitpunkt. Ein verlinktes Ziel öffnet den heutigen Bestand oder die heutige Repository-Konfiguration. Der Eintrag dokumentiert die damalige Änderung. Die frühere Auflösung eines einzelnen Downloads, ein Cache-Treffer oder die damals wirksame Berechtigungsregel lassen sich daraus nicht ableiten.
- **Blättern.** Die Oberfläche lädt bis zu 30 sichtbare Änderungen pro Seite. Die Ergebniszeile nennt die aktuelle Seite und die Anzahl der dort gezeigten Einträge. Nach dem Blättern oder Anwenden weiterer Filter wechselt der Tastaturfokus zu dieser Zeile. Aktive Filter lassen sich einzeln entfernen oder zusammen zurücksetzen.
- **Exportieren.** Die Administration kann alle gefilterten Einträge seitenübergreifend als CSV exportieren. Die Grenze von 10.000 Einträgen steht bei der Liste. Bei mehr Treffern fordert die Oberfläche zum Eingrenzen auf. Zeitangaben in der CSV beziehen sich auf UTC. Bei bearbeiteten, noch nicht angewendeten Zusatzfiltern bleibt die Exportaktion gesperrt.

### Darstellung und Abnahme

Petrol kennzeichnet den Navigationsbereich und die ausgewählten Ausgangselemente der Diagramme. Mint markiert aktive Kriterien. Orange hebt den aktuellen Navigationspunkt hervor. Text benennt Betriebszustände und Fehler. Die Navigation ist in **Arbeitsbereich**, **Zugriff** und **Betrieb** gegliedert. Auf niedrigen Bildschirmen scrollt die Linkliste zwischen Marke und Konto. Bis einschließlich 1.050 px öffnet der Menüschalter die Navigation. Escape schließt sie und gibt den Fokus zurück.

Auf schmalen Geräten werden die vier Tabellenspalten zu beschrifteten Einträgen. Lange Ziele und Filterwerte umbrechen. Datumseingaben stehen untereinander. Die Seitenzahl steht über den beiden Schaltflächen zum Blättern.

Zur Abnahme gehören der leere und der gefüllte Bestand sowie ein Konto mit eingeschränkten Rechten. Zu prüfen sind Filter, Tastaturfokus, lange Pfade, Pluszeichen im Dateinamen, ein ungültiger Zeitraum und die Rückkehr zum aktuellen Bestand. Zusätzlich den Wechsel zwischen 1.050 und 1.051 px, die Bedienung bei 320 px und die Erreichbarkeit des letzten Menüpunkts bei geringer Höhe kontrollieren.

## Depot 1.4 · Historische Abrufdiagnose

Unter **Betrieb → Abrufe** kann die Administration nachvollziehen, wie Depot eine Maven-Anfrage bearbeitet hat. Ändert sich nach dem Abruf die Reihenfolge der Quellen in einer virtuellen Gruppe, zeigt der aufgezeichnete Suchweg weiterhin die damalige Reihenfolge. Die Verbindungskarte und die Dateidetails zeigen den heutigen Stand.

### Vom Fehler zum Suchweg

- **Auffinden.** Im Monitoring öffnet **Abruf prüfen** die Suche mit der Anfrage-ID. Aus den Repository-Details übernimmt die Suche den angefragten Repository-Schlüssel. Aus den Dateidetails übernimmt sie die physische Quelle und den Pfad. So findet sie auch Abrufe über eine virtuelle Gruppe. Eine reine Vorabfrage zählt dabei nicht als Lieferung.
- **Eingrenzen.** Suchfeld, Ergebnis und **Weitere Filter** lassen sich wie im Änderungsverlauf kombinieren. Die Liste umfasst ab Depot 1.4 aufgezeichnete, angemeldete Maven-Anfragen mit GET oder HEAD. Über der Liste stehen die beiden Grenzen von 30 Tagen und 100.000 Einträgen. Fehlende Treffer sagen daher wenig über ältere Abrufe aus.
- **Einordnen.** Jede Zeile stellt das angefragte Repository der tatsächlich liefernden Quelle gegenüber. Daneben stehen der HTTP-Status mit Ergebnis in Worten, das Konto, der Zeitpunkt und die Dauer. Bei zusammengeführten Metadaten können mehrere Quellen beteiligt sein. Bei einem erfolglosen Abruf kann die Quelle fehlen.
- **Nachvollziehen.** Die Schaltfläche mit Methode, Repository und Pfad öffnet die Abrufdetails. Die nummerierte Liste folgt der protokollierten Reihenfolge. Sie trennt eine Prüfung von Snapshot-Metadaten vom Abruf der eigentlichen Datei. Pro Schritt lassen sich die damalige Repository-Revision, das Ergebnis und die Zugriffsregel lesen. Die aufklappbare Instanz-ID hilft, ein gelöschtes Repository von einer gleichnamigen Neuanlage zu unterscheiden.
- **Weitergeben.** Pfad, Anfrage-ID und vorhandene SHA-256-Prüfsumme lassen sich einzeln kopieren. Vor **Bericht speichern** weist die Oberfläche auf die enthaltenen Kontonamen und Pfade hin. Der JSON-Bericht gehört nur in die Hände berechtigter Personen.

### Darstellung und Abnahme

Statusfarben ergänzen den Text. Der Suchweg bleibt auch in schmalen Dialogen eine vertikale Liste. Lange Pfade, Namen und Prüfsummen umbrechen. Bei geringer Bildschirmhöhe bleibt die Navigation zwischen Marke und Konto scrollbar. Auf schmalen Geräten wechseln die Tabellenspalten zu beschrifteten Zeilen.

Zur Abnahme einen lokalen Treffer, eine Cache-Entscheidung, einen erfolglosen Abruf und einen Suchweg mit mehreren Quellen vergleichen. Den Wechsel vom Monitoring zur Anfrage, die Tastaturbedienung des Dialogs und die Rückkehr zum ausgewählten Eintrag prüfen. Zusätzlich mit einem Konto ohne Administratorrechte sicherstellen, dass weder die Navigation noch Querverweise Zugriff auf Abrufdetails anbieten.

## Depot 1.5 · Auswirkungen einer Repository-Änderung

Im Repository-Editor zeigt **Auswirkungen prüfen**, wie sich ein Entwurf auf einen konkreten Maven-Pfad auswirken würde. Der Vergleich verwendet für beide Varianten denselben lokalen Katalogstand. Er speichert die Einstellungen nicht und fragt keine externe Quelle ab. Der separate Verbindungstest bleibt für einen direkten Abruf bei der externen Quelle verfügbar.

Aus den **Abrufdetails** führt **Pfad im Editor prüfen** direkt zum geöffneten Prüfbereich. Der Link erscheint, wenn die damals aufgezeichnete Repository-Identität mit dem aktuellen Eintrag übereinstimmt. Ein gleichnamiges, neu angelegtes Repository reicht dafür nicht aus. Die Oberfläche übernimmt den damaligen Pfad ins Eingabefeld. Erst wenn die Administration die Vorschau startet, vergleicht Depot die heutige Konfiguration mit dem Entwurf.

### Einen Pfad vergleichen

1. Einen relativen Dateipfad wie `com/firma/portal/portal-api/1.2.0/portal-api-1.2.0.jar` eingeben. Bei einer Remote-Quelle kann die Administration den Testpfad übernehmen.
2. **Vorschau anzeigen** wählen oder im Pfadfeld die Eingabetaste drücken. Die Zusammenfassung nennt den geprüften Pfad. Zuerst folgt das bearbeitete Repository, danach jede virtuelle Gruppe, die es verwendet. Bei einer Änderung am Entwurf oder am Pfad verschwindet das bisherige Ergebnis. Eine Meldung fordert zur erneuten Prüfung auf.
3. **Aktuell** und **Mit Entwurf** vergleichen. Ein fehlender Treffer oder eine andere SHA-256-Prüfsumme fällt durch einen hervorgehobenen Hinweis auf. Ein geänderter Suchweg kann dagegen zu denselben Bytes führen. Für eine neu angelegte Gruppe gibt es noch keinen früheren Stand.
4. Bei Bedarf den **Suchweg** je Variante aufklappen. Die Reihenfolge der Schritte macht etwa sichtbar, welche Snapshot-Metadaten die Auswahl einer Quelle beeinflusst haben. Bei zusammengeführten Metadaten zeigt der Vergleich die beteiligten Quellen. Für das kombinierte Ergebnis liegt keine einzelne gespeicherte Prüfsumme vor.

Die Vorschau berücksichtigt Aktivierung, Gruppenfilter, Quellenreihenfolge und den Modus **Nur Cache**. Für die Aktualität des Caches gelten die gespeicherten Fristen. Bei unbekanntem oder abgelaufenem Remote-Bestand weist die jeweilige Variante darauf hin, dass ein tatsächlicher Abruf anders ausfallen kann. Die Rechte einer bestimmten Person lassen sich unter **Berechtigungen** prüfen. Für einen bereits erfolgten Download ist **Abrufe** maßgeblich.

### Darstellung und Abnahme

Auf breiten Geräten stehen beide Varianten nebeneinander, auf schmalen Geräten untereinander. Die Beschriftungen bleiben sichtbar. Die Zusammenfassung erhält nach der Prüfung den Tastaturfokus. Lange Repository-Schlüssel, Pfade und Prüfsummen umbrechen. Bei der Abnahme auch eine entfallende Datei, eine geänderte Quelle mit identischem Inhalt, neue Bytes und eine Prüfung mit unbekanntem Remote-Bestand vergleichen. Eingabe und Ergebnis müssen zwischen Dialogtitel und Speicheraktion erreichbar bleiben.

## Depot 1.6 · Haltefrist für verwaiste Binärobjekte

Unter **Speicher → Bereinigung** sieht die Administration, welche Binärobjekte jetzt gelöscht werden können und welche geschützt bleiben. Die Haltefrist beträgt anfangs sieben Tage. Sie gilt auch bei ausgeschalteter Automatik und lässt sich zwischen einem und 3.650 Tagen einstellen. Die Aufbewahrungsdauer für Papierkorbeinträge bleibt eine eigene Einstellung.

### Speicherbedarf und Fristbeginn

Die Speicherübersicht zählt alle verwaisten Objekte zum belegten Binärspeicher. Der Abschnitt **Verwaiste Binärobjekte** teilt diesen Bestand nach Anzahl und Größe auf. Links stehen die geschützten Objekte, rechts die nach Fristablauf löschbaren. Auf schmalen Geräten stehen beide Werte untereinander. Der früheste Fristablauf ist ein möglicher Löschzeitpunkt. Bei ausgeschalteter Automatik bleibt die Bereinigung eine manuelle Aktion.

Fehlt bei einem Objekt der Zeitpunkt, seit dem es keinen Verweis mehr hat, bleibt es geschützt. Ein eigener Hinweis nennt die betroffene Teilmenge. **Haltefrist starten** beginnt für diese Objekte die Wartezeit. Dabei wird nichts gelöscht.

**Haltefrist ändern** öffnet den Dialog **Fristen und Automatik** direkt am Feld für die Haltefrist. Änderungen gelten auch für bereits verwaiste Objekte. Beim Verkürzen weist Depot darauf hin, dass bisher geschützte Objekte sofort löschbar werden können. Ist die Automatik ausgeschaltet, erklärt der Dialog vor der Eingabe von **AKTIVIEREN**, dass nur die neue Frist übernommen wird.

### Vorschau und Bestätigung

- **Papierkorb leeren** entfernt die ausgewählten Vorgänge endgültig. Auch während der Haltefrist lassen sie sich danach nicht mehr wiederherstellen. Der Dialog trennt die logische Größe der entfernten Dateien von den Binärobjekten, die ihren letzten Verweis verlieren. Für diese Objekte beginnt die Haltefrist. Andere Verweise auf denselben Inhalt bleiben gültig.
- **Verwaiste Objekte** prüft alle Repositories. Die Vorschau weist sofort löschbare Objekte und geschützte Objekte getrennt aus. Nur fällige Objekte zählen zum voraussichtlich frei werdenden Platz. Wenn alle Objekte geschützt sind, entfällt die Bestätigung. Vor dem endgültigen Löschen prüft Depot die Verweise erneut.

Der Dialog zeigt die Vorschau von Anfang an. **Abbrechen** erhält den Fokus und bleibt am unteren Dialogrand sichtbar. Auf schmalen Geräten stehen **Abbrechen** und **Zurück** nebeneinander, die endgültige Löschaktion darunter. Das Bestätigungsfeld scrollt oberhalb der Aktionsleiste in den sichtbaren Bereich.

**Abnahme.** Einen leeren Bestand, ausschließlich geschützte Objekte und eine gemischte Auswahl vergleichen. Bei identischen Dateien an mehreren Pfaden muss eine verbleibende Referenz die Löschung verhindern. Auch den Beginn einer bisher unbekannten Frist, den Ablauf der ersten Frist und eine Änderung zwischen Vorschau und Ausführung prüfen. Der Hinweis auf die ausbleibende Wiederherstellung muss vor der Bestätigung lesbar sein.

## Depot 1.7 · Integritätsprüfung des Binärspeichers

Unter **Speicher → Integritätsprüfung** prüft die Administration die Inhalte, auf die aktive Dateien oder Einträge im Papierkorb verweisen. Grundlage ist der Katalogstand zu Beginn des Laufs. Verweisen mehrere Pfade auf denselben Inhalt, zählt das Binärobjekt einmal. Verwaiste Objekte gehören zur Bereinigung. Sicherungsarchive lassen sich unter **Sicherungen** gesondert prüfen.

### Fortschritt und Ergebnis

Der Status steht direkt bei den Aktionen und benennt die aktuelle Situation in Worten. Die Ansicht unterscheidet einen noch nie gestarteten Lauf von einer abgeschlossenen Prüfung eines leeren Bestands. Während der Prüfung lassen sich die Zahl der geprüften Objekte, die gelesene Datenmenge und die bisherigen Fehler ablesen. Solange Depot den Umfang noch ermittelt, bleibt die Gesamtzahl offen. Sobald sie feststeht, zeigt ein Balken den erreichten Anteil.

Während eines Laufs ist die Bereinigung gesperrt. Der Hinweis bei den Bereinigungsaktionen führt direkt zum Prüfstatus. Nach **Prüfung abbrechen** bleibt erkennbar, ob der Abbruch erst angefordert oder bereits abgeschlossen ist.

Ein Abbruch oder eine Störung kennzeichnet das Ergebnis als unvollständig. Null bisher gefundene Fehler erlauben in diesem Fall keine Aussage über den übrigen Bestand. Bei einem vollständig durchgeführten Lauf sind das Ende der Prüfung und das Ergebnis getrennt erkennbar. Auch eine abgeschlossene Prüfung kann beschädigte Objekte melden.

### Fehler untersuchen

Die Fehlerliste zeigt je betroffenem Objekt den Grund, einen Beispielpfad und dessen Zuordnung zum aktiven Bestand oder Papierkorb. Beim Aufklappen erscheinen die Anzahl der Verweise und die erwartete SHA-256-Prüfsumme. So wird verständlich, warum mehrere betroffene Dateien als ein Fehler zählen können. Die Prüfung ändert oder repariert keine Inhalte.

Zunächst sind bis zu fünf Befunde sichtbar. **Weitere Fehler anzeigen** erweitert die Liste schrittweise. Die Gesamtzahl der Fehler bleibt auch dann sichtbar, wenn mehr als 100 Objekte betroffen sind. Die Oberfläche und der **JSON-Bericht** enthalten Details zu höchstens 100 Befunden. Bis einschließlich 1.8 ersetzte ein neuer Lauf den bisherigen Bericht. Seit 1.9 bleiben die letzten 30 Endberichte im Prüfverlauf abrufbar. Die Berichte enthalten interne Pfade.

**Abnahme.** Einen noch leeren Verlauf, einen laufenden Auftrag, einen abgebrochenen Auftrag und eine erfolgreiche Prüfung mit und ohne Befunde vergleichen. Die Fehlerliste mit langen Namen und einem mehrfach referenzierten Objekt prüfen. Bei 320 px müssen Pfade und Hashwerte vollständig lesbar sein. Per Tastatur müssen Start, Abbruch, Bericht und aufklappbare Details erreichbar bleiben.

## Depot 1.8 · Ein Binärobjekt aus einer Sicherung reparieren

Im letzten abgeschlossenen Prüfbericht führt **Reparatur prüfen** vom aufgeklappten Befund zur Auswahl einer Sicherung. Depot unterstützt fehlende Objekte und Abweichungen bei Größe oder SHA-256. Bei Lesefehlern oder widersprüchlichen Metadaten bleibt die Ursache zunächst zu klären.

### Auswahl und Vorschau

Der Dialog nennt einen Beispielpfad und die Anzahl der Verweise zum Zeitpunkt der Prüfung. Die Administration wählt eine verfügbare, erfolgreich geprüfte Sicherung aus. Fehlt eine passende Auswahl, führt **Zu den Sicherungen** zur Prüfung eines Archivs. Die **Vorschau** klärt, ob die Sicherung den passenden Inhalt enthält. Bis dahin bleibt der Binärspeicher unverändert.

Vor der Bestätigung zeigt Depot die Objektgröße und die beiden SHA-256-Prüfsummen für Binärobjekt und Sicherung. Mehrere Pfade können dasselbe Binärobjekt nutzen. Die Reparatur wirkt sich auf alle Verweise aus, auch im Papierkorb. Bis zu zehn Beispielpfade lassen sich zur Kontrolle aufklappen. Die Übersicht zeigt jederzeit, wie viele Verweise aktuell aktiv sind und wie viele im Papierkorb liegen.

### Bestätigung und Kontrolle

Der Hinweis vor der Bestätigung unterscheidet die Wiederherstellung eines fehlenden Objekts vom Ersetzen eines beschädigten Inhalts. Depot behält keine separate Kopie des beschädigten Inhalts. Die Administration gibt **REPARIEREN** ein und wählt **Reparieren**. Die Eingabetaste im Textfeld allein löst keinen Austausch aus. Nach 15 Minuten oder einer Änderung am betroffenen Bestand ist eine neue Vorschau erforderlich.

Nach dem Austausch führt **Prüfung starten** zu einer neuen Integritätsprüfung. Wer den bisherigen Bericht noch benötigt, kehrt über **Fertig** zur Fehlerliste zurück und kann ihn dort als JSON sichern. Dieser Bericht zeigt den Zustand zum Zeitpunkt der ursprünglichen Prüfung.

Bei jedem Schrittwechsel lenkt der Tastaturfokus auf die neue Überschrift. Lange Pfade und Prüfsummen umbrechen vollständig. Bei ausreichender Fensterhöhe bleiben die Aktionen unten im Dialog sichtbar. In flachen Fenstern scrollen sie mit dem Inhalt.

**Abnahme.** Eine fehlende oder ungeeignete Sicherung, einen veränderten Bestand und eine erfolgreiche Reparatur mit mehreren Verweisen prüfen. Bei 320 px müssen die Bestätigung, die Fehlermeldungen und alle Aktionen auch per Tastatur erreichbar sein.

## Depot 1.9 · Prüfplan und Prüfverlauf

Unter **Speicher → Integritätsprüfung** steht der Zeitplan direkt unter den Aktionen für den aktuellen Lauf. So lassen sich **Prüfung starten** und **Zeitplan bearbeiten** getrennt bedienen. Der Prüfverlauf ist zunächst eingeklappt. Der aktuelle Prüfstatus und offene Befunde bleiben dadurch schnell erreichbar.

### Regelmäßig prüfen

Der Zeitplan ist anfangs ausgeschaltet. Im Dialog stehen **Aus**, **Täglich** und **Wöchentlich** zur Wahl. Bei täglicher Prüfung genügt eine Uhrzeit, bei wöchentlicher kommt der Wochentag hinzu. Maßgeblich ist die Zeitzone des Servers. Der nächste Termin bezieht sich auf den gespeicherten Plan. Wer einen anderen Termin wählt, sieht den neuen Stand nach dem Speichern. Bei einer gleichzeitigen Änderung warnt Depot vor dem Verwerfen des Entwurfs und bietet **Aktuelle Werte laden** an.

Blockiert ein anderer Auftrag die geplante Prüfung, wartet Depot bis zu einer Stunde. Während eines Serverstillstands verpasste Termine holt Depot nicht nach. Bei einer Zeitumstellung verschiebt sich eine ausgelassene Uhrzeit um die Länge der Zeitlücke. Kommt eine Uhrzeit zweimal vor, gilt der erste Termin. Eine Reparatur erfordert weiterhin eine gesonderte Bestätigung.

Bei einem verstrichenen Termin empfiehlt Depot **Prüfstatus aktualisieren**. Der Verlauf lässt sich separat aktualisieren. Seine Zeitangaben verwenden die Zeitzone des Browsers, die bei der Liste steht.

### Frühere Prüfungen und Meldungen

Der **Prüfverlauf** zeigt die letzten 30 Endberichte, den neuesten zuerst. Zunächst sind bis zu fünf Einträge sichtbar. Die Liste nennt je Lauf den Anlass, Beginn und Ende, den Umfang und das Ergebnis. Abbrüche und fehlgeschlagene Läufe bleiben als unvollständig erkennbar. Jeder Bericht lässt sich über **JSON laden** einzeln herunterladen. Ältere Befunde dokumentieren den damaligen Stand. Eine Reparatur lässt sich nur aus dem aktuellen, vollständig abgeschlossenen Bericht anstoßen.

Im **Monitoring** unterscheidet Depot einen kritischen Befund von der Warnung vor einem fehlgeschlagenen Lauf oder einem verpassten Termin. Die Meldungen führen zur Integritätsprüfung. Eine Quittierung dokumentiert die Kenntnisnahme. Zur Kontrolle einer Reparatur ist ein neuer Prüflauf erforderlich.

**Abnahme.** Die drei Planvarianten mit einer vom Browser abweichenden Serverzeitzone prüfen. Im leeren und im gefüllten Verlauf den Unterschied zwischen fehlenden Daten und fehlgeschlagenem Abruf kontrollieren. Bei 320 px die Wahl von Wochentag und Uhrzeit, den Fokus nach dem Einblenden weiterer Einträge und den Download eines älteren Berichts prüfen.

## Depot 2.0 · Maven-Versionen vergleichen

### Zwei Dateien auswählen

Unter **Artefakte** öffnet die Entwicklung die Details einer Maven-Datei und klappt **Weitere Versionen** auf. Die geöffnete Datei ist die **Basis**. Mit **Vergleichen** wird ein Treffer zum **Ziel**. Beide Dateien müssen dieselbe Gruppe, Artefakt-ID, Dateiendung und denselben Classifier haben.

**Dieses Repository** zeigt für jede andere Version den zuletzt gespeicherten Treffer. **Alle Quellen und Snapshots** schließt weitere lesbare physische Repositories und einzelne Snapshot-Dateien derselben Version ein. Die Suche erfasst Version, Repository und Dateinamen. Die jüngste Speicherung steht zuerst. Gleiche Versionsangaben lassen sich über Quelle, Zeitpunkt und exakten Pfad unterscheiden. Der Vergleich nutzt ausschließlich den Bestand in Depot.

### Unterschiede lesen

Die Versionsangaben und Quellen stehen im Dialog nebeneinander, mit der Basis links und dem Ziel rechts. Die Beschriftungen **Basis** und **Ziel** wiederholen sich bei jedem Wertepaar. Auf schmalen Geräten steht das Ziel direkt unter der Basis. Die SHA-256-Prüfsummen und POM-Informationen sind bei der jeweiligen Datei aufklappbar.

Die Zusammenfassung trennt die Rangfolge gemäß Maven, den Inhaltsvergleich anhand von SHA-256 und die Größendifferenz. Eine höhere Version kann denselben Inhalt haben. Bei gleicher Versionsangabe können sich die Prüfsummen unterscheiden. Die Differenz entspricht der Größe des Ziels abzüglich der Größe der Basis. **Richtung tauschen** kehrt die Perspektive um. Dadurch werden hinzugefügte Einträge zu entfernten Einträgen und umgekehrt.

Eigenschaften erscheinen nur bei unterschiedlichen Werten. Die Reihenfolge mehrerer Werte ist unerheblich. Bei direkten Abhängigkeiten lassen sich Änderungen an Version, Scope und Ausschlüssen untersuchen. Auch Änderungen daran, ob eine Abhängigkeit optional ist oder ihre Version aus `dependencyManagement` erhält, sind sichtbar. Grundlage sind die auswertbaren Deklarationen der gespeicherten POMs. Ein konkreter Maven-Build kann weitere Regeln anwenden. Wenn eine POM fehlt oder sich nicht auswerten lässt, bleibt der Vergleich der übrigen Daten verfügbar. Der Hinweis unterscheidet diesen Fall ausdrücklich von übereinstimmenden Abhängigkeiten.

### Bedienung und Abnahme

**Zurück zur Auswahl** führt im selben Dialog zur gewählten Zeile. Die Suche und der Filter für die Änderungsart grenzen die Liste ein. Mit **Unveränderte Abhängigkeiten zeigen** lassen sich auch identische Deklarationen einblenden. **JSON laden** berücksichtigt die gewählte Richtung und enthält auch die in der Ansicht ausgeblendeten Einträge. Hat sich der Inhalt einer ausgewählten Datei zwischenzeitlich geändert, ist eine neue Auswahl erforderlich.

**Abnahme.** Zwei zeitgestempelte Snapshots, identische Inhalte in verschiedenen Quellen, unterschiedliche POM-Verfügbarkeit und einen inzwischen ersetzten Treffer prüfen. Bei 320 px müssen lange Pfade, Eigenschaftswerte und Ausschlüsse vollständig lesbar sein. Die Bedienung mit Tastatur umfasst Auswahl, Seitenwechsel, Richtungswechsel, Filter, Export und Rückkehr zur Auswahl.
