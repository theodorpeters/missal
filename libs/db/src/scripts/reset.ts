/**
 * Löscht die Datenbank, legt sie neu an, migriert und füllt sie mit Demo-Daten.
 * Nur für die Entwicklung. Verweigert, wenn NODE_ENV=production.
 *
 *   pnpm db:reset
 */
import { Client } from 'pg';
import { parseConnection, readDatabaseEnv } from '../env';
import { runMigrations } from './migrate';
import { seed } from './seed';
import { setupRoles } from './setup-roles';

async function reset(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production')
    throw new Error('Refusing to reset a production database.');
  const env = readDatabaseEnv();
  if (!env.DATABASE_ADMIN_URL)
    throw new Error('DATABASE_ADMIN_URL is required.');
  const { database } = parseConnection(env.DATABASE_OWNER_URL);
  const admin = new Client({ connectionString: env.DATABASE_ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(
      `DROP DATABASE IF EXISTS "${database.replace(/"/g, '""')}" WITH (FORCE)`,
    );
  } finally {
    await admin.end();
  }
  await setupRoles(env);
  await runMigrations(env.DATABASE_OWNER_URL);
  await seed(env.DATABASE_OWNER_URL);
}

reset()
  .then(() => console.log('Database reset, migrated and seeded.'))
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
