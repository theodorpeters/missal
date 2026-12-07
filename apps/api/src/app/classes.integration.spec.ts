/**
 * Integrationstests Schulverwaltung: Klassen, Lehrkräfte, Eltern verknüpfen,
 * Klassenliste per CSV und Einstellungen.
 */
import type {
  ClassDetail,
  ClassImportPreview,
  ClassImportResult,
  ClassListItem,
} from '@missal/domain';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';

let t: TestApp;
let admin: Client;
let issuer: Client;
let year: string;
let members: {
  membershipId: string;
  givenName: string;
  familyName: string;
  roles: string[];
}[];

const member = (given: string, family: string) => {
  const m = members.find(
    (x) => x.givenName === given && x.familyName === family,
  );
  if (!m) throw new Error(`${given} ${family} fehlt`);
  return m.membershipId;
};

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  members = (await admin.get('/api/school/members')).body;
});
afterAll(async () => {
  await t?.close();
});

describe('Klassen', () => {
  let id: string;

  it('nur der Schul-Admin verwaltet Klassen', async () => {
    expect((await issuer.get('/api/school/classes')).status).toBe(403);
    const list = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    const c7b = list.find((c) => c.name === '7b');
    expect(c7b?.studentCount).toBeGreaterThan(0);
    expect(c7b?.staff).toContainEqual(
      expect.objectContaining({
        kind: 'homeroom',
        name: expect.stringContaining('Lena'),
      }),
    );
    year = c7b?.schoolYear ?? '';
  });

  it('legt eine Klasse an; Name je Schuljahr nur einmal', async () => {
    const res = await admin.post('/api/school/classes', {
      name: '9c',
      schoolYear: year,
    });
    expect(res.status).toBe(201);
    id = res.body.id;
    const twice = await admin.post('/api/school/classes', {
      name: '9C',
      schoolYear: year,
    });
    expect(twice.body.fields).toEqual({ name: 'classes.validation.nameTaken' });
    const badYear = await admin.post('/api/school/classes', {
      name: '9d',
      schoolYear: '2026',
    });
    expect(badYear.body.fields).toEqual({
      schoolYear: 'classes.validation.schoolYear',
    });
  });

  it('Schüler wechseln die Klasse im selben Schuljahr', async () => {
    const sam = member('Sam', 'Schüler');
    const before = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    const count10a = before.find((c) => c.name === '10a')?.studentCount ?? 0;
    const res = await admin.post(`/api/school/classes/${id}/students`, {
      membershipIds: [sam],
    });
    expect((res.body as ClassDetail).students.map((s) => s.name)).toEqual([
      'Sam Schüler',
    ]);
    const after = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    expect(after.find((c) => c.name === '10a')?.studentCount).toBe(
      count10a - 1,
    );
    const wrong = await admin.post(`/api/school/classes/${id}/students`, {
      membershipIds: [member('Lena', 'Lehrkraft')],
    });
    expect(wrong.body.fields).toEqual({
      membershipId: 'classes.validation.role.student',
    });
  });

  it('Lehrkraft zuordnen', async () => {
    const res = await admin.post(`/api/school/classes/${id}/staff`, {
      membershipId: member('Lena', 'Lehrkraft'),
      kind: 'teacher',
    });
    expect((res.body as ClassDetail).staff).toEqual([
      expect.objectContaining({ kind: 'teacher', name: 'Lena Lehrkraft' }),
    ]);
  });

  it('Eltern verknüpfen und lösen', async () => {
    const sam = member('Sam', 'Schüler');
    const eva = member('Eva', 'Muster');
    expect(
      (
        await admin.post('/api/school/guardian-links', {
          studentMembershipId: sam,
          guardianMembershipId: eva,
        })
      ).status,
    ).toBe(204);
    let detail = (await admin.get(`/api/school/classes/${id}`))
      .body as ClassDetail;
    expect(detail.students[0]?.guardians).toEqual([
      { membershipId: eva, name: 'Eva Muster' },
    ]);
    const wrong = await admin.post('/api/school/guardian-links', {
      studentMembershipId: sam,
      guardianMembershipId: member('Lena', 'Lehrkraft'),
    });
    expect(wrong.body.fields).toEqual({
      membershipId: 'classes.validation.role.guardian',
    });
    expect(
      (await admin.delete(`/api/school/guardian-links/${sam}/${eva}`)).status,
    ).toBe(204);
    detail = (await admin.get(`/api/school/classes/${id}`)).body as ClassDetail;
    expect(detail.students[0]?.guardians).toEqual([]);
  });

  it('archivieren', async () => {
    await admin.post(`/api/school/classes/${id}/archive`, {});
    const active = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    expect(active.map((c) => c.id)).not.toContain(id);
    const archived = (await admin.get('/api/school/classes?archived=true'))
      .body as ClassListItem[];
    expect(archived.map((c) => c.id)).toContain(id);
  });
});

describe('Klassenliste per CSV', () => {
  let csv: string;

  beforeAll(async () => {
    const list = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    const c7b = list.find((c) => c.name === '7b');
    const detail = (await admin.get(`/api/school/classes/${c7b?.id}`))
      .body as ClassDetail;
    const [given, ...family] = (detail.students[0]?.name ?? '').split(' ');
    csv = [
      'Vorname;Nachname;Klasse;E-Mail;minderjährig',
      'Kim;Beispiel;6d;;ja',
      'Alex;Probe;6d;alex.probe@example.test;nein',
      `${given};${family.join(' ')};7b;;`,
      ';Ohne Vorname;6d;;',
    ].join('\n');
  });

  it('Vorschau zeigt, was passiert', async () => {
    const res = await admin.post('/api/school/class-import/preview', {
      csv,
      schoolYear: year,
    });
    const p = res.body as ClassImportPreview;
    expect(p.counts).toEqual({ create: 1, invite: 1, existing: 1, error: 1 });
    expect(p.newClasses).toEqual(['6d']);
    expect(p.rows.find((r) => r.action === 'create')?.username).toBe(
      'kim.beispiel',
    );
  });

  it('Import legt Konten an, lädt ein und erzeugt die Klasse', async () => {
    const before = t.mail.outbox.length;
    const res = await admin.post('/api/school/class-import', {
      csv,
      schoolYear: year,
    });
    expect(res.status).toBe(201);
    const r = res.body as ClassImportResult;
    expect(r).toMatchObject({ invited: 1, existing: 1, classesCreated: 1 });
    expect(r.accounts).toEqual([
      expect.objectContaining({
        name: 'Kim Beispiel',
        className: '6d',
        username: 'kim.beispiel',
      }),
    ]);
    expect(r.accounts[0]?.startPassword.length).toBeGreaterThan(8);
    expect(t.mail.outbox.slice(before).map((m) => m.to)).toContain(
      'alex.probe@example.test',
    );
    const list = (await admin.get('/api/school/classes'))
      .body as ClassListItem[];
    const c6d = list.find((c) => c.name === '6d');
    const detail = (await admin.get(`/api/school/classes/${c6d?.id}`))
      .body as ClassDetail;
    expect(detail.students).toEqual([
      expect.objectContaining({
        name: 'Kim Beispiel',
        username: 'kim.beispiel',
        requiresGuardianConsent: true,
      }),
    ]);
    // Ein zweiter Lauf legt niemanden doppelt an.
    const again = (
      await admin.post('/api/school/class-import/preview', {
        csv,
        schoolYear: year,
      })
    ).body as ClassImportPreview;
    expect(again.counts.create).toBe(0);
  });
});

describe('Einstellungen', () => {
  it('lesen und speichern, nur bekannte Felder', async () => {
    expect((await issuer.get('/api/school/settings')).status).toBe(403);
    const res = await admin.put('/api/school/settings', {
      loans: { approverRoles: ['school_admin', 'device_issuer'] },
      reminders: { daysBeforeDue: [3, 1], overdueRepeatDays: 2 },
      appointments: { selfServiceCutoffHours: 12 },
    });
    expect(res.status).toBe(200);
    const got = await admin.get('/api/school/settings');
    expect(got.body.settings.reminders).toEqual({
      daysBeforeDue: [3, 1],
      overdueRepeatDays: 2,
    });
    const unknown = await admin.put('/api/school/settings', {
      colors: { primary: 'red' },
    });
    expect(unknown.status).toBe(400);
  });

  it('die Geräteausgabe darf dann Ausleihen genehmigen', async () => {
    const fresh = new Client(t.app);
    await fresh.signInToSchool(`ausgabe@${A}`);
    const ctx = await fresh.get('/api/school/context');
    expect(ctx.body.permissions['loan.approve']).toEqual(['school']);
  });
});
