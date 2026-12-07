/**
 * Integrationstests Inventar: Standorte, Modelle, Geräte, Status, Zubehör,
 * Import/Export, Etiketten und QR-Scan – mit Rechten und Mandantentrennung.
 */
import {
  Client,
  createTestApp,
  ORIGIN,
  type TestApp,
} from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
let admin: Client;
let adminB: Client;
let issuer: Client;
let teacher: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  adminB = new Client(t.app);
  await adminB.signInToSchool(`admin@${B}`);
  await adminB.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  teacher = new Client(t.app);
  await teacher.signInToSchool(`lehrkraft@${A}`);
});
afterAll(async () => {
  await t?.close();
});

async function firstModelId(c: Client): Promise<string> {
  const res = await c.get('/api/school/device-models');
  return res.body[0].id;
}

describe('Geräteliste', () => {
  it('zeigt Schul-Admins und Geräteausgabe die Geräte ihrer Schule, seitenweise', async () => {
    const res = await issuer.get('/api/school/devices?pageSize=25');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(36);
    expect(res.body.items).toHaveLength(25);
    expect(res.body.items[0].inventoryNumber).toBe('ZIE-0001');
    expect(res.body.items[0].model.manufacturer).toBeTruthy();
    expect(res.body.statusCounts.available).toBeGreaterThan(0);
  });

  it('sucht, filtert und blättert', async () => {
    const search = await admin.get('/api/school/devices?q=thinkpad');
    expect(
      search.body.items.every((d: { model: { name: string } }) =>
        d.model.name.includes('ThinkPad'),
      ),
    ).toBe(true);
    const repair = await admin.get('/api/school/devices?status=in_repair');
    expect(
      repair.body.items.every(
        (d: { status: string }) => d.status === 'in_repair',
      ),
    ).toBe(true);
    const page2 = await admin.get('/api/school/devices?page=2&pageSize=25');
    expect(page2.body.items).toHaveLength(11);
    expect(page2.body.items[0].inventoryNumber).toBe('ZIE-0026');
    expect((await admin.get('/api/school/devices?pageSize=7')).status).toBe(
      400,
    );
  });

  it('zeigt Lehrkräften die Liste, ändern dürfen sie nichts', async () => {
    expect((await teacher.get('/api/school/devices')).status).toBe(200);
    const res = await teacher.post('/api/school/devices', {});
    expect(res.status).toBe(403);
  });

  it('zeigt keiner Schule die Geräte einer anderen', async () => {
    const a = await admin.get('/api/school/devices?pageSize=100');
    const b = await adminB.get('/api/school/devices?pageSize=100');
    const idsA = new Set(a.body.items.map((d: { id: string }) => d.id));
    expect(b.body.items.some((d: { id: string }) => idsA.has(d.id))).toBe(
      false,
    );
    const foreign = await adminB.get(
      `/api/school/devices/${a.body.items[0].id}`,
    );
    expect(foreign.status).toBe(404);
  });
});

describe('Gerät anlegen, bearbeiten, Status', () => {
  let deviceId: string;

  it('legt ein Gerät an, normalisiert die Seriennummer und erzeugt einen QR-Code', async () => {
    const modelId = await firstModelId(admin);
    const res = await admin.post('/api/school/devices', {
      inventoryNumber: 'ZS-T-1',
      serialNumber: 'abc 123',
      modelId,
      condition: 'as_new',
      purchasedOn: '01.09.2025',
      warrantyUntil: '2028-08-31',
      notes: 'Testgerät',
    });
    expect(res.status).toBe(201);
    deviceId = res.body.id;
    expect(res.body.serialNumber).toBe('ABC123');
    expect(res.body.status).toBe('available');
    expect(res.body.qrUrl).toBe(`${ORIGIN}/q/${res.body.qrToken}`);
    expect(res.body.qrToken).toMatch(/^[0-9A-Za-z]{22}$/);
    expect(res.body.events).toEqual(['mark_defective', 'mark_lost', 'retire']);
    expect(res.body.history[0]).toMatchObject({
      action: 'device.create',
      actor: 'Alex Admin',
    });
  });

  it('lehnt doppelte Inventar- und Seriennummern ab', async () => {
    const modelId = await firstModelId(admin);
    const dupInv = await admin.post('/api/school/devices', {
      inventoryNumber: 'zs-t-1',
      serialNumber: 'X999',
      modelId,
      condition: 'good',
    });
    expect(dupInv.status).toBe(409);
    expect(dupInv.body.code).toBe('INVENTORY_NUMBER_TAKEN');
    const dupSerial = await admin.post('/api/school/devices', {
      inventoryNumber: 'ZS-T-2',
      serialNumber: 'ABC 123',
      modelId,
      condition: 'good',
    });
    expect(dupSerial.body.code).toBe('SERIAL_NUMBER_TAKEN');
  });

  it('lässt die andere Schule dieselben Nummern vergeben', async () => {
    const res = await adminB.post('/api/school/devices', {
      inventoryNumber: 'ZS-T-1',
      serialNumber: 'ABC123',
      modelId: await firstModelId(adminB),
      condition: 'good',
    });
    expect(res.status).toBe(201);
  });

  it('verweigert Modelle einer fremden Schule', async () => {
    const res = await admin.post('/api/school/devices', {
      inventoryNumber: 'ZS-T-3',
      serialNumber: 'FOREIGN1',
      modelId: await firstModelId(adminB),
      condition: 'good',
    });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ modelId: 'validation.invalid' });
  });

  it('bearbeitet und hält die Änderung im Verlauf fest', async () => {
    const current = (await admin.get(`/api/school/devices/${deviceId}`)).body;
    const locations = (await admin.get('/api/school/locations')).body;
    const res = await admin.put(`/api/school/devices/${deviceId}`, {
      inventoryNumber: current.inventoryNumber,
      serialNumber: current.serialNumber,
      modelId: current.model.id,
      condition: 'signs_of_use',
      locationId: locations[0].id,
      purchasedOn: current.purchasedOn,
      warrantyUntil: current.warrantyUntil,
      notes: null,
    });
    expect(res.status).toBe(200);
    expect(res.body.condition).toBe('signs_of_use');
    expect(res.body.location.id).toBe(locations[0].id);
    const entry = res.body.history[0];
    expect(entry.action).toBe('device.update');
    expect(entry.changes).toEqual(
      expect.arrayContaining([
        { field: 'condition', from: 'as_new', to: 'signs_of_use' },
        { field: 'notes', from: 'Testgerät', to: null },
      ]),
    );
  });

  it('wechselt den Status nur über erlaubte Übergänge', async () => {
    const lost = await admin.post(
      `/api/school/devices/${deviceId}/transition`,
      { event: 'mark_lost' },
    );
    expect(lost.body.status).toBe('lost');
    expect(lost.body.events).toEqual(['found', 'retire']);
    const invalid = await admin.post(
      `/api/school/devices/${deviceId}/transition`,
      { event: 'mark_defective' },
    );
    expect(invalid.status).toBe(409);
    const found = await admin.post(
      `/api/school/devices/${deviceId}/transition`,
      { event: 'found' },
    );
    expect(found.body.status).toBe('available');
    expect(found.body.history[0]).toMatchObject({
      action: 'device.transition',
      changes: [{ field: 'status', from: 'lost', to: 'available' }],
    });
  });

  it('erlaubt der Geräteausgabe kein Bearbeiten', async () => {
    expect(
      (
        await issuer.post(`/api/school/devices/${deviceId}/transition`, {
          event: 'retire',
        })
      ).status,
    ).toBe(403);
    expect(
      (await issuer.post('/api/school/locations', { name: 'Keller' })).status,
    ).toBe(403);
    const detail = await issuer.get(`/api/school/devices/${deviceId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.events).toEqual([]);
  });

  it('erzeugt einen neuen QR-Code und macht den alten ungültig', async () => {
    const before = (await admin.get(`/api/school/devices/${deviceId}`)).body
      .qrToken;
    const res = await admin.post(`/api/school/devices/${deviceId}/qr-token`);
    expect(res.body.qrToken).not.toBe(before);
    expect((await new Client(t.app).get(`/api/qr/${before}`)).status).toBe(404);
    expect(res.body.history[0].action).toBe('device.qr_renew');
  });

  it('verwaltet Zubehör und zeigt es im Verlauf', async () => {
    const added = await admin.post(
      `/api/school/devices/${deviceId}/accessories`,
      {
        type: 'charger',
        label: 'USB-C 20 W',
      },
    );
    expect(added.status).toBe(201);
    const acc = added.body.accessories[0];
    expect(acc).toMatchObject({
      type: 'charger',
      label: 'USB-C 20 W',
      status: 'ok',
    });
    const missing = await admin.put(`/api/school/accessories/${acc.id}`, {
      type: 'charger',
      label: 'USB-C 20 W',
      status: 'missing',
    });
    expect(missing.body.accessories[0].status).toBe('missing');
    const removed = await admin.delete(`/api/school/accessories/${acc.id}`);
    expect(removed.body.accessories).toEqual([]);
    expect(
      removed.body.history.slice(0, 3).map((h: { action: string }) => h.action),
    ).toEqual(['accessory.delete', 'accessory.update', 'accessory.create']);
  });

  it('mustert aus und versteckt ausgemusterte Geräte in der Liste', async () => {
    const retired = await admin.post(
      `/api/school/devices/${deviceId}/transition`,
      { event: 'retire' },
    );
    expect(retired.body.status).toBe('retired');
    expect(retired.body.events).toEqual([]);
    const list = await admin.get('/api/school/devices?q=ZS-T-1');
    expect(list.body.items).toHaveLength(0);
    expect(list.body.statusCounts.retired).toBe(1);
    const onlyRetired = await admin.get(
      '/api/school/devices?status=retired&q=ZS-T-1',
    );
    expect(onlyRetired.body.items).toHaveLength(1);
    const edit = await admin.put(`/api/school/devices/${deviceId}`, {
      inventoryNumber: 'ZS-T-1',
      serialNumber: 'ABC123',
      modelId: retired.body.model.id,
      condition: 'good',
    });
    expect(edit.status).toBe(409);
  });
});

describe('Modelle und Standorte', () => {
  it('legt an, benennt um und löscht nur Unbenutztes', async () => {
    const created = await admin.post('/api/school/locations', {
      name: 'Raum 2.01',
      description: '',
    });
    expect(created.status).toBe(201);
    const dup = await admin.post('/api/school/locations', {
      name: 'Raum 2.01',
    });
    expect(dup.status).toBe(409);
    const renamed = await admin.put(
      `/api/school/locations/${created.body.id}`,
      { name: 'Raum 2.02' },
    );
    expect(renamed.status).toBe(204);
    const list = (await admin.get('/api/school/locations')).body;
    expect(
      list.find((l: { id: string }) => l.id === created.body.id),
    ).toMatchObject({
      name: 'Raum 2.02',
      deviceCount: 0,
    });
    const used = list.find((l: { deviceCount: number }) => l.deviceCount > 0);
    expect(
      (await admin.delete(`/api/school/locations/${used.id}`)).body.code,
    ).toBe('IN_USE');
    expect(
      (await admin.delete(`/api/school/locations/${created.body.id}`)).status,
    ).toBe(204);

    const model = await admin.post('/api/school/device-models', {
      manufacturer: 'Acer',
      name: 'TravelMate B3',
      type: 'laptop',
    });
    expect(model.status).toBe(201);
    const models = (await admin.get('/api/school/device-models')).body;
    expect(
      models.find((m: { id: string }) => m.id === model.body.id),
    ).toMatchObject({
      manufacturer: 'Acer',
      deviceCount: 0,
      summary: null,
    });
    const usedModel = models.find(
      (m: { deviceCount: number }) => m.deviceCount > 0,
    );
    expect(
      (await admin.delete(`/api/school/device-models/${usedModel.id}`)).body
        .code,
    ).toBe('IN_USE');
    expect(
      (await admin.delete(`/api/school/device-models/${model.body.id}`)).status,
    ).toBe(204);
  });
});

describe('Import und Export', () => {
  const csv = [
    'Inventarnummer;Seriennummer;Hersteller;Modell;Typ;Standort;Zustand;Kaufdatum;Garantie bis;Notizen',
    'IMP-1;IMPSER1;Samsung;Galaxy Tab A9;Tablet;Bibliothek;neuwertig;01.02.2025;01.02.2028;',
    'IMP-2;IMPSER2;Samsung;Galaxy Tab A9;Tablet;Bibliothek;;;;',
    'ZIE-0001;NEWSERIAL;Apple;iPad (10. Generation);;;;;;',
    'IMP-3;;Samsung;Galaxy Tab A9;;;;;;',
  ].join('\n');

  it('prüft zuerst nur und meldet Fehler pro Zeile', async () => {
    const res = await admin.post('/api/school/devices/import', { csv });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      valid: 2,
      invalid: 2,
      imported: null,
      newModels: ['Samsung Galaxy Tab A9'],
      newLocations: ['Bibliothek'],
    });
    expect(res.body.lines[2].errors).toEqual({
      inventoryNumber: 'devices.import.duplicateExisting',
    });
    expect(res.body.lines[3].errors).toEqual({
      serialNumber: 'validation.required',
    });
    const list = await admin.get('/api/school/devices?q=IMP-');
    expect(list.body.total).toBe(0);
  });

  it('importiert die fehlerfreien Zeilen und legt Modell und Standort an', async () => {
    const res = await admin.post('/api/school/devices/import?dryRun=false', {
      csv,
    });
    expect(res.body.imported).toBe(2);
    const list = await admin.get('/api/school/devices?q=IMP-');
    expect(
      list.body.items.map(
        (d: { inventoryNumber: string }) => d.inventoryNumber,
      ),
    ).toEqual(['IMP-1', 'IMP-2']);
    expect(list.body.items[0]).toMatchObject({
      condition: 'as_new',
      location: { name: 'Bibliothek' },
      model: { manufacturer: 'Samsung', name: 'Galaxy Tab A9', type: 'tablet' },
    });
    const again = await admin.post('/api/school/devices/import?dryRun=false', {
      csv,
    });
    expect(again.body.imported).toBe(0);
  });

  it('meldet fehlende Pflichtspalten', async () => {
    const res = await admin.post('/api/school/devices/import', {
      csv: 'Name;Farbe\nA;rot',
    });
    expect(res.body.missingColumns).toEqual([
      'inventoryNumber',
      'serialNumber',
      'manufacturer',
      'model',
    ]);
  });

  it('exportiert eine CSV, die sich wieder einlesen lässt', async () => {
    const res = await admin.get('/api/school/devices/export.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.startsWith('\uFEFFInventarnummer;Seriennummer;')).toBe(
      true,
    );
    expect(res.text).toContain(
      'IMP-1;IMPSER1;Samsung;Galaxy Tab A9;tablet;Bibliothek;as_new;01.02.2025;01.02.2028;;available',
    );
    const roundTrip = await admin.post('/api/school/devices/import', {
      csv: res.text,
    });
    expect(roundTrip.body.missingColumns).toEqual([]);
    expect(roundTrip.body.valid).toBe(0);
  });

  it('ist nur mit der Berechtigung für Import und Export erlaubt', async () => {
    expect((await issuer.get('/api/school/devices/export.csv')).status).toBe(
      403,
    );
    expect(
      (await issuer.post('/api/school/devices/import', { csv })).status,
    ).toBe(403);
  });
});

describe('Etiketten und QR-Scan', () => {
  it('liefert Etikettendaten für die Geräteausgabe, nur aus der eigenen Schule', async () => {
    const own = (
      await issuer.get('/api/school/devices?pageSize=25')
    ).body.items.slice(0, 2);
    const foreign = (await adminB.get('/api/school/devices')).body.items[0];
    const res = await issuer.post('/api/school/devices/labels', {
      ids: [...own.map((d: { id: string }) => d.id), foreign.id],
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].qrUrl).toMatch(
      new RegExp(`^${ORIGIN}/q/[0-9A-Za-z_-]+$`),
    );
    expect(
      (await teacher.post('/api/school/devices/labels', { ids: [own[0].id] }))
        .status,
    ).toBe(403);
  });

  it('verrät beim Scan ohne Anmeldung nur die Schule', async () => {
    const device = (await admin.get('/api/school/devices')).body.items[0];
    const token = (await admin.get(`/api/school/devices/${device.id}`)).body
      .qrToken;
    const res = await new Client(t.app).get(`/api/qr/${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      schoolId: expect.any(String),
      schoolName: 'Ziehenschule (Demo)',
    });
    expect((await new Client(t.app).get('/api/qr/abc')).status).toBe(404);
    expect(
      (await new Client(t.app).get('/api/qr/AAAAAAAAAAAAAAAAAAAAAA')).status,
    ).toBe(404);

    const byQr = await issuer.get(`/api/school/devices/by-qr/${token}`);
    expect(byQr.body).toEqual({ id: device.id });
    expect(
      (await adminB.get(`/api/school/devices/by-qr/${token}`)).status,
    ).toBe(404);
  });
});
