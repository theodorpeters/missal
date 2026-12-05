/**
 * Legt für Integrationstests eine eigene Datenbank an, migriert und füllt sie.
 * Braucht ein laufendes Postgres (Docker Compose lokal, Service-Container in der CI).
 *
 * TEST_DATABASE_ADMIN_URL zeigt auf einen Superuser, Standard: lokales Postgres.
 */
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import type { DatabaseEnv } from '../env';
import { runMigrations } from '../scripts/migrate';
import { seed } from '../scripts/seed';
import { setupRoles } from '../scripts/setup-roles';

/**
 * Rollen gibt es in Postgres nur einmal pro Server, nicht pro Datenbank. Würden
 * die Tests eigene Passwörter setzen, käme die laufende Dev-API danach nicht mehr
 * an die Datenbank. Deshalb übernehmen wir die Passwörter aus der Umgebung
 * (.env lädt Nx automatisch) und fallen sonst auf die Werte aus .env.example zurück.
 */
const ROLE_ENV = {
  missal_owner: 'DATABASE_OWNER_URL',
  missal_app: 'DATABASE_APP_URL',
  missal_auth: 'DATABASE_AUTH_URL',
  missal_platform: 'DATABASE_PLATFORM_URL',
} as const;

type RoleName = keyof typeof ROLE_ENV;

function rolePassword(role: RoleName): string {
  const url = process.env[ROLE_ENV[role]];
  if (url) {
    const parsed = new URL(url);
    if (parsed.username === role && parsed.password) {
      return decodeURIComponent(parsed.password);
    }
  }
  return `${role}_dev`;
}

function withCredentials(
  base: URL,
  user: string,
  password: string,
  database: string,
): string {
  const u = new URL(base.toString());
  u.username = user;
  u.password = password;
  u.pathname = `/${database}`;
  return u.toString();
}

export interface TestDatabase {
  env: DatabaseEnv;
  drop(): Promise<void>;
}

export async function createTestDatabase(
  options: { seed?: boolean } = {},
): Promise<TestDatabase> {
  const adminUrl =
    process.env['TEST_DATABASE_ADMIN_URL'] ??
    'postgres://postgres:postgres@localhost:5432/postgres';
  const base = new URL(adminUrl);
  const database = `missal_test_${randomBytes(4).toString('hex')}`;
  const env: DatabaseEnv = {
    DATABASE_ADMIN_URL: adminUrl,
    DATABASE_OWNER_URL: withCredentials(
      base,
      'missal_owner',
      rolePassword('missal_owner'),
      database,
    ),
    DATABASE_APP_URL: withCredentials(
      base,
      'missal_app',
      rolePassword('missal_app'),
      database,
    ),
    DATABASE_AUTH_URL: withCredentials(
      base,
      'missal_auth',
      rolePassword('missal_auth'),
      database,
    ),
    DATABASE_PLATFORM_URL: withCredentials(
      base,
      'missal_platform',
      rolePassword('missal_platform'),
      database,
    ),
  };
  await setupRoles(env);
  await runMigrations(env.DATABASE_OWNER_URL);
  if (options.seed !== false) await seed(env.DATABASE_OWNER_URL);

  return {
    env,
    async drop() {
      const admin = new Client({ connectionString: adminUrl });
      await admin.connect();
      try {
        await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
      } finally {
        await admin.end();
      }
    },
  };
}
