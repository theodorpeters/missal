import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  classes,
  classEnrollments,
  classStaff,
  devices,
  loanItems,
  loans,
  membershipRoles,
  memberships,
  notifications,
  schools,
  type Database,
  type Transaction,
} from '@missal/db';
import {
  addDays,
  decideReminders,
  loanMachine,
  reminderSettings,
  transition,
  type LoanState,
  type NotificationType,
  type ReminderHistory,
  type SchoolRole,
  type SchoolSettings,
} from '@missal/domain';
import { and, eq, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { AppointmentsService } from '../appointments/appointments.service';
import { PLATFORM_DB } from '../../core/database/tokens';
import { TenantDb } from '../../core/database/tenant-db.service';
import {
  NotificationsService,
  type NewNotification,
} from '../../core/notifications/notifications.service';

export interface ReminderRunResult {
  schools: number;
  markedOverdue: number;
  dueSoon: number;
  overdue: number;
  homeroom: number;
  digests: number;
  /** Erinnerungen an Termine am nächsten Tag. */
  appointments: number;
}

const LOAN_TYPES: NotificationType[] = [
  'loan.due_soon',
  'loan.overdue',
  'loan.overdue_homeroom',
];

/**
 * Täglicher Lauf je Schule: Ausleihen nach dem Rückgabedatum auf „überfällig“
 * setzen, Erinnerungen an Ausleihende, Hinweis an die Klassenleitung und eine
 * Übersicht an die Geräteausgabe. Mehrfaches Ausführen am selben Tag schickt
 * nichts doppelt (siehe `decideReminders`).
 */
@Injectable()
export class LoanRemindersService {
  private readonly logger = new Logger('LoanReminders');

  constructor(
    @Inject(PLATFORM_DB) private readonly platformDb: Database,
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly appointments: AppointmentsService,
  ) {}

  async activeSchoolIds(): Promise<string[]> {
    const rows = await this.platformDb
      .select({ id: schools.id })
      .from(schools)
      .where(eq(schools.status, 'active'));
    return rows.map((r) => r.id);
  }

  /** Erinnerungen für alle Schulen, danach Versand der E-Mails. */
  async run(today: string): Promise<ReminderRunResult> {
    const total: ReminderRunResult = {
      schools: 0,
      markedOverdue: 0,
      dueSoon: 0,
      overdue: 0,
      homeroom: 0,
      digests: 0,
      appointments: 0,
    };
    for (const schoolId of await this.activeSchoolIds()) {
      try {
        const r = await this.runForSchool(schoolId, today);
        total.schools++;
        total.markedOverdue += r.markedOverdue;
        total.dueSoon += r.dueSoon;
        total.overdue += r.overdue;
        total.homeroom += r.homeroom;
        total.digests += r.digests;
        total.appointments += await this.appointments.daily(schoolId, today);
      } catch (error) {
        // Eine Schule mit Problemen hält die anderen nicht auf.
        this.logger.error(`school ${schoolId}: ${(error as Error).message}`);
      }
    }
    await this.deliverAll();
    return total;
  }

  /** Offene E-Mails aller Schulen verschicken (auch Wiederholungen). */
  async deliverAll(): Promise<void> {
    for (const schoolId of await this.activeSchoolIds()) {
      try {
        await this.notifications.deliverPending(schoolId);
      } catch (error) {
        this.logger.error(`school ${schoolId}: ${(error as Error).message}`);
      }
    }
  }

  runForSchool(
    schoolId: string,
    today: string,
  ): Promise<Omit<ReminderRunResult, 'schools' | 'appointments'>> {
    return this.db.runSystem(schoolId, async (tx) => {
      const result = {
        markedOverdue: 0,
        dueSoon: 0,
        overdue: 0,
        homeroom: 0,
        digests: 0,
      };
      // Läuft die API mehrfach, bearbeitet nur eine Instanz die Schule.
      const lock = await tx.execute<{ ok: boolean }>(
        sql`select pg_try_advisory_xact_lock(hashtext(${`loan-reminders:${schoolId}`})) as ok`,
      );
      if (!lock.rows[0]?.ok) return result;

      result.markedOverdue = await this.markOverdue(tx, schoolId, today);

      const [school] = await tx
        .select({ settings: schools.settings })
        .from(schools)
        .where(eq(schools.id, schoolId));
      const settings = reminderSettings(
        (school?.settings as SchoolSettings | null)?.reminders,
      );
      const horizon = addDays(today, Math.max(0, ...settings.daysBeforeDue));
      const open = await tx
        .select({
          id: loans.id,
          dueOn: loans.dueOn,
          borrower: loans.borrowerMembershipId,
        })
        .from(loans)
        .where(
          and(
            inArray(loans.status, ['active', 'overdue']),
            isNotNull(loans.dueOn),
            lte(loans.dueOn, horizon),
          ),
        );
      if (open.length === 0) return result;

      const ids = open.map((l) => l.id);
      const history = await this.history(tx, ids);
      const deviceList = await this.deviceList(tx, ids);
      const items: NewNotification[] = [];
      const needHomeroom: {
        loanId: string;
        borrower: string;
        payload: NewNotification['payload'];
      }[] = [];

      for (const loan of open) {
        const dueOn = loan.dueOn as string;
        const decision = decideReminders(
          dueOn,
          today,
          history.get(loan.id) ?? {
            dueSoon: null,
            overdue: null,
            homeroom: null,
          },
          settings,
        );
        const payload = {
          on: today,
          loanId: loan.id,
          dueOn,
          devices: deviceList.get(loan.id) ?? '',
        };
        if (decision.dueSoon) {
          items.push({
            recipientMembershipId: loan.borrower,
            type: 'loan.due_soon',
            payload,
          });
          result.dueSoon++;
        }
        if (decision.overdue) {
          items.push({
            recipientMembershipId: loan.borrower,
            type: 'loan.overdue',
            payload,
          });
          result.overdue++;
        }
        if (decision.homeroom) {
          needHomeroom.push({
            loanId: loan.id,
            borrower: loan.borrower,
            payload: { ...payload, aboutMembershipId: loan.borrower },
          });
        }
      }

      if (needHomeroom.length > 0) {
        const staff = await this.homeroomStaff(
          tx,
          needHomeroom.map((h) => h.borrower),
        );
        for (const h of needHomeroom) {
          const recipients = staff.get(h.borrower) ?? [];
          // Ohne Klassenleitung gibt es niemanden zu informieren.
          if (recipients.length === 0) continue;
          for (const r of recipients) {
            items.push({
              recipientMembershipId: r,
              type: 'loan.overdue_homeroom',
              payload: h.payload,
            });
          }
          result.homeroom++;
        }
      }

      if (result.overdue > 0 && !(await this.digestSent(tx, today))) {
        const recipients = await this.deviceDesk(tx);
        for (const r of recipients) {
          items.push({
            recipientMembershipId: r,
            type: 'loan.overdue_digest',
            payload: { on: today, count: result.overdue },
          });
        }
        result.digests = recipients.length;
      }

      await this.notifications.create(tx, schoolId, items);
      return result;
    });
  }

  /** Aktive Ausleihen nach dem Rückgabedatum → überfällig (über den Automaten). */
  private async markOverdue(
    tx: Transaction,
    schoolId: string,
    today: string,
  ): Promise<number> {
    const late = await tx
      .select({ id: loans.id, status: loans.status, version: loans.version })
      .from(loans)
      .where(and(eq(loans.status, 'active'), lt(loans.dueOn, today)))
      .for('update');
    for (const loan of late) {
      const to = transition(
        loanMachine,
        loan.status as LoanState,
        'mark_overdue',
        { kind: 'system' },
      );
      await tx
        .update(loans)
        .set({ status: to, version: loan.version + 1 })
        .where(eq(loans.id, loan.id));
      await this.audit.recordSystem(tx, schoolId, {
        action: 'loan.mark_overdue',
        entityType: 'loan',
        entityId: loan.id,
        before: { status: loan.status },
        after: { status: to },
      });
    }
    return late.length;
  }

  /** Je Ausleihe und Art das Datum der letzten Nachricht. */
  private async history(
    tx: Transaction,
    loanIds: string[],
  ): Promise<Map<string, ReminderHistory>> {
    const loanId = sql<string>`${notifications.payload}->>'loanId'`;
    const rows = await tx
      .select({
        loanId,
        type: notifications.type,
        on: sql<string>`max(${notifications.payload}->>'on')`,
      })
      .from(notifications)
      .where(
        and(inArray(notifications.type, LOAN_TYPES), inArray(loanId, loanIds)),
      )
      .groupBy(loanId, notifications.type);
    const map = new Map<string, ReminderHistory>();
    for (const r of rows) {
      const h = map.get(r.loanId) ?? {
        dueSoon: null,
        overdue: null,
        homeroom: null,
      };
      if (r.type === 'loan.due_soon') h.dueSoon = r.on;
      if (r.type === 'loan.overdue') h.overdue = r.on;
      if (r.type === 'loan.overdue_homeroom') h.homeroom = r.on;
      map.set(r.loanId, h);
    }
    return map;
  }

  /** Inventarnummern der noch ausgeliehenen Geräte je Ausleihe. */
  private async deviceList(
    tx: Transaction,
    loanIds: string[],
  ): Promise<Map<string, string>> {
    const rows = await tx
      .select({ loanId: loanItems.loanId, nr: devices.inventoryNumber })
      .from(loanItems)
      .innerJoin(devices, eq(devices.id, loanItems.deviceId))
      .where(
        and(inArray(loanItems.loanId, loanIds), isNull(loanItems.releasedAt)),
      )
      .orderBy(devices.inventoryNumber);
    const map = new Map<string, string[]>();
    for (const r of rows)
      map.set(r.loanId, [...(map.get(r.loanId) ?? []), r.nr]);
    return new Map([...map].map(([k, v]) => [k, v.join(', ')]));
  }

  /** Klassenleitungen (aktive Mitglieder) der aktuellen Klassen je Person. */
  private async homeroomStaff(
    tx: Transaction,
    borrowerIds: string[],
  ): Promise<Map<string, string[]>> {
    const rows = await tx
      .select({
        borrower: classEnrollments.membershipId,
        staff: classStaff.membershipId,
      })
      .from(classEnrollments)
      .innerJoin(classes, eq(classes.id, classEnrollments.classId))
      .innerJoin(classStaff, eq(classStaff.classId, classEnrollments.classId))
      .innerJoin(memberships, eq(memberships.id, classStaff.membershipId))
      .where(
        and(
          inArray(classEnrollments.membershipId, borrowerIds),
          isNull(classes.archivedAt),
          eq(classStaff.kind, 'homeroom'),
          eq(memberships.status, 'active'),
        ),
      );
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const list = map.get(r.borrower) ?? [];
      if (!list.includes(r.staff)) list.push(r.staff);
      map.set(r.borrower, list);
    }
    return map;
  }

  private async digestSent(tx: Transaction, today: string): Promise<boolean> {
    const [row] = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.type, 'loan.overdue_digest'),
          sql`${notifications.payload}->>'on' = ${today}`,
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /** Geräteausgabe; gibt es keine, dann die Schul-Admins. */
  private async deviceDesk(tx: Transaction): Promise<string[]> {
    for (const role of ['device_issuer', 'school_admin'] as SchoolRole[]) {
      const rows = await tx
        .selectDistinct({ id: memberships.id })
        .from(membershipRoles)
        .innerJoin(
          memberships,
          eq(memberships.id, membershipRoles.membershipId),
        )
        .where(
          and(eq(membershipRoles.role, role), eq(memberships.status, 'active')),
        );
      if (rows.length > 0) return rows.map((r) => r.id);
    }
    return [];
  }
}
