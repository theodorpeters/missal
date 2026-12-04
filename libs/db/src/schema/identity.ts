/**
 * Personen, Anmeldung, Mitgliedschaften, Rollen, Klassen.
 *
 * Eine Person (`users`) ist schulübergreifend. Alles Schulbezogene hängt an der
 * Mitgliedschaft (`memberships`): Rollen, Klassen, Ausleihen, Tickets.
 *
 * `users`, `sessions`, `accounts`, `verifications`, `two_factors` und
 * `rate_limits` folgen dem Schema von Better Auth (ADR 0003). Spaltennamen in
 * TypeScript sind die Feldnamen, die Better Auth erwartet.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appRole,
  at,
  authRole,
  createdAt,
  CURRENT_SCHOOL,
  CURRENT_USER,
  pk,
  platformRole,
  tenantFk,
  tenantKey,
  tenantPolicy,
  timestamps,
} from './_shared';
import { schoolId, schools } from './schools';

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------
export const userStatus = pgEnum('user_status', [
  'active',
  'locked',
  'deactivated',
]);
export const membershipStatus = pgEnum('membership_status', [
  'active',
  'suspended',
  'left',
]);
/** Rollen innerhalb einer Schule. Plattform-Admin ist keine Schulrolle (`users.is_platform_admin`). */
export const schoolRole = pgEnum('school_role', [
  'school_admin',
  'device_issuer',
  'teacher',
  'student',
  'guardian',
]);
export const classStaffKind = pgEnum('class_staff_kind', [
  'homeroom',
  'teacher',
]);

const authOnly = () =>
  pgPolicy('auth_all', {
    for: 'all',
    to: authRole,
    using: sql`true`,
    withCheck: sql`true`,
  });

// ---------------------------------------------------------------------------
// Better Auth: Personen, Sitzungen, Konten, Verifikationen, 2FA, Rate-Limit
// ---------------------------------------------------------------------------
export const users = pgTable(
  'users',
  {
    id: pk(),
    /** Anzeigename, von Better Auth verlangt. Wird aus Vor- und Nachname gebildet. */
    name: text().notNull(),
    /** Bei Konten ohne E-Mail eine Platzhalter-Adresse unter `.invalid`. */
    email: text().notNull(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    /** Intern `<schulkürzel>~<benutzername>`, nur bei Konten ohne E-Mail. */
    username: text(),
    displayUsername: text(),
    twoFactorEnabled: boolean().notNull().default(false),
    givenName: text().notNull(),
    familyName: text().notNull(),
    locale: text().notNull().default('de'),
    status: userStatus().notNull().default('active'),
    mustChangePassword: boolean().notNull().default(false),
    isPlatformAdmin: boolean().notNull().default(false),
    usernameSchoolId: uuid().references(() => schools.id, {
      onDelete: 'restrict',
    }),
    lastLoginAt: at(),
    failedLoginCount: integer().notNull().default(0),
    lockedUntil: at(),
    /** Gesetzt, wenn der Personenbezug nach Löschfrist entfernt wurde. */
    anonymizedAt: at(),
    ...timestamps(),
    // Bewusst NICHT gespeichert: Geburtsdatum, Adresse, Telefon (Datensparsamkeit).
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    uniqueIndex('users_username_uq').on(t.username),
    check(
      'users_username_needs_school',
      sql`(username is null) = (username_school_id is null)`,
    ),
    authOnly(),
    // App: sich selbst und alle Mitglieder der aktuellen Schule sehen.
    pgPolicy('app_read_school_members', {
      for: 'select',
      to: appRole,
      using: sql`id = ${CURRENT_USER} or exists (
        select 1 from memberships m
        where m.user_id = users.id and m.school_id = ${CURRENT_SCHOOL}
      )`,
    }),
    // App: eigenes Profil ändern bzw. Berichtigung durch Schul-Admin (Rechteprüfung in der API).
    pgPolicy('app_update_school_members', {
      for: 'update',
      to: appRole,
      using: sql`id = ${CURRENT_USER} or exists (
        select 1 from memberships m
        where m.user_id = users.id and m.school_id = ${CURRENT_SCHOOL}
      )`,
    }),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: pk(),
    /** Better Auth speichert das Sitzungs-Token; im Cookie steht es signiert. */
    token: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: at().notNull(),
    /** Bleibt leer: IP-Tracking ist abgeschaltet (Datensparsamkeit). */
    ipAddress: text(),
    userAgent: text(),
    /** Gerade gewählte Schule (bei Mitgliedschaft in mehreren Schulen). */
    activeSchoolId: uuid().references(() => schools.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('sessions_token_uq').on(t.token),
    index('sessions_user_idx').on(t.userId),
    authOnly(),
  ],
);

/** Anmeldewege einer Person. Bei `provider_id = 'credential'` steht hier der Passwort-Hash. */
export const accounts = pgTable(
  'accounts',
  {
    id: pk(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: at(),
    refreshTokenExpiresAt: at(),
    scope: text(),
    password: text(),
    ...timestamps(),
  },
  (t) => [index('accounts_user_idx').on(t.userId), authOnly()],
);

/** Einmal-Tokens von Better Auth, z. B. Magic Links. */
export const verifications = pgTable(
  'verifications',
  {
    id: pk(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: at().notNull(),
    ...timestamps(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier), authOnly()],
);

export const twoFactors = pgTable(
  'two_factors',
  {
    id: pk(),
    /** TOTP-Geheimnis, von Better Auth mit BETTER_AUTH_SECRET verschlüsselt. */
    secret: text().notNull(),
    backupCodes: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    verified: boolean().notNull().default(true),
    failedVerificationCount: integer().notNull().default(0),
    lockedUntil: at(),
  },
  (t) => [
    index('two_factors_user_idx').on(t.userId),
    index('two_factors_secret_idx').on(t.secret),
    authOnly(),
  ],
);

/** Zähler für das Rate-Limiting von Better Auth (überlebt Neustarts, gilt für alle Instanzen). */
export const rateLimits = pgTable(
  'rate_limits',
  {
    id: pk(),
    key: text().notNull(),
    count: integer().notNull(),
    lastRequest: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [uniqueIndex('rate_limits_key_uq').on(t.key), authOnly()],
);

// ---------------------------------------------------------------------------
// Mitgliedschaft und Rollen
// ---------------------------------------------------------------------------
export const memberships = pgTable(
  'memberships',
  {
    id: pk(),
    schoolId: schoolId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: membershipStatus().notNull().default('active'),
    /** Ersatz für ein Geburtsdatum: Muss eine erziehungsberechtigte Person mitunterschreiben? */
    requiresGuardianConsent: boolean().notNull().default(false),
    joinedAt: at().notNull().defaultNow(),
    leftAt: at(),
    ...timestamps(),
  },
  (t) => [
    unique('memberships_school_user_uq').on(t.schoolId, t.userId),
    index('memberships_user_idx').on(t.userId),
    tenantKey(t),
    tenantPolicy(),
    // Auth: beim Login die Schulen einer Person auflisten.
    pgPolicy('auth_read', { for: 'select', to: authRole, using: sql`true` }),
  ],
);

/** Rollen sind Bündel von Berechtigungen. Das Bündel selbst steht im Code (libs/shared/domain). */
export const membershipRoles = pgTable(
  'membership_roles',
  {
    membershipId: uuid().notNull(),
    schoolId: schoolId(),
    role: schoolRole().notNull(),
    grantedByMembershipId: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.role] }),
    tenantFk(
      'membership_roles_membership_fk',
      t.membershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantFk(
      'membership_roles_granted_by_fk',
      t.grantedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantPolicy(),
    // Auth: Rollen für die Schulliste in „Mein Konto“.
    pgPolicy('auth_read', { for: 'select', to: authRole, using: sql`true` }),
  ],
);

// ---------------------------------------------------------------------------
// Klassen und Erziehungsberechtigte
// ---------------------------------------------------------------------------
export const classes = pgTable(
  'classes',
  {
    id: pk(),
    schoolId: schoolId(),
    /** z. B. "7b" */
    name: text().notNull(),
    /** z. B. "2026/27" */
    schoolYear: text().notNull(),
    archivedAt: at(),
    ...timestamps(),
  },
  (t) => [
    unique('classes_school_year_name_uq').on(t.schoolId, t.schoolYear, t.name),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Klassenleitung und weitere Lehrkräfte einer Klasse (Rückfrage 5). */
export const classStaff = pgTable(
  'class_staff',
  {
    classId: uuid().notNull(),
    membershipId: uuid().notNull(),
    schoolId: schoolId(),
    kind: classStaffKind().notNull().default('homeroom'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.classId, t.membershipId] }),
    tenantFk('class_staff_class_fk', t.classId, t.schoolId, classes).onDelete(
      'cascade',
    ),
    tenantFk(
      'class_staff_membership_fk',
      t.membershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantPolicy(),
  ],
);

export const classEnrollments = pgTable(
  'class_enrollments',
  {
    classId: uuid().notNull(),
    membershipId: uuid().notNull(),
    schoolId: schoolId(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.classId, t.membershipId] }),
    index('class_enrollments_membership_idx').on(t.membershipId),
    tenantFk(
      'class_enrollments_class_fk',
      t.classId,
      t.schoolId,
      classes,
    ).onDelete('cascade'),
    tenantFk(
      'class_enrollments_membership_fk',
      t.membershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantPolicy(),
  ],
);

export const guardianLinks = pgTable(
  'guardian_links',
  {
    id: pk(),
    schoolId: schoolId(),
    studentMembershipId: uuid().notNull(),
    guardianMembershipId: uuid().notNull(),
    confirmedAt: at(),
    createdByMembershipId: uuid(),
    ...timestamps(),
  },
  (t) => [
    unique('guardian_links_pair_uq').on(
      t.studentMembershipId,
      t.guardianMembershipId,
    ),
    check(
      'guardian_links_not_self',
      sql`student_membership_id <> guardian_membership_id`,
    ),
    tenantFk(
      'guardian_links_student_fk',
      t.studentMembershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantFk(
      'guardian_links_guardian_fk',
      t.guardianMembershipId,
      t.schoolId,
      memberships,
    ).onDelete('cascade'),
    tenantFk(
      'guardian_links_created_by_fk',
      t.createdByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantPolicy(),
  ],
);

// ---------------------------------------------------------------------------
// Einladungen und Support-Freigaben
// ---------------------------------------------------------------------------
export const invitations = pgTable(
  'invitations',
  {
    id: pk(),
    schoolId: schoolId(),
    /** Leer bei Einladungslinks, die weitergegeben werden. */
    email: text(),
    roles: schoolRole().array().notNull(),
    classId: uuid(),
    /** SHA-256 des Tokens. Das Token selbst steht nur im Link. */
    tokenHash: text().notNull(),
    expiresAt: at().notNull(),
    /** NULL, wenn die Plattform den ersten Schul-Admin einlädt. */
    invitedByMembershipId: uuid(),
    acceptedAt: at(),
    acceptedUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    revokedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invitations_token_uq').on(t.tokenHash),
    check('invitations_has_roles', sql`cardinality(roles) > 0`),
    tenantFk('invitations_class_fk', t.classId, t.schoolId, classes),
    tenantFk(
      'invitations_invited_by_fk',
      t.invitedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantKey(t),
    tenantPolicy(),
    // Auth: Token prüfen und Einladung als angenommen markieren.
    pgPolicy('auth_read', { for: 'select', to: authRole, using: sql`true` }),
    pgPolicy('auth_accept', {
      for: 'update',
      to: authRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
    // Plattform: nur Einladungen für Schul-Admins anlegen und deren Status sehen.
    pgPolicy('platform_invite_admins', {
      for: 'insert',
      to: platformRole,
      withCheck: sql`'school_admin' = any(roles)`,
    }),
    pgPolicy('platform_read_admin_invites', {
      for: 'select',
      to: platformRole,
      using: sql`'school_admin' = any(roles)`,
    }),
  ],
);

/**
 * Zeitlich begrenzter Support-Zugriff eines Plattform-Admins, freigegeben von der Schule.
 * Solange eine Freigabe aktiv ist, darf die API den Schulkontext für diese Person setzen
 * (nur lesend, jede Aktion im Audit-Log mit actor_kind = 'platform_support').
 */
export const supportGrants = pgTable(
  'support_grants',
  {
    id: pk(),
    schoolId: schoolId(),
    platformUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    grantedByMembershipId: uuid().notNull(),
    reason: text().notNull(),
    startsAt: at().notNull().defaultNow(),
    expiresAt: at().notNull(),
    revokedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [
    check('support_grants_window', sql`expires_at > starts_at`),
    tenantFk(
      'support_grants_granted_by_fk',
      t.grantedByMembershipId,
      t.schoolId,
      memberships,
    ),
    tenantPolicy(),
    pgPolicy('platform_read_own', {
      for: 'select',
      to: platformRole,
      using: sql`platform_user_id = ${CURRENT_USER}`,
    }),
  ],
);
