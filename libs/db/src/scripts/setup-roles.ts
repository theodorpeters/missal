/**
 * Legt die Datenbankrollen und die Datenbank an, falls sie fehlen, und setzt die
 * Passwörter aus den Verbindungs-URLs. Braucht DATABASE_ADMIN_URL (Superuser).
 * Im Docker-Setup übernimmt das infra/postgres/init-roles.sh.
 *
 *   pnpm db:roles
 */
import { Client } from 'pg';
import { parseConnection, readDatabaseEnv } from '../env';

const quoteIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;
const quoteLiteral = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function setupRoles(env = readDatabaseEnv()): Promise<void> {
  if (!env.DATABASE_ADMIN_URL)
    throw new Error('DATABASE_ADMIN_URL is required to create roles.');
  const owner = parseConnection(env.DATABASE_OWNER_URL);
  const runtime = [
    env.DATABASE_APP_URL,
    env.DATABASE_AUTH_URL,
    env.DATABASE_PLATFORM_URL,
  ].map(parseConnection);

  const admin = new Client({ connectionString: env.DATABASE_ADMIN_URL });
  await admin.connect();
  try {
    for (const role of [owner, ...runtime]) {
      const exists = await admin.query(
        'select 1 from pg_roles where rolname = $1',
        [role.user],
      );
      const verb = exists.rowCount ? 'ALTER' : 'CREATE';
      const attrs =
        role === owner
          ? 'LOGIN'
          : 'LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE';
      await admin.query(
        `${verb} ROLE ${quoteIdent(role.user)} WITH ${attrs} PASSWORD ${quoteLiteral(role.password)}`,
      );
    }
    const db = await admin.query(
      'select 1 from pg_database where datname = $1',
      [owner.database],
    );
    if (!db.rowCount) {
      await admin.query(
        `CREATE DATABASE ${quoteIdent(owner.database)} OWNER ${quoteIdent(owner.user)}`,
      );
    }
    for (const role of runtime) {
      await admin.query(
        `GRANT CONNECT ON DATABASE ${quoteIdent(owner.database)} TO ${quoteIdent(role.user)}`,
      );
    }
  } finally {
    await admin.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setupRoles()
    .then(() => console.log('Roles and database are ready.'))
    .catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
