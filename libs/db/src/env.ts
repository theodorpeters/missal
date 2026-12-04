import { z } from 'zod';

/**
 * Verbindungen zur Datenbank. Jede Rolle hat eigene Zugangsdaten (ADR 0004).
 * - ADMIN: nur für Setup und Tests (legt Rollen und Datenbanken an)
 * - OWNER: besitzt die Tabellen, führt Migrationen und Seed aus
 * - APP / AUTH / PLATFORM: Laufzeitrollen der API
 */
const url = z.url({ protocol: /^postgres(ql)?$/ });

export const databaseEnvSchema = z.object({
  DATABASE_ADMIN_URL: url.optional(),
  DATABASE_OWNER_URL: url,
  DATABASE_APP_URL: url,
  DATABASE_AUTH_URL: url,
  DATABASE_PLATFORM_URL: url,
});
export type DatabaseEnv = z.infer<typeof databaseEnvSchema>;

export function readDatabaseEnv(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseEnv {
  const result = databaseEnvSchema.safeParse(env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(
      `Database configuration is incomplete: ${missing}. See .env.example.`,
    );
  }
  return result.data;
}

/** Zerlegt eine Verbindungs-URL in Rolle, Passwort und Datenbank. */
export function parseConnection(connectionString: string): {
  user: string;
  password: string;
  database: string;
} {
  const u = new URL(connectionString);
  return {
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
  };
}
