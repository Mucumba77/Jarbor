# Jarbor 4.0 · Spring Security

Der lokale Entwicklungsstand verwendet Spring Security 7.2.1 aus dem Spring-Boot-Parent 4.2.1. Die Produktnummer bleibt für die Installations- und Updateprüfung bei 3.9.0. Das PostgreSQL-Schema und die vorhandenen Passwort- und Tokenformate bleiben unverändert.

## HTTP-Zugänge

Die [SecurityFilterChain](../jarbor-server/src/main/java/dev/jarbor/identity/SecurityConfiguration.java) schützt die Anwendung. Öffentliche Zugriffe sind auf die Webdateien, die vorgesehenen Anmeldepfade und lokale GET-Abfragen der Betriebsbereitschaft beschränkt. Einrichtung und Firmenanmeldung prüfen ihre jeweiligen Voraussetzungen zusätzlich. Die Verwaltungsoberfläche verwendet weiterhin die eigene Anmeldeseite.

| Zugang | Verhalten |
| --- | --- |
| Benutzername und Passwort | Der [AuthenticationProvider](../jarbor-server/src/main/java/dev/jarbor/identity/JarborAuthenticationProvider.java) verwendet die bestehende Passwortprüfung mit Anmeldebegrenzung. Der Browser erhält nach der Anmeldung eine neue Sitzung. |
| Sitzung | Die Revision in der Servlet-Sitzung verweist auf das lokale Konto oder die OIDC-Anmeldung. Der SecurityContext gilt nur für die Anfrage. Änderungen an Rechten werden bei der nächsten Anfrage geladen und vor Veröffentlichungen in der Transaktion erneut geprüft. |
| Maven, CLI und CI | Basic akzeptiert ein lokales Passwort oder einen technischen Zugang. Bearer akzeptiert technische Zugänge. Ein angegebener Authorization-Header hat Vorrang vor dem Cookie, auch wenn die Anmeldung fehlschlägt. |
| Fehler | Fehlende oder ungültige Anmeldedaten führen bei geschützten Ressourcen zu HTTP 401. Die Fehlerantwort enthält JSON, bei HEAD entfällt der Antworttext. Die Anmeldebegrenzung verwendet HTTP 429. Die Basic-Anmeldeaufforderung bleibt auf Maven-Pfade ohne Browserkennung beschränkt. Fehlende Verwaltungsrechte ergeben HTTP 403. Die bestehenden Sichtbarkeitsregeln verbergen unzugängliche Artefakte weiterhin mit HTTP 404. |

Jarbor prüft bei Schreibzugriffen die Herkunft und die vom Browser gelieferten Fetch-Metadaten. Für Anmeldeoperationen und Schreibzugriffe über Sitzungscookies wird der vorhandene Header `X-Depot-UI: 1` verlangt. Diese Prüfung ist Teil der Filterkette. Der standardmäßige Spring-CSRF-Filter für Formulare ist dafür deaktiviert. Fremde Ursprünge dürfen keine Freigabe für diesen Header erhalten. [OWASP zur Verwendung eigener Anfrageheader für APIs](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#employing-custom-request-headers-for-ajaxapi)

## Method Security

Die Controller erhalten die Identität über `@AuthenticationPrincipal`. [AdminOnly](../jarbor-server/src/main/java/dev/jarbor/shared/AdminOnly.java) prüft mit `@PreAuthorize` die Adminberechtigung des aktuellen SecurityContext. Das gilt für 65 Verwaltungsendpunkte und zusätzlich für ausgewählte Anwendungsdienste. Die fachlichen Prüfungen bleiben bestehen, insbesondere für Pfadrechte, gebundene Tokens, aktuelle Kontorevisionen und Release-Schutz. Zeitpläne und Hintergrundarbeiten benötigen keine künstliche Benutzersitzung. [Spring Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html)

## OIDC über OAuth2 Client

[Oidc](../jarbor-server/src/main/java/dev/jarbor/identity/Oidc.java) behält die bestehenden Start- und Callback-URLs, die einmalige Browserbindung sowie die Zuordnung zu lokalen Gruppen. [OidcClient](../jarbor-server/src/main/java/dev/jarbor/identity/OidcClient.java) erzeugt über Spring die Autorisierungsanfrage mit PKCE S256, State und Nonce. Der [Spring-Client für den Code-Austausch](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/client/endpoint/RestClientAuthorizationCodeTokenResponseClient.html) und der [OIDC-Authentifizierungsprovider](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/client/oidc/authentication/OidcAuthorizationCodeAuthenticationProvider.html) verarbeiten die Antwort. Jarbor begrenzt die zulässigen Endpunkte, prüft das TLS-Profil und setzt Größen- und Zeitgrenzen. [OidcTokens](../jarbor-server/src/main/java/dev/jarbor/identity/OidcTokens.java) verwendet Spring NimbusJwtDecoder und prüft zusätzlich Schlüsselwahl und ursprüngliche Claim-Typen.

**Kompatibilität beim Upgrade** · Der Anbieter muss beim Code-Austausch ein Access-Token zusammen mit dem ID-Token liefern. Unvollständige Antworten oder doppelte JSON-Felder lehnt Jarbor ab. Der Provider-Zugang wird nicht an Maven weitergegeben. [Einrichtung und Anforderungen](Teamfreigabe-API.md)

## Lokale Abnahme

Windows, Java 21, Maven 3.9.9, Node.js 24 und isolierte PostgreSQL-17.12-Instanzen. Es wurden ausschließlich Testkonten und für OIDC ein lokaler HTTPS-Anbieter verwendet.

| Prüfung | Ergebnis |
| --- | --- |
| Maven und [Modulprüfung](../qa/modules.py) | 187 Tests ohne Fehler oder Auslassungen. Build aller fünf Module, CLI und Bibliotheken des Server-JARs geprüft. |
| [Method Security](../jarbor-server/src/test/java/dev/jarbor/identity/MethodSecurityTest.java) | Drei der 187 Tests prüfen direkte Dienstaufrufe ohne Anmeldung, mit Leserechten und mit Adminrechten. Ein als Argument übergebener Administrator allein genügt nicht. |
| [HTTP-Vertrag](../qa/spring-security.mjs) | Je 76 Prüfungen vor und nach der Umstellung, darunter Cookie-Wechsel, Origin, Browserheader, JSON-Fehler, Basic, Bearer, Maven und Verwaltungszugriffe. |
| [Identitäten](../qa/identity-jpa.mjs), [Konten](../qa/accounts.mjs), [Berechtigungen](../qa/permissions.mjs) und [Repositories](../qa/repository-jpa.mjs) | 47, 57, 155 und 50 HTTP-Prüfungen bestanden. |
| [OIDC](../qa/oidc.mjs) und [HTTPS](../qa/https.mjs) | 125 HTTP-Prüfungen und 14 Code-Austausche bestanden. Fehlende, fremde und bereits verwendete Browserbindungen wurden vor dem Code-Austausch abgewiesen. Browseranmeldung bei 1440 Pixeln, axe bei 1440, 390 und 320 Pixeln. Separater HTTPS-Lauf mit temporärem Zertifikat und Secure-Cookie. |
| Lokaler Integrationslauf | Sieben Serverstarts mit geordnetem Herunterfahren. Unter anderem wurden Neustarts, Wartung, parallele Veröffentlichungen, Remote-Repositories, Maven-Katalog, Auswirkungsanalyse, CLI, Webhooks, Release-Freigaben, die oben aufgeführten HTTP-Vertragstests und Sicherungen gemeinsam geprüft. |
| [Maven-Zugriff](../qa/access.mjs), [Integrität](../qa/integrity.mjs) und [Prüfplan](../qa/integrity-plan.mjs) | 42, 214 und 169 HTTP-Prüfungen bestanden. |
| [Datenbank](../qa/flyway.py) und signiertes Testupdate | JPA-Prüfungen, neun Wiederherstellungsfälle und 95 Prüfungen zur Aufbewahrung bestanden. Konto, Gruppenregel, gebundener Token, Download und Rechteentzug nach dem signierten Testupdate von 3.9.0 geprüft. |

Der erste Lauf mit impliziter Sitzungsverwaltung wechselte die Sitzungs-ID nach erfolgreicher Authentifizierung auch beim normalen Abruf der Übersicht. Nach der Umstellung auf explizite Sitzungsverwaltung und einen anfragegebundenen SecurityContext bestanden die Vergleichsprüfungen.

Zur Wiederholung nach Installation der Web-Abhängigkeiten `mvn clean verify`, `python qa/modules.py` und mit gesetztem `DEPOT_PG_HOME` den Befehl `python qa/flyway.py` ausführen. Der [QS-Workflow](../.github/workflows/qa.yml) enthält den HTTP-Vertragstest. Die separaten OIDC- und HTTPS-Tests benötigen die in ihren Skripten beschriebenen lokalen Testinstanzen. Die Prüfung unter Linux, auf GitHub Actions und mit einem externen Firmenanbieter steht aus.
