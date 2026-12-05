import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  completeTwoFactorSetup,
  DEMO_PASSWORD,
  demoEmail,
  signInWithEmail,
  unique,
} from './support/missal';

/**
 * Inventar im Browser. Der Schul-Admin der Beispielschule pflegt das Inventar
 * (andere Tests nutzen die Ziehenschule), die Geräteausgabe der Ziehenschule
 * sucht, druckt Etiketten und scannt.
 */
test.describe.serial('Inventar: Schul-Admin pflegt Geräte', () => {
  let page: Page;
  const id = unique();
  const inventoryNumber = `E2E-${id}`;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    page = await browser.newPage({ locale: 'de-DE' });
    await signInWithEmail(
      page,
      'admin@beispielschule-demo.test',
      DEMO_PASSWORD,
    );
    await completeTwoFactorSetup(page, DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toHaveText(
      'Beispielschule (Demo)',
    );
  });
  test.afterAll(async () => {
    await page?.close();
  });

  test('legt ein Modell und einen Standort an', async () => {
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Geräte' })
      .click();
    await page.getByRole('link', { name: 'Modelle und Standorte' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Modelle und Standorte' }),
    ).toBeVisible();

    await page.getByLabel('Hersteller').fill('Acer');
    await page
      .getByLabel('Name', { exact: true })
      .first()
      .fill(`TravelMate ${id}`);
    await page.getByRole('combobox', { name: 'Typ' }).click();
    await page.getByRole('option', { name: 'Laptop' }).click();
    await page.getByRole('button', { name: 'Modell anlegen' }).click();
    await expect(page.getByTestId('model-list')).toContainText(
      `Acer TravelMate ${id}`,
    );

    const locationForm = page.locator('form').nth(1);
    await locationForm.getByLabel('Name', { exact: true }).fill(`Raum ${id}`);
    await page.getByRole('button', { name: 'Standort anlegen' }).click();
    await expect(page.getByTestId('location-list')).toContainText(`Raum ${id}`);
  });

  test('legt ein Gerät an und bearbeitet es', async () => {
    await page.goto('/devices/new');
    await page.getByLabel('Inventarnummer').fill(inventoryNumber);
    await page.getByLabel('Seriennummer').fill(`sn ${id}`);
    await page.getByRole('combobox', { name: 'Modell' }).click();
    await page.getByRole('option', { name: `Acer TravelMate ${id}` }).click();
    await page.getByRole('combobox', { name: 'Standort' }).click();
    await page.getByRole('option', { name: `Raum ${id}` }).click();
    await page.getByLabel('Kaufdatum').fill('01.09.2025');
    await page.getByLabel('Garantie bis').fill('31.08.2025');
    await page.getByRole('button', { name: 'Gerät anlegen' }).click();
    await expect(
      page.getByText('Die Garantie kann nicht vor dem Kauf enden.'),
    ).toBeVisible();
    await page.getByLabel('Garantie bis').fill('31.08.2028');
    await page.getByRole('button', { name: 'Gerät anlegen' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: inventoryNumber }),
    ).toBeVisible();
    await expect(page.getByTestId('device-status')).toHaveText('Verfügbar');
    await expect(page.getByText(`SN${id.toUpperCase()}`)).toBeVisible();
    await expect(page.getByTestId('device-history')).toContainText('Angelegt');
    await expect(page.getByTestId('device-history')).toContainText(
      'Alex Admin',
    );

    await page.getByRole('link', { name: 'Bearbeiten' }).click();
    await expect(page.getByLabel('Kaufdatum')).toHaveValue('01.09.2025');
    await page.getByRole('combobox', { name: 'Zustand' }).click();
    await page.getByRole('option', { name: 'Gebrauchsspuren' }).click();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: inventoryNumber }),
    ).toBeVisible();
    await expect(page.getByTestId('device-history')).toContainText(
      'Zustand: Gut → Gebrauchsspuren',
    );
  });

  test('verwaltet Zubehör', async () => {
    await page.getByLabel('Bezeichnung (optional)').fill('USB-C 65 W');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByText('Ladegerät · USB-C 65 W')).toBeVisible();
    await page.getByRole('button', { name: 'Ladegerät entfernen' }).click();
    await expect(page.getByText('Kein Zubehör erfasst.')).toBeVisible();
    await expect(page.getByTestId('device-history')).toContainText(
      'Zubehör entfernt',
    );
  });

  test('ändert den Status bis zum Ausmustern', async () => {
    await page.getByRole('button', { name: 'Als verloren melden' }).click();
    await expect(page.getByTestId('device-status')).toHaveText('Verloren');
    await page.getByRole('button', { name: 'Wiedergefunden' }).click();
    await expect(page.getByTestId('device-status')).toHaveText('Verfügbar');
    await page.getByRole('button', { name: 'Ausmustern' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'lässt sich nicht rückgängig machen',
    );
    await page
      .getByRole('alert')
      .getByRole('button', { name: 'Ausmustern' })
      .click();
    await expect(page.getByTestId('device-status')).toHaveText('Ausgemustert');
    await expect(page.getByRole('link', { name: 'Bearbeiten' })).toHaveCount(0);
  });

  test('importiert Geräte aus einer CSV-Datei', async () => {
    await page.goto('/devices/import');
    const csv = [
      'Inventarnummer;Seriennummer;Hersteller;Modell;Typ;Standort;Zustand;Kaufdatum;Garantie bis;Notizen',
      `IMP-${id}-1;ISN${id}1;Lenovo;Tab M10 ${id};Tablet;Bibliothek ${id};gut;01.02.2025;01.02.2027;`,
      `IMP-${id}-2;ISN${id}2;Lenovo;Tab M10 ${id};Tablet;Bibliothek ${id};;;;`,
      `IMP-${id}-3;;Lenovo;Tab M10 ${id};Tablet;;;;;`,
    ].join('\r\n');
    await page.getByTestId('csv-input').setInputFiles({
      name: 'geraete.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });
    await expect(page.getByTestId('import-summary')).toHaveText(
      '2 Zeilen sind in Ordnung, 1 haben Fehler. Zeilen mit Fehlern werden übersprungen.',
    );
    await expect(page.getByTestId('import-problems')).toContainText(
      'Seriennummer: Bitte ausfüllen.',
    );
    await expect(
      page.getByText(`Neue Modelle: Lenovo Tab M10 ${id}`),
    ).toBeVisible();
    await page.getByRole('button', { name: '2 Geräte importieren' }).click();
    await expect(page.getByTestId('import-done')).toHaveText(
      '2 Geräte importiert.',
    );

    await page.getByRole('link', { name: 'Zur Geräteliste' }).click();
    await page.getByTestId('device-search').fill(`IMP-${id}`);
    await expect(page.getByRole('row')).toHaveCount(3);
  });

  test('exportiert das Inventar als CSV', async () => {
    await page.goto('/devices');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV-Export' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('missal-geraete.csv');
    const content = await (await file.createReadStream()).toArray();
    const text = Buffer.concat(content).toString('utf8');
    expect(text).toContain('Inventarnummer;Seriennummer;Hersteller;Modell');
    expect(text).toContain(`IMP-${id}-1;ISN${id.toUpperCase()}1;Lenovo`);
  });
});

test.describe('Inventar: Geräteausgabe', () => {
  test.beforeEach(async ({ page }) => {
    await signInWithEmail(page, demoEmail('ausgabe'), DEMO_PASSWORD);
    await expect(page.getByTestId('school-name')).toHaveText(
      'Ziehenschule (Demo)',
    );
  });

  test('filtert, sucht und blättert', async ({ page }) => {
    await page.getByTestId('card-devicesInRepair').click();
    await expect(page).toHaveURL(/status=in_repair/);
    const rows = page.getByRole('row');
    await expect(rows.nth(1)).toContainText('In Reparatur');
    await page.getByRole('option', { name: /^Alle/ }).click();
    await expect(page.getByText('36 Geräte')).toBeVisible();
    await expect(page.getByText('1–25 von 36')).toBeVisible();
    await page.getByRole('button', { name: 'Nächste Seite' }).click();
    await expect(page.getByRole('link', { name: 'ZIE-0036' })).toBeVisible();
    await page.getByTestId('device-search').fill('ZIE-0007');
    await expect(page.getByRole('row')).toHaveCount(2);
    // Die Geräteausgabe darf nicht anlegen oder importieren.
    await expect(page.getByRole('link', { name: 'Neues Gerät' })).toHaveCount(
      0,
    );
    await expect(page.getByRole('button', { name: 'CSV-Export' })).toHaveCount(
      0,
    );
  });

  test('druckt Etiketten für ausgewählte Geräte', async ({ page }) => {
    await page.goto('/devices');
    await page
      .getByRole('checkbox', { name: 'Gerät ZIE-0001 auswählen' })
      .check();
    await page
      .getByRole('checkbox', { name: 'Gerät ZIE-0002 auswählen' })
      .check();
    await page.getByTestId('print-labels').click();
    await expect(
      page.getByRole('heading', { name: 'Etiketten drucken' }),
    ).toBeVisible();
    await expect(page.getByTestId('label')).toHaveCount(2);
    await expect(page.getByTestId('label').first()).toContainText('ZIE-0001');
    await expect(
      page.getByTestId('label').first().locator('img'),
    ).toHaveAttribute('src', /^data:image\/png/);
  });

  test('QR-Scan: Fundseite ohne Anmeldung, Geräteseite für Berechtigte', async ({
    page,
    browser,
  }) => {
    await page.goto('/devices');
    await page.getByRole('link', { name: 'ZIE-0003' }).click();
    const url = (await page.getByTestId('qr-url').innerText()).trim();
    const path = new URL(url).pathname;

    const stranger = await browser.newPage({ locale: 'de-DE' });
    await stranger.goto(path);
    await expect(stranger.getByTestId('found-text')).toHaveText(
      'Dieses Gerät gehört der Ziehenschule (Demo). Bitte gib es im Sekretariat ab. Danke!',
    );
    await expect(stranger.getByText('ZIE-0003')).toHaveCount(0);
    await stranger.goto('/q/AAAAAAAAAAAAAAAAAAAAAA');
    await expect(
      stranger.getByText('Diesen Code kennen wir nicht.', { exact: false }),
    ).toBeVisible();
    await stranger.close();

    await page.goto('/');
    await page.goto(path);
    await expect(
      page.getByRole('heading', { level: 1, name: 'ZIE-0003' }),
    ).toBeVisible();
  });
});
