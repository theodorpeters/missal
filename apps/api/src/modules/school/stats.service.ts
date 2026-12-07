import { Injectable } from '@nestjs/common';
import {
  appointments,
  appointmentSlots,
  loans,
  tickets,
  usageStats,
  type Transaction,
} from '@missal/db';
import {
  mergeStats,
  type StatMetric,
  type StatsRow,
  type UsageStatsResponse,
} from '@missal/domain';
import { and, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';

type Counted = StatsRow & { month: string };

/** Monat der Anlage in Europe/Berlin als `YYYY-MM-01`. */
const monthOf = (col: PgColumn) =>
  sql<string>`to_char(date_trunc('month', ${col} at time zone 'Europe/Berlin'), 'YYYY-MM-DD')`;

/** Angelegt im Kalenderjahr (Europe/Berlin). */
const inYear = (col: PgColumn, year: number) =>
  sql`${col} >= make_timestamptz(${year}, 1, 1, 0, 0, 0, 'Europe/Berlin') and ${col} < make_timestamptz(${year + 1}, 1, 1, 0, 0, 0, 'Europe/Berlin')`;

/**
 * Statistik ohne Personenbezug (siehe `stats.ts` in libs/shared/domain). Die
 * Löschfristen rufen `archive` auf, bevor sie Vorgänge löschen; die Seite
 * „Statistik“ zählt archivierte und aktuelle Vorgänge zusammen.
 */
@Injectable()
export class StatsService {
  constructor(private readonly tenantDb: TenantDb) {}

  year(ctx: SchoolContext, year: number): Promise<UsageStatsResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const archived = await tx
        .select({
          month: usageStats.month,
          metric: usageStats.metric,
          key: usageStats.key,
          count: usageStats.count,
          days: usageStats.days,
          costCents: usageStats.costCents,
        })
        .from(usageStats)
        .where(
          and(
            gte(usageStats.month, `${year}-01-01`),
            lte(usageStats.month, `${year}-12-01`),
          ),
        );
      const live = [
        ...(await this.count(tx, 'loan', inYear(loans.createdAt, year))),
        ...(await this.count(tx, 'ticket', inYear(tickets.createdAt, year))),
        ...(await this.count(
          tx,
          'appointment',
          inYear(appointments.createdAt, year),
        )),
      ];
      return mergeStats(
        [...(archived as Counted[]), ...live].map((r) => ({
          ...r,
          costCents: Number(r.costCents),
        })),
        year,
      );
    });
  }

  /** Vorgänge vor dem Löschen zählen und in `usage_stats` aufaddieren. */
  async archive(
    tx: Transaction,
    schoolId: string,
    metric: StatMetric,
    ids: readonly string[],
  ): Promise<void> {
    if (!ids.length) return;
    const table =
      metric === 'loan'
        ? loans.id
        : metric === 'ticket'
          ? tickets.id
          : appointments.id;
    const rows = await this.count(tx, metric, inArray(table, [...ids]));
    for (const r of rows) {
      await tx
        .insert(usageStats)
        .values({
          schoolId,
          month: r.month,
          metric,
          key: r.key,
          count: r.count,
          days: r.days,
          costCents: r.costCents,
        })
        .onConflictDoUpdate({
          target: [
            usageStats.schoolId,
            usageStats.month,
            usageStats.metric,
            usageStats.key,
          ],
          set: {
            count: sql`${usageStats.count} + ${r.count}`,
            days: sql`${usageStats.days} + ${r.days}`,
            costCents: sql`${usageStats.costCents} + ${r.costCents}`,
            updatedAt: new Date(),
          },
        });
    }
  }

  /** Zählt nach Monat und Art; `where` grenzt die Vorgänge ein. */
  private async count(
    tx: Transaction,
    metric: StatMetric,
    where: SQL,
  ): Promise<Counted[]> {
    const total = sql<number>`count(*)::int`;
    if (metric === 'loan') {
      const month = monthOf(loans.createdAt);
      const key = sql<string>`${loans.kind} || '.' || ${loans.status}`;
      const days = sql<number>`coalesce(sum(greatest(0, floor(extract(epoch from (coalesce(${loans.returnedAt}, ${loans.closedAt}) - ${loans.activatedAt})) / 86400))), 0)::int`;
      const rows = await tx
        .select({ month, key, count: total, days })
        .from(loans)
        .where(where)
        .groupBy(sql`1`, sql`2`);
      return rows.map((r) => ({ ...r, metric, costCents: 0 }));
    }
    if (metric === 'ticket') {
      const month = monthOf(tickets.createdAt);
      const key = sql<string>`${tickets.category}::text`;
      const cost = sql<number>`coalesce(sum(${tickets.costCents}), 0)::bigint`;
      const rows = await tx
        .select({ month, key, count: total, costCents: cost })
        .from(tickets)
        .where(where)
        .groupBy(sql`1`, sql`2`);
      return rows.map((r) => ({
        ...r,
        metric,
        days: 0,
        costCents: Number(r.costCents),
      }));
    }
    const month = monthOf(appointments.createdAt);
    const key = sql<string>`${appointmentSlots.purpose} || '.' || ${appointments.status}`;
    const rows = await tx
      .select({ month, key, count: total })
      .from(appointments)
      .innerJoin(
        appointmentSlots,
        sql`${appointmentSlots.id} = ${appointments.slotId}`,
      )
      .where(where)
      .groupBy(sql`1`, sql`2`);
    return rows.map((r) => ({ ...r, metric, days: 0, costCents: 0 }));
  }
}
