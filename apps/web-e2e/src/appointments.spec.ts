import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { DEMO_PASSWORD, signInAdmin, signInWithEmail } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

function berlin(date: Date): { day: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return {
    day: `${p['year']}-${p['month']}-${p['day']}`,
    hour: Number(p['hour']),
  };
}

/** Erstes Zeitfenster einer täglichen Sprechzeit um 11 Uhr: heute oder morgen. */
function firstSlotDay(): string {
  const now = berlin(new Date());
  return now.hour < 11
    ? now.day
    : berlin(new Date(Date.now() + 86_400_000)).day;
}

function inTwoWeeks(): string {
  const d = new Date(Date.now() + 14 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Termine im Browser: Geräteausgabe legt Sprechzeiten an, Schüler bucht zur
 * Abholung, Geräteausgabe hakt in der Tagesliste „erschienen“ ab.
 */
test.describe.serial('Termine', () => {
  let loanPath = '';

  test('Geräteausgabe legt eine Sprechzeit an', async ({ page }) => {
    await signInWithEmail(page, `ausgabe@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto('/appointments');
    await page.getByRole('link', { name: 'Sprechzeiten' }).click();
    for (const day of ['Mo', 'Mi', 'Fr', 'Sa', 'So']) {
      await page.getByRole('checkbox', { name: day, exact: true }).check();
    }
    await page.getByLabel('Beginn (HH:MM)').fill('11:00');
    await page.getByLabel('Plätze je Termin').fill('2');
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Anlegen' }).click();
    await expect(page.getByRole('status')).toHaveText('Sprechzeit angelegt.');
    await expect(page.getByTestId('series')).toContainText('11:00');
  });

  test('Ausleihe bis „abholbereit“', async ({ browser }) => {
    const student = await browser.newPage();
    await signInWithEmail(student, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(student.getByTestId('school-name')).toBeVisible();
    await student.goto('/loans/new');
    await student.getByRole('combobox', { name: 'Welche Art Gerät?' }).click();
    await student.getByRole('option', { name: 'Tablet' }).click();
    await student.getByRole('radio', { name: 'Kurzfristig' }).check();
    await student.getByLabel('Rückgabe bis').fill(inTwoWeeks());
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
    await admin.getByRole('button', { name: 'Gerät zuweisen' }).click();
    await admin
      .getByTestId('device-candidates')
      .getByRole('checkbox')
      .first()
      .check();
    await admin.getByRole('button', { name: 'Zuweisen (1)' }).click();
    await expect(admin.getByTestId('loan-status')).toHaveText('Abholbereit');
    await admin.close();
  });

  test('Schüler bucht einen Termin zur Abholung', async ({ page }) => {
    await signInWithEmail(page, `schueler@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto(loanPath);
    await page.getByRole('link', { name: 'Termin buchen' }).click();
    await page.getByTestId('slots').first().getByRole('button').first().click();
    await expect(page.getByRole('status')).toContainText('Gebucht:');
    await expect(page.getByTestId('my-appointments')).toContainText('11:00');
    await expectNoSeriousViolations(page);
  });

  test('Geräteausgabe hakt in der Tagesliste ab', async ({ page }) => {
    await signInWithEmail(page, `ausgabe@${SCHOOL}`, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toBeVisible();
    await page.goto(`/appointments/day?date=${firstSlotDay()}`);
    const slots = page.getByTestId('day-slots');
    await expect(slots).toContainText('Sam Schüler');
    await expectNoSeriousViolations(page);
    await slots.getByRole('button', { name: 'Erschienen' }).first().click();
    await expect(slots).toContainText('Sam Schüler · Erschienen');
  });
});
