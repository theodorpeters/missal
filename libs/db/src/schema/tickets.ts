/**
 * Problemmeldungen und Reparatur.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  at,
  createdAt,
  pk,
  tenantFk,
  tenantKey,
  tenantPolicy,
  timestamps,
} from './_shared';
import { memberships } from './identity';
import { devices } from './inventory';
import { loans } from './loans';
import { schoolId } from './schools';

export const ticketCategory = pgEnum('ticket_category', [
  'display',
  'battery',
  'keyboard',
  'software',
  'login',
  'network',
  'accessory_missing',
  'loss_theft',
  'other',
]);
export const ticketPriority = pgEnum('ticket_priority', [
  'low',
  'normal',
  'high',
  'urgent',
]);
/** Siehe Zustandsautomat "Ticket". */
export const ticketStatus = pgEnum('ticket_status', [
  'new',
  'in_review',
  'in_repair',
  'waiting',
  'resolved',
  'closed',
]);
export const ticketWaitingReason = pgEnum('ticket_waiting_reason', [
  'reporter',
  'parts',
  'external_service',
]);
/** Ursache ohne automatische Schuldzuweisung. Entscheidet die Schule. */
export const damageCause = pgEnum('damage_cause', [
  'wear',
  'accident',
  'improper_use',
  'unknown',
]);

export const tickets = pgTable(
  'tickets',
  {
    id: pk(),
    schoolId: schoolId(),
    /**
     * Lesbare Nummer pro Schule (#123). Vergabe in der Transaktion unter
     * pg_advisory_xact_lock pro Schule: max(number) + 1.
     */
    number: integer().notNull(),
    deviceId: uuid(),
    /** Bezug zur Ausleihe, z. B. Schaden bei Rückgabe (Schadensfall). */
    loanId: uuid(),
    reporterMembershipId: uuid().notNull(),
    category: ticketCategory().notNull(),
    priority: ticketPriority().notNull().default('normal'),
    /** "Kannst du noch damit arbeiten?" */
    canStillWork: boolean(),
    title: text().notNull(),
    description: text(),
    status: ticketStatus().notNull().default('new'),
    waitingReason: ticketWaitingReason(),
    assigneeMembershipId: uuid(),
    replacementDeviceId: uuid(),
    damageCause: damageCause(),
    externalVendor: text(),
    externalReference: text(),
    /** In Cent, um Rundungsfehler zu vermeiden. */
    costCents: integer(),
    isWarrantyCase: boolean(),
    resolvedAt: at(),
    closedAt: at(),
    reopenedCount: integer().notNull().default(0),
    version: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique('tickets_school_number_uq').on(t.schoolId, t.number),
    index('tickets_school_status_idx').on(t.schoolId, t.status),
    index('tickets_device_idx').on(t.deviceId),
    index('tickets_assignee_idx').on(t.assigneeMembershipId),
    index('tickets_reporter_idx').on(t.reporterMembershipId),
    check('tickets_cost_positive', sql`cost_cents is null or cost_cents >= 0`),
    check(
      'tickets_waiting_reason',
      sql`(status = 'waiting') = (waiting_reason is not null)`,
    ),
    tenantFk('tickets_device_fk', t.deviceId, t.schoolId, devices),
    tenantFk('tickets_loan_fk', t.loanId, t.schoolId, loans),
    tenantFk(
      'tickets_reporter_fk',
      t.reporterMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'tickets_assignee_fk',
      t.assigneeMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'tickets_replacement_device_fk',
      t.replacementDeviceId,
      t.schoolId,
      devices,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Öffentliche Antworten und interne Notizen. Interne sieht nur das Personal (Prüfung in der API). */
export const ticketComments = pgTable(
  'ticket_comments',
  {
    id: pk(),
    schoolId: schoolId(),
    ticketId: uuid().notNull(),
    /** NULL = Systemnachricht, z. B. "Status geändert". */
    authorMembershipId: uuid(),
    body: text().notNull(),
    isInternal: boolean().notNull().default(false),
    createdAt: createdAt(),
    editedAt: at(),
  },
  (t) => [
    index('ticket_comments_ticket_idx').on(t.ticketId, t.createdAt),
    tenantFk(
      'ticket_comments_ticket_fk',
      t.ticketId,
      t.schoolId,
      tickets,
    ).onDelete('cascade'),
    tenantFk(
      'ticket_comments_author_fk',
      t.authorMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);
