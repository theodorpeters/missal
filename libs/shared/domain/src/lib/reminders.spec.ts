import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  decideReminders,
  DEFAULT_REMINDER_SETTINGS,
  reminderSettings,
  type ReminderHistory,
} from './reminders';

const none: ReminderHistory = { dueSoon: null, overdue: null, homeroom: null };
const s = DEFAULT_REMINDER_SETTINGS;

describe('Datumsrechnung', () => {
  it('zählt Tage über Monats- und Zeitumstellungsgrenzen', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-31', '2026-10-24')).toBe(-7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});

describe('reminderSettings', () => {
  it('nimmt Standardwerte für fehlende Einstellungen', () => {
    expect(reminderSettings(undefined)).toEqual(s);
    expect(reminderSettings({ overdueRepeatDays: 5 }).overdueRepeatDays).toBe(
      5,
    );
  });
});

describe('decideReminders', () => {
  it('erinnert einen Tag vorher, aber nur einmal', () => {
    expect(decideReminders('2026-12-10', '2026-12-08', none, s).dueSoon).toBe(
      false,
    );
    expect(decideReminders('2026-12-10', '2026-12-09', none, s).dueSoon).toBe(
      true,
    );
    expect(
      decideReminders(
        '2026-12-10',
        '2026-12-10',
        { ...none, dueSoon: '2026-12-09' },
        s,
      ).dueSoon,
    ).toBe(false);
  });

  it('holt eine verpasste Erinnerung am Rückgabetag nach', () => {
    expect(decideReminders('2026-12-10', '2026-12-10', none, s).dueSoon).toBe(
      true,
    );
  });

  it('kennt mehrere Erinnerungstage', () => {
    const multi = { ...s, daysBeforeDue: [3, 0] };
    expect(
      decideReminders('2026-12-10', '2026-12-07', none, multi).dueSoon,
    ).toBe(true);
    const after3 = { ...none, dueSoon: '2026-12-07' };
    expect(
      decideReminders('2026-12-10', '2026-12-09', after3, multi).dueSoon,
    ).toBe(false);
    expect(
      decideReminders('2026-12-10', '2026-12-10', after3, multi).dueSoon,
    ).toBe(true);
  });

  it('erinnert bei Verzug sofort und dann alle n Tage', () => {
    expect(decideReminders('2026-12-10', '2026-12-11', none, s).overdue).toBe(
      true,
    );
    const sent = { ...none, overdue: '2026-12-11' };
    expect(decideReminders('2026-12-10', '2026-12-13', sent, s).overdue).toBe(
      false,
    );
    expect(decideReminders('2026-12-10', '2026-12-14', sent, s).overdue).toBe(
      true,
    );
  });

  it('beginnt nach einer Verlängerung von vorn', () => {
    const sent = {
      dueSoon: '2026-12-09',
      overdue: '2026-12-11',
      homeroom: '2026-12-17',
    };
    const extended = decideReminders('2026-12-20', '2026-12-19', sent, s);
    expect(extended).toEqual({
      dueSoon: true,
      overdue: false,
      homeroom: false,
    });
    const lateAgain = decideReminders('2026-12-20', '2026-12-21', sent, s);
    expect(lateAgain.overdue).toBe(true);
  });

  it('informiert die Klassenleitung einmal nach der eingestellten Zeit', () => {
    expect(decideReminders('2026-12-10', '2026-12-16', none, s).homeroom).toBe(
      false,
    );
    expect(decideReminders('2026-12-10', '2026-12-17', none, s).homeroom).toBe(
      true,
    );
    const sent = { ...none, homeroom: '2026-12-17' };
    expect(decideReminders('2026-12-10', '2026-12-30', sent, s).homeroom).toBe(
      false,
    );
    const off = { ...s, notifyHomeroomAfterDays: 0 };
    expect(
      decideReminders('2026-12-10', '2026-12-30', none, off).homeroom,
    ).toBe(false);
  });
});
