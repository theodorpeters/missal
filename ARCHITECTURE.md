# Architektur

Dieses Dokument erklärt, wie Missal aufgebaut ist und warum. Die Gründe für die großen Entscheidungen stehen ausführlicher in [docs/adr](docs/adr).

## Überblick

```mermaid
flowchart LR
  Browser["Browser<br/>Angular-App"] -- "/api/*<br/>gleiche Adresse, Cookie" --> API["NestJS-API"]
  API -- "missal_app<br/>(RLS je Schule)" --> PG[(PostgreSQL)]
  API -- "missal_auth<br/>(Better Auth)" --> PG
  API -- "missal_platform<br/>(Schulen anlegen)" --> PG
  API -- SMTP --> Mail["Mailpit / Mailserver"]
  API -- "Fotos, Verträge" --> S3["Garage (S3)"]
```

- **Eine Adresse für alles.** Web-App und API laufen unter derselben Adresse; die API hört auf `/api`. Lokal leitet der Angular-Dev-Server `/api` an Port 3000 weiter (`apps/web/proxy.conf.json`), auf dem Server übernimmt das ein Reverse Proxy. Dadurch gibt es kein CORS, und das Sitzungs-Cookie ist `HttpOnly`, `SameSite=Lax` und auf dem Server `Secure`.
- **Monorepo mit Nx.** Web und API teilen sich Typen, Berechtigungen, Zustandsautomaten, Zod-Schemas und Texte über `libs/shared`. ESLint verbietet, dass Web und API sich gegenseitig importieren.

## Mandantentrennung: eine Schule sieht nie Daten einer anderen

Das ist die wichtigste Eigenschaft von Missal und deshalb doppelt abgesichert (ADR 0004).

1. **In der Datenbank (Row-Level Security).** Jede Tabelle mit Schuldaten hat eine Spalte `school_id` und eine Policy, die nur Zeilen der Schule aus `current_setting('app.school_id')` zulässt. Die API setzt diesen Wert pro Anfrage in einer Transaktion (`withTenant` in `libs/db/src/tenant.ts`). Ohne gesetzten Wert liefert jede Abfrage nichts.
2. **Fremdschlüssel über Schulgrenzen sind unmöglich.** Verweise zwischen Schultabellen laufen über `(id, school_id)`. Selbst ein fehlerhafter Code kann kein Gerät aus Schule A in eine Ausleihe von Schule B hängen.
3. **Vier Datenbankrollen mit getrennten Rechten:**

   | Rolle             | Wofür                  | Darf                                                        |
   | ----------------- | ---------------------- | ----------------------------------------------------------- |
   | `missal_owner`    | Migrationen            | Tabellen besitzen und ändern; nur für `db:migrate`          |
   | `missal_app`      | fast alle API-Anfragen | Schuldaten unter RLS; Audit-Log nur lesen und ergänzen      |
   | `missal_auth`     | Better Auth            | Konten, Sitzungen, 2FA; Mitgliedschaften nur lesen          |
   | `missal_platform` | Plattform-Admin        | Schulen anlegen, ersten Admin einladen, keine Personendaten |

4. **Ein Test prüft das automatisch** (`libs/db/src/tenant-isolation.spec.ts`): RLS ist auf jeder Tabelle aktiv, jede Tabelle hat Grants, Schule A kann Schule B weder lesen noch ändern. Eine neue Tabelle ohne Policy lässt die CI scheitern.

## Ablauf einer Anfrage

```mermaid
sequenceDiagram
  participant W as Web-App
  participant G as AccessGuard
  participant C as Controller
  participant T as TenantDb
  participant P as Postgres
  W->>G: GET /api/school/members<br/>Cookie + x-missal-school
  G->>G: Sitzung lesen (Better Auth)
  G->>G: Pflichten: Passwort ändern? 2FA für Admins?
  G->>G: Mitgliedschaft in der Schule, Rollen → Berechtigungen
  G->>G: @RequirePermission('user.view')
  G->>C: RequestContext (Person, Schule, Berechtigungen)
  C->>T: run(ctx, tx => …)
  T->>P: BEGIN; set_config('app.school_id', …)
  P-->>T: nur Zeilen dieser Schule
  T-->>W: JSON
```

- **`AccessGuard`** (`apps/api/src/core/context/access.guard.ts`) gilt global für jede Route. Ausnahmen erklären Decorators: `@Public()`, `@NoSchool()`, `@AllowDuringSetup()`, `@PlatformOnly()`.
- **Berechtigungen** sind Code, nicht Datenbank: `libs/shared/domain/src/lib/permissions.ts` bündelt Rollen zu Berechtigungen mit Reichweite (`school`, `class`, `children`, `own`). Die Datenbank speichert nur Rollennamen. Welche Rollen Ausleihen genehmigen und ob Lehrkräfte die ganze Schule oder nur ihre Klassen sehen (`people.teacherScope`), stellt jede Schule ein.
- **Reichweite** („nur eigene Klassen“) prüft der Controller, nicht RLS. RLS trennt Schulen, die API trennt Rollen. Das hält die Policies einfach.
- **Support-Zugriff** der Plattform auf eine Schule braucht eine Freigabe der Schule (`support_grants`) und läuft in einer lesenden Transaktion.
- **Fehler** haben einen festen Code (`ERROR_CODES` in `api-types.ts`). Die Web-App übersetzt den Code in einen Text (`errors.<CODE>`), Feldfehler aus Zod kommen als i18n-Schlüssel zurück.

## Anmeldung (Better Auth, ADR 0003)

- E-Mail + Passwort, Magic Link (10 Minuten, einmalig), TOTP-2FA mit Notfall-Codes. Keine öffentliche Registrierung: Konten entstehen nur über Einladungen oder durch die Schule.
- **Konten ohne E-Mail** für jüngere Kinder: Anmeldung mit Schulkürzel + Benutzername. Intern heißt der Benutzername `<schulkürzel>~<name>`, damit er pro Schule eindeutig ist. Solche Konten bekommen eine nie zustellbare Platzhalter-Adresse (`…@no-email.missal.invalid`), und das Startpasswort muss beim ersten Login ersetzt werden.
- **2FA ist Pflicht** für Schul-Admins und Plattform-Admins. Bis sie eingerichtet ist, lässt der Guard nur die Einrichtung zu.
- **Schutz vor Passwort-Raten:** Sperre pro Konto nach `LOGIN_MAX_ATTEMPTS` Fehlversuchen. Das Limit pro IP ist bewusst großzügig, weil eine ganze Schule oft über eine IP-Adresse ins Netz geht.
- IP-Adressen werden in Sitzungen nicht gespeichert.

## Web-App

- Angular mit Standalone-Komponenten, Signals, `OnPush`, ohne Zone.js. Seiten werden erst bei Bedarf geladen (`loadComponent`).
- **Angular Material 3** mit eigenem Farbschema (hell und dunkel), Schriften lokal über `@fontsource` – keine Anfragen an Google.
- **`SessionStore`** (`core/session.store.ts`) hält Person, gewählte Schule und Berechtigungen. `*missalCan="'loan.approve'"` blendet Elemente aus, `permissionGuard` schützt Routen. Beides ist Komfort; entscheidend ist die Prüfung auf dem Server.
- **Formulare** sind Reactive Forms. Die Regeln kommen aus denselben Zod-Schemas wie in der API (`zodValidator`).
- **Texte** stehen nur in `libs/shared/i18n`. Deutsch ist die Quelle; `en.ts` muss dieselben Schlüssel haben, sonst meldet TypeScript einen Fehler. Die Sprache lässt sich zur Laufzeit umschalten (Transloco) und wird im Konto gespeichert.
- Datumsformat `TT.MM.JJJJ`, 24 Stunden, Zeitzone Europe/Berlin.

## Daten und Datenschutz

- Kein Geburtsdatum, keine Adresse. Ob Eltern Verträge mitunterschreiben müssen, ist ein Haken an der Mitgliedschaft.
- **Löschfristen** ([docs/loeschfristen.md](docs/loeschfristen.md)): Der tägliche Lauf (`RetentionService`, nach den Erinnerungen) löscht abgeschlossene Ausleihen samt Vertrag, Unterschriften und Dateien, erledigte Meldungen, vergangene Termine, alte Benachrichtigungen und Einladungen nach den Fristen der Schule (`settings.retention`, Standard und Minimum in `retention.ts`). Offene Ausleihen und Ausleihen, auf die eine Meldung verweist, bleiben.
- **Anonyme Statistik:** Bevor der Lauf Ausleihen, Meldungen oder Termine löscht, zählt `StatsService.archive` sie in `usage_stats` (Monat der Anlage, Art, Anzahl, Ausleihtage, Kosten; keine Personen, keine Geräte). Die Seite „Statistik“ (`GET /school/stats?year=`, Recht `report.export`) zählt archivierte und aktuelle Vorgänge zusammen, als Tabelle und CSV.
- **Anonymisieren statt Löschen bei Personen:** Wer die Schule verlässt (`POST /school/members/:id/leave`, nur ohne offene Ausleihen), verliert Klassen und Eltern-Verknüpfungen; die Mitgliedschaft bleibt als `left`. Nach der Frist und sobald nichts mehr über die Person aufbewahrt wird, ersetzt der Lauf als `missal_auth` Name, E-Mail und Benutzername und löscht die Anmeldedaten, wenn die Person an keiner Schule mehr Mitglied ist.
- **Audit-Log:** Die App kann Einträge nur anlegen und lesen. Gelöscht wird nur über `purge_audit_logs(before)` (SECURITY DEFINER, nur aktuelle Schule): Einträge zu gelöschten Ausleihen, Meldungen und Terminen und alles, was älter als die Frist ist, außer es gehört zu einer noch vorhandenen Ausleihe oder Meldung. Die Datenbank erzwingt Untergrenzen (nichts jünger als 6 Monate, Frist mindestens 12 Monate).
- Optimistisches Sperren (`version`-Spalte) bei Ausleihen und Tickets verhindert doppelte Statuswechsel.
- Zustandsautomaten für Ausleihe, Ticket, Termin und Gerät liegen in `libs/shared/domain/src/lib/machines.ts` und sagen auch, wer welchen Übergang auslösen darf.

## Inventar

- **Geräte, Modelle, Standorte und Zubehör** gehören jeweils einer Schule. Inventar- und Seriennummern sind pro Schule eindeutig, Seriennummern werden ohne Leerzeichen und in Großbuchstaben gespeichert.
- **Status** ändert sich nur über den Zustandsautomaten `deviceMachine`. Von Hand gibt es „defekt“, „verloren“, „wiedergefunden“ und „ausmustern“; Ausgabe, Rückgabe und Reparatur kommen mit Ausleihe und Tickets.
- **Verlauf:** Es gibt keine eigene Historientabelle. Die Detailseite liest die Einträge zum Gerät und seinem Zubehör aus dem Audit-Log, mit geänderten Feldern.
- **QR-Codes** enthalten nur `https://<adresse>/q/<token>`. Das Token ist zufällig (gut 130 Bit) und lässt sich erneuern. Ohne Anmeldung verrät `GET /api/qr/:token` nur die Schule (Fundseite); angemeldet führt `/q/:token` zur Geräteseite, wenn die Person das Inventar sehen darf.
- **Etiketten** erzeugt der Browser (QR als Bild, Druckansicht A4 mit 3 × 8 Etiketten); der Server liefert nur die Daten.
- **CSV:** Import und Export mit `;`, UTF-8 und BOM, damit Excel Umlaute richtig zeigt. Der Import prüft erst (Vorschau mit Fehlern pro Zeile), legt fehlende Modelle und Standorte an und übernimmt dann alle fehlerfreien Zeilen in einer Transaktion.
- Lehrkräfte, Schüler und Eltern sehen Geräte später über ihre Ausleihen; die Inventarseiten brauchen `device.view` mit Reichweite „Schule“.

## Ausleihe

- **Ablauf** (Automat `loanMachine`): beantragt → genehmigt → Gerät zugewiesen (abholbereit) → ausgegeben → zurückgegeben → abgeschlossen. Abzweige: abgelehnt, storniert (bis zur Ausgabe), verlängert. Ohne Schaden schließt die Rücknahme die Ausleihe sofort ab; mit Schaden bleibt sie „zurückgegeben“, bis jemand sie abschließt (später über ein Ticket).
- **Geräte laufen mit:** Zuweisen reserviert, Ausgabe verleiht, Rücknahme gibt frei oder setzt „defekt“, Stornieren gibt Reservierungen frei – jeweils über `deviceMachine` als System.
- **Wer was sieht:** Schulweite Rechte sehen alles; sonst eigene Ausleihen, die der eigenen Klassen (Lehrkraft) oder der eigenen Kinder (Eltern). Erlaubte Aktionen liefert die API pro Ausleihe mit (`actions`), die Oberfläche zeigt nur diese.
- **Versionen:** Jede Aktion schickt die zuletzt gesehene `version`. Hat jemand anderes inzwischen geändert, antwortet die API mit `STALE`.
- **Übergabeprotokolle** halten Zustand, Checkliste (z. B. Ladegerät dabei) und Notizen bei Ausgabe und Rücknahme fest.

## Gerätesätze

- Klassensätze, Koffer und Ladewagen (`device_sets`) fassen Geräte zusammen; ein Gerät gehört zu höchstens einem Satz (`devices.device_set_id`). Sehen darf sie, wer Geräte der ganzen Schule sieht, ändern `device_set.manage` (Schul-Admin und Geräteausgabe).
- **Als Einheit ausleihen:** Beim Zuweisen wählt die Geräteausgabe einen Satz; alle gerade verfügbaren Geräte daraus kommen in die Ausleihe (höchstens 100). Die Ausleihe zeigt bei jedem Gerät, aus welchem Satz es stammt. Es gibt bewusst keine eigene Satz-Ausleihe: Zurückgegeben und geprüft wird weiter Gerät für Gerät.
- Auflösen eines Satzes lässt die Geräte im Inventar. Hinzufügen und Herausnehmen steht im Verlauf des Geräts (`device.set_add`, `device.set_remove`).

## Leihvertrag und Unterschrift

- **Vorlage:** Die Schule pflegt eine Markdown-Vorlage mit Platzhaltern (`{{name}}`, `{{class}}`, `{{school}}`, `{{devices}}`, `{{startsOn}}`, `{{dueOn}}`, `{{date}}`). Speichern veröffentlicht eine neue Version, alte Verträge behalten ihre.
- **Wann ein Vertrag nötig ist:** Gibt es eine veröffentlichte Vorlage, bekommen Dauerausleihen beim Zuweisen der Geräte einen Vertrag (`assign_device` → „wartet auf Unterschrift“), kurze nur mit `shortTermRequiresAgreement`. Ohne Vorlage läuft alles wie bisher.
- **Was unterschrieben wird:** der ausgefüllte Text (`loan_agreements.rendered_text`) mit SHA-256. Wer unterschreibt, schickt die Prüfsumme des Texts mit, den er gesehen hat; passt sie nicht, antwortet die API mit `STALE`.
- **Wer unterschreibt:** immer die ausleihende Person, bei Minderjährigen (`requires_guardian_consent`) zusätzlich ein verknüpftes Elternteil. Entweder in der eigenen App oder vor Ort am Gerät der Ausgabe (`signerMembershipId`, Recht `loan.handover`; das Audit-Log hält fest, wer dabei war). Sind alle da, wird die Ausleihe als System abholbereit (`signatures_complete`).
- **Link für Eltern ohne Konto:** Fehlt die Unterschrift der Eltern, erstellt die Geräteausgabe einen Link (`POST /loans/:id/agreement/links`, Recht `loan.handover`), auf Wunsch per E-Mail. Das Token hat 256 Bit, gespeichert ist nur sein SHA-256 (`signing_links`); der Link gilt 14 Tage und einmal und lässt sich zurückziehen. `/sign/:token` zeigt ohne Anmeldung nur Schule, Vertragstext und Namen. Gefunden wird das Token über die Funktion `find_signing_link` (SECURITY DEFINER, gibt nur Link- und Schul-ID); alles Weitere läuft unter RLS der Schule. Die Unterschrift speichert den eingetragenen Namen statt eines Kontos (`signatures.signer_name`); wer unterschreibt, bestätigt, erziehungsberechtigt zu sein. Ist der Vertrag komplett, verfallen offene Links.
- **PDF und Papier:** Sind alle Unterschriften da, wird der Vertrag als PDF (pdf-lib, Helvetica) unter `schools/<id>/agreements/<id>/agreement.pdf` abgelegt und ändert sich nicht mehr. Vorher gibt `GET /loans/:id/agreement` einen Entwurf zum Ausdrucken. Alternativ lädt die Geräteausgabe einen Scan des unterschriebenen Papiervertrags hoch (Recht `agreement.upload_paper`, PDF, JPEG oder PNG bis 10 MB, Typ an den ersten Bytes erkannt); er ersetzt die fehlenden Unterschriften und ist dann die Vertragsdatei.
- **Bild der Unterschrift:** PNG, höchstens 60 KB, im Objektspeicher unter `schools/<id>/signatures/…` (`StorageService`, lokal Garage, in Tests im Speicher).

## Problemmeldungen (Tickets)

- **Melden:** wer `ticket.create` hat; Schüler nur zu Geräten, die sie gerade ausgeliehen haben, Lehrkräfte je nach Einstellung zu allen Geräten oder zu denen ihrer Klassen, das Personal zu jedem Gerät. Jede Schule zählt eigene Nummern (#1, #2 …, vergeben unter Advisory-Lock). Neue Meldungen gehen per E-Mail an die Geräteausgabe.
- **Sehen:** nach Reichweite von `ticket.view` (eigene, Klasse, Schule). Interne Notizen nur mit `ticket.internal`; die meldende Person sieht sie nie.
- **Bearbeiten:** nur über den Ticket-Automaten (`POST /tickets/:id/actions`, Body mit `event`). Meldende dürfen ihr gelöstes Ticket schließen oder wieder öffnen, alles andere braucht `ticket.manage`; die Ursache (`damage_cause`) setzt nur der Schul-Admin. Antwortet die meldende Person, während das Ticket auf sie wartet, geht es von selbst zurück in die Prüfung.
- **Gerätestatus:** „Reparatur starten“ setzt das Gerät auf „in Reparatur“ (geht nicht, solange es ausgeliehen ist: `DEVICE_ON_LOAN`); „gelöst“ aus der Reparatur setzt es auf verfügbar oder defekt. Rückgabe mit „Schaden festgestellt“ legt je Gerät automatisch ein Ticket mit Bezug zur Ausleihe an.
- **Fotos:** bis zu 5 je Ticket, JPEG/PNG/WebP/HEIC bis 10 MB. Sie werden mit sharp gedreht, auf höchstens 2000 px verkleinert und als JPEG **ohne Metadaten** (Standort, Kamera) gespeichert; geladen werden sie nur über die API nach Rechteprüfung.

## Termine

- **Sprechzeiten** sind wöchentliche Serien (`appointment_series`, Regel `FREQ=WEEKLY;BYDAY=…`, Uhrzeit in Europe/Berlin). Daraus entstehen Zeitfenster (`appointment_slots`) für die nächsten 8 Wochen, ohne Ferientage. Nachgefüllt wird beim Anzeigen und im täglichen Lauf, unter Advisory-Lock und ohne Doppelte. Anlegen und Beenden darf, wer die Tagesliste führt (`appointment.day_list`), Ferien eintragen nur `school.settings.manage`.
- **Buchen** (`appointment.book`): immer für eine Ausleihe (abholbereit → Abholen, ausgeliehen/überfällig → Zurückgeben) oder ein Ticket mit Gerät (offen → Zur Reparatur bringen, gelöst → Abholen). Plätze werden unter `for update` auf dem Zeitfenster geprüft (`SLOT_FULL`); je Ausleihe oder Ticket höchstens ein offener Termin.
- **Tagesliste und Anwesenheit:** Die Geräteausgabe sieht je Tag alle Zeitfenster mit Buchungen und hakt „erschienen“ oder „nicht erschienen“ ab (Termin-Automat). Ein Zeitfenster oder Ferien abzusagen, sagt die Buchungen darin ab und schickt eine E-Mail.
- **Erinnerung:** Am Vortag schickt der tägliche Lauf eine E-Mail (einmal je Termin).

## Schulverwaltung

- **Klassen** (`class.manage`, Schul-Admin): je Schuljahr („2026/27“, Wechsel am 1. August) ein Name einmal; archivieren statt löschen. Ein Kind ist pro Schuljahr in einer aktiven Klasse – wer neu eingeschrieben wird, verlässt die alte. Klassenleitung (`homeroom`) und Lehrkräfte (`teacher`) über `class_staff`.
- **Eltern** (`guardian.manage`): ein Konto mit der Rolle Elternteil wird mit einem Kind verknüpft (`guardian_links`); daraus folgen die Rechte mit Reichweite „children“. Eltern ohne Konto werden unter „Personen“ eingeladen und danach verknüpft.
- **Klassenliste per CSV** (`user.import`): Vorname, Nachname, Klasse, optional E-Mail und minderjährig. Erst Vorschau, dann Import. Ohne E-Mail entsteht ein Konto mit Benutzername (`vorname.nachname`, bei Bedarf mit Zahl) und Startpasswort, das nur einmal angezeigt und als CSV heruntergeladen wird; mit E-Mail eine Einladung. Gleichnamige in derselben Klasse werden übersprungen, fehlende Klassen angelegt.
- **Einstellungen** (`school.settings.manage`): `schools.settings` nach `schoolSettingsSchema` (unbekannte Felder werden abgelehnt). Die Seite bearbeitet, was schon wirkt: wer genehmigt, Vertrag bei kurzen Ausleihen, Erinnerungen, Frist für Termine, Datenschutz-Kontakt. Löschfristen bleiben offen, bis die Schule entschieden hat.

## Erinnerungen und Benachrichtigungen

- **Täglicher Lauf** (`LoanRemindersService`, gestartet von `LoanRemindersScheduler` ab `REMINDER_HOUR` Uhr): setzt aktive Ausleihen nach dem Rückgabedatum über den Automaten auf „überfällig“, erinnert die Ausleihenden (vor der Rückgabe und bei Verzug wiederholt), informiert nach einer Woche die Klassenleitung und schickt der Geräteausgabe eine Übersicht. Die Abstände stehen in den Schuleinstellungen (`reminders`), die Regeln in `decideReminders` (`libs/shared/domain`).
- **Kein extra Dienst** ([ADR 0007](docs/adr/0007-hintergrundaufgaben-ohne-job-queue.md)): Der Lauf steckt in der API. Ein Postgres-Advisory-Lock pro Schule und das Datum des Laufs in jeder Nachricht sorgen dafür, dass Neustarts oder mehrere Instanzen nichts doppelt schicken. Verpasste Tage werden nachgeholt.
- **Benachrichtigungen** (`NotificationsService`): erst `notifications` anlegen (in derselben Transaktion), dann E-Mails aus `notification_deliveries` verschicken, bis zu fünf Versuche. Die Nachricht enthält nur IDs, Daten und Inventarnummern; Namen und Texte entstehen erst beim Versand. Konten ohne E-Mail und abbestellte Arten werden übersprungen.
- **Hintergrundaufgaben ohne Person** nutzen `TenantDb.runSystem(schoolId, …)` und schreiben ins Audit-Log mit `actorKind = system`. In Tests ist `JOBS_ENABLED=false`; dort ruft der Test den Lauf mit einem Datum auf.

## Tests

| Ebene           | Wo                                         | Was                                                         |
| --------------- | ------------------------------------------ | ----------------------------------------------------------- |
| Unit            | `libs/shared/*`, `apps/web`                | Berechtigungsmatrix Zeile für Zeile, Automaten, Validierung |
| Datenbank       | `libs/db/src/tenant-isolation.spec.ts`     | RLS, Grants, Mandantentrennung gegen echtes Postgres        |
| API-Integration | `apps/api/src/app/api.integration.spec.ts` | Anmeldung, Pflichten, Einladungen, Rechte, Header           |
| Ende-zu-Ende    | `apps/web-e2e`                             | Hauptabläufe im Browser, Barrierefreiheit (axe), Smartphone |

Integrationstests legen pro Lauf eine eigene, zufällig benannte Datenbank an (`libs/db/src/testing`). Die E2E-Tests setzen die Demo-Datenbank zurück.

## Wo kommt was hin?

- **Neue Tabelle:** Schema in `libs/db/src/schema/`, dann `pnpm db:generate`. In der Migration RLS aktivieren, Policy und Grants ergänzen (Vorbild: `0001_grants_and_functions.sql`). Der Mandanten-Test erinnert daran.
- **Neue Berechtigung:** in `PERMISSIONS` und `ROLE_PERMISSIONS`, Test in `permissions.spec.ts` anpassen. Im Controller `@RequirePermission(...)`, in der Web-App `*missalCan`.
- **Neuer Endpunkt:** Controller in `apps/api/src/modules/<bereich>/`, Eingaben mit Zod-Schema aus `shared/domain` und `ZodPipe`, Datenzugriff über `TenantDb.run`.
- **Neue Seite:** `apps/web/src/app/features/<bereich>/`, Route in `app.routes.ts`, Texte in `de.ts` und `en.ts`.
