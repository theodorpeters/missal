import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { workspaceRoot } from '@nx/devkit';
import type { FullConfig } from '@playwright/test';

/**
 * Setzt die Demo-Datenbank zurück und wartet, bis die API über den
 * Web-Proxy antwortet. Ohne Reset wären die Tests nicht wiederholbar
 * (z. B. hat der Schul-Admin nach dem ersten Lauf schon 2FA).
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  if (process.env['E2E_SKIP_DB_RESET'] !== '1') {
    execSync('pnpm exec nx run db:reset --skip-nx-cache', {
      cwd: workspaceRoot,
      stdio: 'inherit',
    });
    // Gespeicherte 2FA-Secrets gehören zur alten Datenbank.
    rmSync(join(workspaceRoot, 'dist/.playwright/totp-secrets.json'), {
      force: true,
    });
  }
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:4200';
  await waitForHealth(`${baseURL}/api/health`, 120_000);
}

async function waitForHealth(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`API not reachable at ${url}: ${lastError}`);
}
