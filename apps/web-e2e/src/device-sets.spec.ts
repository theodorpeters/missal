import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { signInAdmin, unique } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

/** Schul-Admin legt einen Ladewagen an und packt zwei Laptops hinein. */
test('Gerätesatz anlegen und Geräte hinzufügen', async ({ page }) => {
  const name = `Ladewagen ${unique()}`;
  await signInAdmin(page, `admin@${SCHOOL}`);
  await page.goto('/devices');
  await page.getByRole('link', { name: 'Gerätesätze' }).click();
  await expect(page.getByTestId('device-sets')).toContainText('iPad-Koffer 1');
  await expectNoSeriousViolations(page);

  await page.getByLabel('Name').fill(name);
  await page.getByRole('combobox', { name: 'Art' }).click();
  await page.getByRole('option', { name: 'Ladewagen' }).click();
  await page.getByRole('button', { name: 'Anlegen' }).click();

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(
    page.getByText('Noch keine Geräte in diesem Satz.'),
  ).toBeVisible();
  await page.getByTestId('set-device-search').fill('ThinkPad');
  const boxes = page.getByTestId('set-candidates').getByRole('checkbox');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: 'Hinzufügen (2)' }).click();
  await expect(page.getByTestId('set-summary')).toContainText('2 Geräte');
  await expectNoSeriousViolations(page);

  // Das Gerät zeigt, zu welchem Satz es gehört.
  await page.getByTestId('set-devices').getByRole('link').first().click();
  await expect(page.getByTestId('device-set')).toHaveText(name);
});

/** Ganzer Koffer in eine Ausleihe: alle verfügbaren Geräte auf einmal. */
test('Gerätesatz als Einheit zuweisen', async ({ page }) => {
  await signInAdmin(page, `admin@${SCHOOL}`);
  await page.goto('/loans/new');
  await page.getByRole('combobox', { name: 'Welche Art Gerät?' }).click();
  await page.getByRole('option', { name: 'Tablet' }).click();
  await page.getByRole('button', { name: 'Antrag stellen' }).click();
  await expect(page.getByTestId('loan-status')).toHaveText('Beantragt');
  await page.getByRole('button', { name: 'Genehmigen' }).click();
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByTestId('loan-status')).toHaveText('Genehmigt');

  await page.getByRole('button', { name: 'Gerät zuweisen' }).click();
  await page
    .getByRole('combobox', { name: 'Ganzen Gerätesatz zuweisen' })
    .click();
  await page.getByRole('option', { name: /^iPad-Koffer 1/ }).click();
  await expect(page.getByTestId('set-note')).toContainText(
    'aus iPad-Koffer 1 ausgewählt',
  );
  await page.getByRole('button', { name: /^Zuweisen \(\d+\)$/ }).click();
  await expect(page.getByTestId('loan-status')).not.toHaveText('Genehmigt');
  await expect(page.getByText('(aus iPad-Koffer 1)').first()).toBeVisible();
});
