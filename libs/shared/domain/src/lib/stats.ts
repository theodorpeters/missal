import { z } from 'zod';

/**
 * Statistik ohne Personenbezug. Gezählt wird nach Monat (Anlage des Vorgangs,
 * Europe/Berlin) und Art; gelöschte Vorgänge stehen als Zählung in
 * `usage_stats`, aktuelle werden live gezählt. Beides zusammen ergibt die Zahlen.
 */
export const STAT_METRICS = ['loan', 'ticket', 'appointment'] as const;
export type StatMetric = (typeof STAT_METRICS)[number];

/** Ab diesem Jahr gibt es Missal; frühere Jahre sind leer. */
export const STATS_FIRST_YEAR = 2026;

export const statsQuerySchema = z.object({
  year: z.coerce
    .number()
    .int('validation.invalid')
    .min(STATS_FIRST_YEAR, 'validation.invalid')
    .max(2100, 'validation.invalid'),
});
export type StatsQuery = z.infer<typeof statsQuerySchema>;

/** Eine Zeile der Statistik: Art und Summe über das Jahr. */
export interface StatsRow {
  metric: StatMetric;
  /** Ausleihe: `<kind>.<status>`, Meldung: `<category>`, Termin: `<purpose>.<status>`. */
  key: string;
  count: number;
  /** Summe der Ausleihtage (Ausgabe bis Rückgabe). */
  days: number;
  /** Summe der Kosten in Cent. */
  costCents: number;
}

export interface StatsMonth {
  /** `YYYY-MM-01` */
  month: string;
  loans: number;
  tickets: number;
  appointments: number;
}

export interface UsageStatsResponse {
  year: number;
  rows: StatsRow[];
  months: StatsMonth[];
}

/** Zählungen zusammenführen (archiviert + live). */
export function mergeStats(
  parts: readonly (StatsRow & { month: string })[],
  year: number,
): UsageStatsResponse {
  const rows = new Map<string, StatsRow>();
  const months = new Map<string, StatsMonth>();
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}-01`;
    months.set(month, { month, loans: 0, tickets: 0, appointments: 0 });
  }
  for (const p of parts) {
    if (!p.month.startsWith(`${year}-`)) continue;
    const id = `${p.metric}|${p.key}`;
    const row = rows.get(id) ?? {
      metric: p.metric,
      key: p.key,
      count: 0,
      days: 0,
      costCents: 0,
    };
    row.count += p.count;
    row.days += p.days;
    row.costCents += p.costCents;
    rows.set(id, row);
    const month = months.get(p.month);
    if (month) {
      if (p.metric === 'loan') month.loans += p.count;
      else if (p.metric === 'ticket') month.tickets += p.count;
      else month.appointments += p.count;
    }
  }
  return {
    year,
    rows: [...rows.values()].sort(
      (a, b) =>
        STAT_METRICS.indexOf(a.metric) - STAT_METRICS.indexOf(b.metric) ||
        b.count - a.count ||
        a.key.localeCompare(b.key),
    ),
    months: [...months.values()],
  };
}

/** Statistik als CSV (Semikolon, für Excel), ohne Personen. */
export function statsToCsv(
  stats: UsageStatsResponse,
  label: (row: StatsRow) => string,
  headers: readonly [string, string, string, string, string],
): string {
  const lines = [headers.join(';')];
  for (const r of stats.rows) {
    lines.push(
      [
        r.metric,
        label(r),
        r.count,
        r.metric === 'loan' && r.count ? Math.round(r.days / r.count) : '',
        r.metric === 'ticket'
          ? (r.costCents / 100).toFixed(2).replace('.', ',')
          : '',
      ].join(';'),
    );
  }
  return lines.join('\r\n') + '\r\n';
}
