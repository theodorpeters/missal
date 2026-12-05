import { expect, test } from '@playwright/test';
import {
  DEMO_PASSWORD,
  completeTwoFactorSetup,
  signInWithEmail,
  unique,
} from './support/missal';

test('Plattform-Admin richtet 2FA ein und legt eine Schule an', async ({
  page,
}) => {
  const id = unique();
  await signInWithEmail(page, 'plattform@missal.test', DEMO_PASSWORD);
  await completeTwoFactorSetup(page, DEMO_PASSWORD);

  // Ohne eigene Schule landet der Plattform-Admin direkt in der Schulverwaltung.
  await expect(page).toHaveURL(/\/platform/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Schulen auf der Plattform' }),
  ).toBeVisible();
  await expect(page.getByText('Ziehenschule (Demo)')).toBeVisible();

  const name = `Testschule ${id}`;
  await page.getByLabel('Name der Schule').fill(name);
  await page.getByLabel('Schulkürzel').fill(`test-${id}`);
  await page.getByLabel('Ort').fill('Frankfurt am Main');
  await page
    .getByLabel('E-Mail des ersten Schul-Admins')
    .fill(`leitung.${id}@example.test`);
  await page.getByRole('button', { name: 'Schule anlegen' }).click();

  await expect(page.getByRole('status')).toHaveText(
    'Schule angelegt. Die Einladung an den Schul-Admin ist verschickt.',
  );
  await expect(page.getByText(name)).toBeVisible();
});
