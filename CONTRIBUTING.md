# Zusammenarbeit

## Der Weg einer Änderung

1. **Issue.** Jede Aufgabe hat ein Issue (Vorlage „Aufgabe“) mit „Fertig, wenn“. Aufgaben sind höchstens einen halben Tag groß; größere teilen wir.
2. **Branch** von `main`: `<typ>/<kurzbeschreibung>`, z. B. `feat/loan-list` oder `fix/login-hint`.
3. **Kleine Commits** mit [Conventional Commits](https://www.conventionalcommits.org/de/): `feat(web): add loan list`, `fix(api): reject expired invitations`. Übliche Scopes: `web`, `api`, `db`, `domain`, `i18n`, `e2e`, `infra`, `ci`, `docs`. Beim Commit prüft `commitlint` die Nachricht, `lint-staged` formatiert und lintet die geänderten Dateien.
4. **Vor dem Pull Request:** `pnpm check` (Lint, Typen, Tests, Build). Bei Änderungen an Abläufen im Browser auch `pnpm e2e`.
5. **Pull Request** mit der Vorlage. Die CI läuft automatisch.
6. **Review** durch mindestens eine andere Person. Rot in der CI wird nicht gemergt.
7. **Merge** per „Squash and merge“. Der Titel des PR wird zur Commit-Nachricht, also auch im Conventional-Commits-Format.

**Team-Regel:** Niemand pusht direkt nach `main`. Seit das Repo öffentlich ist, kann GitHub das per Regelsatz erzwingen; bis der Regelsatz aktiv ist, achten wir selbst darauf (siehe [ADR 0006](docs/adr/0006-github-ohne-branchschutz.md)). Ist es doch passiert: Revert-PR und kurz Bescheid geben.

## Reviews

- Lies den Code, nicht nur den Diff: Fehlt ein Test? Ist eine Berechtigung geprüft? Läuft die Abfrage in `TenantDb.run`?
- Kommentare freundlich und konkret. „Muss“ für Fehler und Sicherheit, „Vorschlag“ für Geschmack.
- Ziel: Review innerhalb eines Tages.

## Regeln, die immer gelten

- **Keine echten Personendaten**, nirgends: nicht im Code, nicht in Tests, nicht in Screenshots, nicht in Issues. Demo-Daten erzeugt `pnpm db:seed`.
- **Keine Secrets im Repo.** `.env` ist in `.gitignore`. Neue Einstellungen kommen mit Beispielwert in `.env.example` und mit Prüfung in `apps/api/src/core/config/env.ts`.
- **Jede Schultabelle** hat `school_id`, RLS-Policy und Grants. Der Mandanten-Test prüft das.
- **Berechtigungen auf dem Server prüfen.** Ausblenden in der Oberfläche ist nur Komfort.
- **Keine festen Texte** in Templates oder Fehlermeldungen. Texte stehen in `libs/shared/i18n` (Deutsch und Englisch).
- **Barrierefreiheit:** Bedienbar mit Tastatur, sichtbarer Fokus, Beschriftungen an jedem Feld, ausreichender Kontrast. Die E2E-Tests prüfen Seiten mit axe.
- **Sprache in der Oberfläche:** einfach und freundlich, Du-Form.
- **Neue Abhängigkeit?** Kurz im PR begründen. Lizenz prüfen (Missal ist kein Open Source; AGPL-Bibliotheken nicht in den Code einbinden).
- **Große Entscheidung?** ADR in `docs/adr/` mit der Vorlage `0000-vorlage.md`.

## Code-Stil

- TypeScript strict, kein `any`. Prettier formatiert, ESLint prüft Modulgrenzen.
- Angular: Standalone-Komponenten, Signals, `OnPush`, `inject()` statt Konstruktor-Injection, neue Kontrollfluss-Syntax (`@if`, `@for`).
- NestJS: Eingaben immer mit Zod-Schema aus `libs/shared/domain` validieren. Fehler als `ApiException` mit Code aus `ERROR_CODES`.
- Kommentare erklären das Warum, nicht das Was. Deutsch für Kommentare und Doku, Englisch für Namen im Code und für Commit-Nachrichten.

## Tests

- Neue Berechtigungen, Zustandsübergänge und Regeln bekommen Unit-Tests in `libs/shared/domain`.
- Neue Endpunkte bekommen einen Integrationstest in `apps/api/src/app/` (gegen echtes Postgres, eigene Testdatenbank pro Lauf).
- Neue Hauptabläufe bekommen einen Playwright-Test in `apps/web-e2e`. Selektoren über Rolle und Beschriftung (`getByRole`, `getByLabel`), `data-testid` nur für Werte ohne Beschriftung.
