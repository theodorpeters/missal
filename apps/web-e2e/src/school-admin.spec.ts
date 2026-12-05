import { expect, test, type Browser } from '@playwright/test';
import {
  DEMO_PASSWORD,
  demoEmail,
  expectDashboard,
  signInWithEmail,
  signInWithUsername,
  completeTwoFactorSetup,
  freshTotpCode,
  signOut,
  unique,
} from './support/missal';

/**
 * Der wichtigste Ablauf von Phase 0 am Stück: Schul-Admin richtet beim ersten
 * Login die Zwei-Faktor-Anmeldung ein, lädt eine Lehrkraft ein und legt ein
 * Konto ohne E-Mail an. Beide neuen Personen melden sich danach selbst an.
 */
test('Schul-Admin: 2FA einrichten, Lehrkraft einladen, Konto ohne E-Mail anlegen', async ({
  page,
  browser,
}) => {
  const id = unique();

  let twoFactor = { secret: '', code: '' };

  await test.step('erster Login erzwingt die Zwei-Faktor-Einrichtung', async () => {
    await signInWithEmail(page, demoEmail('admin'), DEMO_PASSWORD);
    twoFactor = await completeTwoFactorSetup(page, DEMO_PASSWORD);
    await expectDashboard(page, 'Alex');
    await expect(page.getByTestId('card-members')).toBeVisible();
  });

  await test.step('nächster Login fragt nach dem Code aus der App', async () => {
    await signOut(page);
    await signInWithEmail(page, demoEmail('admin'), DEMO_PASSWORD);
    await expect(page).toHaveURL(/\/login\/two-factor/);
    await page.getByLabel('Code').fill('000000');
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page
      .getByLabel('Code')
      .fill(await freshTotpCode(twoFactor.secret, twoFactor.code));
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expectDashboard(page, 'Alex');
  });

  const teacher = {
    givenName: 'Tara',
    familyName: `Test-${id}`,
    email: `tara.${id}@example.test`,
    password: 'Lehrkraft-Passwort-1',
  };

  await test.step('Lehrkraft per Link einladen', async () => {
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Personen' })
      .click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Personen' }),
    ).toBeVisible();

    // „Lehrkraft“ ist vorausgewählt, die häufigste Einladung.
    await page.getByRole('combobox', { name: 'Rollen' }).click();
    await expect(
      page.getByRole('option', { name: 'Lehrkraft' }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('option', { name: 'Geräteausgabe' }),
    ).toHaveAttribute('aria-selected', 'false');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Einladung erstellen' }).click();

    const link = (await page.getByTestId('invitation-link').innerText()).trim();
    expect(link).toMatch(/\/invite\/[\w-]+$/);
    await expect(
      page.getByRole('heading', { name: 'Offene Einladungen' }),
    ).toBeVisible();

    await withFreshPage(browser, async (guest) => {
      await guest.goto(new URL(link).pathname);
      await expect(
        guest.getByText(
          'Du bist eingeladen, Missal an der Schule Ziehenschule (Demo) zu nutzen.',
        ),
      ).toBeVisible();
      await guest.getByLabel('Vorname').fill(teacher.givenName);
      await guest.getByLabel('Nachname').fill(teacher.familyName);
      await guest.getByLabel('E-Mail-Adresse').fill(teacher.email);
      await guest.getByLabel('Passwort').fill(teacher.password);
      await guest.getByRole('button', { name: 'Einladung annehmen' }).click();
      await expect(
        guest.getByText('Geschafft! Du kannst dich jetzt anmelden.'),
      ).toBeVisible();

      await signInWithEmail(guest, teacher.email, teacher.password);
      await expectDashboard(guest, teacher.givenName);
    });
  });

  const username = `e2e.${id}`;
  let startPassword = '';

  await test.step('Konto ohne E-Mail anlegen und Login-Karte erhalten', async () => {
    await page.getByLabel('Vorname').fill('Kim');
    await page.getByLabel('Nachname').fill(`Klein-${id}`);
    await page.getByLabel('Benutzername').fill(username);
    await page.getByRole('button', { name: 'Konto anlegen' }).click();

    const card = page.getByRole('status', { name: 'Login-Karte' });
    await expect(card).toContainText(username);
    startPassword = (
      await page.getByTestId('start-password').innerText()
    ).trim();
    expect(startPassword.length).toBeGreaterThanOrEqual(10);
  });

  await test.step('Schüler muss das Startpasswort beim ersten Login ersetzen', async () => {
    await withFreshPage(browser, async (student) => {
      await signInWithUsername(student, username, startPassword);
      await expect(student).toHaveURL(/\/password/);
      await student.getByLabel('Aktuelles Passwort').fill(startPassword);
      await student
        .getByLabel('Neues Passwort', { exact: true })
        .fill('Mein-eigenes-Passwort-7');
      await student
        .getByLabel('Neues Passwort wiederholen')
        .fill('Mein-eigenes-Passwort-7');
      await student.getByRole('button', { name: 'Passwort speichern' }).click();
      await expectDashboard(student, 'Kim');
    });
  });

  await test.step('neue Personen stehen in der Mitgliederliste', async () => {
    await page.reload();
    const table = page.getByRole('table');
    await expect(
      table.getByRole('row', { name: new RegExp(teacher.familyName) }),
    ).toContainText('Lehrkraft');
    await expect(
      table.getByRole('row', { name: new RegExp(`Klein-${id}`) }),
    ).toContainText(username);
  });
});

async function withFreshPage(
  browser: Browser,
  fn: (page: import('@playwright/test').Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext();
  try {
    await fn(await context.newPage());
  } finally {
    await context.close();
  }
}
