import { z } from 'zod';
import { parseDateInput } from './inventory';
import { addDays } from './reminders';

/**
 * Termine an der Geräteausgabe: Sprechzeiten (wöchentliche Serien) erzeugen
 * Zeitfenster; Schüler buchen darin einen Termin zur Abholung, Rückgabe oder
 * Reparatur. Alle Zeiten gelten in Europe/Berlin.
 */
export const APPOINTMENT_PURPOSES = [
  'pickup',
  'return',
  'repair_dropoff',
  'repair_pickup',
] as const;
export type AppointmentPurpose = (typeof APPOINTMENT_PURPOSES)[number];

/** Wochentage wie in RFC 5545 (BYDAY), Montag zuerst. */
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** So weit im Voraus werden Zeitfenster erzeugt und sind buchbar. */
export const SLOT_HORIZON_DAYS = 56;

const isoDate = z
  .string('validation.required')
  .trim()
  .transform((v, ctx) => {
    const iso = parseDateInput(v);
    if (!iso) {
      ctx.addIssue({ code: 'custom', message: 'validation.date' });
      return z.NEVER;
    }
    return iso;
  });

export const seriesInputSchema = z
  .object({
    locationId: z.uuid('validation.required'),
    purpose: z.enum(APPOINTMENT_PURPOSES, 'validation.required'),
    weekdays: z.array(z.enum(WEEKDAYS)).min(1, 'validation.required'),
    startTime: z
      .string('validation.required')
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'validation.time'),
    durationMinutes: z.coerce
      .number()
      .int()
      .min(5, 'validation.invalid')
      .max(240, 'validation.invalid'),
    capacity: z.coerce
      .number()
      .int()
      .min(1, 'validation.invalid')
      .max(50, 'validation.invalid'),
    validFrom: isoDate,
    validUntil: z
      .string()
      .trim()
      .nullish()
      .transform((v, ctx) => {
        if (!v) return null;
        const iso = parseDateInput(v);
        if (!iso) {
          ctx.addIssue({ code: 'custom', message: 'validation.date' });
          return z.NEVER;
        }
        return iso;
      }),
  })
  .refine((v) => !v.validUntil || v.validUntil >= v.validFrom, {
    path: ['validUntil'],
    message: 'appointments.validation.untilBeforeFrom',
  });
export type SeriesInput = z.output<typeof seriesInputSchema>;

export const holidayInputSchema = z
  .object({
    name: z.string('validation.required').trim().min(1).max(100),
    startsOn: isoDate,
    endsOn: isoDate,
  })
  .refine((v) => v.endsOn >= v.startsOn, {
    path: ['endsOn'],
    message: 'appointments.validation.untilBeforeFrom',
  });
export type HolidayInput = z.output<typeof holidayInputSchema>;

export const bookAppointmentSchema = z
  .object({
    slotId: z.uuid('validation.required'),
    loanId: z.uuid().nullish(),
    ticketId: z.uuid().nullish(),
  })
  .refine((v) => Boolean(v.loanId) !== Boolean(v.ticketId), {
    path: ['loanId'],
    message: 'validation.invalid',
  });
export type BookAppointmentInput = z.output<typeof bookAppointmentSchema>;

export const rescheduleSchema = z.object({ slotId: z.uuid() });
export const cancelAppointmentSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500, 'validation.tooLong')
    .nullish()
    .transform((v) => v || null),
});
export const attendanceSchema = z.object({
  event: z.enum(['complete', 'mark_no_show']),
});
export const slotQuerySchema = z.object({
  purpose: z.enum(APPOINTMENT_PURPOSES),
});
export const dayQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export function seriesRrule(weekdays: readonly Weekday[]): string {
  const ordered = WEEKDAYS.filter((d) => weekdays.includes(d));
  return `FREQ=WEEKLY;BYDAY=${ordered.join(',')}`;
}

export function rruleWeekdays(rrule: string): Weekday[] {
  const by = /BYDAY=([A-Z,]+)/.exec(rrule)?.[1] ?? '';
  return by
    .split(',')
    .filter((d): d is Weekday => (WEEKDAYS as readonly string[]).includes(d));
}

/** Wochentag eines Datums (JJJJ-MM-TT) als MO…SU. */
export function weekdayOf(date: string): Weekday {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sonntag
  return WEEKDAYS[(day + 6) % 7] as Weekday;
}

/** Abstand Berlin zu UTC in Minuten zu einem Zeitpunkt (60 oder 120). */
function berlinOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const local = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
  );
  return Math.round((local - utcMs) / 60_000);
}

/** Datum + Uhrzeit in Berlin → Zeitpunkt (UTC). Richtig auch an der Zeitumstellung. */
export function berlinToUtc(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const asUtc = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0);
  const first = asUtc - berlinOffsetMinutes(asUtc) * 60_000;
  return new Date(asUtc - berlinOffsetMinutes(first) * 60_000);
}

export interface SeriesLike {
  rrule: string;
  startTime: string;
  durationMinutes: number;
  validFrom: string;
  validUntil: string | null;
}

export interface Holiday {
  startsOn: string;
  endsOn: string;
}

export function isHoliday(date: string, holidays: readonly Holiday[]): boolean {
  return holidays.some((h) => date >= h.startsOn && date <= h.endsOn);
}

/**
 * Zeitfenster einer Serie zwischen `from` und `to` (beide inklusive, JJJJ-MM-TT),
 * ohne Ferientage.
 */
export function expandSeries(
  series: SeriesLike,
  from: string,
  to: string,
  holidays: readonly Holiday[],
): { startsAt: Date; endsAt: Date }[] {
  const days = rruleWeekdays(series.rrule);
  const start = series.validFrom > from ? series.validFrom : from;
  const end =
    series.validUntil && series.validUntil < to ? series.validUntil : to;
  const out: { startsAt: Date; endsAt: Date }[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!days.includes(weekdayOf(d)) || isHoliday(d, holidays)) continue;
    const startsAt = berlinToUtc(d, series.startTime.slice(0, 5));
    out.push({
      startsAt,
      endsAt: new Date(startsAt.getTime() + series.durationMinutes * 60_000),
    });
  }
  return out;
}

/** Welche Termin-Art passt zu einer Ausleihe in diesem Status? */
export function loanPurpose(status: string): AppointmentPurpose | null {
  if (status === 'ready_for_pickup') return 'pickup';
  if (status === 'active' || status === 'overdue') return 'return';
  return null;
}

/** Welche Termin-Art passt zu einem Ticket in diesem Status? */
export function ticketPurpose(status: string): AppointmentPurpose | null {
  if (status === 'new' || status === 'in_review' || status === 'waiting')
    return 'repair_dropoff';
  if (status === 'resolved') return 'repair_pickup';
  return null;
}
