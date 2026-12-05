import { expect, test } from '@playwright/test';
import {
  DEMO_PASSWORD,
  signInAdmin,
  signInWithEmail,
  unique,
} from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

function inTwoWeeks(): string {
  const d = new Date(Date.now() + 14 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Ausleihe einmal komplett im Browser: Schüler beantragt, Schul-Admin genehmigt,
 * Geräteausgabe weist zu, gibt aus und nimmt zurück. Beispielschule, damit die
 * Tests der Ziehenschule unberührt bleiben.
 */
test.describe.serial('Ausleihe im Browser', () => {
  const id = unique();
  let loanPath = '';
  let inventoryNumber = '';

  test('Schüler beantragt ein Tablet', async ({ page }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toHaveText(
      'Beispielschule (Demo)',
    );
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Ausleihen' })
      .click();
    await page.getByRole('link', { name: 'Ausleihe beantragen' }).click();
    await page.getByRole('combobox', { name: 'Welche Art Gerät?' }).click();
    await page.getByRole('option', { name: 'Tablet' }).click();
    // Kurzfristig: läuft ohne Vertrag, auch wenn agreements.spec.ts in dieser
    // Schule eine Vertragsvorlage veröffentlicht.
    await page.getByRole('radio', { name: 'Kurzfristig' }).check();
    await page.getByLabel('Rückgabe bis').fill(inTwoWeeks());
    await page.getByLabel('Wofür? (optional)').fill(`Projektwoche ${id}`);
    await page.getByRole('button', { name: 'Antrag stellen' }).click();

    await expect(page.getByTestId('loan-status')).toHaveText('Beantragt');
    await expect(page.getByText(`Projektwoche ${id}`)).toBeVisible();
    loanPath = new URL(page.url()).pathname;
    expect(loanPath).toMatch(/^\/loans\/[0-9a-f-]+$/);
  });

  test('Schul-Admin genehmigt', async ({ page }) => {
    await signInAdmin(page, `admin@${SCHOOL}`);
    await page.goto('/loans');
    await page.getByRole('link', { name: 'Sam Schüler' }).first().click();
    await page.goto(loanPath);
    await page.getByRole('button', { name: 'Genehmigen' }).click();
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByTestId('loan-status')).toHaveText('Genehmigt');
    await expect(page.getByTestId('loan-history')).toContainText('Genehmigt');
  });

  test('Geräteausgabe weist ein Gerät zu, gibt es aus und nimmt es zurück', async ({
    page,
  }) => {
    await signInWithEmail(page, `ausgabe@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toHaveText(
      'Beispielschule (Demo)',
    );
    await page.goto(loanPath);

    await page.getByRole('button', { name: 'Gerät zuweisen' }).click();
    const candidate = page
      .getByTestId('device-candidates')
      .getByRole('checkbox')
      .first();
    inventoryNumber = (
      (
        await page
          .getByTestId('device-candidates')
          .locator('li')
          .first()
          .innerText()
      ).split(' · ')[0] ?? ''
    ).trim();
    await candidate.check();
    await page.getByRole('button', { name: 'Zuweisen (1)' }).click();
    await expect(page.getByTestId('loan-status')).toHaveText('Abholbereit');

    await page.getByRole('button', { name: 'Ausgeben' }).click();
    await page.getByRole('button', { name: 'Ausgeben' }).click();
    await expect(page.getByTestId('loan-status')).toHaveText('Ausgeliehen');
    await expect(page.getByTestId('protocol-issue')).toContainText(
      'Gina Ausgabe',
    );

    // Die Geräteseite zeigt, bei wem das Gerät ist.
    await page.getByRole('link', { name: inventoryNumber }).click();
    await expect(page.getByTestId('device-status')).toHaveText('Ausgeliehen');
    await expect(page.getByTestId('current-loan')).toContainText(
      'Ausgeliehen an Sam Schüler',
    );
    await page.getByTestId('current-loan').getByRole('link').click();

    await page.getByRole('button', { name: 'Zurücknehmen' }).click();
    await page.getByLabel('Notizen (optional)').fill('Alles da');
    await page.getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(page.getByTestId('loan-status')).toHaveText('Abgeschlossen');
    await expect(page.getByTestId('protocol-return')).toContainText('Alles da');
  });

  test('Schüler findet die abgeschlossene Ausleihe', async ({ page }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toHaveText(
      'Beispielschule (Demo)',
    );
    await page.goto('/loans?group=done');
    await page.getByRole('link', { name: 'Sam Schüler' }).first().click();
    await expect(page.getByTestId('loan-status')).toHaveText('Abgeschlossen');
    await expect(page.getByText(inventoryNumber)).toBeVisible();
    await expect(
      page.getByText('Hier ist gerade nichts zu tun.'),
    ).toBeVisible();
  });
});
