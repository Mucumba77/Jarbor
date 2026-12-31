# Jarbor 4.0 · Sicherheitsabnahme des Entwicklungsstands

**Schritt 12 · 31.12.2026 · Windows, Java 21, integriertes PostgreSQL 17 und Node 24**

**Die geprüften Sicherheitsfunktionen des Server-Builds haben die Abnahme bestanden.** Die QS bestätigte die vorgesehenen Rollen-, Sitzungs-, TLS- und OIDC-Kontrollen in isolierten lokalen Instanzen. Für die Produktionsfreigabe sind die Installationspakete und die konkrete Zielumgebung separat zu prüfen. Am Produktcode und den Zugriffsrichtlinien wurde in diesem Schritt nichts geändert.

Der geprüfte Build meldet weiterhin 3.9.0. Seine SHA-256-Prüfsumme lautet `e15aaffe69d7475224516762eadec1dea1b67f88ad07552675bcb3aa5c93bc53`. Dieser Bericht bezieht sich auf das Server-JAR einschließlich der Web-Ressourcen. Das letzte veröffentlichte 3.9-Paket hat eine andere Prüfsumme.

## Konten und Berechtigungen

Die QS hat die vorgesehenen Kontrollen im Quellcode mit den vorhandenen Funktionstests abgeglichen.

* [SecurityConfiguration](../jarbor-server/src/main/java/dev/jarbor/identity/SecurityConfiguration.java) aktiviert Method Security und lädt den Sicherheitskontext pro Anfrage. Bei schreibenden Browserzugriffen prüft Jarbor unter anderem Origin und den UI-Header. Der HTTPS-Test prüfte die Cookie-Attribute, die Ablehnung einer fremden Origin und die weiterhin gültige Sitzung nach der abgelehnten Anfrage.
* Lokale Passwörter werden mit PBKDF2-HMAC-SHA256, 600.000 Iterationen und einem individuellen Salz von 16 Byte verarbeitet. Die Zahl gleichzeitiger Prüfungen ist begrenzt. Die lokale Anmeldedrosselung gilt pro JVM. Eine Anmeldung erneuert die Sitzung. Der Standard für lokale Sitzungen beträgt acht Stunden Inaktivität.
* [Rights](../jarbor-server/src/main/java/dev/jarbor/identity/Rights.java) trennt Lesen, Veröffentlichen, Ersetzen und Entfernen. Freigaben beziehen sich auf ein Repository und auf ganze Pfadsegmente. Die HTTP-Prüfungen umfassen direkte und gruppenbasierte Freigaben, Rollenwechsel und den Entzug während eines Uploads.
* **Ungebundene Tokens haben globalen Lesezugriff.** Repository und Präfix am Token begrenzen nur das Veröffentlichen. Für CI mit eingeschränkter Lesesicht ein individuelles Konto mit den erforderlichen Pfadfreigaben verwenden und das Token daran binden. Es gibt keinen Nachweis einer eigenständigen Mandantenisolation. Tokens erlauben kein Löschen. Jarbor speichert einen Digest des zufällig erzeugten Tokens.
* Die OIDC-Implementierung verwendet Authorization Code mit PKCE, einen einmaligen browsergebundenen State und Nonce. Sie prüft unter anderem Signatur, Issuer, Audience und Gültigkeit. Gruppen müssen explizit zugeordnet sein. Die Tests verwenden ausschließlich einen lokalen Anbieter.

## Transport und Geheimnisse

* [ServerConfig](../jarbor-server/src/main/java/dev/jarbor/configuration/ServerConfig.java) beschränkt unverschlüsseltes HTTP auf die lokale Schnittstelle. Beim Start mit TLS prüft Jarbor den PKCS#12-Speicher, die Passwortdatei und die zeitliche Gültigkeit der Zertifikatskette. Für eingehende Verbindungen sind TLS 1.2 und 1.3 konfiguriert. Für den lokalen HTTPS-Test wurde ein temporäres selbstsigniertes Zertifikat mit IP-SAN verwendet. Der Node-Test vertraute nur für diesen Prozess zusätzlich dem Testzertifikat.
* [Connections](../jarbor-server/src/main/java/dev/jarbor/configuration/Connections.java) schützt gespeicherte Verbindungsgeheimnisse mit AES-GCM und bindet sie an ihren Kontext. Der Instanzschlüssel muss mit den zugehörigen Daten wiederherstellbar sein. Zugriff auf das Datenverzeichnis und Sicherungen auf die erforderlichen Dienst- und Administrationskonten begrenzen.
* Die Webhook-Prüfung umfasst Signaturen, Wiederholungen, Weiterleitungen und die Sichtbarkeit der Aktivitäten. Der lokale Empfänger bestätigte 14 signierte HTTPS-Übertragungen.

## Laufzeitergebnisse

| Prüfung | Gezählte HTTP-Prüfungen | Ergebnis |
|---|---:|---|
| Spring Security | 76 | bestanden |
| Identitäten und Sitzungen | 47 | bestanden |
| Repository-Verwaltung | 50 | bestanden |
| Pfad- und Gruppenrechte | 155 | bestanden |
| Maven-Zugriff | 42 | bestanden |
| Webhooks | 290 | bestanden |
| Konten und Rollen | 57 | bestanden |
| OIDC im Browser | 125 | bestanden |
| HTTPS-Quellen mit Zertifikatsprofil | 100 | bestanden |
| Einstellungen und zwei Neustarts | 87 + 35 + 10 | bestanden |
| **Summe** | **1.074** | **bestanden** |

Der separate HTTPS-Test meldet keine Anzahl und ist in der Summe nicht enthalten. Die OIDC-Prüfung umfasste 14 Code-Austausche sowie die Login-Seite bei 1440, 390 und 320 Pixeln. Bei 50 gleichzeitigen Downloads erfolgte ein einziger HTTPS-Quellabruf. Ein unterbrochener Download hinterließ keine Teildateien. Das optionale CONNECT-Proxy-Szenario war deaktiviert.

Die erste Ausführung des Einstellungstests brach wegen der fehlenden Phasenauswahl ab. Beim ersten OIDC-Aufruf fehlte der Node-Modulpfad. Die getrennten Wiederholungen mit der vollständigen Neustartfolge und den vorhandenen Browser-Abhängigkeiten bestanden. Alle sechs Kerntests bestanden auch beim vollständigen Wiederholungslauf mit dem neuen Teststarter. Die Summe zählt jeden Test nur einmal.

## Softwarestückliste und Abhängigkeiten

Die [CycloneDX-Stückliste 1.6](Jarbor-4.0-SBOM.cdx.json) enthält 105 eingebettete JARs, zwei weitere Maven-Deskriptoren innerhalb der Nimbus-Bibliothek und fünf npm-Laufzeitpakete. [Der Generator](../qa/sbom.py) prüft den Inhalt der JARs und vergleicht die ausgelieferten Web-Dateien mit dem lokalen Build. Die npm-Prüfsummen gelten für die in der Sperrdatei angegebenen Tarballs. Die Datei wurde bytegenau reproduziert und mit Ajv gegen das [CycloneDX-Schema 1.6](https://github.com/CycloneDX/specification/tree/1.6/schema) samt referenzierten Schemas geprüft. Die zusätzliche Formatprüfung in Ajv war deaktiviert.

Der [OSV-Abgleich](https://google.github.io/osv.dev/post-v1-querybatch/) der 108 unterschiedlichen externen Paket-URLs mit exakter Version lieferte zum Prüfzeitpunkt keine Treffer. Eigene Jarbor-Module blieben lokal. [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/) meldete für den Web-Lockfile einschließlich Entwicklungsabhängigkeiten keine Einträge. [Ergebnisdatei](QS-Sicherheit-4.0-Abgleich.json)

Für Spring Boot 4.2.1, Maven API 3.9.16 und Nimbus JOSE JWT 10.11.1 ergab die Prüfung der jeweiligen Patchreihe in Maven Central keinen neueren stabilen Patch. Die Versionen blieben unverändert. Die Abfragen erfassen veröffentlichte Meldungen zu identifizierbaren Paketen. Daraus folgt keine Garantie der Schwachstellenfreiheit.

## Wiederholung

Für den Offline-Abgleich sind das gebaute Server-JAR, die dazugehörigen Web-Dateien und die lokalen Maven-Artefakte nötig. Nach einem Neubau mit geänderter JAR-Prüfsumme die SBOM neu erzeugen und den Abgleich wiederholen. Die HTTP-Tests benötigen freie lokale Ports, ein JDK 21 mit keytool, PostgreSQL unter `DEPOT_PG_HOME` und Node 24. Für OIDC werden zusätzlich Chrome, playwright-core und axe-core benötigt. Die Gruppen nacheinander ausführen.

```powershell
python qa/sbom.py --check
python qa/security.py core accounts https oidc remote settings
npm audit --prefix web --registry=https://registry.npmjs.org
```

Der [Teststarter](../qa/security.py) verwendet temporäre Verzeichnisse und eigene Anmeldedaten. Bei einem Fehler bleiben die Testdaten am angegebenen Pfad zur Diagnose erhalten. Nach Prüfung des Serverstopps entfernen. Im normalen Betrieb sind keine zusätzlichen lokalen Testziele freizuschalten.

## Freigabegrenzen

Offen bleiben die Prüfung der tatsächlichen Windows- und Linux-Installationspakete samt gebündelter Java- und PostgreSQL-Laufzeit, die Berechtigungen bestehender Datenverzeichnisse auf den Zielsystemen sowie die Abnahme mit dem konkreten Identitätsanbieter, Reverse Proxy und der produktiven Zertifikatskette. Eine unabhängige externe Sicherheitsprüfung ist durch diese Funktionsabnahme nicht abgedeckt.
