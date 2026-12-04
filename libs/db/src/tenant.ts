import { sql } from 'drizzle-orm';
import type { Database, Transaction } from './client';

export interface TenantScope {
  schoolId: string;
  userId: string;
}

export interface TenantOptions {
  /** Erzwingt eine lesende Transaktion, z. B. beim Support-Zugriff. */
  readOnly?: boolean;
}

/**
 * Führt `fn` in einer Transaktion aus, in der Postgres die aktuelle Schule und
 * Person kennt. Die Row-Level-Security-Policies lesen diese Werte; ohne sie liefert
 * jede Abfrage auf Schuldaten keine Zeilen.
 *
 * Nur mit der Verbindung der Rolle `missal_app` verwenden. Der Aufrufer muss vorher
 * geprüft haben, dass die Person Mitglied der Schule ist.
 */
export async function withTenant<T>(
  db: Database,
  scope: TenantScope,
  fn: (tx: Transaction) => Promise<T>,
  options: TenantOptions = {},
): Promise<T> {
  return db.transaction(
    async (tx) => {
      await tx.execute(
        sql`select set_config('app.school_id', ${scope.schoolId}, true), set_config('app.user_id', ${scope.userId}, true)`,
      );
      return fn(tx);
    },
    options.readOnly ? { accessMode: 'read only' } : undefined,
  );
}
