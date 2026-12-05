import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';

/**
 * Ende-zu-Ende-Tests gegen Web + API + echte Datenbank.
 *
 * - `pnpm e2e` startet `nx run web:serve` (startet die API mit), falls noch
 *   nichts auf Port 4200 läuft. Laufende Dev-Server werden wiederverwendet.
 * - Vor dem Lauf wird die Demo-Datenbank zurückgesetzt (global-setup.ts).
 *   Mit E2E_SKIP_DB_RESET=1 lässt sich das abschalten.
 * - Lokal ohne Playwright-Chromium: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome
 */
const isCI = !!process.env['CI'];
const baseURL = process.env['BASE_URL'] ?? 'http://localhost:4200';
const executablePath =
  process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] || undefined;

export default defineConfig({
  ...nxE2EPreset(import.meta.dirname, { testDir: './src' }),
  // Die Tests teilen sich eine Datenbank und bauen aufeinander auf (Admin richtet 2FA ein).
  fullyParallel: false,
  workers: 1,
  // Der Admin-Ablauf ist lang und wartet beim zweiten Login ggf. auf ein neues
  // 30-Sekunden-Fenster der Authenticator-App.
  timeout: 120_000,
  retries: isCI ? 1 : 0,
  forbidOnly: isCI,
  globalSetup: './src/support/global-setup.ts',
  use: {
    baseURL,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'pnpm exec nx run web:serve',
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 240_000,
    cwd: workspaceRoot,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /mobile\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.ts/,
      use: { ...devices['Pixel 7'], launchOptions: { executablePath } },
    },
  ],
});
