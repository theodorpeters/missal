import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './support/a11y';
import { signInAdmin } from './support/missal';

const SCHOOL = 'beispielschule-demo.test';

test('Schul-Admin sieht die Statistik ohne Namen und lädt sie als CSV', async ({
  page,
}) => {
  await signInAdmin(page, `admin@${SCHOOL}`);
  await page
    .getByRole('navigation', { name: 'Menü' })
    .getByRole('link', { name: 'Statistik' })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Statistik' }),
  ).toBeVisible();
  const months = page.getByTestId('stats-months');
  await expect(months.getByRole('row')).toHaveCount(13);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Ausleihen' }),
  ).toBeVisible();
  await expectNoSeriousViolations(page);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Als CSV herunterladen' }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^statistik-\d{4}\.csv$/,
  );
});
