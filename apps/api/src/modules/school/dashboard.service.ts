import { Injectable } from '@nestjs/common';
import {
  classEnrollments,
  classStaff,
  devices,
  guardianLinks,
  invitations,
  loanItems,
  loans,
  memberships,
  tickets,
  type Transaction,
} from '@missal/db';
import {
  can,
  type Permission,
  type Scope,
  type DashboardCard,
  type DashboardResponse,
} from '@missal/domain';
import {
  and,
  count,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  notInArray,
} from 'drizzle-orm';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';

const CLOSED_LOANS = ['closed', 'cancelled', 'rejected'] as const;
const CLOSED_TICKETS = ['resolved', 'closed'] as const;

/**
 * Startseite pro Rolle: „Was muss ich als Nächstes tun?“
 * Jede Kachel erscheint nur, wenn die Berechtigung dafür da ist.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly tenantDb: TenantDb) {}

  build(ctx: SchoolContext): Promise<DashboardResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const cards: DashboardCard[] = [];
      const p = ctx.permissions;
      const n = async (q: Promise<{ value: number }[]>) =>
        (await q)[0]?.value ?? 0;
      /** Genau dieser Umfang, nicht „Schule deckt alles ab“. */
      const has = (permission: Permission, scope: Scope) =>
        p.get(permission)?.has(scope) ?? false;
      // Kacheln zum Bestand sind für alle, die mit Geräten arbeiten. Lehrkräfte
      // dürfen die ganze Schule sehen, ihre Startseite bleibt bei ihren Klassen.
      const staff =
        can(p, 'device.manage', 'school') || can(p, 'loan.handover', 'school');

      if (staff && can(p, 'device.view', 'school')) {
        cards.push({
          key: 'devicesAvailable',
          count: await n(
            tx
              .select({ value: count() })
              .from(devices)
              .where(eq(devices.status, 'available')),
          ),
          link: '/devices?status=available',
        });
        cards.push({
          key: 'devicesInRepair',
          count: await n(
            tx
              .select({ value: count() })
              .from(devices)
              .where(eq(devices.status, 'in_repair')),
          ),
          link: '/devices?status=in_repair',
        });
        cards.push({
          key: 'devicesTotal',
          count: await n(
            tx
              .select({ value: count() })
              .from(devices)
              .where(ne(devices.status, 'retired')),
          ),
          link: '/devices',
        });
      }
      if (staff && can(p, 'loan.view', 'school')) {
        cards.push({
          key: 'openLoans',
          count: await n(
            tx
              .select({ value: count() })
              .from(loans)
              .where(notInArray(loans.status, [...CLOSED_LOANS])),
          ),
          link: '/loans',
        });
      }
      if (staff && can(p, 'ticket.view', 'school')) {
        cards.push({
          key: 'openTickets',
          count: await n(
            tx
              .select({ value: count() })
              .from(tickets)
              .where(notInArray(tickets.status, [...CLOSED_TICKETS])),
          ),
          link: '/tickets',
        });
      }
      if (staff && can(p, 'user.view', 'school')) {
        cards.push({
          key: 'members',
          count: await n(
            tx
              .select({ value: count() })
              .from(memberships)
              .where(eq(memberships.status, 'active')),
          ),
          link: '/people',
        });
      }
      if (can(p, 'user.invite', 'school')) {
        cards.push({
          key: 'pendingInvitations',
          count: await n(
            tx
              .select({ value: count() })
              .from(invitations)
              .where(
                and(
                  isNull(invitations.acceptedAt),
                  isNull(invitations.revokedAt),
                  gt(invitations.expiresAt, new Date()),
                ),
              ),
          ),
          link: '/people',
        });
      }
      if (ctx.membershipId && !staff) {
        if (ctx.roles.includes('teacher'))
          cards.push({
            key: 'classDevices',
            count: await this.classDevices(tx, ctx.membershipId),
            link: '/loans?group=active',
          });
        if (has('device.view', 'children'))
          cards.push({
            key: 'childrenDevices',
            count: await this.childrenDevices(tx, ctx.membershipId),
            link: '/loans?group=active',
          });
        if (has('device.view', 'own'))
          cards.push({
            key: 'myDevices',
            count: await this.openItems(tx, [ctx.membershipId]),
            link: '/loans?group=active',
          });
        if (has('ticket.view', 'own')) {
          cards.push({
            key: 'myTickets',
            count: await n(
              tx
                .select({ value: count() })
                .from(tickets)
                .where(
                  and(
                    eq(tickets.reporterMembershipId, ctx.membershipId),
                    notInArray(tickets.status, [...CLOSED_TICKETS]),
                  ),
                ),
            ),
            link: '/tickets',
          });
        }
      }

      const nextSteps: string[] = [];
      if (can(p, 'user.invite', 'school')) nextSteps.push('inviteStaff');
      // Die Oberfläche dafür gibt es bisher nur schulweit (Schul-Admin). Lehrkräfte
      // dürfen laut Matrix Konten für ihre Klassen anlegen; die API kann das schon.
      if (can(p, 'user.create_without_email', 'school'))
        nextSteps.push('createStudentAccounts');
      if (ctx.roles.includes('guardian')) nextSteps.push('guardianInfo');
      if (ctx.roles.includes('student')) nextSteps.push('noDevicesYet');
      if (can(p, 'device.manage', 'school')) nextSteps.push('addDevices');
      return { cards, nextSteps };
    });
  }

  private async openItems(
    tx: Transaction,
    borrowerMembershipIds: string[],
  ): Promise<number> {
    if (borrowerMembershipIds.length === 0) return 0;
    const [row] = await tx
      .select({ value: count() })
      .from(loanItems)
      .innerJoin(loans, eq(loans.id, loanItems.loanId))
      .where(
        and(
          isNull(loanItems.releasedAt),
          inArray(loans.borrowerMembershipId, borrowerMembershipIds),
        ),
      );
    return row?.value ?? 0;
  }

  private async classDevices(
    tx: Transaction,
    teacherMembershipId: string,
  ): Promise<number> {
    const students = await tx
      .select({ id: classEnrollments.membershipId })
      .from(classEnrollments)
      .innerJoin(classStaff, eq(classStaff.classId, classEnrollments.classId))
      .where(eq(classStaff.membershipId, teacherMembershipId));
    return this.openItems(
      tx,
      students.map((s) => s.id),
    );
  }

  private async childrenDevices(
    tx: Transaction,
    guardianMembershipId: string,
  ): Promise<number> {
    const children = await tx
      .select({ id: guardianLinks.studentMembershipId })
      .from(guardianLinks)
      .where(eq(guardianLinks.guardianMembershipId, guardianMembershipId));
    return this.openItems(
      tx,
      children.map((c) => c.id),
    );
  }
}
