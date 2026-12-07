/**
 * Integrationstests Ausleihe: kompletter Ablauf ohne Vertrag, Rechte je Rolle,
 * Umfang (eigene, Kinder, Klasse), Versionen und Gerätestatus.
 */
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
let admin: Client;
let issuer: Client;
let teacher: Client;
let student: Client;
let guardian: Client;
let adminB: Client;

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
  student = new Client(t.app);
  await student.signInToSchool(`schueler@${A}`);
  guardian = new Client(t.app);
  await guardian.signInToSchool(`eltern@${A}`);
});
afterAll(async () => {
  await t?.close();
});

async function availableDevice(
  type: 'tablet' | 'laptop' = 'tablet',
): Promise<string> {
  const res = await issuer.get(
    '/api/school/devices?status=available&pageSize=100',
  );
  const device = res.body.items.find(
    (d: { model: { type: string } }) => d.model.type === type,
  );
  return device.id;
}

async function deviceStatus(id: string): Promise<string> {
  return (await issuer.get(`/api/school/devices/${id}`)).body.status;
}

async function requestAndApprove(): Promise<{ id: string; version: number }> {
  const created = await student.post('/api/school/loans', {
    kind: 'long_term',
    requestedDeviceType: 'tablet',
  });
  const approved = await admin.post(
    `/api/school/loans/${created.body.id}/approve`,
    { version: created.body.version },
  );
  return { id: approved.body.id, version: approved.body.version };
}

describe('Ausleihe: kompletter Ablauf', () => {
  let loanId: string;
  let version: number;
  let deviceId: string;

  it('Schüler beantragt ein Gerät für sich', async () => {
    const res = await student.post('/api/school/loans', {
      kind: 'long_term',
      requestedDeviceType: 'tablet',
      reason: 'Für den Unterricht',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'requested',
      kind: 'long_term',
      borrower: { name: 'Sam Schüler' },
      requestedBy: { name: 'Sam Schüler' },
      devices: [],
      actions: ['cancel'],
    });
    loanId = res.body.id;
    version = res.body.version;
  });

  it('lässt Schüler nicht für andere beantragen', async () => {
    const members = (await admin.get('/api/school/members')).body;
    const other = members.find(
      (m: { givenName: string }) => m.givenName === 'Lena',
    );
    const res = await student.post('/api/school/loans', {
      kind: 'long_term',
      borrowerMembershipId: other.membershipId,
    });
    expect(res.status).toBe(403);
  });

  it('verlangt für kurze Ausleihen ein Rückgabedatum', async () => {
    const res = await student.post('/api/school/loans', { kind: 'short_term' });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ dueOn: 'validation.required' });
  });

  it('zeigt die Ausleihe nicht fremden Eltern oder Schulen', async () => {
    expect((await student.get(`/api/school/loans/${loanId}`)).status).toBe(200);
    // Eva Muster ist Mutter von Max, nicht von Sam.
    expect((await guardian.get(`/api/school/loans/${loanId}`)).status).toBe(
      404,
    );
    // Lehrkräfte sehen standardmäßig die ganze Schule.
    expect((await teacher.get(`/api/school/loans/${loanId}`)).status).toBe(200);
    expect((await adminB.get(`/api/school/loans/${loanId}`)).status).toBe(404);
  });

  it('zeigt Eltern die Ausleihen ihrer Kinder', async () => {
    const members = (await admin.get('/api/school/members')).body;
    const max = members.find(
      (m: { username: string | null }) => m.username === 'max.m',
    );
    const created = await admin.post('/api/school/loans', {
      kind: 'long_term',
      borrowerMembershipId: max.membershipId,
    });
    expect(created.status).toBe(201);
    const list = await guardian.get('/api/school/loans');
    expect(list.body.items.map((l: { id: string }) => l.id)).toEqual([
      created.body.id,
    ]);
    const detail = await guardian.get(`/api/school/loans/${created.body.id}`);
    expect(detail.body).toMatchObject({
      borrower: { name: 'Max Muster' },
      actions: [],
    });
  });

  it('nur Berechtigte genehmigen, und nur mit aktueller Version', async () => {
    expect(
      (await issuer.post(`/api/school/loans/${loanId}/approve`, { version }))
        .status,
    ).toBe(403);
    const adminView = await admin.get(`/api/school/loans/${loanId}`);
    expect(adminView.body.actions).toEqual(['approve', 'reject', 'cancel']);
    const approved = await admin.post(`/api/school/loans/${loanId}/approve`, {
      version,
    });
    expect(approved.body).toMatchObject({
      status: 'approved',
      decidedBy: { name: 'Alex Admin' },
    });
    const stale = await admin.post(`/api/school/loans/${loanId}/reject`, {
      version,
      reason: 'zu spät',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE');
    version = approved.body.version;
  });

  it('Geräteausgabe weist ein verfügbares Gerät zu und reserviert es', async () => {
    const busy = (await issuer.get('/api/school/devices?status=in_repair')).body
      .items[0].id;
    const refused = await issuer.post(`/api/school/loans/${loanId}/assign`, {
      version,
      deviceIds: [busy],
    });
    expect(refused.body.code).toBe('DEVICE_UNAVAILABLE');

    deviceId = await availableDevice();
    const res = await issuer.post(`/api/school/loans/${loanId}/assign`, {
      version,
      deviceIds: [deviceId],
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready_for_pickup');
    expect(res.body.devices).toEqual([
      expect.objectContaining({ id: deviceId, open: true }),
    ]);
    expect(res.body.actions).toEqual(['issue']);
    expect(await deviceStatus(deviceId)).toBe('reserved');
    version = res.body.version;
  });

  it('gibt aus, mit Übergabeprotokoll', async () => {
    const res = await issuer.post(`/api/school/loans/${loanId}/issue`, {
      version,
      condition: 'good',
      checklist: [{ label: 'Ladegerät', checked: true }],
      notes: 'Hülle hat Kratzer',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
    expect(res.body.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.handovers).toEqual([
      expect.objectContaining({
        kind: 'issue',
        performedBy: 'Gina Ausgabe',
        condition: 'good',
        checklist: [{ label: 'Ladegerät', checked: true }],
        notes: 'Hülle hat Kratzer',
      }),
    ]);
    expect(await deviceStatus(deviceId)).toBe('loaned');
    version = res.body.version;

    const dashboard = await student.get('/api/school/dashboard');
    expect(
      dashboard.body.cards.find((c: { key: string }) => c.key === 'myDevices')
        .count,
    ).toBe(1);
    expect(
      (await student.get(`/api/school/loans/${loanId}`)).body.actions,
    ).toEqual([]);
  });

  it('verlängert nur mit Berechtigung und nur nach vorne', async () => {
    expect(
      (
        await issuer.post(`/api/school/loans/${loanId}/extend`, {
          version,
          dueOn: '31.12.2099',
        })
      ).status,
    ).toBe(403);
    const past = await admin.post(`/api/school/loans/${loanId}/extend`, {
      version,
      dueOn: '01.01.2020',
    });
    expect(past.body.fields).toEqual({ dueOn: 'validation.invalid' });
    const res = await admin.post(`/api/school/loans/${loanId}/extend`, {
      version,
      dueOn: '31.12.2099',
    });
    expect(res.body).toMatchObject({
      status: 'active',
      dueOn: '2099-12-31',
      overdue: false,
    });
    version = res.body.version;
  });

  it('nimmt mit Schaden zurück: Gerät defekt, Ausleihe bleibt offen bis zum Abschluss', async () => {
    const res = await issuer.post(`/api/school/loans/${loanId}/return`, {
      version,
      condition: 'damaged',
      damageFound: true,
      checklist: [{ label: 'Ladegerät', checked: false, note: 'fehlt' }],
    });
    expect(res.body.status).toBe('returned');
    expect(res.body.devices[0].open).toBe(false);
    expect(await deviceStatus(deviceId)).toBe('defective');
    const closed = await issuer.post(`/api/school/loans/${loanId}/close`, {
      version: res.body.version,
    });
    expect(closed.body.status).toBe('closed');
    expect(
      closed.body.history.map((h: { action: string }) => h.action),
    ).toEqual([
      'loan.close',
      'loan.return',
      'loan.extend',
      'loan.issue',
      'loan.assign_device_without_agreement',
      'loan.approve',
      'loan.request',
    ]);
  });
});

describe('Ausleihe: Rückgabe ohne Schaden und Stornieren', () => {
  it('schließt eine Rückgabe ohne Schaden direkt ab und gibt das Gerät frei', async () => {
    const approved = await requestAndApprove();
    const id = approved.id;
    let version = approved.version;
    const deviceId = await availableDevice('laptop');
    ({ version } = (
      await issuer.post(`/api/school/loans/${id}/assign`, {
        version,
        deviceIds: [deviceId],
      })
    ).body);
    ({ version } = (
      await issuer.post(`/api/school/loans/${id}/issue`, {
        version,
        condition: 'good',
      })
    ).body);
    const res = await issuer.post(`/api/school/loans/${id}/return`, {
      version,
      condition: 'good',
    });
    expect(res.body.status).toBe('closed');
    expect(res.body.closedAt).not.toBeNull();
    expect(await deviceStatus(deviceId)).toBe('available');
  });

  it('Schüler storniert vor der Ausgabe; reservierte Geräte werden wieder frei', async () => {
    const approved = await requestAndApprove();
    const id = approved.id;
    let version = approved.version;
    const deviceId = await availableDevice();
    ({ version } = (
      await issuer.post(`/api/school/loans/${id}/assign`, {
        version,
        deviceIds: [deviceId],
      })
    ).body);
    expect(await deviceStatus(deviceId)).toBe('reserved');
    const res = await student.post(`/api/school/loans/${id}/cancel`, {
      version,
      reason: 'Habe ein eigenes Gerät',
    });
    expect(res.body).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'Habe ein eigenes Gerät',
    });
    expect(await deviceStatus(deviceId)).toBe('available');
  });

  it('lehnt mit Begründung ab', async () => {
    const created = await student.post('/api/school/loans', {
      kind: 'long_term',
    });
    const res = await admin.post(
      `/api/school/loans/${created.body.id}/reject`,
      {
        version: created.body.version,
        reason: 'Keine Geräte mehr frei',
      },
    );
    expect(res.body).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Keine Geräte mehr frei',
      actions: [],
    });
  });
});

describe('Ausleihliste', () => {
  it('zählt je Gruppe und filtert nach Gruppe', async () => {
    const res = await issuer.get('/api/school/loans?group=done');
    expect(res.status).toBe(200);
    expect(res.body.groupCounts.done).toBeGreaterThanOrEqual(4);
    expect(
      res.body.items.every((l: { status: string }) =>
        ['closed', 'rejected', 'cancelled'].includes(l.status),
      ),
    ).toBe(true);
  });

  it('Schul-Admin beantragt für eine andere Person; Lehrkräfte sehen nur eigene und Klassen-Ausleihen', async () => {
    const own = await teacher.post('/api/school/loans', {
      kind: 'short_term',
      dueOn: '31.12.2099',
    });
    expect(own.status).toBe(201);
    const members = (await admin.get('/api/school/members')).body;
    const student7b = members.find(
      (m: { classes: string[]; roles: string[] }) =>
        m.classes.includes('7b') && m.roles.includes('student'),
    );
    const forStudent = await admin.post('/api/school/loans', {
      kind: 'long_term',
      borrowerMembershipId: student7b.membershipId,
    });
    expect(forStudent.status).toBe(201);
    const list = await teacher.get('/api/school/loans');
    const ids = list.body.items.map((l: { id: string }) => l.id);
    expect(ids).toEqual(
      expect.arrayContaining([own.body.id, forStudent.body.id]),
    );
    expect(
      list.body.items.every(
        (l: { borrower: { name: string } }) =>
          l.borrower.name !== 'Sam Schüler',
      ),
    ).toBe(true);
  });
});
