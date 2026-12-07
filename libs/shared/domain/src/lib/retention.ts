import type { SchoolSettings } from './schemas';

/**
 * Löschfristen. Grundlage: Art. 5 Abs. 1 lit. e und Art. 17 DSGVO und § 17 der
 * hessischen Schul-Datenschutzverordnung (SchDSV): Daten nur so lange, wie der
 * Zweck es verlangt. Leihgeräte stehen nicht in Anlage 3 der SchDSV, also gilt
 * der Zweck. Ersatzansprüche wegen Schäden an einer verliehenen Sache verjähren
 * sechs Monate nach der Rückgabe (§ 606 BGB); deshalb mindestens sechs Monate.
 * Jede Schule kann die Fristen in den Einstellungen anpassen.
 */
export const RETENTION_DEFAULTS = {
  /** Abgeschlossene, stornierte oder abgelehnte Ausleihen samt Vertrag. */
  loansMonths: 12,
  /** Erledigte Problemmeldungen samt Kommentaren und Fotos. */
  ticketsMonths: 12,
  /** Vergangene Termine. */
  appointmentsMonths: 3,
  /** Audit-Log (Einträge zu noch vorhandenen Ausleihen und Meldungen bleiben). */
  auditLogMonths: 24,
  /** Personen nach dem Austritt: dann wird das Konto anonymisiert. */
  inactiveAccountsMonths: 3,
} as const;

export type RetentionKey = keyof typeof RETENTION_DEFAULTS;
export type RetentionSettings = Record<RetentionKey, number>;

export const RETENTION_MINIMUMS: RetentionSettings = {
  loansMonths: 6,
  ticketsMonths: 6,
  appointmentsMonths: 1,
  auditLogMonths: 12,
  inactiveAccountsMonths: 1,
};
export const RETENTION_MAXIMUM_MONTHS = 120;

/** Benachrichtigungen in der App und Versandprotokoll der E-Mails. */
export const NOTIFICATION_RETENTION_DAYS = 90;
/** Angenommene, zurückgezogene oder abgelaufene Einladungen (enthalten E-Mail-Adressen). */
export const INVITATION_RETENTION_DAYS = 30;

/** Fristen der Schule, fehlende mit Standardwert. */
export function retentionSettings(
  settings: SchoolSettings | null | undefined,
): RetentionSettings {
  const s = settings?.retention ?? {};
  return {
    loansMonths: s.loansMonths ?? RETENTION_DEFAULTS.loansMonths,
    ticketsMonths: s.ticketsMonths ?? RETENTION_DEFAULTS.ticketsMonths,
    appointmentsMonths:
      s.appointmentsMonths ?? RETENTION_DEFAULTS.appointmentsMonths,
    auditLogMonths: s.auditLogMonths ?? RETENTION_DEFAULTS.auditLogMonths,
    inactiveAccountsMonths:
      s.inactiveAccountsMonths ?? RETENTION_DEFAULTS.inactiveAccountsMonths,
  };
}

/** Zeitpunkt `months` Monate vor `now` (am Monatsende auf den letzten Tag gekürzt). */
export function monthsBefore(now: Date, months: number): Date {
  const d = new Date(now);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 86_400_000);
}
