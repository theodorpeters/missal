import { expect, type Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';

/** Passwort aller Demo-Konten aus `pnpm db:seed`. */
export const DEMO_PASSWORD = 'Missal-Demo-2026!';
export const SCHOOL_SLUG = 'ziehenschule-demo';
export const demoEmail = (local: string): string =>
  `${local}@${SCHOOL_SLUG}.test`;

/** Kurzer, pro Lauf eindeutiger Wert für E-Mail-Adressen und Benutzernamen. */
export const unique = (): string =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export async function signInWithEmail(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

export async function signInWithUsername(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await page.goto(
    `/login?school=${SCHOOL_SLUG}&user=${encodeURIComponent(username)}`,
  );
  await expect(page.getByRole('tab', { name: 'Benutzername' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

export async function expectDashboard(
  page: Page,
  givenName: string,
  school = 'Ziehenschule (Demo)',
): Promise<void> {
  await expect(
    page.getByRole('heading', { level: 1, name: `Hallo ${givenName}!` }),
  ).toBeVisible();
  await expect(page.getByTestId('school-name')).toHaveText(school);
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Mein Konto' }).click();
  await page.getByTestId('sign-out').click();
  await expect(page).toHaveURL(/\/login/);
}

/**
 * Richtet beim ersten Login die Zwei-Faktor-Anmeldung ein (Pflicht für Admins)
 * und liefert das Secret und den benutzten Code zurück.
 */
export async function completeTwoFactorSetup(
  page: Page,
  password: string,
): Promise<{ secret: string; code: string }> {
  await expect(page).toHaveURL(/\/setup\/two-factor/);
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Weiter' }).click();
  const secret = (await page.getByTestId('totp-secret').innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]+=*$/);
  const code = totpCode(secret);
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(
    page.getByText('Fertig, die Zwei-Faktor-Anmeldung ist aktiv.'),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Notfall-Codes' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Weiter zu Missal' }).click();
  return { secret, code };
}

/**
 * Ein Code, der sich vom zuletzt benutzten unterscheidet. Wartet notfalls auf
 * das nächste 30-Sekunden-Fenster, damit kein Code zweimal verwendet wird.
 */
export async function freshTotpCode(
  secret: string,
  used: string,
): Promise<string> {
  let code = totpCode(secret);
  while (code === used) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    code = totpCode(secret);
  }
  return code;
}

/** Erzeugt den aktuellen 6-stelligen Code wie eine Authenticator-App. */
export function totpCode(base32Secret: string): string {
  return new TOTP({
    secret: Secret.fromBase32(base32Secret),
    digits: 6,
    period: 30,
  }).generate();
}
