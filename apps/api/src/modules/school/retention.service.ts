import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  accounts,
  appointments,
  appointmentSlots,
  attachments,
  handoverProtocols,
  invitations,
  loanAgreements,
  loans,
  memberships,
  notifications,
  schools,
  sessions,
  signatures,
  ticketComments,
  tickets,
  twoFactors,
  users,
  type Database,
  type Transaction,
} from '@missal/db';
import {
  daysBefore,
  INVITATION_RETENTION_DAYS,
  monthsBefore,
  NOTIFICATION_RETENTION_DAYS,
  placeholderEmail,
  retentionSettings,
  type SchoolSettings,
} from '@missal/domain';
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { AUTH_DB, PLATFORM_DB } from '../../core/database/tokens';
import { TenantDb } from '../../core/database/tenant-db.service';
import { StorageService } from '../../core/storage/storage.service';
import { StatsService } from './stats.service';

export interface RetentionResult {
  loans: number;
  tickets: number;
  appointments: number;
  notifications: number;
  invitations: number;
  accounts: number;
  auditLogs: number;
}

const empty = (): RetentionResult => ({
  loans: 0,
  tickets: 0,
  appointments: 0,
  notifications: 0,
  invitations: 0,
  accounts: 0,
  auditLogs: 0,
});

/** So heißen Personen nach der Anonymisierung. */
const ANONYMOUS = { givenName: 'Ehemalige', familyName: 'Person' };

/**
 * Löschfristen (siehe `retention.ts` in libs/shared/domain). Läuft täglich mit
 * den Erinnerungen. Gelöscht wird, was abgeschlossen und älter als die Frist ist;
 * Personen werden nach dem Austritt anonymisiert, sobald nichts mehr über sie
 * aufbewahrt werden muss. Dateien im Objektspeicher gehen nach dem Commit.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger('Retention');

  constructor(
    @Inject(PLATFORM_DB) private readonly platformDb: Database,
    @Inject(AUTH_DB) private readonly authDb: Database,
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly stats: StatsService,
  ) {}

  async run(now = new Date()): Promise<RetentionResult> {
    const total = empty();
    const rows = await this.platformDb
      .select({ id: schools.id })
      .from(schools)
      .where(eq(schools.status, 'active'));
    for (const { id } of rows) {
      try {
        const r = await this.runForSchool(id, now);
        for (const k of Object.keys(total) as (keyof RetentionResult)[])
          total[k] += r[k];
      } catch (error) {
        this.logger.error(`school ${id}: ${(error as Error).message}`);
      }
    }
    return total;
  }

  async runForSchool(
    schoolId: string,
    now = new Date(),
  ): Promise<RetentionResult> {
    const files: string[] = [];
    const { result, leftUsers } = await this.tenantDb.runSystem(
      schoolId,
      async (tx) => {
        const [school] = await tx
          .select({ settings: schools.settings })
          .from(schools)
          .where(eq(schools.id, schoolId));
        const f = retentionSettings(school?.settings as SchoolSettings | null);
        const r = empty();
        r.notifications = (
          await tx
            .delete(notifications)
            .where(
              lt(
                notifications.createdAt,
                daysBefore(now, NOTIFICATION_RETENTION_DAYS),
              ),
            )
            .returning({ id: notifications.id })
        ).length;
        const invCut = daysBefore(now, INVITATION_RETENTION_DAYS);
        r.invitations = (
          await tx
            .delete(invitations)
            .where(
              or(
                lt(invitations.acceptedAt, invCut),
                lt(invitations.revokedAt, invCut),
                lt(invitations.expiresAt, invCut),
              ),
            )
            .returning({ id: invitations.id })
        ).length;
        r.appointments = await this.appointments(
          tx,
          schoolId,
          monthsBefore(now, f.appointmentsMonths),
        );
        r.tickets = await this.tickets(
          tx,
          schoolId,
          monthsBefore(now, f.ticketsMonths),
          files,
        );
        r.loans = await this.loans(
          tx,
          schoolId,
          monthsBefore(now, f.loansMonths),
          files,
        );
        const left = await this.leftMembers(
          tx,
          monthsBefore(now, f.inactiveAccountsMonths),
        );
        const purged = await tx.execute<{ n: number }>(
          sql`select purge_audit_logs(${monthsBefore(now, f.auditLogMonths).toISOString()}::timestamptz) as n`,
        );
        r.auditLogs = Number(purged.rows[0]?.n ?? 0);
        return { result: r, leftUsers: left };
      },
    );

    await this.storage.delete(files);
    for (const userId of leftUsers) {
      if (await this.anonymize(userId, now)) result.accounts++;
    }
    if (Object.values(result).some((n) => n > 0)) {
      await this.tenantDb.runSystem(schoolId, (tx) =>
        this.audit.recordSystem(tx, schoolId, {
          action: 'retention.run',
          entityType: 'school',
          entityId: schoolId,
          after: result,
        }),
      );
    }
    return result;
  }

  /** Vergangene Termine und ihre Zeitfenster. */
  private async appointments(
    tx: Transaction,
    schoolId: string,
    cutoff: Date,
  ): Promise<number> {
    const old = tx
      .select({ id: appointmentSlots.id })
      .from(appointmentSlots)
      .where(lt(appointmentSlots.startsAt, cutoff));
    const deleted = await this.dropAppointments(
      tx,
      schoolId,
      inArray(appointments.slotId, old),
    );
    await tx
      .delete(appointmentSlots)
      .where(lt(appointmentSlots.startsAt, cutoff));
    return deleted;
  }

  /** Termine anonym zählen, dann löschen. */
  private async dropAppointments(
    tx: Transaction,
    schoolId: string,
    where: SQL,
  ): Promise<number> {
    const rows = await tx
      .select({ id: appointments.id })
      .from(appointments)
      .where(where);
    const ids = rows.map((r) => r.id);
    if (!ids.length) return 0;
    await this.stats.archive(tx, schoolId, 'appointment', ids);
    await tx.delete(appointments).where(inArray(appointments.id, ids));
    return ids.length;
  }

  /** Erledigte Meldungen mit Kommentaren, Fotos und Terminen. */
  private async tickets(
    tx: Transaction,
    schoolId: string,
    cutoff: Date,
    files: string[],
  ): Promise<number> {
    const rows = await tx
      .select({ id: tickets.id })
      .from(tickets)
      .where(
        and(
          inArray(tickets.status, ['resolved', 'closed']),
          lt(
            sql`coalesce(${tickets.closedAt}, ${tickets.resolvedAt}, ${tickets.updatedAt})`,
            cutoff,
          ),
        ),
      );
    const ids = rows.map((r) => r.id);
    if (!ids.length) return 0;
    const comments = await tx
      .select({ id: ticketComments.id })
      .from(ticketComments)
      .where(inArray(ticketComments.ticketId, ids));
    await this.dropAttachments(
      tx,
      or(
        and(
          eq(attachments.ownerType, 'ticket'),
          inArray(attachments.ownerId, ids),
        ),
        comments.length
          ? and(
              eq(attachments.ownerType, 'ticket_comment'),
              inArray(
                attachments.ownerId,
                comments.map((c) => c.id),
              ),
            )
          : undefined,
      ),
      files,
    );
    await this.dropAppointments(
      tx,
      schoolId,
      inArray(appointments.ticketId, ids),
    );
    await this.stats.archive(tx, schoolId, 'ticket', ids);
    await tx.delete(tickets).where(inArray(tickets.id, ids));
    return ids.length;
  }

  /**
   * Abgeschlossene, stornierte oder abgelehnte Ausleihen samt Vertrag,
   * Unterschriften, Links und Übergabeprotokollen. Solange eine Meldung auf die
   * Ausleihe verweist, bleibt sie.
   */
  private async loans(
    tx: Transaction,
    schoolId: string,
    cutoff: Date,
    files: string[],
  ): Promise<number> {
    const rows = await tx
      .select({ id: loans.id })
      .from(loans)
      .where(
        and(
          inArray(loans.status, ['closed', 'cancelled', 'rejected']),
          lt(
            sql`coalesce(${loans.closedAt}, ${loans.cancelledAt}, ${loans.decidedAt}, ${loans.updatedAt})`,
            cutoff,
          ),
          notExists(
            tx
              .select({ id: tickets.id })
              .from(tickets)
              .where(eq(tickets.loanId, loans.id)),
          ),
        ),
      );
    const ids = rows.map((r) => r.id);
    if (!ids.length) return 0;
    const agreements = await tx
      .select({ id: loanAgreements.id, pdfKey: loanAgreements.pdfKey })
      .from(loanAgreements)
      .where(inArray(loanAgreements.loanId, ids));
    for (const a of agreements) if (a.pdfKey) files.push(a.pdfKey);
    if (agreements.length) {
      const sigs = await tx
        .select({ key: signatures.imageKey })
        .from(signatures)
        .where(
          and(
            inArray(
              signatures.agreementId,
              agreements.map((a) => a.id),
            ),
            isNotNull(signatures.imageKey),
          ),
        );
      for (const s of sigs)
        if (s.key && !files.includes(s.key)) files.push(s.key);
    }
    const protocols = await tx
      .select({ id: handoverProtocols.id })
      .from(handoverProtocols)
      .where(inArray(handoverProtocols.loanId, ids));
    if (protocols.length) {
      await this.dropAttachments(
        tx,
        and(
          eq(attachments.ownerType, 'handover_protocol'),
          inArray(
            attachments.ownerId,
            protocols.map((p) => p.id),
          ),
        ),
        files,
      );
      await tx
        .delete(handoverProtocols)
        .where(inArray(handoverProtocols.loanId, ids));
    }
    await this.dropAppointments(
      tx,
      schoolId,
      inArray(appointments.loanId, ids),
    );
    await this.stats.archive(tx, schoolId, 'loan', ids);
    await tx.delete(loans).where(inArray(loans.id, ids));
    return ids.length;
  }

  private async dropAttachments(
    tx: Transaction,
    where: ReturnType<typeof and>,
    files: string[],
  ): Promise<void> {
    const rows = await tx
      .delete(attachments)
      .where(where)
      .returning({ key: attachments.storageKey });
    files.push(...rows.map((r) => r.key));
  }

  /**
   * Personen, die vor der Frist ausgetreten sind und über die nichts mehr
   * aufbewahrt wird (keine Ausleihe, keine Meldung, keine Unterschrift).
   */
  private async leftMembers(tx: Transaction, cutoff: Date): Promise<string[]> {
    const rows = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.status, 'left'),
          lt(memberships.leftAt, cutoff),
          isNull(users.anonymizedAt),
          notExists(
            tx
              .select({ id: loans.id })
              .from(loans)
              .where(eq(loans.borrowerMembershipId, memberships.id)),
          ),
          notExists(
            tx
              .select({ id: tickets.id })
              .from(tickets)
              .where(eq(tickets.reporterMembershipId, memberships.id)),
          ),
          notExists(
            tx
              .select({ id: signatures.id })
              .from(signatures)
              .where(eq(signatures.signerMembershipId, memberships.id)),
          ),
        ),
      );
    return rows.map((r) => r.userId);
  }

  /**
   * Konto anonymisieren, wenn die Person an keiner Schule mehr Mitglied ist:
   * Name ersetzen, E-Mail und Benutzername entfernen, Anmeldedaten löschen.
   * Läuft als `missal_auth`, weil nur diese Rolle alle Schulen und die
   * Anmeldedaten sieht.
   */
  private async anonymize(userId: string, now: Date): Promise<boolean> {
    return this.authDb.transaction(async (tx) => {
      const [active] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(eq(memberships.userId, userId), ne(memberships.status, 'left')),
        )
        .limit(1);
      if (active) return false;
      const updated = await tx
        .update(users)
        .set({
          name: `${ANONYMOUS.givenName} ${ANONYMOUS.familyName}`,
          givenName: ANONYMOUS.givenName,
          familyName: ANONYMOUS.familyName,
          email: placeholderEmail(userId),
          emailVerified: false,
          username: null,
          displayUsername: null,
          usernameSchoolId: null,
          image: null,
          twoFactorEnabled: false,
          status: 'deactivated',
          anonymizedAt: now,
        })
        .where(
          and(
            eq(users.id, userId),
            isNull(users.anonymizedAt),
            eq(users.isPlatformAdmin, false),
          ),
        )
        .returning({ id: users.id });
      if (!updated.length) return false;
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
      await tx.delete(twoFactors).where(eq(twoFactors.userId, userId));
      return true;
    });
  }
}
