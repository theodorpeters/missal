/**
 * Integrationstests: Was Lehrkräfte sehen. Standard ist die ganze Schule; mit
 * `people.teacherScope = 'class'` nur die eigenen Klassen (Lena leitet die 7b).
 */
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';

let t: TestApp;
let admin: Client;
let teacher: Client;
let loanId: string;

interface Member {
  membershipId: string;
  roles: string[];
  classes: string[];
}

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  teacher = new Client(t.app);
  await teacher.signInToSchool(`lehrkraft@${A}`);

  const members = (await admin.get('/api/school/members')).body as Member[];
  const other = members.find(
    (m) => m.roles.includes('student') && !m.classes.includes('7b'),
  );
  const res = await admin.post('/api/school/loans', {
    kind: 'long_term',
    borrowerMembershipId: other?.membershipId,
  });
  expect(res.status).toBe(201);
  loanId = res.body.id;
});
afterAll(async () => {
  await t?.close();
});

async function classesSeen(): Promise<Set<string>> {
  const res = await teacher.get('/api/school/members');
  expect(res.status).toBe(200);
  return new Set(
    (res.body as Member[])
      .filter((m) => m.roles.includes('student'))
      .flatMap((m) => m.classes),
  );
}

describe('Reichweite der Lehrkräfte', () => {
  it('sieht standardmäßig Personen, Geräte und Ausleihen der ganzen Schule', async () => {
    const seen = await classesSeen();
    expect(seen.size).toBeGreaterThan(1);
    expect((await teacher.get('/api/school/devices')).status).toBe(200);
    expect((await teacher.get(`/api/school/loans/${loanId}`)).status).toBe(200);
    const list = await teacher.get('/api/school/loans');
    expect(list.body.items.map((l: { id: string }) => l.id)).toContain(loanId);
  });

  it('sieht nur die eigenen Klassen, wenn die Schule das einstellt', async () => {
    const current = (await admin.get('/api/school/settings')).body.settings;
    const res = await admin.put('/api/school/settings', {
      ...current,
      people: { teacherScope: 'class' },
    });
    expect(res.status).toBe(200);

    expect([...(await classesSeen())]).toEqual(['7b']);
    expect((await teacher.get('/api/school/devices')).status).toBe(403);
    expect((await teacher.get(`/api/school/loans/${loanId}`)).status).toBe(404);
    const list = await teacher.get('/api/school/loans');
    expect(list.body.items.map((l: { id: string }) => l.id)).not.toContain(
      loanId,
    );
  });

  it('lehnt unbekannte Werte ab', async () => {
    const res = await admin.put('/api/school/settings', {
      people: { teacherScope: 'everyone' },
    });
    expect(res.status).toBe(400);
  });
});
