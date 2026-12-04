import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type Database, type Transaction } from '@missal/db';
import type { SchoolContext } from '../context/request-context';
import { APP_DB } from './tokens';

/**
 * Einziger Weg zu Fachdaten: Jede Abfrage läuft in einer Transaktion mit gesetzter
 * Schule und Person. Postgres filtert dann per Row-Level Security (ADR 0004).
 *
 * Beim Support-Zugriff ist die Transaktion automatisch nur lesend.
 */
@Injectable()
export class TenantDb {
  constructor(@Inject(APP_DB) private readonly db: Database) {}

  run<T>(ctx: SchoolContext, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTenant(
      this.db,
      { schoolId: ctx.school.id, userId: ctx.user.id },
      fn,
      {
        readOnly: ctx.supportAccess,
      },
    );
  }

  /** Für die Prüfung der Mitgliedschaft, bevor es einen vollständigen Kontext gibt. */
  runRaw<T>(
    scope: { schoolId: string; userId: string },
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return withTenant(this.db, scope, fn);
  }
}
