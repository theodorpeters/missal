/**
 * Anonyme Zählungen. Bevor die Löschfristen Ausleihen, Meldungen und Termine
 * löschen, zählt der tägliche Lauf sie hier mit: ohne Personen und ohne
 * Geräte, nur nach Monat und Art. So bleibt die Statistik vollständig.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { pk, tenantPolicy, timestamps } from './_shared';
import { schoolId } from './schools';

export const usageStats = pgTable(
  'usage_stats',
  {
    id: pk(),
    schoolId: schoolId(),
    /** Erster Tag des Monats (Europe/Berlin), in dem der Vorgang angelegt wurde. */
    month: date({ mode: 'string' }).notNull(),
    /** `loan`, `ticket` oder `appointment`. */
    metric: text().notNull(),
    /** Unterteilung, z. B. `long_term.closed`, `display` oder `pickup.attended`. */
    key: text().notNull(),
    count: integer().notNull().default(0),
    /** Summe der Ausleihtage (nur bei Ausleihen). */
    days: integer().notNull().default(0),
    /** Summe der Kosten in Cent (nur bei Meldungen). */
    costCents: bigint({ mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('usage_stats_uq').on(t.schoolId, t.month, t.metric, t.key),
    check(
      'usage_stats_metric',
      sql`metric in ('loan', 'ticket', 'appointment')`,
    ),
    tenantPolicy(),
  ],
);
