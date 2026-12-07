/**
 * Integrationstests Löschfristen: Was älter als die Frist ist, verschwindet samt
 * Dateien; was noch gebraucht wird, bleibt. Austritt und Anonymisierung.
 * Alte Datensätze legen die Tests direkt als Owner an (zurückdatiert).
 */
import { Pool } from 'pg';
import { StorageService } from '../core/storage/storage.service';
import { RetentionService } from '../modules/school/retention.service';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const MONTH = 30 * 86_400_000;
const ago = (months: number) => new Date(Date.now() - months * MONTH);

let t: TestApp;
let owner: Pool;
let admin: Client;
let schoolId: string;
let retention: RetentionService;
let storage: StorageService;

interface Member {
  membershipId: string;
  givenName: string;
  familyName: string;
  roles: string[];
  classes: string[];
}

async function one<T>(text: string, values: unknown[] = []): Promise<T> {
  const res = await owner.query(text, values);
  return res.rows[0] as T;
}

let students: Member[];
let locationId: string;
let templateId: string;

beforeAll(async () => {
  t = await createTestApp();
  owner = new Pool({ connectionString: t.db.env.DATABASE_OWNER_URL });
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  schoolId = admin.schoolId ?? '';
  retention = t.app.get(RetentionService);
  storage = t.app.get(StorageService);
  const members = (await admin.get('/api/school/members')).body as Member[];
  students = members.filter(
    (m) => m.roles.includes('student') && m.classes.includes('5a'),
  );
  locationId = (
    await one<{ id: string }>(
      'select id from locations where school_id = $1 limit 1',
      [schoolId],
    )
  ).id;
  templateId = (
    await one<{ id: string }>(
      `insert into agreement_templates (school_id, version, title, body_markdown, published_at)
       values ($1, 99, 'Alt', 'Text', now()) returning id`,
      [schoolId],
    )
  ).id;
});
afterAll(async () => {
  await owner?.end();
  await t?.close();
});

/** Abgeschlossene Ausleihe mit Vertrag und Unterschrift (Bild im Speicher). */
async function closedLoan(
  borrower: string,
  closedAt: Date,
): Promise<{ id: string; key: string }> {
  const loan = await one<{ id: string }>(
    `insert into loans (school_id, kind, status, borrower_membership_id, requested_by_membership_id, closed_at)
     values ($1, 'long_term', 'closed', $2, $2, $3) returning id`,
    [schoolId, borrower, closedAt],
  );
  const agreement = await one<{ id: string }>(
    `insert into loan_agreements (school_id, loan_id, template_id, rendered_text, content_sha256, status)
     values ($1, $2, $3, 'Text', repeat('a', 64), 'completed') returning id`,
    [schoolId, loan.id, templateId],
  );
  const key = StorageService.key(schoolId, 'signatures', agreement.id, 'x.png');
  await storage.put(key, Buffer.from('png'), 'image/png');
  await owner.query(
    `insert into signatures (school_id, agreement_id, signer_membership_id, signer_role, method, image_key, content_sha256)
     values ($1, $2, $3, 'borrower', 'drawn', $4, repeat('a', 64))`,
    [schoolId, agreement.id, borrower, key],
  );
  return { id: loan.id, key };
}

async function exists(table: string, id: string): Promise<boolean> {
  const res = await owner.query(`select 1 from ${table} where id = $1`, [id]);
  return res.rowCount === 1;
}

describe('Löschfristen', () => {
  it('löscht alte Ausleihen samt Vertrag und Dateien, junge bleiben', async () => {
    const [s1, s2] = students;
    const old = await closedLoan(s1?.membershipId ?? '', ago(13));
    const recent = await closedLoan(s2?.membershipId ?? '', ago(2));
    // Eine alte Ausleihe, auf die noch eine offene Meldung verweist, bleibt.
    const linked = await closedLoan(s2?.membershipId ?? '', ago(20));
    const ticket = await one<{ id: string }>(
      `insert into tickets (school_id, number, loan_id, reporter_membership_id, category, title, status)
       values ($1, 9001, $2, $3, 'display', 'Display', 'new') returning id`,
      [schoolId, linked.id, s2?.membershipId],
    );

    const r = await retention.runForSchool(schoolId);
    expect(r.loans).toBe(1);
    expect(await exists('loans', old.id)).toBe(false);
    expect(await storage.get(old.key)).toBeNull();
    expect(await exists('loans', recent.id)).toBe(true);
    expect(await storage.get(recent.key)).not.toBeNull();
    expect(await exists('loans', linked.id)).toBe(true);
    expect(await exists('tickets', ticket.id)).toBe(true);
  });

  it('löscht erledigte Meldungen nach der Frist mit Kommentaren', async () => {
    const reporter = students[2]?.membershipId;
    const done = await one<{ id: string }>(
      `insert into tickets (school_id, number, reporter_membership_id, category, title, status, resolved_at, closed_at)
       values ($1, 9002, $2, 'battery', 'Akku', 'closed', $3, $3) returning id`,
      [schoolId, reporter, ago(14)],
    );
    const comment = await one<{ id: string }>(
      `insert into ticket_comments (school_id, ticket_id, author_membership_id, body)
       values ($1, $2, $3, 'Danke') returning id`,
      [schoolId, done.id, reporter],
    );
    const fresh = await one<{ id: string }>(
      `insert into tickets (school_id, number, reporter_membership_id, category, title, status, resolved_at)
       values ($1, 9003, $2, 'battery', 'Akku', 'resolved', $3) returning id`,
      [schoolId, reporter, ago(3)],
    );
    const r = await retention.runForSchool(schoolId);
    expect(r.tickets).toBe(1);
    expect(await exists('tickets', done.id)).toBe(false);
    expect(await exists('ticket_comments', comment.id)).toBe(false);
    expect(await exists('tickets', fresh.id)).toBe(true);
  });

  it('löscht vergangene Termine nach drei Monaten', async () => {
    const slot = await one<{ id: string }>(
      `insert into appointment_slots (school_id, location_id, purpose, starts_at, ends_at, capacity)
       values ($1, $2, 'pickup', $3, $3::timestamptz + interval '15 minutes', 1) returning id`,
      [schoolId, locationId, ago(4)],
    );
    const loan = await one<{ id: string }>(
      `insert into loans (school_id, kind, status, borrower_membership_id, requested_by_membership_id)
       values ($1, 'long_term', 'approved', $2, $2) returning id`,
      [schoolId, students[0]?.membershipId],
    );
    const booked = await one<{ id: string }>(
      `insert into appointments (school_id, slot_id, attendee_membership_id, booked_by_membership_id, loan_id)
       values ($1, $2, $3, $3, $4) returning id`,
      [schoolId, slot.id, students[0]?.membershipId, loan.id],
    );
    const r = await retention.runForSchool(schoolId);
    expect(r.appointments).toBe(1);
    expect(await exists('appointments', booked.id)).toBe(false);
    expect(await exists('appointment_slots', slot.id)).toBe(false);
  });

  it('kürzt das Audit-Log, aber nie unter die Untergrenzen', async () => {
    const loanId = (
      await one<{ id: string }>(
        `select id from loans where school_id = $1 limit 1`,
        [schoolId],
      )
    ).id;
    const entry = async (type: string, id: string | null, months: number) =>
      (
        await one<{ id: string }>(
          `insert into audit_logs (school_id, actor_kind, action, entity_type, entity_id, created_at)
           values ($1, 'system', 'test', $2, $3, $4) returning id`,
          [schoolId, type, id, ago(months)],
        )
      ).id;
    const gone = await entry('loan', '00000000-0000-4000-8000-000000000001', 7);
    const veryOld = await entry('device', null, 25);
    const kept = await entry('device', null, 13);
    const ofLiveLoan = await entry('loan', loanId, 30);
    const tooYoung = await entry(
      'loan',
      '00000000-0000-4000-8000-000000000002',
      2,
    );

    const r = await retention.runForSchool(schoolId);
    expect(r.auditLogs).toBeGreaterThanOrEqual(2);
    expect(await exists('audit_logs', gone)).toBe(false);
    expect(await exists('audit_logs', veryOld)).toBe(false);
    expect(await exists('audit_logs', kept)).toBe(true);
    expect(await exists('audit_logs', ofLiveLoan)).toBe(true);
    expect(await exists('audit_logs', tooYoung)).toBe(true);
    // Der Lauf selbst steht im Audit-Log.
    const run = await one<{ n: number }>(
      `select count(*)::int as n from audit_logs where school_id = $1 and action = 'retention.run'`,
      [schoolId],
    );
    expect(run.n).toBeGreaterThan(0);
  });

  it('die Datenbank verweigert eine kürzere Frist als 12 Monate', async () => {
    const c = await owner.connect();
    try {
      await c.query(`select set_config('app.school_id', $1, false)`, [
        schoolId,
      ]);
      await expect(
        c.query(`select purge_audit_logs(now() - interval '3 months')`),
      ).rejects.toThrow(/at least 12 months/);
    } finally {
      c.release();
    }
  });

  it('lehnt zu kurze Fristen in den Einstellungen ab', async () => {
    const res = await admin.put('/api/school/settings', {
      retention: { loansMonths: 3 },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({
      'retention.loansMonths': 'retention.validation.min',
    });
  });
});

describe('Anonyme Statistik', () => {
  it('zählt gelöschte Vorgänge weiter mit, ohne Personen', async () => {
    const archived = await owner.query(
      `select metric, key, count from usage_stats where school_id = $1 order by metric, key`,
      [schoolId],
    );
    expect(archived.rows).toEqual(
      expect.arrayContaining([
        { metric: 'loan', key: 'long_term.closed', count: 1 },
        { metric: 'ticket', key: 'battery', count: 1 },
        { metric: 'appointment', key: 'pickup.booked', count: 1 },
      ]),
    );
    const columns = await owner.query(
      `select column_name from information_schema.columns where table_name = 'usage_stats'`,
    );
    expect(
      columns.rows.map((c: { column_name: string }) => c.column_name),
    ).not.toContain('membership_id');

    const year = new Date().getFullYear();
    const live = await one<{ n: number }>(
      `select count(*)::int as n from loans where school_id = $1 and kind = 'long_term' and status = 'closed'`,
      [schoolId],
    );
    const res = await admin.get(`/api/school/stats?year=${year}`);
    expect(res.status).toBe(200);
    const row = res.body.rows.find(
      (r: { metric: string; key: string }) =>
        r.metric === 'loan' && r.key === 'long_term.closed',
    );
    expect(row.count).toBe(live.n + 1);
    expect(res.body.months).toHaveLength(12);
  });

  it('nur der Schul-Admin sieht die Statistik', async () => {
    const teacher = new Client(t.app);
    await teacher.signInToSchool(`lehrkraft@${A}`);
    expect((await teacher.get('/api/school/stats?year=2026')).status).toBe(403);
    expect((await admin.get('/api/school/stats?year=abc')).status).toBe(400);
  });
});

describe('Austritt und Anonymisierung', () => {
  it('verlangt, dass offene Ausleihen erst abgeschlossen werden', async () => {
    const borrower = students[3]?.membershipId ?? '';
    await owner.query(
      `insert into loans (school_id, kind, status, borrower_membership_id, requested_by_membership_id)
       values ($1, 'long_term', 'requested', $2, $2)`,
      [schoolId, borrower],
    );
    const res = await admin.post(`/api/school/members/${borrower}/leave`, {});
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OPEN_LOANS');
  });

  it('trägt aus und anonymisiert nach der Frist', async () => {
    const person = students[4];
    if (!person) throw new Error('zu wenige Demo-Schüler');
    const teacher = new Client(t.app);
    await teacher.signInToSchool(`lehrkraft@${A}`);
    expect(
      (
        await teacher.post(
          `/api/school/members/${person.membershipId}/leave`,
          {},
        )
      ).status,
    ).toBe(403);

    const res = await admin.post(
      `/api/school/members/${person.membershipId}/leave`,
      {},
    );
    expect(res.status).toBe(204);
    const list = (await admin.get('/api/school/members')).body as Member[];
    expect(list.some((m) => m.membershipId === person.membershipId)).toBe(
      false,
    );
    const enrolled = await owner.query(
      'select 1 from class_enrollments where membership_id = $1',
      [person.membershipId],
    );
    expect(enrolled.rowCount).toBe(0);

    // Vor Ablauf der Frist bleibt der Name.
    await retention.runForSchool(schoolId);
    const before = await one<{ given_name: string }>(
      `select u.given_name from users u join memberships m on m.user_id = u.id where m.id = $1`,
      [person.membershipId],
    );
    expect(before.given_name).toBe(person.givenName);

    await owner.query(`update memberships set left_at = $2 where id = $1`, [
      person.membershipId,
      ago(4),
    ]);
    const r = await retention.runForSchool(schoolId);
    expect(r.accounts).toBe(1);
    const after = await one<{
      given_name: string;
      family_name: string;
      email: string;
      status: string;
      anonymized_at: Date | null;
    }>(
      `select u.given_name, u.family_name, u.email, u.status, u.anonymized_at
       from users u join memberships m on m.user_id = u.id where m.id = $1`,
      [person.membershipId],
    );
    expect(after).toMatchObject({
      given_name: 'Ehemalige',
      family_name: 'Person',
      status: 'deactivated',
    });
    expect(after.email).toMatch(/@no-email\.missal\.invalid$/);
    expect(after.anonymized_at).not.toBeNull();
  });

  it('niemand trägt sich selbst aus', async () => {
    const me = await one<{ id: string }>(
      `select m.id from memberships m join users u on u.id = m.user_id
       where u.email = $1 and m.school_id = $2`,
      [`admin@${A}`, schoolId],
    );
    expect(
      (await admin.post(`/api/school/members/${me.id}/leave`, {})).status,
    ).toBe(409);
  });
});
