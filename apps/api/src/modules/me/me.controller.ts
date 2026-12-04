import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import {
  membershipRoles,
  memberships,
  schools,
  users,
  type Database,
} from '@missal/db';
import {
  isPlaceholderEmail,
  isSchoolRole,
  requiresTwoFactor,
  updateProfileSchema,
  type MeResponse,
  type MembershipInfo,
  type SchoolRole,
  type UpdateProfileInput,
} from '@missal/domain';
import { and, eq, inArray } from 'drizzle-orm';
import {
  AllowDuringSetup,
  CurrentUser,
  NoSchool,
} from '../../core/context/decorators';
import type { UserContext } from '../../core/context/request-context';
import { AUTH_DB } from '../../core/database/tokens';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';

/** „Mein Konto“: Person, Schulen, offene Pflichten. Ohne Schulkontext. */
@Controller('me')
@NoSchool()
@AllowDuringSetup()
export class MeController {
  constructor(@Inject(AUTH_DB) private readonly db: Database) {}

  @Get()
  async me(
    @CurrentUser() current: UserContext | undefined,
  ): Promise<MeResponse> {
    if (!current) throw new ApiException('UNAUTHENTICATED');
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, current.user.id))
      .limit(1);
    if (!user) throw new ApiException('UNAUTHENTICATED');

    const rows = await this.db
      .select({
        membershipId: memberships.id,
        schoolId: schools.id,
        schoolName: schools.name,
        schoolSlug: schools.slug,
      })
      .from(memberships)
      .innerJoin(schools, eq(schools.id, memberships.schoolId))
      .where(
        and(
          eq(memberships.userId, user.id),
          eq(memberships.status, 'active'),
          eq(schools.status, 'active'),
        ),
      )
      .orderBy(schools.name);
    const roleRows = rows.length
      ? await this.db
          .select({
            membershipId: membershipRoles.membershipId,
            role: membershipRoles.role,
          })
          .from(membershipRoles)
          .where(
            inArray(
              membershipRoles.membershipId,
              rows.map((r) => r.membershipId),
            ),
          )
      : [];

    const membershipsInfo: MembershipInfo[] = rows.map((r) => ({
      schoolId: r.schoolId,
      schoolName: r.schoolName,
      schoolSlug: r.schoolSlug,
      roles: roleRows
        .filter((x) => x.membershipId === r.membershipId)
        .map((x) => x.role)
        .filter(isSchoolRole) as SchoolRole[],
    }));
    const allRoles = membershipsInfo.flatMap((m) => m.roles);

    return {
      user: {
        id: user.id,
        givenName: user.givenName,
        familyName: user.familyName,
        email: isPlaceholderEmail(user.email) ? null : user.email,
        username: user.displayUsername,
        locale: user.locale === 'en' ? 'en' : 'de',
        isPlatformAdmin: user.isPlatformAdmin,
        twoFactorEnabled: user.twoFactorEnabled,
        mustChangePassword: user.mustChangePassword,
      },
      memberships: membershipsInfo,
      twoFactorSetupRequired:
        requiresTwoFactor(allRoles, user.isPlatformAdmin) &&
        !user.twoFactorEnabled,
    };
  }

  @Patch()
  async update(
    @CurrentUser() current: UserContext | undefined,
    @Body(new ZodPipe(updateProfileSchema)) input: UpdateProfileInput,
  ): Promise<{ ok: true }> {
    if (!current) throw new ApiException('UNAUTHENTICATED');
    if (input.locale)
      await this.db
        .update(users)
        .set({ locale: input.locale })
        .where(eq(users.id, current.user.id));
    return { ok: true };
  }
}
