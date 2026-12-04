import { Body, Controller, Inject, Post, Req } from '@nestjs/common';
import { classEnrollments, membershipRoles, memberships } from '@missal/db';
import {
  createAccountWithoutEmailSchema,
  generateStartPassword,
  type CreateAccountWithoutEmailInput,
  type CreatedAccountWithoutEmail,
} from '@missal/domain';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../../core/audit/audit.service';
import { UserAccountsService } from '../../core/auth/user-accounts.service';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type {
  RequestWithContext,
  SchoolContext,
} from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { assertClassScope } from '../school/class-scope';

/**
 * Konten ohne E-Mail für jüngere Schülerinnen und Schüler. Anmeldung mit
 * Schulkürzel + Benutzername, Startpasswort muss beim ersten Login geändert werden.
 * Das Startpasswort wird genau einmal angezeigt und nirgends gespeichert.
 */
@Controller('school/accounts')
export class AccountsController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly tenantDb: TenantDb,
    private readonly accounts: UserAccountsService,
    private readonly audit: AuditService,
  ) {}

  @Post('without-email')
  @RequirePermission('user.create_without_email')
  async create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(createAccountWithoutEmailSchema))
    input: CreateAccountWithoutEmailInput,
    @Req() req: RequestWithContext,
  ): Promise<CreatedAccountWithoutEmail> {
    const parsed = createAccountWithoutEmailSchema.parse(input);
    // Klassen-Umfang vorab prüfen, bevor ein Konto entsteht.
    await this.tenantDb.run(ctx, (tx) =>
      assertClassScope(tx, ctx, 'user.create_without_email', parsed.classId),
    );
    if (await this.accounts.isUsernameTaken(ctx.school.slug, parsed.username))
      throw new ApiException('USERNAME_TAKEN');

    const startPassword = generateStartPassword((n) => randomBytes(n));
    const userId = await this.accounts.createUser({
      givenName: parsed.givenName,
      familyName: parsed.familyName,
      username: {
        schoolId: ctx.school.id,
        schoolSlug: ctx.school.slug,
        local: parsed.username,
      },
      password: startPassword,
      mustChangePassword: true,
    });

    try {
      await this.tenantDb.run(ctx, async (tx) => {
        const [m] = await tx
          .insert(memberships)
          .values({
            schoolId: ctx.school.id,
            userId,
            requiresGuardianConsent: parsed.requiresGuardianConsent,
          })
          .returning({ id: memberships.id });
        if (!m) throw new ApiException('INTERNAL');
        await tx.insert(membershipRoles).values(
          parsed.roles.map((role) => ({
            membershipId: m.id,
            schoolId: ctx.school.id,
            role,
            grantedByMembershipId: ctx.membershipId,
          })),
        );
        if (parsed.classId) {
          await tx.insert(classEnrollments).values({
            schoolId: ctx.school.id,
            classId: parsed.classId,
            membershipId: m.id,
          });
        }
        await this.audit.record(
          tx,
          ctx,
          {
            action: 'user.create_without_email',
            entityType: 'membership',
            entityId: m.id,
            after: { roles: parsed.roles, classId: parsed.classId ?? null },
          },
          req.id,
        );
      });
    } catch (error) {
      await this.accounts.deleteUser(userId);
      throw error;
    }

    const query = new URLSearchParams({
      school: ctx.school.slug,
      user: parsed.username,
    });
    return {
      userId,
      schoolSlug: ctx.school.slug,
      username: parsed.username,
      startPassword,
      loginUrl: `${this.env.WEB_ORIGIN}/login?${query.toString()}`,
    };
  }
}
