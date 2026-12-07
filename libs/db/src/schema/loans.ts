/**
 * Ausleihe, Leihvertrag, Unterschriften, Übergabeprotokolle.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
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
import { deviceCondition, devices, deviceType } from './inventory';
import { schoolId } from './schools';
import type { HandoverChecklist } from './types';

export const loanKind = pgEnum('loan_kind', ['long_term', 'short_term']);
/** Siehe Zustandsautomat "Ausleihe". Nur der Automat schreibt diese Spalte. */
export const loanStatus = pgEnum('loan_status', [
  'requested',
  'rejected',
  'approved',
  'awaiting_signature',
  'ready_for_pickup',
  'active',
  'overdue',
  'returned',
  'closed',
  'cancelled',
]);
export const agreementStatus = pgEnum('agreement_status', [
  'pending_signatures',
  'completed',
  'voided',
]);
export const signerRole = pgEnum('signer_role', [
  'borrower',
  'guardian',
  'school',
]);
export const signatureMethod = pgEnum('signature_method', [
  'drawn',
  'paper_scan',
]);
export const handoverKind = pgEnum('handover_kind', ['issue', 'return']);

export const loans = pgTable(
  'loans',
  {
    id: pk(),
    schoolId: schoolId(),
    kind: loanKind().notNull(),
    status: loanStatus().notNull().default('requested'),
    borrowerMembershipId: uuid().notNull(),
    /** Wer den Antrag gestellt hat (die Person selbst oder z. B. der Schul-Admin). */
    requestedByMembershipId: uuid().notNull(),
    /** Beim Antrag ist oft noch kein konkretes Gerät zugeordnet, nur der Typ. */
    requestedDeviceType: deviceType(),
    reason: text(),
    startsOn: date(),
    dueOn: date(),
    decidedByMembershipId: uuid(),
    decidedAt: at(),
    rejectionReason: text(),
    /** Kaution nur als Vermerk. */
    depositNote: text(),
    activatedAt: at(),
    returnedAt: at(),
    closedAt: at(),
    cancelledAt: at(),
    cancellationReason: text(),
    /** Verweis auf das ausgefüllte Antragsformular. */
    requestSubmissionId: uuid(),
    /** Optimistisches Sperren: Übergänge prüfen `where version = ?`, damit zwei Klicks nicht kollidieren. */
    version: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index('loans_school_status_idx').on(t.schoolId, t.status),
    index('loans_borrower_idx').on(t.borrowerMembershipId),
    index('loans_due_idx')
      .on(t.schoolId, t.dueOn)
      .where(sql`status in ('active', 'overdue')`),
    check(
      'loans_due_after_start',
      sql`due_on is null or starts_on is null or due_on >= starts_on`,
    ),
    tenantFk(
      'loans_borrower_fk',
      t.borrowerMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'loans_requested_by_fk',
      t.requestedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'loans_decided_by_fk',
      t.decidedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/**
 * Welche Geräte zu einer Ausleihe gehören. `releasedAt` = zurückgegeben oder storniert.
 * Ein Gerät kann nur in einer offenen Ausleihe stecken (partieller Unique-Index).
 */
export const loanItems = pgTable(
  'loan_items',
  {
    id: pk(),
    schoolId: schoolId(),
    loanId: uuid().notNull(),
    deviceId: uuid().notNull(),
    assignedAt: at().notNull().defaultNow(),
    releasedAt: at(),
  },
  (t) => [
    uniqueIndex('loan_items_open_device_uq')
      .on(t.deviceId)
      .where(sql`released_at is null`),
    index('loan_items_loan_idx').on(t.loanId),
    tenantFk('loan_items_loan_fk', t.loanId, t.schoolId, loans).onDelete(
      'cascade',
    ),
    tenantFk('loan_items_device_fk', t.deviceId, t.schoolId, devices),
    tenantPolicy(),
  ],
);

/** Vertragsvorlage pro Schule mit Platzhaltern ({{name}}, {{serial}} …), versioniert. */
export const agreementTemplates = pgTable(
  'agreement_templates',
  {
    id: pk(),
    schoolId: schoolId(),
    version: integer().notNull(),
    title: text().notNull(),
    bodyMarkdown: text().notNull(),
    publishedAt: at(),
    retiredAt: at(),
    createdByMembershipId: uuid(),
    ...timestamps(),
  },
  (t) => [
    unique('agreement_templates_school_version_uq').on(t.schoolId, t.version),
    tenantFk(
      'agreement_templates_created_by_fk',
      t.createdByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

export const loanAgreements = pgTable(
  'loan_agreements',
  {
    id: pk(),
    schoolId: schoolId(),
    loanId: uuid().notNull(),
    templateId: uuid().notNull(),
    /** Ausgefüllter Vertragstext als Beweis, was genau unterschrieben wurde. */
    renderedText: text().notNull(),
    /** SHA-256 von renderedText. Ändert sich der Text, sind Unterschriften ungültig. */
    contentSha256: text().notNull(),
    status: agreementStatus().notNull().default('pending_signatures'),
    /** Fertiges PDF im Objektspeicher (nach allen Unterschriften). */
    pdfKey: text(),
    completedAt: at(),
    voidedAt: at(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('loan_agreements_one_open_per_loan_uq')
      .on(t.loanId)
      .where(sql`status <> 'voided'`),
    tenantFk('loan_agreements_loan_fk', t.loanId, t.schoolId, loans).onDelete(
      'cascade',
    ),
    tenantFk(
      'loan_agreements_template_fk',
      t.templateId,
      t.schoolId,
      agreementTemplates,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

export const signatures = pgTable(
  'signatures',
  {
    id: pk(),
    schoolId: schoolId(),
    agreementId: uuid().notNull(),
    /** Leer, wenn ein Elternteil ohne Konto über einen Link unterschrieben hat. */
    signerMembershipId: uuid(),
    /** Name, den die Person beim Unterschreiben über einen Link eingetragen hat. */
    signerName: text(),
    signerRole: signerRole().notNull(),
    method: signatureMethod().notNull(),
    /** Bild der gezeichneten Unterschrift bzw. Scan (Objektspeicher). */
    imageKey: text(),
    /** Hash des Vertragstexts zum Zeitpunkt der Unterschrift. */
    contentSha256: text().notNull(),
    signedAt: at().notNull().defaultNow(),
  },
  (t) => [
    unique('signatures_once_per_role_uq').on(
      t.agreementId,
      t.signerRole,
      t.signerMembershipId,
    ),
    check(
      'signatures_signer_known',
      sql`signer_membership_id is not null or signer_name is not null`,
    ),
    tenantFk(
      'signatures_agreement_fk',
      t.agreementId,
      t.schoolId,
      loanAgreements,
    ).onDelete('cascade'),
    tenantFk(
      'signatures_signer_fk',
      t.signerMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/**
 * Link zum Unterschreiben für Eltern ohne Konto. Gespeichert wird nur der Hash
 * des Tokens; der Link gilt einmal und läuft ab.
 */
export const signingLinks = pgTable(
  'signing_links',
  {
    id: pk(),
    schoolId: schoolId(),
    loanId: uuid().notNull(),
    agreementId: uuid().notNull(),
    signerRole: signerRole().notNull(),
    /** Für wen der Link ist (zur Anzeige in der Ausleihe). */
    recipientName: text().notNull(),
    recipientEmail: text(),
    tokenHash: text().notNull(),
    createdByMembershipId: uuid(),
    createdAt: createdAt(),
    expiresAt: at().notNull(),
    usedAt: at(),
    revokedAt: at(),
    signatureId: uuid(),
  },
  (t) => [
    uniqueIndex('signing_links_token_uq').on(t.tokenHash),
    index('signing_links_loan_idx').on(t.loanId),
    tenantFk('signing_links_loan_fk', t.loanId, t.schoolId, loans).onDelete(
      'cascade',
    ),
    tenantFk(
      'signing_links_agreement_fk',
      t.agreementId,
      t.schoolId,
      loanAgreements,
    ).onDelete('cascade'),
    tenantFk(
      'signing_links_created_by_fk',
      t.createdByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantFk(
      'signing_links_signature_fk',
      t.signatureId,
      t.schoolId,
      signatures,
    ),
    tenantPolicy(),
  ],
);

/** Beweis bei Schäden: Zustand, Zubehör-Checkliste und Fotos (Fotos über attachments). */
export const handoverProtocols = pgTable(
  'handover_protocols',
  {
    id: pk(),
    schoolId: schoolId(),
    loanId: uuid().notNull(),
    kind: handoverKind().notNull(),
    performedByMembershipId: uuid().notNull(),
    performedAt: at().notNull().defaultNow(),
    condition: deviceCondition().notNull(),
    checklist: jsonb()
      .$type<HandoverChecklist>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    damageFound: boolean().notNull().default(false),
    notes: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('handover_protocols_loan_idx').on(t.loanId),
    tenantFk('handover_protocols_loan_fk', t.loanId, t.schoolId, loans),
    tenantFk(
      'handover_protocols_performed_by_fk',
      t.performedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);
