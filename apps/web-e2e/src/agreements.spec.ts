import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { DEMO_PASSWORD, signInAdmin, signInWithEmail } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

/** Zeichnet eine Zickzack-Linie ins Unterschriftenfeld. */
async function drawSignature(page: Page): Promise<void> {
  const box = await page.getByTestId('signature-pad').boundingBox();
  if (!box) throw new Error('Unterschriftenfeld nicht sichtbar');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 30, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(box.x + 30 + i * 25, y + (i % 2 ? -20 : 20));
  }
  await page.mouse.up();
}

/**
 * Leihvertrag im Browser: Schul-Admin veröffentlicht die Vorlage, Schüler
 * beantragt, Geräteausgabe weist zu, Schüler unterschreibt am Bildschirm.
 * Beispielschule: Dort ist der Admin schon mit 2FA eingerichtet (signInAdmin);
 * loans.spec.ts nutzt kurzfristige Ausleihen und braucht deshalb keinen Vertrag.
 */
test.describe.serial('Leihvertrag im Browser', () => {
  let loanPath = '';

  test('Schul-Admin veröffentlicht die Vertragsvorlage', async ({ page }) => {
    await signInAdmin(page, `admin@${SCHOOL}`);
    await page.goto('/loans');
    await page.getByRole('link', { name: 'Vertragsvorlage' }).click();
    await expect(page.getByTestId('template-current')).toContainText(
      'Noch keine Vorlage',
    );
    // Der Beispieltext ist vorausgefüllt, die Vorschau zeigt ihn ausgefüllt.
    await expect(page.getByTestId('template-preview')).toContainText(
      'Zwischen der Beispielschule (Demo) und Kim Beispiel, Klasse 7b',
    );
    await page.getByRole('button', { name: '{{date}}' }).click();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Veröffentlichen' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Fassung 1 ist veröffentlicht',
    );
    await expect(page.getByTestId('template-current')).toContainText(
      'Aktuell gilt Fassung 1',
    );
  });

  test('Schüler beantragt, Admin genehmigt', async ({ browser }) => {
    const student = await browser.newPage();
    await signInWithEmail(student, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(student.getByTestId('school-name')).toBeVisible();
    await student.goto('/loans/new');
    await student.getByRole('combobox', { name: 'Welche Art Gerät?' }).click();
    await student.getByRole('option', { name: 'Tablet' }).click();
    await student.getByRole('button', { name: 'Antrag stellen' }).click();
    await expect(student.getByTestId('loan-status')).toHaveText('Beantragt');
    loanPath = new URL(student.url()).pathname;
    await student.close();

    const admin = await browser.newPage();
    await signInAdmin(admin, `admin@${SCHOOL}`);
    await admin.goto(loanPath);
    await admin.getByRole('button', { name: 'Genehmigen' }).click();
    await admin.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(admin.getByTestId('loan-status')).toHaveText('Genehmigt');
    await admin.close();
  });

  test('nach dem Zuweisen wartet die Ausleihe auf Unterschrift', async ({
    page,
  }) => {
    await signInWithEmail(page, `ausgabe@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto(loanPath);
    await page.getByRole('button', { name: 'Gerät zuweisen' }).click();
    await page
      .getByTestId('device-candidates')
      .getByRole('checkbox')
      .first()
      .check();
    await page.getByRole('button', { name: 'Zuweisen (1)' }).click();
    await expect(page.getByTestId('loan-status')).toHaveText(
      'Wartet auf Unterschrift',
    );
    await expect(page.getByTestId('agreement-text')).toContainText(
      'und Sam Schüler, Klasse',
    );
    await expect(page.getByTestId('agreement-signers')).toContainText(
      'Ausleihende Person: fehlt noch',
    );
    // Vor Ort oder auf Papier unterschreiben lassen wäre möglich.
    await expect(
      page.getByRole('button', { name: 'Zum Ausdrucken herunterladen' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Auf Papier unterschreiben lassen' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Sam Schüler hier unterschreiben lassen',
      }),
    ).toBeVisible();
  });

  test('Schüler unterschreibt am Bildschirm', async ({ page }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto(loanPath);
    await page.getByRole('button', { name: 'Vertrag unterschreiben' }).click();
    const sign = page.getByRole('button', {
      name: 'Unterschreiben',
      exact: true,
    });
    await expect(sign).toBeDisabled();
    await page.getByTestId('agreement-read').getByRole('checkbox').check();

    await drawSignature(page);
    await expectNoSeriousViolations(page);

    await sign.click();
    await expect(page.getByTestId('loan-status')).toHaveText('Abholbereit');
    await expect(page.getByTestId('agreement-signers')).toContainText(
      'unterschrieben von Sam Schüler',
    );
    await expect(page.getByTestId('loan-history')).toContainText(
      'Alle Unterschriften da',
    );

    // Der fertige Vertrag lässt sich als PDF herunterladen.
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Vertrag herunterladen' }).click();
    expect((await download).suggestedFilename()).toMatch(
      /^leihvertrag-[0-9a-f]{8}\.pdf$/,
    );
  });
});
