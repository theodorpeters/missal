import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema';

export type Schema = typeof schema;
export type Database = NodePgDatabase<Schema>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export function createPool(
  connectionString: string,
  options: PoolConfig = {},
): Pool {
  const pool = new Pool({ connectionString, max: 10, ...options });
  // Ohne diesen Handler beendet ein Abbruch einer ruhenden Verbindung (Neustart
  // von Postgres, `db:reset`) den ganzen Prozess. So baut der Pool einfach neu auf.
  pool.on('error', (error) => {
    console.error(`[db] idle connection lost: ${error.message}`);
  });
  return pool;
}

/** `casing: 'snake_case'` muss zu drizzle.config.ts passen. */
export function createDatabase(pool: Pool): Database {
  return drizzle({ client: pool, schema, casing: 'snake_case' });
}
