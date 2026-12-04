# 0002: Angular, NestJS, PostgreSQL mit Drizzle, eine Adresse für Web und API

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Sebastian, Davyd, Rasmus, Theo

## Kontext

Missal wird selbst gehostet (später z. B. auf einem Server bei Hetzner) und ist kein Open Source. Die erste Fassung des Projektkontexts nannte noch Next.js und React; das Team hat sich für Angular und NestJS entschieden. Die App muss auf alten Schul-PCs und Smartphones laufen, barrierefrei sein und Deutsch sowie Englisch können.

## Entscheidung

- **Web:** Angular (Standalone, Signals, ohne Zone.js) mit **Angular Material 3**. Spartan UI wäre näher am ursprünglich geplanten shadcn-Stil gewesen, ist aber jünger; Material ist ausgereift, barrierefrei und gut dokumentiert.
- **Texte:** **Transloco**, Sprache zur Laufzeit umschaltbar. Die Texte selbst liegen als TypeScript-Objekte in `libs/shared/i18n`, damit auch API und E-Mails sie nutzen und fehlende Übersetzungen ein Typfehler sind.
- **Formulare:** Reactive Forms, Regeln aus denselben **Zod**-Schemas wie in der API.
- **API:** **NestJS** mit Express.
- **Datenbank:** **PostgreSQL 16** mit **Drizzle ORM**. Drizzle ist nah an SQL, typsicher und erzeugt lesbare Migrationen, die wir um Row-Level Security ergänzen (ADR 0004).
- **Eine Adresse:** Web und API laufen unter derselben Adresse, die API unter `/api`. Kein CORS, Cookies bleiben `SameSite=Lax`.
- **Tests:** Vitest für Unit- und Integrationstests, Playwright mit axe für Ende-zu-Ende und Barrierefreiheit.

## Folgen

- Alle schreiben TypeScript, vorne wie hinten.
- Angular und NestJS haben ähnliche Konzepte (Module, Dependency Injection, Decorators); das erleichtert den Wechsel zwischen Frontend und Backend.
- Material gibt das Aussehen stark vor. Eigene Gestaltung läuft über die Theme-Tokens in `apps/web/src/styles.scss`.

## Verworfene Alternativen

- **Next.js/React:** aus der ersten Projektskizze, vom Team zugunsten von Angular verworfen.
- **Prisma:** bequemer, aber RLS und eigene SQL-Funktionen sind mit Drizzle direkter.
- **Supabase:** nimmt Arbeit ab, widerspricht aber dem Ziel, alles selbst zu hosten.
