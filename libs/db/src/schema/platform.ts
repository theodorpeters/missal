/**
 * Querschnitt: Dateien, Formulare, Benachrichtigungen, Audit-Log.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appRole,
  at,
  createdAt,
  CURRENT_SCHOOL,
  pk,
  tenantFk,
  tenantKey,
  tenantPolicy,
  timestamps,
} from './_shared';
import { memberships } from './identity';
import { schoolId } from './schools';

// ---------------------------------------------------------------------------
// Dateien
// ---------------------------------------------------------------------------
export const attachmentOwner = pgEnum('attachment_owner', [
  'school',
  'device_model',
  'handover_protocol',
  'ticket',
  'ticket_comment',
  'loan_agreement',
  'signature',
]);

/**
 * Dateien liegen privat im Objektspeicher. Zugriff nur über kurzlebige signierte Links,
 * die die API nach Rechteprüfung erzeugt. Bilder werden beim Upload neu kodiert
 * (EXIF/Standort entfernt).
 *
 * owner_type + owner_id ist ein "polymorpher" Bezug ohne echten Fremdschlüssel.
 * Bewusster Kompromiss für den MVP; die API prüft den Bezug.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: pk(),
    schoolId: schoolId(),
    ownerType: attachmentOwner().notNull(),
    ownerId: uuid().notNull(),
    storageKey: text().notNull(),
    fileName: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    uploadedByMembershipId: uuid(),
    createdAt: createdAt(),
    deletedAt: at(),
  },
  (t) => [
    uniqueIndex('attachments_storage_key_uq').on(t.storageKey),
    index('attachments_owner_idx').on(t.ownerType, t.ownerId),
    check('attachments_size', sql`size_bytes > 0`),
    tenantFk(
      'attachments_uploaded_by_fk',
      t.uploadedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantPolicy(),
  ],
);

// ---------------------------------------------------------------------------
// Formulare (MVP: fest programmierte Formulare, Definition im Code)
// ---------------------------------------------------------------------------
export const formSubmissionStatus = pgEnum('form_submission_status', [
  'draft',
  'submitted',
]);

/**
 * Antworten bleiben an ihre Formularversion gebunden.
 * MVP: form_key/form_version verweisen auf Zod-Schemas in libs/shared/domain.
 * V1 (Baukasten): zusätzliche Tabelle form_definitions mit JSON-Schema pro Schule.
 */
export const formSubmissions = pgTable(
  'form_submissions',
  {
    id: pk(),
    schoolId: schoolId(),
    /** "loan_request" | "damage_report" | "loss_report" | "return" */
    formKey: text().notNull(),
    formVersion: integer().notNull(),
    status: formSubmissionStatus().notNull().default('draft'),
    submittedByMembershipId: uuid().notNull(),
    data: jsonb().notNull(),
    submittedAt: at(),
    ...timestamps(),
  },
  (t) => [
    index('form_submissions_owner_idx').on(
      t.submittedByMembershipId,
      t.formKey,
    ),
    tenantFk(
      'form_submissions_owner_fk',
      t.submittedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

// ---------------------------------------------------------------------------
// Benachrichtigungen
// ---------------------------------------------------------------------------
export const notificationChannel = pgEnum('notification_channel', [
  'in_app',
  'email',
  'push',
]);
export const deliveryStatus = pgEnum('delivery_status', [
  'pending',
  'sent',
  'failed',
  'skipped',
]);

/**
 * In-App-Nachricht. `payload` enthält nur IDs und Platzhalter, keine sensiblen Texte.
 * Der Text entsteht beim Anzeigen aus der i18n-Vorlage.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    schoolId: schoolId(),
    recipientMembershipId: uuid().notNull(),
    /** z. B. "loan.approved", "ticket.status_changed" (Liste in libs/shared/domain) */
    type: text().notNull(),
    payload: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
    readAt: at(),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_recipient_idx').on(t.recipientMembershipId, t.readAt),
    tenantFk(
      'notifications_recipient_fk',
      t.recipientMembershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Versand je Kanal (E-Mail, später Push), mit Wiederholungen. */
export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: pk(),
    schoolId: schoolId(),
    notificationId: uuid().notNull(),
    channel: notificationChannel().notNull(),
    status: deliveryStatus().notNull().default('pending'),
    attempts: smallint().notNull().default(0),
    /** Technischer Fehler ohne Personendaten. */
    lastError: text(),
    sentAt: at(),
    createdAt: createdAt(),
  },
  (t) => [
    index('notification_deliveries_pending_idx')
      .on(t.createdAt)
      .where(sql`status = 'pending'`),
    tenantFk(
      'notification_deliveries_notification_fk',
      t.notificationId,
      t.schoolId,
      notifications,
    ).onDelete('cascade'),
    tenantPolicy(),
  ],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    membershipId: uuid().notNull(),
    schoolId: schoolId(),
    type: text().notNull(),
    email: boolean().notNull().default(true),
    push: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.type] }),
    tenantFk(
      'notification_preferences_membership_fk',
      t.membershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantPolicy(),
  ],
);

// ---------------------------------------------------------------------------
// Audit-Log
// ---------------------------------------------------------------------------
export const auditActorKind = pgEnum('audit_actor_kind', [
  'user',
  'system',
  'platform_support',
]);

/**
 * Unveränderbar: Die App-Rolle darf nur lesen und anlegen (Policies + Grants).
 * Absichtlich OHNE Fremdschlüssel auf Personen, damit Einträge Löschungen überleben.
 * Löschen nach Frist nur über eine Wartungsrolle (Rückfrage 10).
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: pk(),
    schoolId: schoolId(),
    actorKind: auditActorKind().notNull(),
    actorMembershipId: uuid(),
    /** Nur bei Support-Zugriff: der Plattform-Admin. */
    actorUserId: uuid(),
    /** Berechtigungsname, z. B. "loan.approve" */
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: uuid(),
    before: jsonb(),
    after: jsonb(),
    requestId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_school_time_idx').on(t.schoolId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    pgPolicy('app_read', {
      for: 'select',
      to: appRole,
      using: sql`school_id = ${CURRENT_SCHOOL}`,
    }),
    pgPolicy('app_append', {
      for: 'insert',
      to: appRole,
      withCheck: sql`school_id = ${CURRENT_SCHOOL}`,
    }),
  ],
);
