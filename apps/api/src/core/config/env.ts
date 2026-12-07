import { databaseEnvSchema } from '@missal/db';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/**
 * Alle Einstellungen der API kommen aus Umgebungsvariablen (siehe .env.example).
 * Secrets stehen nie im Repo.
 */
export const envSchema = databaseEnvSchema.extend({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  API_PORT: z.coerce.number().int().default(3000),
  /**
   * Öffentliche Adresse von Missal. Web-App und API laufen unter derselben Adresse,
   * die API unter /api (lokal über den Proxy des Angular-Dev-Servers, ADR 0002).
   */
  WEB_ORIGIN: z.url().default('http://localhost:4200'),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must have at least 32 characters'),
  /** smtp: echter Versand (Mailpit lokal), log: nur ins Log, memory: für Tests */
  MAIL_TRANSPORT: z.enum(['smtp', 'log', 'memory']).default('log'),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('Missal <no-reply@missal.local>'),
  RATE_LIMIT_ENABLED: bool.default(true),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),
  INVITATION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  /** Hintergrundaufgaben (Erinnerungen, E-Mail-Versand). In Tests aus. */
  JOBS_ENABLED: bool.default(true),
  /** Ab dieser Stunde (Europe/Berlin) läuft der tägliche Erinnerungslauf. */
  REMINDER_HOUR: z.coerce.number().int().min(0).max(23).default(7),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  ${i.path.join('.')}: ${i.message}`,
    );
    throw new Error(
      `Invalid configuration:\n${lines.join('\n')}\nSee .env.example.`,
    );
  }
  return result.data;
}
