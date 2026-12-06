import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { DEMO_PASSWORD, signInWithEmail, unique } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';
/** Kleines PNG (16 × 8 Pixel) als „Foto“. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAAAAADVHSBLAAAAk0lEQVR4AQGIAHf/AAD/////AP////8A/////wAA/////wD/////AP////8A/wD///8A/////wD/////AP//AP//AP////8A/////wD///8A/wD/////AP////8A/////wAA/////wD/////AP////8AAP////8A/////wD/////AP8A////AP////8A/////wD//+MSZZvJ9RsjAAAAAElFTkSuQmCC',
  'base64',
);

/**
 * Problemmeldung im Browser: Schüler meldet mit Foto, Geräteausgabe übernimmt,
 * schreibt intern und öffentlich, löst; Schüler sieht die Antwort und schließt.
 */
test.describe.serial('Problemmeldung', () => {
  const title = `Akku hält nicht ${unique()}`;
  let path = '';

  test('Schüler meldet ein Problem mit Foto', async ({ page }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto('/tickets');
    await page.getByRole('link', { name: 'Problem melden' }).click();
    await page.getByRole('combobox', { name: 'Was ist los?' }).click();
    await page.getByRole('option', { name: 'Akku oder Laden' }).click();
    await page.getByLabel('Kurz beschrieben').fill(title);
    await page.getByRole('radio', { name: 'Ja' }).check();
    await page.getByTestId('ticket-photos').setInputFiles({
      name: 'akku.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.getByText('1 Foto(s) ausgewählt')).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Meldung senden' }).click();

    await expect(page.getByRole('status')).toContainText('ist angekommen');
    await expect(page.getByTestId('ticket-status')).toHaveText('Neu');
    await expect(
      page.getByTestId('ticket-photos').getByRole('img', { name: 'Foto 1' }),
    ).toBeVisible();
    path = new URL(page.url()).pathname;
    await expectNoSeriousViolations(page);
  });

  test('Geräteausgabe übernimmt, schreibt und löst', async ({ page }) => {
    await signInWithEmail(page, `ausgabe@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto('/tickets');
    await page.getByRole('link', { name: title }).click();
    await page.getByRole('button', { name: 'Übernehmen' }).click();
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByTestId('ticket-status')).toHaveText('Wird geprüft');

    await page.getByLabel('Nachricht schreiben').fill('Akku tauschen lassen.');
    await page.getByRole('checkbox', { name: /Nur intern/ }).check();
    await page.getByRole('button', { name: 'Senden' }).click();
    // Erst weiter, wenn die interne Notiz angekommen ist (Formular wird geleert).
    await expect(page.getByTestId('ticket-comments')).toContainText(
      'Akku tauschen lassen.',
    );
    await page
      .getByLabel('Nachricht schreiben')
      .fill('Komm morgen in der Pause vorbei.');
    await page.getByRole('button', { name: 'Senden' }).click();
    await expect(page.getByTestId('ticket-comments')).toContainText(
      'Komm morgen in der Pause vorbei.',
    );

    await page.getByRole('button', { name: 'Als gelöst markieren' }).click();
    await page
      .getByLabel('Nachricht dazu (optional)')
      .fill('Neuer Akku ist drin.');
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByTestId('ticket-status')).toHaveText('Gelöst');
    await expectNoSeriousViolations(page);
  });

  test('Schüler sieht die Antwort, nicht die interne Notiz, und schließt', async ({
    page,
  }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto(path);
    const comments = page.getByTestId('ticket-comments');
    await expect(comments).toContainText('Neuer Akku ist drin.');
    await expect(comments).not.toContainText('Akku tauschen lassen.');
    await page.getByRole('button', { name: 'Schließen' }).click();
    await page.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByTestId('ticket-status')).toHaveText('Geschlossen');
    await expect(page.getByTestId('ticket-history')).toContainText('Gelöst');
  });
});
