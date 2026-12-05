import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  DEMO_PASSWORD,
  demoEmail,
  expectDashboard,
  signInWithEmail,
} from './support/missal';

/** Prüft eine Seite mit axe auf WCAG 2.1 A/AA; schwere Verstöße lassen den Test scheitern. */
async function expectNoSeriousViolations(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = result.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}×)`)).toEqual(
    [],
  );
}

test.describe('Barrierefreiheit', () => {
  test('Login-Seite', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Anmelden' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('Startseite und Personen (Lehrkraft)', async ({ page }) => {
    await signInWithEmail(page, demoEmail('lehrkraft'), DEMO_PASSWORD);
    await expectDashboard(page, 'Lena');
    await expectNoSeriousViolations(page);
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Personen' })
      .click();
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('Geräteliste und Gerätedetails (Geräteausgabe)', async ({ page }) => {
    await signInWithEmail(page, demoEmail('ausgabe'), DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto('/devices');
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('link', { name: 'ZIE-0001' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'ZIE-0001' }),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('Ausleihen (Schüler) mit Antragsformular', async ({ page }) => {
    await signInWithEmail(page, demoEmail('schueler'), DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto('/loans');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ausleihen' }),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('link', { name: 'Ausleihe beantragen' }).click();
    await expect(
      page.getByRole('button', { name: 'Antrag stellen' }),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('dunkles Design', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Anmelden' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});
