/**
 * Gemeinsame Bausteine für alle Tabellen: Datenbankrollen, Spalten-Helfer und
 * die Mandanten-Regeln (Row-Level Security).
 *
 * Grundidee Mandantentrennung:
 * - Die API verbindet sich NIE als Tabellen-Owner, sondern als Rolle `missal_app`
 *   (NOBYPASSRLS). Für diese Rolle gilt RLS immer.
 * - Jeder Request läuft in einer Transaktion. Zu Beginn setzt die API
 *   `set_config('app.school_id', <id>, true)` und `set_config('app.user_id', <id>, true)`.
 *   `true` = gilt nur bis Transaktionsende, sicher mit Connection-Pooling.
 * - Ist keine Schule gesetzt, liefert jede Policy NULL → keine Zeilen (fail closed).
 * - Die API setzt `app.school_id` erst, nachdem sie die Mitgliedschaft geprüft hat.
 *   RLS ist das zweite Netz: Vergisst eine Abfrage `where school_id = …`,
 *   sieht sie trotzdem nur die aktuelle Schule.
 */
import { sql } from 'drizzle-orm';
import {
  foreignKey,
  pgPolicy,
  pgRole,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// ---------------------------------------------------------------------------
// Datenbankrollen
// ---------------------------------------------------------------------------
// Die Rollen legt ein Infrastruktur-Skript an (mit Passwörtern aus Umgebungsvariablen),
// nicht die Migration. Drizzle referenziert sie nur (`.existing()`).

/** Laufzeitrolle der API für alle schulbezogenen Daten. Sieht nur die aktuelle Schule. */
export const appRole = pgRole('missal_app').existing();
/** Laufzeitrolle des Auth-Moduls: Login, Sitzungen, Passwörter. Kein Zugriff auf Fachdaten. */
export const authRole = pgRole('missal_auth').existing();
/** Laufzeitrolle für Plattform-Admins: Schulen und Support-Freigaben, keine Personendaten. */
export const platformRole = pgRole('missal_platform').existing();

// ---------------------------------------------------------------------------
// Kontext aus der Transaktion
// ---------------------------------------------------------------------------
// `(select …)` sorgt dafür, dass Postgres den Wert einmal pro Abfrage auswertet,
// nicht einmal pro Zeile.
export const CURRENT_SCHOOL = sql.raw(
  `(select nullif(current_setting('app.school_id', true), '')::uuid)`,
);
export const CURRENT_USER = sql.raw(
  `(select nullif(current_setting('app.user_id', true), '')::uuid)`,
);

// ---------------------------------------------------------------------------
// Spalten-Helfer (Fabrikfunktionen, damit keine Builder-Instanz geteilt wird)
// ---------------------------------------------------------------------------
/** UUID-Primärschlüssel. Mit Postgres 18 könnte man auf uuidv7() umstellen (bessere Index-Lokalität). */
export const pk = () => uuid().primaryKey().defaultRandom();
export const createdAt = () =>
  timestamp({ withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
export const timestamps = () => ({
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
/** Zeitpunkt ohne Default, z. B. `approvedAt`. */
export const at = () => timestamp({ withTimezone: true });

// ---------------------------------------------------------------------------
// Mandanten-Regeln
// ---------------------------------------------------------------------------
/** Standard-Policy für jede schulbezogene Tabelle: lesen und schreiben nur in der aktuellen Schule. */
export const tenantPolicy = () =>
  pgPolicy('tenant_isolation', {
    as: 'permissive',
    for: 'all',
    to: appRole,
    using: sql`school_id = ${CURRENT_SCHOOL}`,
    withCheck: sql`school_id = ${CURRENT_SCHOOL}`,
  });

/**
 * Eindeutigkeit von (id, school_id). Nötig, damit andere Tabellen per
 * zusammengesetztem Fremdschlüssel darauf zeigen können.
 */
export const tenantKey = (t: { id: AnyPgColumn; schoolId: AnyPgColumn }) =>
  unique().on(t.id, t.schoolId);

/**
 * Mandantensicherer Fremdschlüssel: (spalte, school_id) → (parent.id, parent.school_id).
 * Damit kann eine Ausleihe von Schule A technisch nie auf ein Gerät von Schule B zeigen,
 * auch nicht durch einen Bug. Bei NULL in `local` greift der Schlüssel nicht (optionaler Bezug).
 */
export const tenantFk = (
  name: string,
  local: AnyPgColumn,
  school: AnyPgColumn,
  parent: { id: AnyPgColumn; schoolId: AnyPgColumn },
) =>
  foreignKey({
    name,
    columns: [local, school],
    foreignColumns: [parent.id, parent.schoolId],
  });
