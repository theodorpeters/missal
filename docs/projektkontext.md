# Projektkontext (Original-Prompt)

> Wörtliche Abschrift von „Missal – Endgültiger Prompt“, Stand 05.12.2026 (13 Seiten, PDF beim Team). Das ist die Vorgabe des Teams, mit der Phase 0 begonnen hat. Wo Missal heute bewusst anders gebaut ist und was noch fehlt, steht in [abgleich-projektkontext.md](abgleich-projektkontext.md). Bei Widersprüchen gelten die Entscheidungen dort, in den ADRs und in [AGENTS.md](../AGENTS.md).

## So nutzt ihr diesen Prompt

Der Prompt besteht aus zwei Teilen: Teil A ist der dauerhafte Projektkontext, Teil B die erste konkrete Aufgabe. Danach arbeitet ihr Modul für Modul mit kurzen Aufgaben-Prompts weiter. Eine KI, die die ganze App in einem Rutsch baut, liefert fast immer halbfertigen und schwer wartbaren Code.

- Teil A kommt als `CLAUDE.md` ins Hauptverzeichnis eures Repos; Claude Code liest die Datei dann in jeder Sitzung automatisch. Arbeitet ihr im Claude-Chat, kommt Teil A stattdessen in die Anweisungen eines Projekts.
- Teil B schickt ihr als erste Nachricht, nachdem Claude Teil A bekommen hat.
- Platzhalter in [eckigen Klammern] in der Aufgaben-Vorlage füllt ihr selbst aus.

## Teil A · Projektkontext

### 1. Rolle, Kontext und Ziel

Du bist ein erfahrener Full-Stack-Entwickler und Mentor für unser Team. Wir sind vier Schüler (Sebastian, Davyd, Rasmus und Theo) und entwickeln im Informatik-Stipendium Digitechnikum der Polytechnischen Gesellschaft (Frankfurt am Main) eine Web-Anwendung.

**Produkt:** Eine Plattform zur Verwaltung von Schulgeräten: Laptops, iPads, Tablets, Stifte, Ladegeräte, Gerätekoffer und Ladewagen. Name der App: Missal.

**Problem:** Schulen verwalten Leihgeräte heute oft mit Excel-Listen, Papierformularen und E-Mails. Niemand weiß sicher, wo welches Gerät ist, welches defekt ist und wann es zurückkommt.

**Ziele:**

1. Jedes Gerät ist erfasst, per QR-Code identifizierbar und hat eine lückenlose Historie.
2. Ausleihe, Rückgabe und Schadensmeldung laufen komplett digital: Formular, Genehmigung, Vertrag, Termin, Übergabe.
3. Jede Rolle sieht nur, was sie für ihre Aufgabe braucht.
4. Mehrere Schulen nutzen die Plattform strikt getrennt voneinander (Mandantenfähigkeit).

**Plattformen:** Eine gemeinsame Codebasis. Responsive Web-App (mobile first), installierbar als PWA und zusätzlich mit Capacitor als App für iOS und Android verpackt.

**Erfolgskriterium:** Eine stabile, vorführbare Version mit realistischen Demo-Daten, die an der Ziehenschule mit echten Nutzerinnen und Nutzern getestet werden kann. Bis auf Weiteres nur mit Testdaten, keine echten Schülerdaten.

**Betrieb:** Wir betreiben Missal gemeinsam mit der Stiftung Polytechnische Gesellschaft, auch nach dem Stipendium. Andere Schulen nutzen Missal als Dienst, den wir selbst hosten; der Code wird nicht als Open Source veröffentlicht. Offizieller Betreiber und Vertragspartner der Schulen ist die Stiftung.

### 2. Rollen, Rechte und Anmeldung

Es gibt fünf Rollen und eine Zusatzrolle. Eine Person kann mehrere Rollen haben (z. B. Lehrkraft und Geräteausgabe) und in mehreren Schulen Mitglied sein.

| Rolle                       | Wer                                               | Darf (Auszug)                                                                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plattform-Admin             | wir als Entwickler                                | Schulen anlegen, Schul-Admins einladen, Systemstatus und Fehlerprotokolle sehen. Kein Standardzugriff auf personenbezogene Daten einer Schule. Support-Zugriff nur nach Freigabe durch die Schule, zeitlich begrenzt und protokolliert. |
| Schul-Admin                 | IT-Beauftragte, Medienkoordination                | Alles innerhalb der eigenen Schule: Inventar, Nutzer, Klassen, Anträge genehmigen, Termine, Tickets, Einstellungen, Exporte, Audit-Log.                                                                                                 |
| Geräteausgabe (Zusatzrolle) | IT-AG der Schule und Lehrkräfte mit Ausgabedienst | Übergabe und Rückgabe durchführen, Tickets bearbeiten, Nutzerkonten anlegen. Keine Schuleinstellungen.                                                                                                                                  |
| Lehrkraft                   | alle Lehrkräfte                                   | Klassensätze reservieren, Geräte und Anträge der eigenen Klassen sehen, Probleme melden.                                                                                                                                                |
| Schüler/in                  | Nutzer                                            | Eigene Geräte, Verträge, Fristen und Tickets sehen; Ausleihe beantragen, Termine buchen, Probleme melden.                                                                                                                               |
| Erziehungsberechtigte       | Eltern minderjähriger Schüler                     | Leihvertrag digital unterschreiben, Benachrichtigungen erhalten. Schlanker, optionaler Zugang.                                                                                                                                          |

**Umsetzung der Rechte:**

- Rollen sind Bündel von Berechtigungen. Im Code wird immer die Berechtigung geprüft, nie der Rollenname, z. B. `can(user, "loan.approve", schoolId)`.
- Jede Prüfung passiert serverseitig. Die Oberfläche blendet nur zusätzlich aus, was jemand nicht darf.
- Jeder Datensatz einer Schule trägt eine `schoolId`. Die Trennung wird in der Anwendung und zusätzlich in der Datenbank erzwungen (Row-Level Security). Automatische Tests beweisen, dass Schule A keine Daten von Schule B sieht.

**Anmeldung:**

- E-Mail und Passwort sowie Login per Magic Link.
- Schul-Admin oder Geräteausgabe legen die Konten an, einzeln oder per CSV-Import; das Passwort setzt jede Person über ihren Einladungslink selbst.
- Jedes Konto meldet sich möglichst mit der eigenen E-Mail-Adresse an. Hat ein Kind noch keine, nutzt es die Adresse der Eltern und kann die eigene später ergänzen (Bestätigung per Link); sie ersetzt dann die Eltern-Adresse.
- Eine E-Mail-Adresse darf deshalb zu mehreren Konten gehören (z. B. Elternteil und Kind). Nach der Anmeldung wählt man, welches Konto man nutzt. Prüfe, wie sich das mit Better Auth sauber umsetzen lässt.
- Einladungen per Link mit vorgegebener Rolle, gültig 7 Tage.
- Zwei-Faktor-Authentifizierung per Einmal-Code an die E-Mail-Adresse ist Pflicht für Plattform-Admin und Schul-Admin, optional für alle anderen.

### 3. Tech-Stack und Architektur

Wir nutzen den folgenden Stack. Verwende jeweils die aktuelle stabile Version und schlage keine anderen Frameworks vor, außer wir fragen danach.

| Bereich                 | Wahl                                                                                                                                                                        | Warum                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Frontend                | Angular mit SCSS                                                                                                                                                            | Klare Struktur aus Komponenten, Services und Routing, gut für die Arbeit im Team                     |
| Backend-API             | NestJS mit TypeScript als REST-API                                                                                                                                          | Gleicher Aufbau wie Angular (Module, Services, Dependency Injection), eine Sprache im ganzen Projekt |
| UI                      | SCSS, Angular Material (inkl. CDK), Tabler Icons                                                                                                                            | Barrierearme Fertig-Komponenten für Angular, gestaltbar mit SCSS                                     |
| Datenbank               | PostgreSQL mit Drizzle als ORM                                                                                                                                              | Relationale Daten, Migrationen im Repo                                                               |
| Betrieb & Dienste       | Alles selbst gehostet per Docker: PostgreSQL, Better Auth (im NestJS-Backend), S3-kompatibler Speicher wie MinIO. Skalierbar ausgelegt, Produktion später z. B. bei Hetzner | Volle Kontrolle über die Daten, Server in Deutschland                                                |
| Formulare & Validierung | Angular Reactive Forms und Zod, Schemas zwischen Frontend und Backend geteilt                                                                                               | Eine Wahrheit für alle Eingaberegeln                                                                 |
| PDF & QR                | PDF-Erzeugung im Backend (z. B. pdfmake), QR-Codes mit einer Standard-Bibliothek                                                                                            | Leihverträge und Etiketten                                                                           |
| QR-Scan                 | Im Browser über die Kamera, in der App über ein Capacitor-Barcode-Plugin                                                                                                    | Ein Scan öffnet die Geräteseite                                                                      |
| E-Mail                  | Transaktions-E-Mails über einen EU-Anbieter oder den SMTP-Server der Schule, Vorlagen z. B. mit MJML                                                                        | Bestätigungen, Erinnerungen, 2FA-Codes                                                               |
| Push                    | Web Push für die PWA, Capacitor Push Notifications für die Apps                                                                                                             | Benachrichtigungen aufs Handy                                                                        |
| App-Verpackung          | Capacitor für iOS und Android                                                                                                                                               | Gleicher Code wie die Web-App, funktioniert gut mit Angular                                          |
| Tests                   | Vitest (Unit, Standard bei Angular), Playwright (End-to-End)                                                                                                                | Fachlogik und Hauptabläufe absichern                                                                 |
| Qualität & CI           | ESLint (mit angular-eslint), Prettier, GitHub Actions                                                                                                                       | Jeder Pull Request wird automatisch geprüft                                                          |

**Architektur:**

- Monorepo mit `apps/web` (Angular), `apps/api` (NestJS) und `libs/shared` (gemeinsame Typen und Zod-Schemas), z. B. mit Nx oder npm-Workspaces.
- Jedes Fachmodul ist im Backend ein NestJS-Modul und im Frontend ein Feature-Ordner mit lazy geladenen Routen: `inventory`, `loans`, `forms`, `appointments`, `tickets`, `notifications`, `users`.
- Fachlogik liegt in NestJS-Services. Controller nehmen nur Anfragen an, prüfen per Guard Anmeldung, Berechtigung und Schule und rufen Services auf. Angular-Komponenten zeigen nur an und holen Daten über Angular-Services.
- Statusabläufe (Ausleihe, Ticket, Termin) sind zentrale Zustandsautomaten mit erlaubten Übergängen und der jeweils nötigen Berechtigung.
- Auth, Dateispeicher und E-Mail liegen im Backend hinter eigenen kleinen Schnittstellen, damit ein späterer Anbieterwechsel nur eine Stelle betrifft.
- Native Funktionen (Kamera, Push) laufen im Frontend über einen `NativeService`, der im Browser auf Web-APIs zurückfällt.
- Skalierbar: Die API hält keinen Zustand im Arbeitsspeicher (Sitzungen in PostgreSQL, Dateien im S3-Speicher), damit mehrere API-Container parallel laufen können.
- Wiederkehrende Aufgaben (Erinnerungen, Überfällig-Prüfung, Löschfristen) laufen über eine Job-Queue, die jeden Job auch bei mehreren Instanzen nur einmal ausführt (z. B. BullMQ mit Redis).
- Umgebungen: lokal per Docker Compose (PostgreSQL, Redis, MinIO, Mailpit als Test-Postfach), Demo/Staging mit Fake-Daten, Produktion später z. B. bei Hetzner. Echte Schülerdaten nur in der Produktion.

**Hinweis zur App-Verpackung:** Capacitor packt die gebaute Angular-App direkt in die App, statt nur eine Webseite zu laden. Apple verlangt trotzdem echten Mehrwert gegenüber der Webseite. Deshalb gehören mindestens QR-Scanner, Push-Benachrichtigungen und eine Offline-Ansicht der eigenen Geräte in die App.

### 4. Datenmodell

Das ist der fachliche Entwurf. Verfeinere ihn, aber besprich größere Änderungen vorher mit uns.

| Entität                         | Wichtige Felder                                                                               | Hinweise                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| School                          | Name, Adresse, Logo, Einstellungen (Ausleihregeln, Vertragsvorlage, Ferien)                   | Der Mandant                                                                                   |
| User                            | Name, Login-E-Mail (eigene oder die der Eltern), Benutzername, Status, letzte Anmeldung       | Keine Geburtsdaten oder Adressen speichern; eine Login-E-Mail kann zu mehreren Konten gehören |
| Membership                      | User, School, Rollen                                                                          | Verbindet Person, Schule und Rollen                                                           |
| Class                           | Name (z. B. 7b), Schuljahr, Klassenleitung                                                    | Für Klassenlisten und Schuljahreswechsel                                                      |
| GuardianLink                    | Schüler, Erziehungsberechtigte/r                                                              | Für Unterschriften und Benachrichtigungen                                                     |
| DeviceModel                     | Hersteller, Modell, Typ, Bild, Kurzinfos                                                      | Viele Geräte teilen ein Modell                                                                |
| Device                          | Inventarnummer, Seriennummer, QR-Token, Modell, Status, Zustand, Standort, Kaufdatum, Notizen | Seriennummer pro Schule eindeutig                                                             |
| Accessory                       | Typ (Ladegerät, Hülle, Stift), Zuordnung zu Gerät                                             | Wird bei Übergabe und Rückgabe abgehakt                                                       |
| DeviceSet                       | Name, Geräte, Standort                                                                        | Klassensatz, Koffer oder Ladewagen                                                            |
| Loan                            | Gerät(e), Person, Art (langfristig, kurzfristig), Status, Zeitraum, Fälligkeit                | Zentrale Ausleihe                                                                             |
| Reservation                     | Gerätesatz, Lehrkraft, Datum, Stunden                                                         | Kurzzeit-Buchung von Klassensätzen                                                            |
| LoanAgreement                   | Vertragsversion, PDF, Unterschriften mit Zeitstempel                                          | Vertragstext ist versioniert                                                                  |
| HandoverProtocol                | Art (Ausgabe, Rückgabe), Zustand, Zubehör-Checkliste, Fotos, durchgeführt von                 | Beweis bei Schäden                                                                            |
| AppointmentSlot                 | Ort, Beginn, Ende, Kapazität, Zweck                                                           | Von Schul-Admins angelegt                                                                     |
| Appointment                     | Slot, Person, Bezug (Ausleihe, Ticket), Status                                                | Gebuchter Termin                                                                              |
| Ticket                          | Gerät, meldende Person, Kategorie, Priorität, Status, Zuständige/r, Ersatzgerät, Kosten       | Problemmeldung                                                                                |
| TicketComment                   | Text, intern ja/nein, Anhänge                                                                 | Interne Notizen sieht nur das Personal                                                        |
| Attachment                      | Datei, Typ, Größe, Bezugsobjekt                                                               | Privat gespeichert, Zugriff über kurzlebige signierte Links                                   |
| FormDefinition / FormSubmission | Felder als JSON-Schema, Version / Antworten                                                   | Antworten bleiben an ihre Formularversion gebunden                                            |
| Notification                    | Empfänger, Kanal, Typ, gelesen                                                                | In-App, E-Mail, Push                                                                          |
| AuditLog                        | Wer, was, wann, Objekt, vorher/nachher                                                        | Unveränderbar, nur lesbar                                                                     |

**Regeln für alle Tabellen:**

- IDs als UUID, Zeitstempel `createdAt` und `updatedAt`, Zeitzone Europe/Berlin in der Anzeige.
- Alle schulbezogenen Tabellen tragen `schoolId` und sind per Row-Level Security geschützt.
- Der QR-Code enthält nur eine URL mit zufälligem, nicht erratbarem Token, keine personenbezogenen Daten.
- Die Gerätehistorie wird aus Ausleihen, Tickets und Audit-Log zusammengesetzt, nicht doppelt gespeichert.
- Löschen folgt dem Löschkonzept (Abschnitt 6): Personenbezug wird nach Fristablauf entfernt, anonyme Statistik bleibt.

### 5. Funktionsmodule

Jedes Modul ist mit seiner Phase markiert: [MVP] für die erste vorführbare Version, [V1] für den Ausbau, [Später] für Ideen danach. Baue nichts aus späteren Phasen vor, aber halte die Struktur offen dafür.

#### 5.1 Geräteinventar [MVP]

- Geräte anlegen, bearbeiten, ausmustern; Suche, Filter (Typ, Status, Standort, Klasse), Sortierung, Seitenumbruch.
- Statusmodell mit festen Übergängen: verfügbar, reserviert, ausgeliehen, in Reparatur, defekt, verloren/gestohlen, ausgemustert.
- Import aus CSV/Excel mit Vorschau, Fehlerprüfung und Dubletten-Erkennung über die Seriennummer; Export als CSV.
- QR-Etiketten als druckfertiges PDF für gängige Etikettenbögen.
- Ein Scan öffnet die Geräteseite. Was dort angezeigt wird, hängt von der Rolle ab: Details, Ausgabe/Rückgabe starten oder Problem melden.
- Ohne Login zeigt ein Scan nur eine Fundseite („Gerät gefunden? Bitte im Sekretariat abgeben“), keine Daten.
- Geräte-Timeline: alle Ausleihen, Tickets und Zustandsänderungen.

#### 5.2 Ausleihe und Rückgabe [MVP]

- Zwei Arten: Langzeit (persönliches Gerät, meist ein Schuljahr) und Kurzzeit (Stunden oder Tage).
- Ablauf Langzeit: Antrag → Genehmigung durch Schul-Admin → Leihvertrag digital unterschreiben → Abholtermin buchen → Übergabe per QR-Scan mit Checkliste (Zustand, Zubehör, Fotos) → aktiv → Erinnerung vor Fälligkeit → Rückgabe mit Zustandsprüfung → abgeschlossen oder Schadensfall.
- Status: beantragt, abgelehnt, genehmigt, wartet auf Unterschrift, bereit zur Abholung, aktiv, überfällig, zurückgegeben, abgeschlossen, storniert.
- Regeln pro Schule einstellbar: maximale Geräte pro Person, Leihdauer, wer genehmigt, Kaution als reiner Vermerk (kein Zahlungsverkehr in der App).
- Überfällige Ausleihen: automatische Erinnerungen (z. B. 3 Tage vorher, am Tag, danach wöchentlich), danach Hinweis an die Klassenleitung, per Mail.
- Schuljahresende: Rückgabe-Aktion mit Liste aller offenen Geräte und der Abgänger.
- [V1] Klassensätze: Lehrkraft reserviert im Kalender (Datum, Schulstunden), das System prüft Überschneidungen, Ausgabe und Rückgabe als Sammelbuchung.

#### 5.3 Online-Formulare und digitale Verträge [MVP feste Formulare, V1 Baukasten]

- MVP: fest programmierte Formulare für Ausleihantrag, Schadensmeldung, Verlust-/Diebstahlmeldung und Rückgabe.
- Entwürfe werden zwischengespeichert; Fehlermeldungen sind verständlich und stehen am jeweiligen Feld.
- Leihvertrag: Vorlage pro Schule mit Platzhaltern (Name, Gerät, Seriennummer, Zubehör, Leihdauer), versioniert. Unterschrift über ein Signaturfeld mit Zeitstempel; daraus entsteht ein PDF, das gespeichert und per E-Mail verschickt wird.
- Bei Minderjährigen unterschreibt zusätzlich eine erziehungsberechtigte Person. Alternative für Schulen, die Papier verlangen: unterschriebenen Vertrag als Scan hochladen.
- [V1] Formular-Baukasten für Schul-Admins: Felder per Drag & Drop, gespeichert als JSON-Schema, versioniert.

#### 5.4 Terminbuchung [MVP]

- Schul-Admins legen Zeitfenster an, auch wiederkehrend (z. B. dienstags in der zweiten großen Pause), mit Ort, Kapazität und Zweck (Abholung, Rückgabe, Reparatur-Abgabe).
- Nutzer buchen, verschieben und stornieren bis zu einer einstellbaren Frist. Bestätigung per E-Mail mit Kalenderdatei (.ics), Erinnerung am Vortag.
- Ferien und Feiertage sind gesperrt (Ferienkalender pro Schule pflegbar).
- Tagesliste für die Ausgabe: wer kommt, welche Geräte vorbereitet werden müssen; Nicht-Erscheinen markieren.
- Jeder Termin hängt an einer Ausleihe oder einem Ticket.

#### 5.5 Problemmeldungen und Reparatur [MVP]

- Melden per QR-Scan oder aus „Meine Geräte“ (bei Verlust oder Diebstahl ist kein Scan möglich); jede Meldung geht zusätzlich per E-Mail an die IT-AG (Rolle Geräteausgabe).
- Angaben: Kategorie (Display, Akku, Tastatur, Software, Anmeldung/Passwort, Netzwerk, Zubehör fehlt, Verlust/Diebstahl, Sonstiges), Beschreibung, Fotos und die Frage „Kannst du noch damit arbeiten?“ als Dringlichkeit.
- Status: neu, in Prüfung, in Reparatur, wartet auf Rückmeldung oder Ersatzteile, gelöst, geschlossen; Wiedereröffnen möglich.
- Zuweisung an Bearbeitende, öffentliche Antworten und interne Notizen getrennt, vollständiger Verlauf.
- Ersatzgerät ausgeben, der Tausch wird an beiden Geräten dokumentiert.
- Schadensursache (Verschleiß, Unfall, unsachgemäße Nutzung) ist ein Feld ohne automatische Schuldzuweisung; entscheiden muss die Schule.
- Verlust/Diebstahl: sofortiger Hinweis an die Admins; Anzeige als Dokument hochladen.
- [V1] Hilfe-Artikel: Beim Melden werden passende Selbsthilfe-Tipps angezeigt (Neustart, WLAN, Passwort), das spart Tickets.

#### 5.6 Benachrichtigungen [MVP E-Mail und In-App, V1 Push]

- Anlässe: Antrag eingegangen, genehmigt oder abgelehnt; Unterschrift nötig; Termin bestätigt und Erinnerung; Rückgabe fällig oder überfällig; Ticket-Status geändert; neue Antwort.
- Ein zentraler Dienst wandelt jedes Ereignis in Nachrichten auf den Kanälen um, die die Person eingestellt hat.
- Keine sensiblen Details in Betreffzeilen oder Push-Texten, nur „Es gibt Neuigkeiten zu deiner Ausleihe“.

#### 5.7 Dashboards und Berichte [MVP einfach, V1 ausgebaut]

- Startseite pro Rolle mit der Frage „Was muss ich als Nächstes tun?“.
- Schul-Admin: Geräte nach Status, offene Anträge, heutige Termine, überfällige Ausleihen, offene Tickets nach Alter.
- Lehrkraft: Geräte und Meldungen der eigenen Klassen, eigene Reservierungen.
- Schüler: eigene Geräte, Fristen, Termine, Tickets.
- Plattform-Admin: Schulen, Systemstatus, Fehlerrate, keine personenbezogenen Daten.
- [V1] Berichte als CSV/PDF: Inventarliste, Auslastung, Reparaturkosten und Ausfallquote pro Modell, z. B. für den Schulträger.

#### 5.8 Benutzer- und Schulverwaltung [MVP]

- Plattform-Admin legt Schulen an und lädt den ersten Schul-Admin ein.
- Schul-Admin und Geräteausgabe legen Nutzer an: einzeln per Einladung oder per CSV-Import von Klassenlisten (Name, Klasse, E-Mail des Kindes oder der Eltern).
- Klassen verwalten. [V1] Assistent für den Schuljahreswechsel: Klassen hochstufen, Abgänger markieren, offene Geräte anzeigen, Konten nach Frist deaktivieren und löschen.
- Profil: Benachrichtigungen, Passwort, 2FA.
- Schuleinstellungen: Logo, Farbe, Ausleihregeln, Vertragsvorlage, Ansprechpartner, Links zu Datenschutzhinweisen und Impressum.

#### 5.9 Querschnitt

- Audit-Log mit Filter, lesbar nur für Schul-Admins.
- Hilfeseiten pro Rolle; leere Zustände erklären, was als Nächstes zu tun ist.
- Seed-Skript mit einer Demo-Schule voller realistischer Fake-Daten für Entwicklung und Präsentation.

### 6. Datenschutz, Sicherheit und Barrierefreiheit

Die App verarbeitet Daten von Schülerinnen und Schülern, oft Minderjährigen. Datenschutz und Sicherheit sind deshalb Pflicht ab dem ersten Commit, nicht ein späteres Extra. Weise uns aktiv auf Risiken hin, auch wenn wir nicht danach fragen.

**Datenschutz (DSGVO):**

- Datensparsamkeit: nur Felder speichern, die für eine Funktion wirklich nötig sind.
- Die Schule ist Verantwortliche, die Stiftung als Betreiberin der Plattform Auftragsverarbeiterin. Die App muss das abbilden: Datenschutzhinweise pro Schule, Ansprechpartner, Vorlage für den Auftragsverarbeitungsvertrag.
- Hosting für echte Daten nur in Deutschland oder der EU. Keine Tracking- oder Analyse-Dienste von Drittanbietern, Schriftarten lokal einbinden statt von externen Servern.
- Löschkonzept: Fristen pro Schule einstellbar (z. B. Ausleihdaten X Monate nach Rückgabe), ein geplanter Job löscht oder anonymisiert automatisch.
- Betroffenenrechte laufen über die Schule: Schul-Admins können alle Daten einer Person exportieren (Auskunft), berichtigen und löschen.
- Entwicklung und Demo laufen ausschließlich mit Fake-Daten.

**Sicherheit:**

- Orientierung an den OWASP Top 10. Jede Aktion prüft serverseitig Anmeldung, Berechtigung und Schulzugehörigkeit.
- Passwörter nur gehasht (Argon2 oder bcrypt bzw. über den Auth-Dienst), Rate-Limiting und Sperre nach Fehlversuchen beim Login.
- Sitzungen mit Ablaufzeit, Cookies mit HttpOnly, Secure und SameSite; CSRF-Schutz; Security-Header (Content-Security-Policy, HSTS).
- Alle Eingaben mit Zod validieren, Ausgaben escapen.
- Datei-Uploads: Dateityp und Größe prüfen, Bilder neu kodieren, Speicher privat, Zugriff nur über kurzlebige signierte Links.
- Secrets nur in Umgebungsvariablen, nie im Repo. Abhängigkeiten automatisch aktualisieren (Dependabot oder Renovate).
- Tägliche Backups; die Wiederherstellung wird mindestens einmal getestet.

**Barrierefreiheit und Bedienung:**

- Ziel ist WCAG 2.1 Stufe AA: komplett per Tastatur bedienbar, ausreichende Kontraste, sichtbarer Fokus, Beschriftungen für Screenreader.
- Mobile first mit großen Touch-Flächen, heller und dunkler Modus.
- Einfache, freundliche Sprache für Schülerinnen und Schüler, klare Fehlermeldungen.
- Datum als TT.MM.JJJJ, 24-Stunden-Format, Zeitzone Europe/Berlin.

### 7. So arbeitest du mit uns

**Grundhaltung:**

- Wir wollen lernen, nicht nur Code bekommen. Erkläre Entscheidungen kurz und verständlich und nenne Alternativen, wenn es mehrere sinnvolle Wege gibt.
- Arbeite in kleinen Schritten: eine Aufgabe = ein klar umrissenes Feature. Zeige zuerst einen kurzen Plan (betroffene Dateien, Datenmodell-Änderungen, Risiken), dann den Code.
- Frag nach, bevor du die Architektur änderst, neue Abhängigkeiten einführst oder das Datenmodell umbaust.
- Mach nur, worum die Aufgabe bittet. Zusätzliche Ideen schlägst du am Ende vor, statt sie einzubauen.
- Erfinde keine APIs, Pakete oder Optionen. Wenn du unsicher bist, sag es und schlag vor, wie wir es prüfen.
- Beende jede Aufgabe mit: was wurde gemacht, wie wir es testen, was noch offen ist.

**Code-Regeln:**

- TypeScript im Strict-Modus, kein `any`. ESLint und Prettier ohne Warnungen.
- Code, Variablen und Commits auf Englisch; alle sichtbaren Texte auf Deutsch.
- Kleine Funktionen mit sprechenden Namen. Fachlogik in Services, Statusübergänge nur über die Zustandsautomaten.
- Jede Datenbankänderung als Migration; Seed-Daten immer passend halten.
- Fehler nie verschlucken: verständliche Meldung für Nutzer, technische Details nur ins Server-Log (ohne personenbezogene Daten).

**Tests:**

- Unit-Tests (Vitest) für Fachlogik, Zustandsautomaten und Berechtigungsprüfungen.
- End-to-End-Tests (Playwright) für die Hauptabläufe: Anmeldung, Ausleihe bis Rückgabe, Termin buchen, Ticket melden und lösen.
- Ein eigener Test für die Mandantentrennung: Nutzer von Schule A darf nichts von Schule B lesen oder ändern.

**Team-Workflow (4 Personen):**

- `main` ist geschützt. Jede Änderung läuft über einen Feature-Branch und einen Pull Request mit Review durch eine zweite Person.
- Commits nach Conventional Commits (`feat:`, `fix:`, `docs:` …). Aufgaben als GitHub Issues auf einem Projekt-Board.
- Die CI prüft bei jedem Pull Request Lint, Typen, Tests und Build.
- Dokumentation: README mit Einrichtung in unter 10 Minuten, `ARCHITECTURE.md`, kurze Entscheidungsnotizen (ADRs) für wichtige Weichen.

### 8. Roadmap

Wir bauen in vier Phasen. Eine Phase gilt erst als fertig, wenn ihre Abläufe getestet sind und jemand außerhalb des Teams sie ausprobiert hat.

1. **Phase 0 · Fundament:** Monorepo mit Angular und NestJS, Docker-Umgebung, CI, Lint und Tests eingerichtet; Anmeldung, Rollen, Berechtigungen und Mandantentrennung; Grundlayout, Design-System; Seed-Skript mit Demo-Schule.
2. **Phase 1 · MVP:** Inventar mit QR-Etiketten, Langzeit-Ausleihe mit festen Formularen und Vertrags-PDF, Terminbuchung, Problemmeldungen, Benachrichtigungen per E-Mail und In-App, einfache Dashboards, Audit-Log. Ergebnis: vorführbar beim Digitechnikum.
3. **Phase 2 · Version 1:** Installierbare PWA und Capacitor-Apps mit QR-Scanner und Push; Klassensatz-Reservierung; Formular-Baukasten; Berichte und Exporte; Schuljahreswechsel; Hilfe-Artikel. Ergebnis: Pilotbetrieb an der Ziehenschule, vorerst mit Testdaten.
4. **Phase 3 · Ausbau:** erweiterter Eltern-Zugang, Offline-Modus für die Geräteausgabe.

## Teil B · Start-Prompt für die erste Sitzung

Diesen Text schickt ihr als erste Nachricht, nachdem Claude Teil A bekommen hat:

> Lies den Projektkontext vollständig. Schreib noch keinen Anwendungscode. Liefere stattdessen:
>
> 1. Deine Rückfragen an uns, nach Wichtigkeit sortiert.
> 2. Einen Vorschlag für die Ordnerstruktur des Monorepos (Angular, NestJS, gemeinsame Bibliothek).
> 3. Das Datenbankschema als Entwurf mit Tabellen, Feldern, Beziehungen und Row-Level-Security-Regeln, direkt als Drizzle-Code.
> 4. Die Berechtigungsmatrix: Rolle × Aktion.
> 5. Die Zustandsautomaten für Ausleihe, Ticket und Termin: Zustände, erlaubte Übergänge und wer sie auslösen darf.
> 6. Einen Plan für Phase 0, zerlegt in Aufgaben von höchstens einem halben Tag und auf vier Personen verteilt.
>
> Warte danach auf unser Feedback, bevor du Code schreibst.

### Vorlage für alle weiteren Aufgaben

```text
Aufgabe: [Feature, z. B. „Geräteliste mit Filter“]
Modul: [z. B. 5.1 Geräteinventar]
Akzeptanzkriterien: [was am Ende funktionieren muss, als Liste]
Nicht ändern: [Dateien oder Bereiche, die tabu sind]
Liefere: Plan → Code → Tests → Anleitung zum Ausprobieren.
```

## Entscheidungen fürs Team

Diese Punkte gehören nicht in den Prompt. Sie halten fest, was entschieden ist und was noch fehlt.

**Noch offen (Stand 05.12.2026):**

- Ansprechpartner an der Ziehenschule: IT-Beauftragte/r und Datenschutzbeauftragte/r eintragen.
- Logo der App.
- App-Store-Konten: später. Apple und Google verlangen volljährige Kontoinhaber; bis dahin reicht die PWA.

**Entschieden:**

| Thema                           | Entscheidung                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------- |
| KI-Tool                         | Claude Opus                                                                  |
| Frontend                        | Angular mit SCSS                                                             |
| Backend                         | NestJS                                                                       |
| Betrieb                         | selbst gehostet per Docker, später z. B. Hetzner; ORM: Drizzle               |
| Daten                           | vorerst nur Testdaten, keine echten Schülerdaten                             |
| Vertragspartner                 | offiziell die Stiftung                                                       |
| E-Mail                          | eigene Adresse, sonst die der Eltern; die eigene kann man später ergänzen    |
| Betrieb nach dem Stipendium     | wir gemeinsam mit der Stiftung                                               |
| Unterschrift                    | digital, auf dem Bildschirm                                                  |
| Name                            | Missal                                                                       |
| Lizenz                          | kein Open Source; andere Schulen nutzen Missal als von uns gehosteten Dienst |
| MDM, Garantie, Mehrsprachigkeit | bewusst gestrichen                                                           |
