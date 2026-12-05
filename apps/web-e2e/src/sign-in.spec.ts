import { expect, test } from '@playwright/test';
import {
  DEMO_PASSWORD,
  demoEmail,
  expectDashboard,
  signInWithEmail,
  signInWithUsername,
  signOut,
} from './support/missal';

test.describe('Anmeldung', () => {
  test('Lehrkraft meldet sich mit E-Mail an und wieder ab', async ({
    page,
  }) => {
    await signInWithEmail(page, demoEmail('lehrkraft'), DEMO_PASSWORD);
    await expectDashboard(page, 'Lena');
    await expect(page.getByTestId('card-classDevices')).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Menü' });
    await expect(nav.getByRole('link', { name: 'Personen' })).toBeVisible();
    // Einstellungen sind nur für Schul-Admins.
    await expect(nav.getByRole('link', { name: 'Einstellungen' })).toHaveCount(
      0,
    );

    await signOut(page);
    await page.goto('/people');
    await expect(page).toHaveURL(/\/login/);
  });

  test('falsches Passwort zeigt eine verständliche Meldung', async ({
    page,
  }) => {
    await signInWithEmail(page, demoEmail('schueler'), 'falsches-passwort');
    await expect(page.getByRole('alert')).toHaveText(
      'Die Anmeldedaten stimmen nicht. Bitte prüfe sie.',
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test('Schüler ohne E-Mail meldet sich mit Schulkürzel und Benutzername an', async ({
    page,
  }) => {
    await signInWithUsername(page, 'max.m', DEMO_PASSWORD);
    await expectDashboard(page, 'Max');
    await expect(page.getByTestId('card-myDevices')).toBeVisible();
    // Schülerinnen und Schüler sehen keine Personenverwaltung.
    await expect(
      page
        .getByRole('navigation', { name: 'Menü' })
        .getByRole('link', { name: 'Personen' }),
    ).toHaveCount(0);
  });

  test('Person an zwei Schulen wählt eine Schule und wechselt sie', async ({
    page,
  }) => {
    await signInWithEmail(page, 'springer@missal.test', DEMO_PASSWORD);
    await expect(page).toHaveURL(/\/select-school/);
    await page.getByRole('button', { name: /Ziehenschule \(Demo\)/ }).click();
    await expectDashboard(page, 'Sam');
    // Hier Lehrkraft: keine Übersicht über den Gerätebestand.
    await expect(page.getByTestId('card-devicesAvailable')).toHaveCount(0);

    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('menuitem', { name: 'Schule wechseln' }).click();
    await page.getByRole('button', { name: /Beispielschule \(Demo\)/ }).click();
    await expectDashboard(page, 'Sam', 'Beispielschule (Demo)');
    // Dort Geräteausgabe: sieht den Bestand.
    await expect(page.getByTestId('card-devicesAvailable')).toBeVisible();

    // Die Wahl bleibt beim Neuladen erhalten.
    await page.reload();
    await expectDashboard(page, 'Sam', 'Beispielschule (Demo)');
  });

  test('Bereiche aus Phase 1 zeigen einen freundlichen Platzhalter', async ({
    page,
  }) => {
    await signInWithEmail(page, demoEmail('lehrkraft'), DEMO_PASSWORD);
    await expectDashboard(page, 'Lena');
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Geräte' })
      .click();
    await expect(page.getByText('Noch nicht da')).toBeVisible();
  });

  test('Sprache lässt sich auf Englisch umstellen', async ({ page }) => {
    await signInWithEmail(page, demoEmail('eltern'), DEMO_PASSWORD);
    await expectDashboard(page, 'Eva');
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('menuitem', { name: /Sprache/ }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Hello Eva!' }),
    ).toBeVisible();
    // Zurückstellen, damit andere Tests deutsche Texte sehen.
    await page.getByRole('button', { name: 'My account' }).click();
    await page.getByRole('menuitem', { name: /Language/ }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Hallo Eva!' }),
    ).toBeVisible();
  });
});
