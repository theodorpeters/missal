import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  classEnrollments,
  classes,
  classStaff,
  guardianLinks,
  loans,
  membershipRoles,
  memberships,
  users,
} from '@missal/db';
import {
  can,
  isPlaceholderEmail,
  isSchoolRole,
  type SchoolRole,
} from '@missal/domain';
import { and, asc, eq, inArray, notInArray, or } from 'drizzle-orm';
import type { Request } from 'express';
import { AuditService } from '../../core/audit/audit.service';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';

export interface MemberRow {
  membershipId: string;
  givenName: string;
  familyName: string;
  email: string | null;
  username: string | null;
  roles: SchoolRole[];
  classes: string[];
}

@Controller('school/members')
export class MembersController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  /**
   * Personen der Schule. Lehrkräfte (Umfang „Klasse“) sehen nur die Schülerinnen
   * und Schüler ihrer Klassen, Schüler und Eltern nur sich selbst.
   */
  @Get()
  @RequirePermission('user.view')
  list(@Ctx() ctx: SchoolContext): Promise<MemberRow[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      let allowed: string[] | null = null;
      if (!can(ctx.permissions, 'user.view', 'school')) {
        allowed = ctx.membershipId ? [ctx.membershipId] : [];
        if (ctx.membershipId && can(ctx.permissions, 'user.view', 'class')) {
          const rows = await tx
            .select({ id: classEnrollments.membershipId })
            .from(classEnrollments)
            .innerJoin(
              classStaff,
              eq(classStaff.classId, classEnrollments.classId),
            )
            .where(eq(classStaff.membershipId, ctx.membershipId));
          allowed.push(...rows.map((r) => r.id));
        }
      }

      const people = await tx
        .select({
          membershipId: memberships.id,
          givenName: users.givenName,
          familyName: users.familyName,
          email: users.email,
          username: users.displayUsername,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(memberships.status, 'active'),
            allowed
              ? inArray(
                  memberships.id,
                  allowed.length
                    ? allowed
                    : ['00000000-0000-0000-0000-000000000000'],
                )
              : undefined,
          ),
        )
        .orderBy(asc(users.familyName), asc(users.givenName))
        .limit(500);
      const ids = people.map((p) => p.membershipId);
      const roles = ids.length
        ? await tx
            .select()
            .from(membershipRoles)
            .where(inArray(membershipRoles.membershipId, ids))
        : [];
      const enrolled = ids.length
        ? await tx
            .select({
              membershipId: classEnrollments.membershipId,
              name: classes.name,
            })
            .from(classEnrollments)
            .innerJoin(classes, eq(classes.id, classEnrollments.classId))
            .where(inArray(classEnrollments.membershipId, ids))
        : [];

      return people.map((p) => ({
        ...p,
        email: isPlaceholderEmail(p.email) ? null : p.email,
        roles: roles
          .filter((r) => r.membershipId === p.membershipId)
          .map((r) => r.role)
          .filter(isSchoolRole) as SchoolRole[],
        classes: enrolled
          .filter((e) => e.membershipId === p.membershipId)
          .map((e) => e.name),
      }));
    });
  }

  /**
   * Person hat die Schule verlassen. Klassen und Eltern-Verknüpfungen fallen weg,
   * die Mitgliedschaft bleibt als „ausgetreten“ für Ausleihen und Verlauf. Nach
   * der Löschfrist anonymisiert der tägliche Lauf das Konto.
   */
  @Post(':id/leave')
  @HttpCode(204)
  @RequirePermission('user.roles.manage')
  leave(
    @Ctx() ctx: SchoolContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request & { id?: string },
  ): Promise<void> {
    if (!can(ctx.permissions, 'user.roles.manage', 'school'))
      throw new ApiException('FORBIDDEN');
    if (id === ctx.membershipId) throw new ApiException('CONFLICT');
    return this.tenantDb.run(ctx, async (tx) => {
      const [m] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.id, id), eq(memberships.status, 'active')))
        .for('update');
      if (!m) throw new ApiException('NOT_FOUND');
      const [open] = await tx
        .select({ id: loans.id })
        .from(loans)
        .where(
          and(
            eq(loans.borrowerMembershipId, id),
            notInArray(loans.status, ['closed', 'cancelled', 'rejected']),
          ),
        )
        .limit(1);
      if (open) throw new ApiException('OPEN_LOANS');
      await tx
        .delete(classEnrollments)
        .where(eq(classEnrollments.membershipId, id));
      await tx.delete(classStaff).where(eq(classStaff.membershipId, id));
      await tx
        .delete(guardianLinks)
        .where(
          or(
            eq(guardianLinks.studentMembershipId, id),
            eq(guardianLinks.guardianMembershipId, id),
          ),
        );
      await tx
        .update(memberships)
        .set({ status: 'left', leftAt: new Date() })
        .where(eq(memberships.id, id));
      await this.audit.record(
        tx,
        ctx,
        { action: 'user.leave', entityType: 'membership', entityId: id },
        req.id,
      );
    });
  }
}
