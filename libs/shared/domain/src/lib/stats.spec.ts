import { mergeStats, statsQuerySchema, statsToCsv } from './stats';

describe('Statistik', () => {
  const parts = [
    // archiviert (gelöscht)
    {
      month: '2026-03-01',
      metric: 'loan' as const,
      key: 'long_term.closed',
      count: 2,
      days: 300,
      costCents: 0,
    },
    // live
    {
      month: '2026-03-01',
      metric: 'loan' as const,
      key: 'long_term.closed',
      count: 1,
      days: 90,
      costCents: 0,
    },
    {
      month: '2026-05-01',
      metric: 'ticket' as const,
      key: 'display',
      count: 1,
      days: 0,
      costCents: 12_950,
    },
    // anderes Jahr
    {
      month: '2025-12-01',
      metric: 'appointment' as const,
      key: 'pickup.attended',
      count: 5,
      days: 0,
      costCents: 0,
    },
  ];

  it('führt archivierte und aktuelle Zählungen zusammen', () => {
    const s = mergeStats(parts, 2026);
    expect(s.rows).toEqual([
      {
        metric: 'loan',
        key: 'long_term.closed',
        count: 3,
        days: 390,
        costCents: 0,
      },
      {
        metric: 'ticket',
        key: 'display',
        count: 1,
        days: 0,
        costCents: 12_950,
      },
    ]);
    expect(s.months).toHaveLength(12);
    expect(s.months[2]).toEqual({
      month: '2026-03-01',
      loans: 3,
      tickets: 0,
      appointments: 0,
    });
  });

  it('schreibt eine CSV ohne Personen', () => {
    const csv = statsToCsv(mergeStats(parts, 2026), (r) => r.key, [
      'Bereich',
      'Art',
      'Anzahl',
      'Tage',
      'Kosten',
    ]);
    expect(csv).toBe(
      'Bereich;Art;Anzahl;Tage;Kosten\r\nloan;long_term.closed;3;130;\r\nticket;display;1;;129,50\r\n',
    );
  });

  it('nimmt nur sinnvolle Jahre an', () => {
    expect(statsQuerySchema.safeParse({ year: '2026' }).success).toBe(true);
    expect(statsQuerySchema.safeParse({ year: '1999' }).success).toBe(false);
    expect(statsQuerySchema.safeParse({ year: 'abc' }).success).toBe(false);
  });
});
