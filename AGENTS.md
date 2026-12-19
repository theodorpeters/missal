# Missal – Kontext für KI-Assistenten

Lies diese Datei vollständig, bevor du Code schreibst. Danach [ARCHITECTURE.md](ARCHITECTURE.md), [docs/abgleich-projektkontext.md](docs/abgleich-projektkontext.md) (was fehlt, was bewusst anders ist) und bei Bedarf die ADRs in [docs/adr](docs/adr). Der vollständige Original-Prompt des Teams steht in [docs/projektkontext.md](docs/projektkontext.md).

## Worum es geht

Missal verwaltet Leihgeräte an Schulen: Inventar, Ausleihe mit Vertrag (bei Minderjährigen mit Unterschrift der Eltern), Termine an der Geräteausgabe und Problemmeldungen (Tickets). Pilot ist die Ziehenschule in Frankfurt am Main. Entwickelt wird es von vier Stipendiaten des Digitechnikums (Sebastian, Davyd, Rasmus, Theo). Mehrere Schulen nutzen dieselbe Installation.

**Stand (19.12.2026):** Phase 0 (Fundament: Anmeldung, Einladungen, Konten ohne E-Mail, 2FA, Rollen, Startseiten) ist fertig, die neun Schritte von Phase 1 sind umgesetzt. Phase 1 umfasst Inventar (`modules/inventory`, `features/devices`), Gerätesätze (`device-sets.*`), Ausleihe (`modules/loans`, `features/loans`) mit Leihvertrag und Unterschrift am Bildschirm (`agreements.service.ts`, `loan-agreement.component.ts`), Erinnerungen bei Verzug (`loan-reminders.service.ts`, `core/notifications`), Problemmeldungen (`modules/tickets`, `features/tickets`), Termine (`modules/appointments`, `features/appointments`) sowie Klassen, Klassenlisten per CSV, Eltern und Einstellungen (`modules/school/classes.*`, `class-import.service.ts`, `features/classes`, `features/settings`). Die fachlichen Regeln liegen jeweils in `libs/shared/domain/src/lib/<thema>.ts`. Plan und Stand: [docs/phase-1.md](docs/phase-1.md). Gegenüber der Phase-1-Definition im Projektkontext fehlen noch u. a. In-App-Benachrichtigungen, die Audit-Log-Ansicht, Export und Berichtigung von Personendaten, .ics bei Terminen und Ersatzgeräte bei Tickets; die vollständige Liste steht im Abgleich. Laut Roadmap gilt eine Phase erst als fertig, wenn jemand außerhalb des Teams sie ausprobiert hat.

## Rollen

| Rolle                   | Schlüssel         | Kurz                                                                                      |
| ----------------------- | ----------------- | ----------------------------------------------------------------------------------------- |
| Plattform-Admin         | `isPlatformAdmin` | legt Schulen an, sieht keine Personendaten, 2FA Pflicht                                   |
| Schul-Admin             | `school_admin`    | alles in der eigenen Schule, 2FA Pflicht                                                  |
| Geräteausgabe           | `device_issuer`   | Inventar, Gerätesätze, Ausgabe, Rücknahme, Termine, Tickets                               |
| Lehrkraft               | `teacher`         | sieht Personen, Geräte, Ausleihen, Meldungen der Schule (einstellbar: nur eigene Klassen) |
| Schüler/in              | `student`         | eigene Geräte, Meldungen, Termine                                                         |
| Erziehungsberechtigte/r | `guardian`        | Geräte und Verträge der eigenen Kinder                                                    |

Eine Person kann an mehreren Schulen Mitglied sein und mehrere Rollen haben. Die vollständige Matrix steht in `libs/shared/domain/src/lib/permissions.ts`; `permissions.spec.ts` testet jede Zeile.

## Stack (siehe ADR 0001–0005 und 0007)

- Nx-Monorepo mit pnpm. `apps/web` Angular 22 + Angular Material 3 + Transloco. `apps/api` NestJS 12 + Better Auth. `libs/db` PostgreSQL 16 + Drizzle mit Row-Level Security. `libs/shared/domain` und `libs/shared/i18n` für beide Seiten.
- Tests: Vitest, Playwright mit axe.
- Lokale Dienste über `compose.yaml`: Postgres, Mailpit, Garage (S3).
- Web und API unter derselben Adresse, API unter `/api`.
- Wiederkehrende Aufgaben (Überfällig, Erinnerungen, Löschfristen) laufen als täglicher Lauf in der API, ohne Redis (ADR 0007).

**Nicht** verwenden: Next.js, React, Tailwind, shadcn/Spartan, Prisma, Supabase, MinIO. Frühere Fassungen des Projektkontexts nannten diese noch.

## Befehle

```bash
pnpm dev          # API + Web
pnpm check        # Lint, Typen, Tests, Build – muss grün sein
pnpm e2e          # Playwright, setzt die Demo-Datenbank zurück
pnpm db:reset     # Datenbank neu mit Demo-Daten
pnpm db:generate  # Migration aus geändertem Schema
```

Führe Aufgaben über Nx aus (`pnpm nx run <projekt>:<target>`), nicht direkt über die Werkzeuge. Demo-Passwort aller Konten: `Missal-Demo-2026!` (siehe README).

## Harte Regeln

1. **Mandantentrennung.** Jede Abfrage auf Schuldaten läuft in `TenantDb.run(ctx, tx => …)`. Jede neue Schultabelle bekommt `school_id`, zusammengesetzte Fremdschlüssel `(id, school_id)`, RLS-Policy und Grants in der Migration. `libs/db/src/tenant-isolation.spec.ts` muss grün bleiben.
2. **Berechtigungen auf dem Server.** Jeder Endpunkt hat `@RequirePermission(...)` oder einen bewussten Decorator (`@Public`, `@NoSchool`, `@PlatformOnly`). Reichweiten (`class`, `children`, `own`) prüft der Controller. In der Web-App zusätzlich `*missalCan` und `permissionGuard`.
3. **Keine echten Personendaten** und keine Secrets im Repo, in Tests, Seeds oder Beispielen. Faker für Demo-Daten.
4. **Datensparsamkeit.** Kein Geburtsdatum, keine Adresse, keine IP-Adressen in Sitzungen. Personen werden anonymisiert statt gelöscht. Das Audit-Log ist für die App nur lesbar und ergänzbar.
5. **Texte nur in `libs/shared/i18n`**, Deutsch ist die Quelle, Englisch muss dieselben Schlüssel haben. Fehler der API sind Codes aus `ERROR_CODES`, Feldfehler sind i18n-Schlüssel.
6. **Validierung mit Zod** aus `libs/shared/domain`, in API (`ZodPipe`) und Web (`zodValidator`) mit denselben Schemas.
7. **Zustände nur über die Automaten** in `machines.ts` ändern (Ausleihe, Ticket, Termin, Gerät). Sie legen auch fest, wer einen Übergang auslösen darf. Ausleihen und Tickets haben eine `version`-Spalte für optimistisches Sperren.
8. **Barrierefreiheit und Smartphone.** Jede Seite per Tastatur bedienbar, Felder beschriftet, funktioniert ab 360 px Breite, hell und dunkel.
9. **Sprache der Oberfläche:** einfach, freundlich, Du-Form. Datum `TT.MM.JJJJ`, 24 Stunden, Europe/Berlin.
10. **Zusammenarbeit:** Conventional Commits, Pull Request mit Review, nie direkt nach `main` (ADR 0006, CONTRIBUTING.md).

## Muster zum Nachmachen

- Endpunkt mit Berechtigung und Reichweite: `apps/api/src/modules/school/members.controller.ts`
- Ablauf mit mehreren Schritten und Rollen: `apps/api/src/modules/invitations/invitations.service.ts`
- Seite mit Formularen, Berechtigungen und Tabelle: `apps/web/src/app/features/people/`
- Liste mit Filtern in der Adresse, Detailseite mit Statuswechseln und Verlauf aus dem Audit-Log: `apps/web/src/app/features/devices/` und `apps/api/src/modules/inventory/`
- CSV-Import mit Vorschau (erst prüfen, dann importieren): `parseDeviceImport` in `libs/shared/domain/src/lib/inventory.ts`
- Integrationstest: `apps/api/src/app/api.integration.spec.ts`
- E2E-Test: `apps/web-e2e/src/school-admin.spec.ts`

## Bekannte Stolperfallen

- Mehrere Kopien des Repos auf einem Rechner teilen sich die Docker-Volumes (Compose-Projekt `missal`), haben aber je eine eigene `.env`. Ein anderes `BETTER_AUTH_SECRET` macht gespeicherte 2FA-Schlüssel ungültig. Nie eine bestehende `.env` neu erzeugen, ohne danach `pnpm db:reset` laufen zu lassen.
- `pnpm e2e` setzt die Demo-Datenbank zurück. Ohne Garage: `STORAGE_DRIVER=memory`.
- Die Doku ist Teil der Arbeit: Ändert sich ein Ablauf, ziehen `ARCHITECTURE.md`, `docs/phase-1.md` bzw. `docs/abgleich-projektkontext.md` und diese Datei mit.

## Offene Fragen an die Schule und das Team

Noch nicht entschieden, also nicht „einfach festlegen“, sondern nachfragen:

- Entschieden: Eine am Bildschirm gezeichnete Unterschrift reicht, und Eltern ohne Konto dürfen über einen Link unterschreiben (`signing_links`).
- Wer genehmigt Ausleihen (Schul-Admin, Geräteausgabe, Klassenleitung)? Derzeit Einstellung pro Schule, Standard: Schul-Admin.
- Löschfristen: Standardwerte nach DSGVO, hessischer SchDSV und § 606 BGB, je Schule einstellbar ([docs/loeschfristen.md](docs/loeschfristen.md)). Die Datenschutzbeauftragte der Schule sollte sie bestätigen.
- Entschieden: Lehrkräfte sehen die ganze Schule (`people.teacherScope`, Standard `school`). Stellt eine Schule `class` ein, gelten Klassenleitung und Unterrichtende als „eigene Klassen“.
- Entschieden: Die Geräteausgabe verwaltet Gerätesätze (`device_set.manage`).
- Team: 2FA per Authenticator-App (so gebaut) oder per E-Mail-Code (so im Projektkontext)? Kinder ohne E-Mail mit Benutzername (so gebaut) oder mit der Adresse der Eltern? Englisch behalten, obwohl Mehrsprachigkeit gestrichen war? Details im Abgleich.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

<!-- nx configuration end-->
