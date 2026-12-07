import { Inject, Injectable } from '@nestjs/common';
import {
  membershipRoles,
  memberships,
  schools,
  supportGrants,
  type Database,
} from '@missal/db';
import {
  isSchoolRole,
  permissionsFor,
  supportPermissions,
  type PermissionSettings,
  type SchoolRole,
} from '@missal/domain';
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { TenantDb } from '../database/tenant-db.service';
import { PLATFORM_DB } from '../database/tokens';
import { ApiException } from '../errors/api-exception';
import type { SchoolContext, UserContext } from './request-context';

/**
 * Baut den Schulkontext einer Anfrage: Ist die Person Mitglied der gewählten Schule,
 * welche Rollen und Berechtigungen hat sie? Ohne Mitgliedschaft nur mit aktiver
 * Support-Freigabe (Plattform-Admin, nur lesend).
 */
@Injectable()
export class ContextService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(PLATFORM_DB) private readonly platformDb: Database,
  ) {}

  async resolve(
    userCtx: UserContext,
    schoolId: string,
  ): Promise<SchoolContext> {
    const { user } = userCtx;
    const found = await this.tenantDb.runRaw(
      { schoolId, userId: user.id },
      async (tx) => {
        const [school] = await tx
          .select({
            id: schools.id,
            name: schools.name,
            slug: schools.slug,
            settings: schools.settings,
            status: schools.status,
          })
          .from(schools)
          .limit(1);
        const [membership] = await tx
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.userId, user.id),
              eq(memberships.status, 'active'),
            ),
          )
          .limit(1);
        const roles = membership
          ? await tx
              .select({ role: membershipRoles.role })
              .from(membershipRoles)
              .where(eq(membershipRoles.membershipId, membership.id))
          : [];
        return {
          school,
          membership,
          roles: roles.map((r) => r.role).filter(isSchoolRole) as SchoolRole[],
        };
      },
    );

    if (!found.school || found.school.status !== 'active')
      throw new ApiException('NOT_A_MEMBER');
    const school = {
      id: found.school.id,
      name: found.school.name,
      slug: found.school.slug,
      settings: found.school.settings,
    };

    if (found.membership) {
      const settings: PermissionSettings = {
        approverRoles: found.school.settings.loans?.approverRoles,
        teacherScope: found.school.settings.people?.teacherScope,
      };
      return {
        ...userCtx,
        school,
        membershipId: found.membership.id,
        roles: found.roles,
        permissions: permissionsFor(found.roles, settings),
        supportAccess: false,
      };
    }

    if (
      user.isPlatformAdmin &&
      (await this.hasActiveSupportGrant(user.id, schoolId))
    ) {
      return {
        ...userCtx,
        school,
        membershipId: null,
        roles: [],
        permissions: supportPermissions(),
        supportAccess: true,
      };
    }
    throw new ApiException('NOT_A_MEMBER');
  }

  private async hasActiveSupportGrant(
    userId: string,
    schoolId: string,
  ): Promise<boolean> {
    return this.platformDb.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
      const now = new Date();
      const rows = await tx
        .select({ id: supportGrants.id })
        .from(supportGrants)
        .where(
          and(
            eq(supportGrants.schoolId, schoolId),
            eq(supportGrants.platformUserId, userId),
            lte(supportGrants.startsAt, now),
            gt(supportGrants.expiresAt, now),
            isNull(supportGrants.revokedAt),
          ),
        )
        .limit(1);
      return rows.length > 0;
    });
  }
}
