/**
 * Terminbuchung: Ferien, Serien, Zeitfenster, Termine.
 */
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  at,
  pk,
  tenantFk,
  tenantKey,
  tenantPolicy,
  timestamps,
} from './_shared';
import { memberships } from './identity';
import { locations } from './inventory';
import { loans } from './loans';
import { schoolId } from './schools';
import { tickets } from './tickets';

export const appointmentPurpose = pgEnum('appointment_purpose', [
  'pickup',
  'return',
  'repair_dropoff',
  'repair_pickup',
]);
/** Siehe Zustandsautomat "Termin". */
export const appointmentStatus = pgEnum('appointment_status', [
  'booked',
  'completed',
  'no_show',
  'cancelled',
]);

/** Ferien und Feiertage pro Schule. In diesen Zeiträumen sind keine Termine buchbar. */
export const schoolHolidays = pgTable(
  'school_holidays',
  {
    id: pk(),
    schoolId: schoolId(),
    name: text().notNull(),
    startsOn: date().notNull(),
    endsOn: date().notNull(),
    ...timestamps(),
  },
  (t) => [
    check('school_holidays_range', sql`ends_on >= starts_on`),
    index('school_holidays_range_idx').on(t.schoolId, t.startsOn),
    tenantPolicy(),
  ],
);

/** Wiederkehrende Zeitfenster, z. B. "dienstags, 2. große Pause". Erzeugt konkrete Slots. */
export const appointmentSeries = pgTable(
  'appointment_series',
  {
    id: pk(),
    schoolId: schoolId(),
    locationId: uuid().notNull(),
    purpose: appointmentPurpose().notNull(),
    /** RFC-5545-Regel, z. B. "FREQ=WEEKLY;BYDAY=TU". */
    rrule: text().notNull(),
    startTime: time().notNull(),
    durationMinutes: smallint().notNull(),
    capacity: smallint().notNull(),
    validFrom: date().notNull(),
    validUntil: date(),
    createdByMembershipId: uuid(),
    ...timestamps(),
  },
  (t) => [
    check(
      'appointment_series_capacity',
      sql`capacity > 0 and duration_minutes > 0`,
    ),
    tenantFk(
      'appointment_series_location_fk',
      t.locationId,
      t.schoolId,
      locations,
    ),
    tenantFk(
      'appointment_series_created_by_fk',
      t.createdByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

export const appointmentSlots = pgTable(
  'appointment_slots',
  {
    id: pk(),
    schoolId: schoolId(),
    seriesId: uuid(),
    locationId: uuid().notNull(),
    purpose: appointmentPurpose().notNull(),
    startsAt: at().notNull(),
    endsAt: at().notNull(),
    /** Kapazität wird beim Buchen unter `select … for update` auf dem Slot geprüft. */
    capacity: smallint().notNull(),
    cancelledAt: at(),
    cancellationReason: text(),
    ...timestamps(),
  },
  (t) => [
    check('appointment_slots_range', sql`ends_at > starts_at`),
    check('appointment_slots_capacity', sql`capacity > 0`),
    index('appointment_slots_school_start_idx').on(t.schoolId, t.startsAt),
    tenantFk(
      'appointment_slots_series_fk',
      t.seriesId,
      t.schoolId,
      appointmentSeries,
    ),
    tenantFk(
      'appointment_slots_location_fk',
      t.locationId,
      t.schoolId,
      locations,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Jeder Termin hängt an genau einer Ausleihe oder einem Ticket. */
export const appointments = pgTable(
  'appointments',
  {
    id: pk(),
    schoolId: schoolId(),
    slotId: uuid().notNull(),
    attendeeMembershipId: uuid().notNull(),
    bookedByMembershipId: uuid().notNull(),
    status: appointmentStatus().notNull().default('booked'),
    loanId: uuid(),
    ticketId: uuid(),
    completedAt: at(),
    noShowAt: at(),
    cancelledAt: at(),
    cancelledByMembershipId: uuid(),
    cancellationReason: text(),
    ...timestamps(),
  },
  (t) => [
    check(
      'appointments_one_subject',
      sql`num_nonnulls(loan_id, ticket_id) = 1`,
    ),
    uniqueIndex('appointments_one_open_per_person_slot_uq')
      .on(t.slotId, t.attendeeMembershipId)
      .where(sql`status = 'booked'`),
    index('appointments_slot_idx').on(t.slotId),
    index('appointments_attendee_idx').on(t.attendeeMembershipId),
    tenantFk('appointments_slot_fk', t.slotId, t.schoolId, appointmentSlots),
    tenantFk(
      'appointments_attendee_fk',
      t.attendeeMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'appointments_booked_by_fk',
      t.bookedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'appointments_cancelled_by_fk',
      t.cancelledByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk('appointments_loan_fk', t.loanId, t.schoolId, loans),
    tenantFk('appointments_ticket_fk', t.ticketId, t.schoolId, tickets),
    tenantPolicy(),
  ],
);
