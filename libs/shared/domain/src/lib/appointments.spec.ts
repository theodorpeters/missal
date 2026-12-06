import { describe, expect, it } from 'vitest';
import {
  berlinToUtc,
  expandSeries,
  loanPurpose,
  rruleWeekdays,
  seriesInputSchema,
  seriesRrule,
  ticketPurpose,
  weekdayOf,
} from './appointments';

describe('Zeit in Berlin', () => {
  it('rechnet Winter- und Sommerzeit richtig um', () => {
    expect(berlinToUtc('2026-12-08', '10:15').toISOString()).toBe(
      '2026-12-08T09:15:00.000Z',
    );
    expect(berlinToUtc('2026-07-08', '10:15').toISOString()).toBe(
      '2026-07-08T08:15:00.000Z',
    );
    // Tag der Umstellung (29.03.2026, 2 → 3 Uhr)
    expect(berlinToUtc('2026-03-29', '10:00').toISOString()).toBe(
      '2026-03-29T08:00:00.000Z',
    );
  });

  it('kennt Wochentage', () => {
    expect(weekdayOf('2026-12-07')).toBe('MO');
    expect(weekdayOf('2026-12-13')).toBe('SU');
  });
});

describe('Sprechzeiten', () => {
  it('baut und liest die Regel', () => {
    const rule = seriesRrule(['TH', 'TU']);
    expect(rule).toBe('FREQ=WEEKLY;BYDAY=TU,TH');
    expect(rruleWeekdays(rule)).toEqual(['TU', 'TH']);
  });

  it('erzeugt Zeitfenster ohne Ferien', () => {
    const slots = expandSeries(
      {
        rrule: 'FREQ=WEEKLY;BYDAY=TU,TH',
        startTime: '10:15',
        durationMinutes: 20,
        validFrom: '2026-12-01',
        validUntil: '2026-12-31',
      },
      '2026-12-07',
      '2026-12-31',
      [{ startsOn: '2026-12-21', endsOn: '2027-01-08' }],
    );
    expect(slots.map((s) => s.startsAt.toISOString().slice(0, 10))).toEqual([
      '2026-12-08',
      '2026-12-10',
      '2026-12-15',
      '2026-12-17',
    ]);
    expect(slots[0]?.endsAt.toISOString()).toBe('2026-12-08T09:35:00.000Z');
  });

  it('prüft die Eingabe', () => {
    const ok = seriesInputSchema.safeParse({
      locationId: '7f5a3c38-4b8e-4c8a-9d1e-2f1b0a6c9d10',
      purpose: 'pickup',
      weekdays: ['TU'],
      startTime: '10:15',
      durationMinutes: '20',
      capacity: '4',
      validFrom: '01.12.2026',
      validUntil: '',
    });
    expect(ok.success && ok.data).toMatchObject({
      validFrom: '2026-12-01',
      validUntil: null,
      durationMinutes: 20,
    });
    const bad = seriesInputSchema.safeParse({
      locationId: '7f5a3c38-4b8e-4c8a-9d1e-2f1b0a6c9d10',
      purpose: 'pickup',
      weekdays: [],
      startTime: '25:00',
      durationMinutes: 20,
      capacity: 4,
      validFrom: '01.12.2026',
      validUntil: '30.11.2026',
    });
    expect(bad.success).toBe(false);
  });
});

describe('Wofür ein Termin passt', () => {
  it('Ausleihe und Ticket', () => {
    expect(loanPurpose('ready_for_pickup')).toBe('pickup');
    expect(loanPurpose('overdue')).toBe('return');
    expect(loanPurpose('requested')).toBeNull();
    expect(ticketPurpose('in_review')).toBe('repair_dropoff');
    expect(ticketPurpose('resolved')).toBe('repair_pickup');
    expect(ticketPurpose('closed')).toBeNull();
  });
});
