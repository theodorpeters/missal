/**
 * Wendet alle Migrationen an, als Owner-Rolle.
 *
 *   pnpm db:migrate
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase, createPool } from '../client';
import { readDatabaseEnv } from '../env';

export const MIGRATIONS_FOLDER = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'migrations',
);

export async function runMigrations(
  ownerUrl = readDatabaseEnv().DATABASE_OWNER_URL,
): Promise<void> {
  const pool = createPool(ownerUrl, { max: 1 });
  try {
    await migrate(createDatabase(pool), {
      migrationsFolder: MIGRATIONS_FOLDER,
    });
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then(() => console.log('Migrations applied.'))
    .catch((e: unknown) => {
      console.error(e);
      process.exit(1);
    });
}
