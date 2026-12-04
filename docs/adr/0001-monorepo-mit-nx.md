# 0001: Ein Monorepo mit Nx und pnpm

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Sebastian, Davyd, Rasmus, Theo

## Kontext

Web-App und API teilen sich viel: Rollen und Berechtigungen, Zustandsautomaten, Validierungsregeln, API-Typen und Texte. Liegen beide in getrennten Repos, laufen diese Regeln auseinander, und jede Änderung braucht zwei Pull Requests. Wir sind vier Personen mit wenig Zeit für Werkzeugpflege.

## Entscheidung

Ein Repository, verwaltet mit **Nx** und **pnpm**:

- `apps/web` (Angular), `apps/api` (NestJS), `apps/web-e2e` (Playwright)
- `libs/shared/domain`, `libs/shared/i18n` für beide Seiten, `libs/db` nur für die API
- Tags und die ESLint-Regel `@nx/enforce-module-boundaries`: Web darf nur `scope:web` und `scope:shared` importieren, API nur `scope:api` und `scope:shared`, die Domäne nichts außer sich selbst.

## Folgen

- Eine Änderung an einer Berechtigung wirkt sofort in Web und API, TypeScript zeigt jede betroffene Stelle.
- Ein Befehl prüft alles: `pnpm check`. Nx cached Ergebnisse und führt bei Bedarf nur betroffene Projekte aus.
- Nx bringt eigene Konzepte mit (Targets, Executors, Tags). Wer neu dazukommt, braucht dafür etwas Einarbeitung; `pnpm nx graph` hilft.
- Wir nutzen Nx Cloud nicht (`NX_NO_CLOUD`), damit kein Code das Repo verlässt.

## Verworfene Alternativen

- **Zwei Repos mit gemeinsamem npm-Paket:** doppelte Pflege, Versionen laufen auseinander.
- **pnpm-Workspaces ohne Nx:** möglich, aber ohne Modulgrenzen, Caching und Generatoren müssten wir vieles selbst bauen.
