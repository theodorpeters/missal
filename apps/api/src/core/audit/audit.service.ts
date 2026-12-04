import { Injectable } from '@nestjs/common';
import { auditLogs, type Transaction } from '@missal/db';
import type { SchoolContext } from '../context/request-context';

export interface AuditEntry {
  /** Berechtigungsname oder Ereignis, z. B. "user.invite" */
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

/**
 * Schreibt ins Audit-Log, in derselben Transaktion wie die Änderung selbst.
 * Das Log ist für die App unveränderbar (nur INSERT/SELECT erlaubt).
 * Keine Passwörter, Tokens oder Hashes in before/after.
 */
@Injectable()
export class AuditService {
  async record(
    tx: Transaction,
    ctx: SchoolContext,
    entry: AuditEntry,
    requestId?: string,
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      schoolId: ctx.school.id,
      actorKind: ctx.supportAccess ? 'platform_support' : 'user',
      actorMembershipId: ctx.membershipId,
      actorUserId: ctx.supportAccess ? ctx.user.id : null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      requestId: requestId ?? null,
    });
  }

  /** Für Aktionen ohne angemeldete Person in dieser Schule, z. B. Annahme einer Einladung. */
  async recordSystem(
    tx: Transaction,
    schoolId: string,
    entry: AuditEntry,
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      schoolId,
      actorKind: 'system',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
    });
  }
}
