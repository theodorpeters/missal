import { expect, test } from '@playwright/test';
import {
  DEMO_PASSWORD,
  demoEmail,
  expectDashboard,
  signInWithEmail,
} from './support/missal';

test.describe('Smartphone', () => {
  test('Login passt ohne seitliches Scrollen auf den Bildschirm', async ({
    page,
  }) => {
    await page.goto('/login?school=ziehenschule-demo&user=max.m');
    await expect(page.getByRole('button', { name: 'Anmelden' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('Navigation steckt im Menü', async ({ page }) => {
    await signInWithEmail(page, demoEmail('lehrkraft'), DEMO_PASSWORD);
    await expectDashboard(page, 'Lena');
    const nav = page.getByRole('navigation', { name: 'Menü' });
    await expect(nav).toBeHidden();
    await page.getByRole('button', { name: 'Menü' }).click();
    await nav.getByRole('link', { name: 'Personen' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Personen' }),
    ).toBeVisible();
  });
});
