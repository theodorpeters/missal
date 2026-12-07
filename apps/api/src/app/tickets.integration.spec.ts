/**
 * Integrationstests Problemmeldungen: melden, sehen nach Reichweite, Nachrichten
 * mit internen Notizen, Bearbeitung mit Gerätestatus, Fotos ohne Metadaten,
 * Schadensfall bei der Rückgabe, E-Mails.
 */
import type { TicketDetail, TicketListResponse } from '@missal/domain';
import sharp from 'sharp';
import { LoanRemindersService } from '../modules/loans/loan-reminders.service';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
let admin: Client;
let issuer: Client;
let student: Client;
let deviceId: string;
let loanId: string;

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  student = new Client(t.app);
  await student.signInToSchool(`schueler@${A}`);

  // Sam bekommt ein Tablet (beantragt, genehmigt, zugewiesen, ausgegeben).
  const created = await student.post('/api/school/loans', {
    kind: 'long_term',
    requestedDeviceType: 'tablet',
  });
  loanId = created.body.id;
  const approved = await admin.post(`/api/school/loans/${loanId}/approve`, {
    version: created.body.version,
  });
  const free = await issuer.get(
    '/api/school/devices?status=available&pageSize=100',
  );
  deviceId = free.body.items.find(
    (d: { model: { type: string }; set: unknown }) =>
      d.model.type === 'tablet' && !d.set,
  ).id;
  const assigned = await issuer.post(`/api/school/loans/${loanId}/assign`, {
    version: approved.body.version,
    deviceIds: [deviceId],
  });
  const issued = await issuer.post(`/api/school/loans/${loanId}/issue`, {
    version: assigned.body.version,
    condition: 'good',
  });
  expect(issued.body.status).toBe('active');
});
afterAll(async () => {
  await t?.close();
});

async function deliver() {
  await t.app.get(LoanRemindersService).deliverAll();
}

async function jpegWithExif(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 48, channels: 3, background: '#c33' },
  })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'Kamera von Sam', Artist: 'Sam' } })
    .toBuffer();
}

describe('Problem melden', () => {
  let ticket: TicketDetail;

  it('Schüler sehen nur ihre ausgeliehenen Geräte zur Auswahl', async () => {
    const res = await student.get('/api/school/tickets/reportable-devices');
    expect(res.body).toEqual([expect.objectContaining({ id: deviceId })]);
    const other = await issuer.get(
      '/api/school/devices?pageSize=25&status=available',
    );
    const bad = await student.post('/api/school/tickets', {
      deviceId: other.body.items[0].id,
      category: 'display',
      title: 'Fremdes Gerät',
    });
    expect(bad.body.fields).toEqual({ deviceId: 'tickets.validation.device' });
  });

  it('legt eine Meldung mit fortlaufender Nummer an', async () => {
    const res = await student.post('/api/school/tickets', {
      deviceId,
      category: 'display',
      title: 'Display hat einen Sprung',
      description: 'Ist mir in der Pause runtergefallen.',
      canStillWork: true,
    });
    expect(res.status).toBe(201);
    const second = await student.post('/api/school/tickets', {
      category: 'login',
      title: 'Kann mich nicht anmelden',
    });
    expect(second.body.number).toBe(res.body.number + 1);
    ticket = (await student.get(`/api/school/tickets/${res.body.id}`)).body;
    expect(ticket).toMatchObject({
      status: 'new',
      priority: 'normal',
      device: { id: deviceId },
      reporter: { name: 'Sam Schüler' },
      actions: [],
      can: { comment: true, internal: false, addPhoto: true },
    });
  });

  it('die Geräteausgabe bekommt eine E-Mail', async () => {
    const before = t.mail.outbox.length;
    await deliver();
    const mails = t.mail.outbox.slice(before);
    expect(mails).toContainEqual(
      expect.objectContaining({
        to: `ausgabe@${A}`,
        subject: `Neue Problemmeldung #${ticket.number}`,
      }),
    );
  });

  it('sichtbar für Meldende und Personal, nicht für andere Schulen', async () => {
    const list = (await issuer.get('/api/school/tickets'))
      .body as TicketListResponse;
    expect(list.items.map((i) => i.id)).toContain(ticket.id);
    expect(list.groupCounts.open).toBeGreaterThanOrEqual(2);
    const teacher = new Client(t.app);
    await teacher.signInToSchool(`lehrkraft@${A}`);
    // Lehrkräfte sehen standardmäßig die ganze Schule.
    expect((await teacher.get(`/api/school/tickets/${ticket.id}`)).status).toBe(
      200,
    );
    const other = new Client(t.app);
    await other.signInToSchool(`ausgabe@${B}`);
    expect((await other.get(`/api/school/tickets/${ticket.id}`)).status).toBe(
      404,
    );
  });

  it('interne Notizen sieht die meldende Person nicht', async () => {
    await issuer.post(`/api/school/tickets/${ticket.id}/comments`, {
      body: 'Ersatzdisplay bestellen?',
      internal: true,
    });
    await issuer.post(`/api/school/tickets/${ticket.id}/comments`, {
      body: 'Bring das Gerät bitte morgen vorbei.',
    });
    const own = (await student.get(`/api/school/tickets/${ticket.id}`))
      .body as TicketDetail;
    expect(own.comments.map((c) => c.body)).toEqual([
      'Bring das Gerät bitte morgen vorbei.',
    ]);
    const intern = await student.post(
      `/api/school/tickets/${ticket.id}/comments`,
      {
        body: 'heimlich',
        internal: true,
      },
    );
    expect(intern.status).toBe(403);
  });

  it('Fotos werden verkleinert und ohne Metadaten gespeichert', async () => {
    const photo = await jpegWithExif();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const res = await student.upload(
      `/api/school/tickets/${ticket.id}/photos`,
      'file',
      photo,
      'Sprung im Display.jpg',
    );
    expect(res.status).toBe(200);
    expect(res.body.photos).toEqual([
      expect.objectContaining({ fileName: 'Sprung im Display.jpg' }),
    ]);
    const file = await issuer.getFile(
      `/api/school/tickets/${ticket.id}/photos/${res.body.photos[0].id}`,
    );
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(file.body as Buffer).metadata()).exif).toBeUndefined();
    const notImage = await student.upload(
      `/api/school/tickets/${ticket.id}/photos`,
      'file',
      Buffer.from('kein Bild'),
      'x.jpg',
    );
    expect(notImage.body.fields).toEqual({ file: 'tickets.validation.photo' });
  });
});

describe('Bearbeiten und Gerätestatus', () => {
  let id: string;
  let v: number;
  const act = async (who: Client, body: Record<string, unknown>) => {
    const res = await who.post(`/api/school/tickets/${id}/actions`, {
      version: v,
      ...body,
    });
    if (res.status === 200) v = res.body.version;
    return res;
  };

  beforeAll(async () => {
    const list = (await issuer.get('/api/school/tickets?q=Sprung'))
      .body as TicketListResponse;
    id = list.items[0]?.id ?? '';
    v = list.items[0]?.version ?? 0;
  });

  it('Übernehmen setzt Prüfung und Zuständigkeit', async () => {
    const res = await act(issuer, { event: 'triage', priority: 'high' });
    expect(res.body).toMatchObject({
      status: 'in_review',
      priority: 'high',
      assignee: { name: expect.any(String) },
    });
    expect(res.body.actions).toEqual(
      expect.arrayContaining(['start_repair', 'wait', 'resolve']),
    );
    const stale = await issuer.post(`/api/school/tickets/${id}/actions`, {
      version: 0,
      event: 'wait',
      waitingReason: 'parts',
    });
    expect(stale.body.code).toBe('STALE');
  });

  it('Reparatur geht erst, wenn das Gerät zurück ist', async () => {
    const res = await act(issuer, { event: 'start_repair' });
    expect(res.body.code).toBe('DEVICE_ON_LOAN');
  });

  it('Rückgabe mit Schaden legt einen Schadensfall an', async () => {
    const loan = await issuer.get(`/api/school/loans/${loanId}`);
    const res = await issuer.post(`/api/school/loans/${loanId}/return`, {
      version: loan.body.version,
      condition: 'damaged',
      damageFound: true,
      notes: 'Display gesprungen',
    });
    expect(res.status).toBe(200);
    const list = (await issuer.get(`/api/school/tickets?deviceId=${deviceId}`))
      .body as TicketListResponse;
    const damage = list.items.find(
      (i) => i.title === 'Schaden bei der Rückgabe',
    );
    expect(damage).toBeDefined();
    const detail = (await issuer.get(`/api/school/tickets/${damage?.id}`)).body;
    expect(detail).toMatchObject({ loanId, description: 'Display gesprungen' });
    const device = await issuer.get(`/api/school/devices/${deviceId}`);
    expect(device.body.status).toBe('defective');
  });

  it('Reparatur setzt das Gerät auf „in Reparatur“', async () => {
    const res = await act(issuer, {
      event: 'start_repair',
      externalVendor: 'Reparaturdienst Muster',
    });
    expect(res.body.status).toBe('in_repair');
    const device = await issuer.get(`/api/school/devices/${deviceId}`);
    expect(device.body.status).toBe('in_repair');
    expect(
      device.body.history.map((h: { action: string }) => h.action),
    ).toContain('device.start_repair');
  });

  it('Warten auf Antwort: Antwort bringt das Ticket zurück in die Prüfung', async () => {
    const res = await act(issuer, {
      event: 'wait',
      waitingReason: 'reporter',
      comment: 'Hast du noch die Hülle?',
    });
    expect(res.body).toMatchObject({
      status: 'waiting',
      waitingReason: 'reporter',
    });
    const before = t.mail.outbox.length;
    await deliver();
    expect(t.mail.outbox.slice(before)).toContainEqual(
      expect.objectContaining({
        to: `schueler@${A}`,
        subject: expect.stringContaining('Neuigkeiten zu deiner Meldung'),
      }),
    );
    const reply = await student.post(`/api/school/tickets/${id}/comments`, {
      body: 'Ja, liegt zu Hause.',
    });
    expect(reply.body.status).toBe('in_review');
    v = reply.body.version;
  });

  it('Ursache darf nur der Schul-Admin setzen; gelöst macht das Gerät verfügbar', async () => {
    await act(issuer, { event: 'start_repair' });
    const forbidden = await act(issuer, {
      event: 'resolve',
      damageCause: 'accident',
    });
    expect(forbidden.status).toBe(403);
    const res = await act(issuer, {
      event: 'resolve',
      comment: 'Display getauscht.',
      costCents: 8950,
      repairOutcome: 'available',
    });
    expect(res.body).toMatchObject({ status: 'resolved', costCents: 8950 });
    const device = await issuer.get(`/api/school/devices/${deviceId}`);
    expect(device.body.status).toBe('available');
  });

  it('die meldende Person schließt; wieder öffnen darf dann nur das Personal', async () => {
    const own = (await student.get(`/api/school/tickets/${id}`))
      .body as TicketDetail;
    expect(own.actions.sort()).toEqual(['close', 'reopen']);
    const closed = await act(student, { event: 'close' });
    expect(closed.body.status).toBe('closed');
    const again = await act(student, {
      event: 'reopen',
      comment: 'Doch nicht',
    });
    expect(again.status).toBe(403);
  });
});
