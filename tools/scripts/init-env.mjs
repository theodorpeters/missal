#!/usr/bin/env node
/**
 * Legt .env aus .env.example an und füllt alle Secrets mit Zufallswerten.
 *
 *   pnpm env:init            # bricht ab, wenn .env schon existiert
 *   pnpm env:init --force    # überschreibt .env
 *
 * Die Datenbank-Passwörter bleiben die Entwicklungswerte aus .env.example,
 * weil sie zu compose.yaml und `pnpm db:roles` passen müssen.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const target = join(root, '.env');
const force = process.argv.includes('--force');

if (existsSync(target) && !force) {
  console.error('.env gibt es schon. Mit --force überschreiben.');
  process.exit(1);
}

const hex = (bytes) => randomBytes(bytes).toString('hex');
const generated = {
  BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
  GARAGE_RPC_SECRET: hex(32),
  GARAGE_ADMIN_TOKEN: randomBytes(32).toString('base64url'),
  // Garage erwartet Schlüssel-IDs der Form GK + 24 Hex-Zeichen und 64 Hex-Zeichen als Secret.
  S3_ACCESS_KEY_ID: `GK${hex(12)}`,
  S3_SECRET_ACCESS_KEY: hex(32),
};

let content = readFileSync(join(root, '.env.example'), 'utf8');
for (const [key, value] of Object.entries(generated)) {
  const line = new RegExp(`^${key}=.*$`, 'm');
  if (!line.test(content)) throw new Error(`${key} fehlt in .env.example`);
  content = content.replace(line, `${key}=${value}`);
}
writeFileSync(target, content, { mode: 0o600 });
console.log(
  '.env angelegt. Secrets sind zufällig erzeugt und bleiben auf diesem Rechner.',
);
