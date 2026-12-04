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

const ROLE_PASSWORDS = {
  missal_owner: 'missal_owner_test',
  missal_app: 'missal_app_test',
  missal_auth: 'missal_auth_test',
  missal_platform: 'missal_platform_test',
} as const;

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
      ROLE_PASSWORDS.missal_owner,
      database,
    ),
    DATABASE_APP_URL: withCredentials(
      base,
      'missal_app',
      ROLE_PASSWORDS.missal_app,
      database,
    ),
    DATABASE_AUTH_URL: withCredentials(
      base,
      'missal_auth',
      ROLE_PASSWORDS.missal_auth,
      database,
    ),
    DATABASE_PLATFORM_URL: withCredentials(
      base,
      'missal_platform',
      ROLE_PASSWORDS.missal_platform,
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
