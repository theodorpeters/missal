/**
 * Mandant: die Schule. Einzige Tabelle ohne school_id.
 */
import { sql } from 'drizzle-orm';
import {
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appRole,
  authRole,
  CURRENT_SCHOOL,
  pk,
  platformRole,
  timestamps,
} from './_shared';
import type { SchoolSettings } from '@missal/domain';

export const schoolStatus = pgEnum('school_status', ['active', 'suspended']);

export const schools = pgTable(
  'schools',
  {
    id: pk(),
    name: text().notNull(),
    /** Kurzname für URLs und das Login von Konten ohne E-Mail, z. B. "ziehenschule". */
    slug: text().notNull(),
    street: text(),
    postalCode: text(),
    city: text(),
    /** Schlüssel im Objektspeicher, kein öffentlicher Link. */
    logoKey: text(),
    brandColor: text(),
    timezone: text().notNull().default('Europe/Berlin'),
    defaultLocale: text().notNull().default('de'),
    status: schoolStatus().notNull().default('active'),
    settings: jsonb()
      .$type<SchoolSettings>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('schools_slug_uq').on(t.slug),
    // App: nur die eigene Schule lesen und ändern. Anlegen/Löschen nur über die Plattform.
    pgPolicy('app_read_own', {
      for: 'select',
      to: appRole,
      using: sql`id = ${CURRENT_SCHOOL}`,
    }),
    pgPolicy('app_update_own', {
      for: 'update',
      to: appRole,
      using: sql`id = ${CURRENT_SCHOOL}`,
      withCheck: sql`id = ${CURRENT_SCHOOL}`,
    }),
    // Auth: Schulname/Slug beim Login anzeigen bzw. auflösen.
    pgPolicy('auth_read', { for: 'select', to: authRole, using: sql`true` }),
    // Plattform: Schulen verwalten (enthält keine Schülerdaten).
    pgPolicy('platform_manage', {
      for: 'all',
      to: platformRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/** Pflichtspalte für jede schulbezogene Tabelle. */
export const schoolId = () =>
  uuid()
    .notNull()
    .references(() => schools.id, { onDelete: 'restrict' });
