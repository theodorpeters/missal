# @missal/db

Datenbank von Missal: Drizzle-Schema, Migrationen mit Row-Level Security, Seed mit Demo-Daten und eine Test-Datenbank für Integrationstests. Nur die API importiert diese Bibliothek.

| Pfad                           | Inhalt                                                                     |
| ------------------------------ | -------------------------------------------------------------------------- |
| `src/schema/`                  | Tabellen nach Bereichen (Schulen, Personen, Inventar, Ausleihe, Tickets …) |
| `migrations/`                  | `0000` aus drizzle-kit, `0001` von Hand: Policies, Grants, SQL-Funktionen  |
| `src/tenant.ts`                | `withTenant()`: Transaktion mit Schul- und Personenkontext für RLS         |
| `src/scripts/`                 | `setup-roles`, `migrate`, `seed`, `reset` (aufgerufen über `pnpm db:*`)    |
| `src/testing/`                 | `createTestDatabase()`: frische Datenbank pro Testlauf                     |
| `src/tenant-isolation.spec.ts` | prüft RLS und Grants auf jeder Tabelle und die Trennung der Schulen        |

## Schema ändern

1. Tabelle in `src/schema/` ändern oder anlegen. Schultabellen bekommen `school_id` und zusammengesetzte Fremdschlüssel `(id, school_id)`.
2. `pnpm db:generate` erzeugt die Migration.
3. Für neue Tabellen in derselben Migration RLS aktivieren, Policy und Grants ergänzen. Vorbild: `migrations/0001_grants_and_functions.sql`.
4. `pnpm db:reset` und `pnpm nx test db`. Der Mandanten-Test schlägt fehl, wenn Policy oder Grants fehlen.

Hintergrund: [ADR 0004](../../docs/adr/0004-mandantentrennung-mit-rls.md).
