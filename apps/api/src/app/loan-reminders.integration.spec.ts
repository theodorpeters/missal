/**
 * Integrationstests Erinnerungen: überfällig setzen, E-Mails an Ausleihende,
 * Klassenleitung und Geräteausgabe, nichts doppelt, Verlängerung setzt zurück.
 * Der Lauf bekommt das Datum übergeben, so lassen sich Tage vorspulen.
 */
import { addDays, todayInBerlin } from '@missal/domain';
import { LoanRemindersService } from '../modules/loans/loan-reminders.service';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
let admin: Client;
let issuer: Client;
let reminders: LoanRemindersService;

/** JJJJ-MM-TT → TT.MM.JJJJ wie im Formular */
const de = (iso: string) => iso.split('-').reverse().join('.');
const due = addDays(todayInBerlin(), 2);

beforeAll(async () => {
  t = await createTestApp();
  reminders = t.app.get(LoanRemindersService);
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
});
afterAll(async () => {
  await t?.close();
});

async function issuedLoan(borrowerMembershipId?: string): Promise<string> {
  const created = await admin.post('/api/school/loans', {
    kind: 'short_term',
    requestedDeviceType: 'tablet',
    dueOn: de(due),
    ...(borrowerMembershipId ? { borrowerMembershipId } : {}),
  });
  expect(created.status).toBe(201);
  const approved = await admin.post(
    `/api/school/loans/${created.body.id}/approve`,
    { version: created.body.version },
  );
  const devices = await issuer.get(
    '/api/school/devices?status=available&pageSize=100',
  );
  const device = devices.body.items.find(
    (d: { model: { type: string } }) => d.model.type === 'tablet',
  );
  const assigned = await issuer.post(
    `/api/school/loans/${created.body.id}/assign`,
    { version: approved.body.version, deviceIds: [device.id] },
  );
  const issued = await issuer.post(
    `/api/school/loans/${created.body.id}/issue`,
    { version: assigned.body.version, condition: 'good' },
  );
  expect(issued.body.status).toBe('active');
  return created.body.id;
}

/** Neue E-Mails seit der letzten Abfrage. */
let seen = 0;
function newMails() {
  const mails = t.mail.outbox.slice(seen);
  seen = t.mail.outbox.length;
  return mails;
}

describe('Erinnerungen zu Ausleihen', () => {
  let own: string;
  let pupil: string;
  let pupilName: string;

  beforeAll(async () => {
    // Eine Ausleihe für den Schul-Admin selbst, eine für ein Kind aus der 7b
    // (Klassenleitung: die Lehrkraft aus den Demo-Daten).
    const teacher = new Client(t.app);
    await teacher.signInToSchool(`lehrkraft@${A}`);
    const members = (await teacher.get('/api/school/members')).body as {
      membershipId: string;
      givenName: string;
      familyName: string;
      roles: string[];
      classes: string[];
    }[];
    const child = members.find(
      (m) => m.roles.includes('student') && m.classes.includes('7b'),
    );
    if (!child) throw new Error('no student in 7b');
    pupilName = `${child.givenName} ${child.familyName}`;
    own = await issuedLoan();
    pupil = await issuedLoan(child.membershipId);
    newMails();
  });

  it('erinnert am Tag vor der Rückgabe, auch bei zwei Läufen nur einmal', async () => {
    const first = await reminders.run(addDays(due, -1));
    expect(first.dueSoon).toBe(2);
    await reminders.run(addDays(due, -1));
    const mails = newMails();
    expect(mails.filter((m) => m.to === `admin@${A}`)).toEqual([
      expect.objectContaining({
        subject: 'Erinnerung: Rückgabe deines Leihgeräts',
        text: expect.stringContaining(de(due)),
      }),
    ]);
    expect(mails.every((m) => !m.to.endsWith(B))).toBe(true);
  });

  it('setzt am Tag danach auf überfällig und informiert die Geräteausgabe', async () => {
    const r = await reminders.run(addDays(due, 1));
    expect(r).toMatchObject({ markedOverdue: 2, overdue: 2, homeroom: 0 });
    const detail = await admin.get(`/api/school/loans/${own}`);
    expect(detail.body.status).toBe('overdue');
    expect(
      detail.body.history.map((h: { action: string }) => h.action),
    ).toContain('loan.mark_overdue');
    const mails = newMails();
    expect(mails.map((m) => [m.to, m.subject])).toEqual(
      expect.arrayContaining([
        [`admin@${A}`, 'Dein Leihgerät ist überfällig'],
        [`ausgabe@${A}`, 'Überfällige Ausleihen'],
      ]),
    );
    const digest = mails.find((m) => m.to === `ausgabe@${A}`);
    expect(digest?.text).toContain('an 2 überfällige Ausleihen');
    expect(digest?.text).toContain('/loans?group=active');
  });

  it('wiederholt erst nach drei Tagen', async () => {
    await reminders.run(addDays(due, 2));
    await reminders.run(addDays(due, 3));
    expect(newMails()).toEqual([]);
    const r = await reminders.run(addDays(due, 4));
    expect(r.overdue).toBe(2);
    expect(newMails().map((m) => m.subject)).toContain(
      'Dein Leihgerät ist überfällig',
    );
  });

  it('informiert nach einer Woche die Klassenleitung', async () => {
    const r = await reminders.run(addDays(due, 7));
    expect(r.homeroom).toBe(1);
    const toTeacher = newMails().filter((m) => m.to === `lehrkraft@${A}`);
    expect(toTeacher).toHaveLength(1);
    expect(toTeacher[0]?.subject).toBe(
      'Überfälliges Leihgerät in deiner Klasse',
    );
    expect(toTeacher[0]?.text).toContain(pupilName);
    expect(toTeacher[0]?.text).toContain(`/loans/${pupil}`);
    await reminders.run(addDays(due, 8));
    expect(newMails().filter((m) => m.to === `lehrkraft@${A}`)).toEqual([]);
  });

  it('nach einer Verlängerung ist die Ausleihe wieder aktiv', async () => {
    const detail = await admin.get(`/api/school/loans/${own}`);
    const res = await admin.post(`/api/school/loans/${own}/extend`, {
      version: detail.body.version,
      dueOn: de(addDays(due, 30)),
    });
    expect(res.body.status).toBe('active');
    const r = await reminders.run(addDays(due, 9));
    expect(r.markedOverdue).toBe(0);
  });
});
