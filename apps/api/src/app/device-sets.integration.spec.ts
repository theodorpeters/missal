/**
 * Integrationstests Gerätesätze: anlegen, Geräte hinzufügen und herausnehmen,
 * ein Gerät nur in einem Satz, auflösen, Rechte und Trennung der Schulen.
 */
import type {
  DeviceDetail,
  DeviceListItem,
  DeviceSetDetail,
  DeviceSetListItem,
} from '@missal/domain';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
/** Geräteausgabe: verwaltet Sätze (`device_set.manage`), aber keine Geräte. */
let issuer: Client;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
});
afterAll(async () => {
  await t?.close();
});

async function devicesWithoutSet(n: number): Promise<DeviceListItem[]> {
  const res = await issuer.get('/api/school/devices?pageSize=100');
  const free = (res.body.items as DeviceListItem[]).filter((d) => !d.set);
  expect(free.length).toBeGreaterThanOrEqual(n);
  return free.slice(0, n);
}

describe('Gerätesätze', () => {
  let setId: string;
  let free: DeviceListItem[];

  it('zeigt den Koffer aus den Demo-Daten mit Zahlen', async () => {
    const res = await issuer.get('/api/school/device-sets');
    const koffer = (res.body as DeviceSetListItem[]).find(
      (s) => s.name === 'iPad-Koffer 1',
    );
    expect(koffer).toMatchObject({ kind: 'case' });
    expect(koffer?.deviceCount).toBeGreaterThan(0);
    expect(koffer?.availableCount).toBeLessThanOrEqual(
      koffer?.deviceCount ?? 0,
    );
  });

  it('die Geräteausgabe legt Sätze an, ändert und löst sie auf', async () => {
    const res = await issuer.post('/api/school/device-sets', {
      name: 'Koffer der Ausgabe',
      kind: 'case',
    });
    expect(res.status).toBe(201);
    const id = res.body.id as string;
    const [d] = await devicesWithoutSet(1);
    const added = await issuer.post(`/api/school/device-sets/${id}/devices`, {
      deviceIds: [d?.id],
    });
    expect(added.status).toBe(200);
    expect(
      (
        await issuer.put(`/api/school/device-sets/${id}`, {
          name: 'Koffer der Ausgabe 2',
          kind: 'case',
        })
      ).status,
    ).toBe(204);
    expect((await issuer.delete(`/api/school/device-sets/${id}`)).status).toBe(
      204,
    );
  });

  it('Lehrkräfte sehen Sätze, ändern dürfen sie sie nicht', async () => {
    const teacher = new Client(t.app);
    await teacher.signInToSchool(`lehrkraft@${A}`);
    expect((await teacher.get('/api/school/device-sets')).status).toBe(200);
    const res = await teacher.post('/api/school/device-sets', {
      name: 'Nicht erlaubt',
      kind: 'case',
    });
    expect(res.status).toBe(403);
  });

  it('legt einen Satz an, Namen gibt es nur einmal', async () => {
    const res = await admin.post('/api/school/device-sets', {
      name: 'Ladewagen 2.07',
      kind: 'cart',
    });
    expect(res.status).toBe(201);
    setId = res.body.id;
    const twice = await admin.post('/api/school/device-sets', {
      name: 'ladewagen 2.07',
      kind: 'case',
    });
    expect(twice.body.fields).toEqual({
      name: 'deviceSets.validation.nameTaken',
    });
  });

  it('nimmt Geräte auf und zeigt den Satz am Gerät', async () => {
    free = await devicesWithoutSet(2);
    const res = await admin.post(`/api/school/device-sets/${setId}/devices`, {
      deviceIds: free.map((d) => d.id),
    });
    expect(res.status).toBe(200);
    const set = res.body as DeviceSetDetail;
    expect(set.deviceCount).toBe(2);
    expect(set.devices.map((d) => d.id).sort()).toEqual(
      free.map((d) => d.id).sort(),
    );
    const device = (await issuer.get(`/api/school/devices/${free[0]?.id}`))
      .body as DeviceDetail & { history: { action: string }[] };
    expect(device.set).toEqual({ id: setId, name: 'Ladewagen 2.07' });
    expect(device.history.map((h) => h.action)).toContain('device.set_add');
    const filtered = await issuer.get(`/api/school/devices?setId=${setId}`);
    expect(filtered.body.total).toBe(2);
  });

  it('ein Gerät gehört zu höchstens einem Satz', async () => {
    const all = await issuer.get('/api/school/devices?pageSize=100');
    const inKoffer = (all.body.items as DeviceListItem[]).find(
      (d) => d.set?.name === 'iPad-Koffer 1',
    );
    const res = await admin.post(`/api/school/device-sets/${setId}/devices`, {
      deviceIds: [inKoffer?.id],
    });
    expect(res.body.fields).toEqual({
      deviceIds: 'deviceSets.validation.otherSet',
    });
  });

  it('nimmt ein Gerät wieder heraus', async () => {
    const res = await admin.delete(
      `/api/school/device-sets/${setId}/devices/${free[0]?.id}`,
    );
    expect(res.status).toBe(200);
    expect((res.body as DeviceSetDetail).deviceCount).toBe(1);
  });

  it('andere Schulen sehen den Satz nicht', async () => {
    const other = new Client(t.app);
    await other.signInToSchool(`ausgabe@${B}`);
    expect((await other.get(`/api/school/device-sets/${setId}`)).status).toBe(
      404,
    );
  });

  it('umbenennen und auflösen; die Geräte bleiben', async () => {
    const put = await admin.put(`/api/school/device-sets/${setId}`, {
      name: 'Ladewagen Raum 2.07',
      kind: 'cart',
      locationId: null,
    });
    expect(put.status).toBe(204);
    const del = await admin.delete(`/api/school/device-sets/${setId}`);
    expect(del.status).toBe(204);
    const device = await issuer.get(`/api/school/devices/${free[1]?.id}`);
    expect(device.status).toBe(200);
    expect(device.body.set).toBeNull();
  });
});

describe('Satz als Einheit ausleihen', () => {
  it('alle verfügbaren Geräte eines Satzes in eine Ausleihe', async () => {
    const sets = (await issuer.get('/api/school/device-sets'))
      .body as DeviceSetListItem[];
    const koffer = sets.find((s) => s.name === 'iPad-Koffer 1');
    const detail = (await issuer.get(`/api/school/device-sets/${koffer?.id}`))
      .body as DeviceSetDetail;
    const available = detail.devices.filter((d) => d.status === 'available');
    expect(available.length).toBeGreaterThan(1);

    const created = await admin.post('/api/school/loans', {
      kind: 'long_term',
      requestedDeviceType: 'tablet',
      reason: 'Klassensatz für die Projektwoche',
    });
    const approved = await admin.post(
      `/api/school/loans/${created.body.id}/approve`,
      { version: created.body.version },
    );
    const assigned = await issuer.post(
      `/api/school/loans/${created.body.id}/assign`,
      {
        version: approved.body.version,
        deviceIds: available.map((d) => d.id),
      },
    );
    expect(assigned.status).toBe(200);
    expect(assigned.body.devices).toHaveLength(available.length);
    expect(
      assigned.body.devices.every(
        (d: { set: { name: string } | null }) =>
          d.set?.name === 'iPad-Koffer 1',
      ),
    ).toBe(true);

    const after = (await issuer.get(`/api/school/device-sets/${koffer?.id}`))
      .body as DeviceSetDetail;
    expect(after.availableCount).toBe(0);
  });
});
