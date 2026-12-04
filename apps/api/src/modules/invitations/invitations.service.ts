import { Inject, Injectable } from '@nestjs/common';
import {
  classEnrollments,
  invitations,
  membershipRoles,
  memberships,
  type Database,
} from '@missal/db';
import {
  acceptInvitationSchema,
  can,
  type CreateInvitationInput,
  type CreatedInvitation,
  type InvitationPreview,
  type SchoolRole,
} from '@missal/domain';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../../core/audit/audit.service';
import { UserAccountsService } from '../../core/auth/user-accounts.service';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import type {
  SchoolContext,
  UserContext,
} from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { AUTH_DB } from '../../core/database/tokens';
import { ApiException } from '../../core/errors/api-exception';
import { MailService } from '../../core/mail/mail.service';
import { assertClassScope } from '../school/class-scope';

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

interface FoundInvitation {
  id: string;
  school_id: string;
  school_name: string;
  school_slug: string;
  email: string | null;
  roles: string;
  class_id: string | null;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
}

/** Postgres liefert Enum-Arrays als Text, z. B. "{teacher,student}". */
function parseRoles(raw: string | string[]): SchoolRole[] {
  if (Array.isArray(raw)) return raw as SchoolRole[];
  return raw
    .replace(/^\{|\}$/g, '')
    .split(',')
    .filter(Boolean) as SchoolRole[];
}

/**
 * Einladungen: Link mit Rolle, 7 Tage gültig (Teil A, 2). Gespeichert wird nur der
 * Hash des Tokens; das Token steht ausschließlich im Link.
 */
@Injectable()
export class InvitationsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(AUTH_DB) private readonly authDb: Database,
    private readonly tenantDb: TenantDb,
    private readonly accounts: UserAccountsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  async create(
    ctx: SchoolContext,
    input: CreateInvitationInput,
    requestId?: string,
  ): Promise<CreatedInvitation> {
    // Lehrkräfte (Umfang „Klasse“) laden nur Schülerinnen und Schüler ihrer Klassen ein.
    if (!can(ctx.permissions, 'user.invite', 'school')) {
      if (input.roles.some((r) => r !== 'student'))
        throw new ApiException('FORBIDDEN');
    }
    if (
      input.roles.includes('school_admin') &&
      !can(ctx.permissions, 'user.roles.manage')
    ) {
      throw new ApiException('FORBIDDEN');
    }
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + this.env.INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const id = await this.tenantDb.run(ctx, async (tx) => {
      await assertClassScope(tx, ctx, 'user.invite', input.classId);
      const [row] = await tx
        .insert(invitations)
        .values({
          schoolId: ctx.school.id,
          email: input.email ?? null,
          roles: input.roles,
          classId: input.classId ?? null,
          tokenHash: hashToken(token),
          expiresAt,
          invitedByMembershipId: ctx.membershipId,
        })
        .returning({ id: invitations.id });
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'user.invite',
          entityType: 'invitation',
          entityId: row.id,
          after: {
            roles: input.roles,
            classId: input.classId ?? null,
            withEmail: Boolean(input.email),
          },
        },
        requestId,
      );
      return row.id;
    });

    const url = `${this.env.WEB_ORIGIN}/invite/${token}`;
    if (input.email) {
      await this.mail.sendInvitation(
        input.email,
        {
          url,
          school: ctx.school.name,
          expires: expiresAt.toLocaleDateString('de-DE', {
            timeZone: 'Europe/Berlin',
          }),
        },
        ctx.user.locale,
      );
    }
    return { id, url, expiresAt: expiresAt.toISOString() };
  }

  listPending(ctx: SchoolContext) {
    return this.tenantDb.run(ctx, (tx) =>
      tx
        .select({
          id: invitations.id,
          email: invitations.email,
          roles: invitations.roles,
          expiresAt: invitations.expiresAt,
        })
        .from(invitations)
        .where(
          and(
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .orderBy(invitations.expiresAt),
    );
  }

  async revoke(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const updated = await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.id, id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (updated.length === 0) throw new ApiException('NOT_FOUND');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'user.invite.revoke',
          entityType: 'invitation',
          entityId: id,
        },
        requestId,
      );
    });
  }

  /** Öffentliche Vorschau für die Annahme-Seite. */
  async preview(token: string): Promise<InvitationPreview> {
    const inv = await this.findValid(token);
    return {
      schoolName: inv.school_name,
      roles: parseRoles(inv.roles),
      email: inv.email,
      expiresAt: new Date(inv.expires_at).toISOString(),
    };
  }

  /**
   * Annahme: mit bestehender Sitzung (Person ist schon an einer anderen Schule) oder
   * mit neuem Konto. Ablauf: Konto anlegen (missal_auth) → Einladung verbrauchen →
   * Mitgliedschaft und Rollen anlegen (missal_app im Kontext der einladenden Schule).
   */
  async accept(
    token: string,
    body: unknown,
    current: UserContext | undefined,
  ): Promise<{ schoolId: string }> {
    const inv = await this.findValid(token);
    let userId: string;
    let createdUserId: string | null = null;

    if (current) {
      if (
        inv.email &&
        inv.email.toLowerCase() !== current.user.email.toLowerCase()
      ) {
        throw new ApiException('INVITATION_EMAIL_MISMATCH');
      }
      userId = current.user.id;
    } else {
      const input = acceptInvitationSchema.parse(body);
      const email = inv.email ?? input.email;
      if (!email)
        throw new ApiException('VALIDATION_FAILED', {
          email: 'validation.required',
        });
      if (await this.accounts.findUserIdByEmail(email))
        throw new ApiException('EMAIL_TAKEN');
      createdUserId = await this.accounts.createUser({
        givenName: input.givenName,
        familyName: input.familyName,
        email,
        password: input.password,
        mustChangePassword: false,
      });
      userId = createdUserId;
    }

    try {
      const consumed = await this.authDb
        .update(invitations)
        .set({ acceptedAt: new Date(), acceptedUserId: userId })
        .where(
          and(
            eq(invitations.id, inv.id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (consumed.length === 0) throw new ApiException('INVITATION_INVALID');

      const roles = parseRoles(inv.roles);
      await this.tenantDb.runRaw(
        { schoolId: inv.school_id, userId },
        async (tx) => {
          const [existing] = await tx
            .select({ id: memberships.id })
            .from(memberships)
            .where(eq(memberships.userId, userId))
            .limit(1);
          let membershipId = existing?.id;
          if (membershipId) {
            await tx
              .update(memberships)
              .set({ status: 'active', leftAt: null })
              .where(eq(memberships.id, membershipId));
          } else {
            const [created] = await tx
              .insert(memberships)
              .values({
                schoolId: inv.school_id,
                userId,
                requiresGuardianConsent: false,
              })
              .returning({ id: memberships.id });
            membershipId = created?.id;
          }
          if (!membershipId) throw new ApiException('INTERNAL');
          await tx
            .insert(membershipRoles)
            .values(
              roles.map((role) => ({
                membershipId: membershipId as string,
                schoolId: inv.school_id,
                role,
              })),
            )
            .onConflictDoNothing();
          if (inv.class_id && roles.includes('student')) {
            await tx
              .insert(classEnrollments)
              .values({
                schoolId: inv.school_id,
                classId: inv.class_id,
                membershipId,
              })
              .onConflictDoNothing();
          }
          await this.audit.recordSystem(tx, inv.school_id, {
            action: 'invitation.accept',
            entityType: 'membership',
            entityId: membershipId,
            after: { roles, invitationId: inv.id },
          });
        },
      );
    } catch (error) {
      if (createdUserId) await this.accounts.deleteUser(createdUserId);
      throw error;
    }
    return { schoolId: inv.school_id };
  }

  private async findValid(token: string): Promise<FoundInvitation> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      throw new ApiException('INVITATION_INVALID');
    const result = await this.authDb.execute<
      FoundInvitation & Record<string, unknown>
    >(sql`select * from find_invitation(${hashToken(token)})`);
    const inv = result.rows[0];
    if (
      !inv ||
      inv.accepted_at ||
      inv.revoked_at ||
      new Date(inv.expires_at) <= new Date()
    ) {
      throw new ApiException('INVITATION_INVALID');
    }
    return inv;
  }
}
