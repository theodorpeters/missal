/**
 * Integrationstests Termine: Sprechzeiten anlegen, buchen für eine Ausleihe,
 * Plätze, absagen, Tagesliste und Anwesenheit, Erinnerung am Vortag, Ferien.
 */
import {
  addDays,
  todayInBerlin,
  type AppointmentSlotItem,
  type DayListResponse,
  type MyAppointmentsResponse,
} from '@missal/domain';
import { LoanRemindersService } from '../modules/loans/loan-reminders.service';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
let admin: Client;
let issuer: Client;
let student: Client;

const de = (iso: string) => iso.split('-').reverse().join('.');
const berlinDate = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(
    new Date(iso),
  );

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  student = new Client(t.app);
  await student.signInToSchool(`schueler@${A}`);
});
afterAll(async () => {
  await t?.close();
});

/** Kurze Ausleihe bis „abholbereit“ (ohne Vertrag). */
async function readyLoan(by: Client): Promise<string> {
  const created = await by.post('/api/school/loans', {
    kind: 'short_term',
    requestedDeviceType: 'tablet',
    dueOn: de(addDays(todayInBerlin(), 14)),
  });
  const approved = await admin.post(
    `/api/school/loans/${created.body.id}/approve`,
    { version: created.body.version },
  );
  const free = await issuer.get(
    '/api/school/devices?status=available&pageSize=100',
  );
  const device = free.body.items.find(
    (d: { model: { type: string } }) => d.model.type === 'tablet',
  );
  const assigned = await issuer.post(
    `/api/school/loans/${created.body.id}/assign`,
    { version: approved.body.version, deviceIds: [device.id] },
  );
  expect(assigned.body.status).toBe('ready_for_pickup');
  return created.body.id;
}

describe('Termine', () => {
  let seriesId: string;
  let loanId: string;
  let slot: AppointmentSlotItem;
  let appointmentId: string;

  it('Sprechzeiten legt die Geräteausgabe an, nicht Schüler', async () => {
    expect((await student.get('/api/school/appointments/hours')).status).toBe(
      403,
    );
    const hours = await issuer.get('/api/school/appointments/hours');
    expect(hours.body.canManageHolidays).toBe(false);
    const res = await issuer.post('/api/school/appointments/series', {
      locationId: hours.body.locations[0].id,
      purpose: 'pickup',
      weekdays: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
      startTime: '10:00',
      durationMinutes: 20,
      capacity: 1,
      validFrom: de(todayInBerlin()),
    });
    expect(res.status).toBe(201);
    seriesId = res.body.id;
  });

  it('ohne passende Ausleihe gibt es nichts zu buchen', async () => {
    const mine = (await student.get('/api/school/appointments/mine'))
      .body as MyAppointmentsResponse;
    expect(mine.subjects.filter((s) => s.purpose === 'pickup')).toEqual([]);
  });

  it('abholbereite Ausleihe: freie Zeitfenster und Buchung', async () => {
    loanId = await readyLoan(student);
    const mine = (await student.get('/api/school/appointments/mine'))
      .body as MyAppointmentsResponse;
    expect(mine.subjects).toContainEqual(
      expect.objectContaining({ kind: 'loan', id: loanId, purpose: 'pickup' }),
    );
    const slots = (
      await student.get('/api/school/appointments/slots?purpose=pickup')
    ).body as AppointmentSlotItem[];
    expect(slots.length).toBeGreaterThan(5);
    slot = slots[0] as AppointmentSlotItem;
    expect(new Date(slot.startsAt).getTime()).toBeGreaterThan(Date.now());
    expect(slot.free).toBe(1);

    const booked = await student.post('/api/school/appointments', {
      slotId: slot.id,
      loanId,
    });
    expect(booked.status).toBe(201);
    expect(booked.body).toMatchObject({
      status: 'booked',
      purpose: 'pickup',
      attendee: { name: 'Sam Schüler' },
    });
    appointmentId = booked.body.id;
    const twice = await student.post('/api/school/appointments', {
      slotId: slots[1]?.id,
      loanId,
    });
    expect(twice.body.code).toBe('CONFLICT');
  });

  it('ein voller Termin lässt sich nicht noch einmal buchen', async () => {
    const other = await readyLoan(admin);
    const res = await admin.post('/api/school/appointments', {
      slotId: slot.id,
      loanId: other,
    });
    expect(res.body.code).toBe('SLOT_FULL');
    const free = (
      await admin.get('/api/school/appointments/slots?purpose=pickup')
    ).body as AppointmentSlotItem[];
    expect(free.map((s) => s.id)).not.toContain(slot.id);
  });

  it('Tagesliste zeigt die Buchung; Erinnerung am Vortag', async () => {
    const date = berlinDate(slot.startsAt);
    const day = (await issuer.get(`/api/school/appointments/day?date=${date}`))
      .body as DayListResponse;
    const row = day.slots.find((s) => s.id === slot.id);
    expect(row?.appointments).toEqual([
      expect.objectContaining({ id: appointmentId, loanId }),
    ]);
    expect(row?.appointments[0]?.subject).toMatch(/\(.+\)/);

    const before = t.mail.outbox.length;
    await t.app.get(LoanRemindersService).run(addDays(date, -1));
    await t.app.get(LoanRemindersService).run(addDays(date, -1));
    const mails = t.mail.outbox
      .slice(before)
      .filter((m) => m.subject === 'Erinnerung: dein Termin morgen');
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe(`schueler@${A}`);
    expect(mails[0]?.text).toContain('10:00');
  });

  it('andere Schulen sehen die Tagesliste nicht', async () => {
    const other = new Client(t.app);
    await other.signInToSchool(`ausgabe@${B}`);
    const day = (
      await other.get(
        `/api/school/appointments/day?date=${berlinDate(slot.startsAt)}`,
      )
    ).body as DayListResponse;
    expect(day.slots.map((s) => s.id)).not.toContain(slot.id);
  });

  it('absagen und neu buchen, dann Anwesenheit', async () => {
    expect(
      (
        await student.post(
          `/api/school/appointments/${appointmentId}/cancel`,
          {},
        )
      ).status,
    ).toBe(204);
    const again = await student.post('/api/school/appointments', {
      slotId: slot.id,
      loanId,
    });
    expect(again.status).toBe(201);
    appointmentId = again.body.id;
    const done = await issuer.post(
      `/api/school/appointments/${appointmentId}/attendance`,
      { event: 'complete' },
    );
    expect(done.status).toBe(204);
    const day = (
      await issuer.get(
        `/api/school/appointments/day?date=${berlinDate(slot.startsAt)}`,
      )
    ).body as DayListResponse;
    expect(
      day.slots.find((s) => s.id === slot.id)?.appointments[0]?.status,
    ).toBe('completed');
  });

  it('Ferien sagen Termine ab und benachrichtigen', async () => {
    const date = berlinDate(slot.startsAt);
    // Neue Buchung im übernächsten Zeitfenster, das dann in die Ferien fällt.
    const slots = (
      await student.get('/api/school/appointments/slots?purpose=pickup')
    ).body as AppointmentSlotItem[];
    const later = slots.find((s) => berlinDate(s.startsAt) > date);
    const loan2 = await readyLoan(student);
    const booked = await student.post('/api/school/appointments', {
      slotId: later?.id,
      loanId: loan2,
    });
    expect(booked.status).toBe(201);
    const holidayDate = berlinDate(later?.startsAt ?? '');

    const forbidden = await issuer.post('/api/school/appointments/holidays', {
      name: 'Beweglicher Ferientag',
      startsOn: de(holidayDate),
      endsOn: de(holidayDate),
    });
    expect(forbidden.status).toBe(403);
    const before = t.mail.outbox.length;
    const res = await admin.post('/api/school/appointments/holidays', {
      name: 'Beweglicher Ferientag',
      startsOn: de(holidayDate),
      endsOn: de(holidayDate),
    });
    expect(res.status).toBe(201);
    await t.app.get(LoanRemindersService).deliverAll();
    expect(t.mail.outbox.slice(before)).toContainEqual(
      expect.objectContaining({
        to: `schueler@${A}`,
        subject: 'Dein Termin wurde abgesagt',
      }),
    );
    const mine = (await student.get('/api/school/appointments/mine'))
      .body as MyAppointmentsResponse;
    expect(mine.upcoming.map((u) => u.id)).not.toContain(booked.body.id);
    const free = (
      await student.get('/api/school/appointments/slots?purpose=pickup')
    ).body as AppointmentSlotItem[];
    expect(free.some((s) => berlinDate(s.startsAt) === holidayDate)).toBe(
      false,
    );
  });

  it('Sprechzeit beenden', async () => {
    const res = await issuer.post(
      `/api/school/appointments/series/${seriesId}/end`,
      {},
    );
    expect(res.status).toBe(204);
    const hours = await issuer.get('/api/school/appointments/hours');
    expect(
      hours.body.series.find((s: { id: string }) => s.id === seriesId)
        ?.validUntil,
    ).toBe(todayInBerlin());
  });
});
