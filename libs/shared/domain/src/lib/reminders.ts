import type { SchoolSettings } from './schemas';

/**
 * Benachrichtigungen rund um die Ausleihe. Der Typ steht in `notifications.type`;
 * der Text entsteht erst beim Versand aus der i18n-Vorlage.
 */
export const NOTIFICATION_TYPES = [
  'loan.due_soon',
  'loan.overdue',
  'loan.overdue_homeroom',
  'loan.overdue_digest',
  'ticket.created',
  'ticket.updated',
  'appointment.reminder',
  'appointment.cancelled',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export function isNotificationType(value: unknown): value is NotificationType {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_TYPES as readonly string[]).includes(value)
  );
}

export interface ReminderSettings {
  /** Erinnerung so viele Tage vor dem Rückgabedatum (0 = am Tag selbst). */
  daysBeforeDue: readonly number[];
  /** Überfällig: erneut erinnern alle n Tage. */
  overdueRepeatDays: number;
  /** Klassenleitung informieren nach n Tagen Verzug; 0 = nie. */
  notifyHomeroomAfterDays: number;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  daysBeforeDue: [1],
  overdueRepeatDays: 3,
  notifyHomeroomAfterDays: 7,
};

export function reminderSettings(
  settings?: SchoolSettings['reminders'],
): ReminderSettings {
  return {
    daysBeforeDue:
      settings?.daysBeforeDue ?? DEFAULT_REMINDER_SETTINGS.daysBeforeDue,
    overdueRepeatDays:
      settings?.overdueRepeatDays ??
      DEFAULT_REMINDER_SETTINGS.overdueRepeatDays,
    notifyHomeroomAfterDays:
      settings?.notifyHomeroomAfterDays ??
      DEFAULT_REMINDER_SETTINGS.notifyHomeroomAfterDays,
  };
}

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Tage von `from` bis `to` (Kalenderdaten im Format JJJJ-MM-TT). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Was bisher zu einer Ausleihe verschickt wurde (jeweils das letzte Datum). */
export interface ReminderHistory {
  dueSoon: string | null;
  overdue: string | null;
  homeroom: string | null;
}

export interface ReminderDecision {
  dueSoon: boolean;
  overdue: boolean;
  homeroom: boolean;
}

/**
 * Entscheidet für eine laufende Ausleihe, welche Erinnerungen heute fällig sind.
 *
 * Holt verpasste Tage nach (Server war aus) und schickt nie doppelt. Nach einer
 * Verlängerung beginnt alles neu: Was vor dem neuen Rückgabedatum verschickt wurde,
 * zählt für den Verzug nicht mehr.
 */
export function decideReminders(
  dueOn: string,
  today: string,
  sent: ReminderHistory,
  settings: ReminderSettings,
): ReminderDecision {
  const daysLeft = daysBetween(today, dueOn);
  let dueSoon = false;
  if (daysLeft >= 0) {
    const reached = settings.daysBeforeDue
      .filter((d) => d >= daysLeft)
      .map((d) => addDays(dueOn, -d))
      .sort();
    const latest = reached.at(-1);
    dueSoon = latest !== undefined && (sent.dueSoon ?? '') < latest;
  }

  const daysOverdue = -daysLeft;
  const lastOverdue =
    sent.overdue && sent.overdue > dueOn ? sent.overdue : null;
  const overdue =
    daysOverdue > 0 &&
    (lastOverdue === null ||
      daysBetween(lastOverdue, today) >= settings.overdueRepeatDays);

  const homeroom =
    settings.notifyHomeroomAfterDays > 0 &&
    daysOverdue >= settings.notifyHomeroomAfterDays &&
    !(sent.homeroom && sent.homeroom > dueOn);

  return { dueSoon, overdue, homeroom };
}
