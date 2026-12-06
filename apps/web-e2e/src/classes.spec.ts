import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { signInAdmin } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

/**
 * Schulverwaltung im Browser: Klassenliste importieren (mit Zugangsdaten),
 * Klasse öffnen, Lehrkraft und Elternteil zuordnen, Einstellungen speichern.
 */
test.describe.serial('Schulverwaltung', () => {
  test('Klassenliste per CSV importieren', async ({ page }) => {
    await signInAdmin(page, `admin@${SCHOOL}`);
    await page.goto('/classes');
    await page.getByRole('link', { name: 'Klassenliste importieren' }).click();
    await page.getByTestId('import-file').setInputFiles({
      name: 'klasse-8x.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Vorname;Nachname;Klasse;E-Mail;minderjährig\nKim;Beispiel;8x;;ja\nJo;Probe;8x;;ja\n',
      ),
    });
    await page.getByRole('button', { name: 'Prüfen' }).click();
    await expect(page.getByTestId('import-counts')).toHaveText(
      '2 neue Konten, 0 Einladungen, 0 schon da, 0 Fehler',
    );
    await expect(page.getByText('Neue Klassen: 8x')).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Importieren' }).click();
    await expect(page.getByTestId('import-done')).toContainText(
      '2 Konten angelegt',
    );
    const download = page.waitForEvent('download');
    await page
      .getByRole('button', { name: 'Zugangsdaten herunterladen (CSV)' })
      .click();
    expect((await download).suggestedFilename()).toBe('zugangsdaten.csv');
  });

  test('Klasse: Lehrkraft und Elternteil zuordnen', async ({ page }) => {
    await signInAdmin(page, `admin@${SCHOOL}`);
    await page.goto('/classes');
    await page.getByTestId('classes').getByRole('link', { name: '8x' }).click();
    const students = page.getByTestId('class-students');
    await expect(students).toContainText('Kim Beispiel');
    await expect(students).toContainText('kim.beispiel');

    await page.getByRole('combobox', { name: 'Lehrkraft hinzufügen' }).click();
    await page.getByRole('option').first().click();
    await page.getByRole('button', { name: 'Verknüpfen' }).last().click();
    await expect(page.getByTestId('class-staff')).toContainText(
      'Klassenleitung',
    );

    await page
      .getByRole('button', { name: 'Elternteil verknüpfen' })
      .first()
      .click();
    await page.getByRole('combobox', { name: 'Elternteil' }).click();
    await page.getByRole('option', { name: 'Eva Muster' }).click();
    await page.getByRole('button', { name: 'Verknüpfen' }).first().click();
    await expect(students).toContainText('Eva Muster');
    await expectNoSeriousViolations(page);
  });

  test('Einstellungen speichern', async ({ page }) => {
    await signInAdmin(page, `admin@${SCHOOL}`);
    await page.goto('/settings');
    await page
      .getByLabel('Erinnern so viele Tage vor der Rückgabe (z. B. „3, 1“)')
      .fill('2, 1');
    await page.getByRole('checkbox', { name: 'Geräteausgabe' }).check();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('status')).toHaveText('Gespeichert.');
    await page.reload();
    await expect(
      page.getByLabel('Erinnern so viele Tage vor der Rückgabe (z. B. „3, 1“)'),
    ).toHaveValue('2, 1');
  });
});
