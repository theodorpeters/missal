# Missal

Schulgeräte einfach verwalten: Inventar, Ausleihe mit Vertrag, Termine an der Geräteausgabe und Problemmeldungen – für Schulleitung, Geräteausgabe, Lehrkräfte, Schülerinnen, Schüler und Eltern. Ein Projekt im Digitechnikum-Stipendium, Pilot an der Ziehenschule.

Das Problem: Schulen verwalten Leihgeräte heute oft mit Excel-Listen, Papierformularen und E-Mails. Niemand weiß sicher, wo welches Gerät ist, welches defekt ist und wann es zurückkommt. Missal verwaltet Laptops, iPads, Tablets, Stifte, Ladegeräte, Gerätekoffer und Ladewagen an einem Ort.

> **Stand 19.12.2026: Phase 1 ist umgesetzt** (Plan in [docs/phase-1.md](docs/phase-1.md)): Inventar mit QR-Etiketten und Fundseite, Ausleihe mit Vertrag und Unterschrift am Bildschirm (Eltern auch per Link), Gerätesätze, Erinnerungen, Problemmeldungen, Termine, Klassen mit CSV-Import, Einstellungen, Löschfristen und anonyme Statistik. Was aus dem Projektkontext noch fehlt und wo Missal bewusst anders gebaut ist: [docs/abgleich-projektkontext.md](docs/abgleich-projektkontext.md). Ein Test durch Leute außerhalb des Teams steht noch aus.

Öffentlich lesbar, aber **kein Open Source**: alle Rechte vorbehalten (siehe [LICENSE](LICENSE)). Nur erfundene Daten, nie echte.

## In 10 Minuten startklar

Du brauchst **Node.js 24** (mindestens 22.12), **pnpm 10** und **Docker**.

```bash
corepack enable                  # stellt pnpm in der richtigen Version bereit
pnpm install
pnpm env:init                    # legt .env mit zufälligen Secrets an
docker compose up -d             # Postgres, Mailpit, Garage
pnpm db:reset                    # Rollen, Migrationen, Demo-Daten
pnpm dev                         # API und Web-App
```

Dann <http://localhost:4200> öffnen. E-Mails (Einladungen, Anmeldelinks) landen in Mailpit: <http://localhost:8025>.

### Demo-Konten

Alle Konten haben das Passwort **`Missal-Demo-2026!`**. Die Daten sind erfunden.

| Rolle                                       | Anmeldung                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| Schul-Admin                                 | `admin@ziehenschule-demo.test` (richtet beim ersten Login 2FA ein)        |
| Geräteausgabe und Lehrkraft                 | `ausgabe@ziehenschule-demo.test`                                          |
| Lehrkraft (Klassenleitung 7b)               | `lehrkraft@ziehenschule-demo.test`                                        |
| Schüler/in                                  | `schueler@ziehenschule-demo.test`                                         |
| Schüler/in ohne E-Mail                      | Tab „Benutzername“: Schulkürzel `ziehenschule-demo`, Benutzername `max.m` |
| Erziehungsberechtigte                       | `eltern@ziehenschule-demo.test`                                           |
| Lehrkraft und Geräteausgabe an zwei Schulen | `springer@missal.test` (zeigt „Schule wechseln“)                          |
| Plattform-Admin                             | `plattform@missal.test` (richtet beim ersten Login 2FA ein)               |

Eine zweite Schule (`beispielschule-demo`) hat dieselben Konten mit `@beispielschule-demo.test`. Damit lässt sich prüfen, dass Schulen nichts voneinander sehen. Für 2FA eignet sich jede Authenticator-App (Aegis, FreeOTP, die App des Smartphones).

`pnpm db:reset` setzt alles auf diesen Stand zurück.

## Befehle

| Befehl             | Was passiert                                                        |
| ------------------ | ------------------------------------------------------------------- |
| `pnpm dev`         | API (Port 3000) und Web-App (Port 4200) mit Neuladen bei Änderungen |
| `pnpm check`       | Lint, Typen, Tests und Build für alles – vor jedem Pull Request     |
| `pnpm test`        | Unit- und Integrationstests (brauchen das laufende Postgres)        |
| `pnpm e2e`         | Playwright-Tests im Browser. **Setzt die Demo-Datenbank zurück.**   |
| `pnpm db:reset`    | Datenbank löschen, Rollen anlegen, migrieren, Demo-Daten einspielen |
| `pnpm db:generate` | Migration aus geändertem Drizzle-Schema erzeugen                    |
| `pnpm db:migrate`  | Ausstehende Migrationen einspielen                                  |
| `pnpm format`      | Code mit Prettier formatieren                                       |
| `pnpm nx graph`    | Abhängigkeiten der Projekte im Browser ansehen                      |

Vor dem ersten `pnpm e2e` einmal `pnpm exec playwright install chromium`.

## Aufbau

```
apps/
  web/          Angular-App (Angular Material, Transloco, Signals)
  api/          NestJS-API (Better Auth, Drizzle, Guards)
  web-e2e/      Playwright-Tests
libs/
  shared/domain Rollen, Berechtigungen, Zustandsautomaten, Zod-Schemas, API-Typen
  shared/i18n   Texte Deutsch/Englisch für Web, API und E-Mails
  db/           Drizzle-Schema, Migrationen mit Row-Level Security, Seed, Test-Datenbank
infra/          Konfiguration für lokale Dienste (Garage)
docs/          Projektkontext (Original-Prompt), Abgleich, Phase-1-Plan, Löschfristen, ADRs
```

Wie die Teile zusammenspielen, steht in [ARCHITECTURE.md](ARCHITECTURE.md). Wie wir zusammenarbeiten, steht in [CONTRIBUTING.md](CONTRIBUTING.md). KI-Assistenten lesen zuerst [AGENTS.md](AGENTS.md) (Claude Code über [CLAUDE.md](CLAUDE.md) automatisch).

## Probleme beim Setup

- **Port 5432 belegt:** Ein anderes Postgres läuft schon. Entweder stoppen oder in `compose.yaml` und `.env` einen anderen Port eintragen.
- **`pnpm db:reset` meldet „password authentication failed“:** `.env` passt nicht zu `compose.yaml`. `pnpm env:init --force` und `docker compose down -v && docker compose up -d`.
- **API startet nicht, „Invalid configuration“:** In `.env` fehlt ein Wert. Die Meldung nennt ihn.
- **Login klappt, danach leere Seite:** Browser-Konsole öffnen; meist läuft die API nicht. `pnpm dev` zeigt beide Prozesse.
- **2FA-Code wird nicht mehr angenommen:** Mehrere Kopien des Repos auf einem Rechner teilen sich die Docker-Volumes (Compose-Projekt `missal`), haben aber je eine eigene `.env`. Die 2FA-Schlüssel sind mit `BETTER_AUTH_SECRET` verschlüsselt, ein anderes Secret macht sie ungültig. Nur eine Kopie benutzen oder dieselbe `.env` verwenden; im Notfall `pnpm db:reset`.
