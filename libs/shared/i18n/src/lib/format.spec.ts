import { describe, expect, it } from 'vitest';
import { formatDate } from './format';

describe('formatDate', () => {
  it('nutzt TT.MM.JJJJ mit führenden Nullen', () => {
    expect(formatDate('2026-03-05T10:00:00Z')).toBe('05.03.2026');
  });

  it('rechnet in Sommerzeit nach Europe/Berlin um (UTC+2)', () => {
    expect(formatDate('2026-07-01T22:30:00Z', 'dateTime')).toBe(
      '02.07.2026, 00:30',
    );
  });

  it('rechnet in Winterzeit nach Europe/Berlin um (UTC+1)', () => {
    expect(formatDate('2026-12-31T23:30:00Z', 'dateTime')).toBe(
      '01.01.2027, 00:30',
    );
  });

  it('zeigt Uhrzeiten im 24-Stunden-Format', () => {
    expect(formatDate(new Date('2026-12-04T13:05:00Z'), 'time')).toBe('14:05');
  });

  it('liefert für ungültige Werte einen leeren Text', () => {
    expect(formatDate('kein Datum')).toBe('');
  });
});
