import { defineConfig } from 'drizzle-kit';

/**
 * Migrationen laufen als Owner-Rolle, nie als missal_app.
 * `casing: 'snake_case'` muss zum Drizzle-Client passen (src/client.ts).
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  casing: 'snake_case',
  dbCredentials: {
    url:
      process.env['DATABASE_OWNER_URL'] ??
      'postgres://missal_owner:missal_owner@localhost:5432/missal',
  },
  strict: true,
  verbose: true,
});
