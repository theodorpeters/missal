import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { invitations, schools, type Database } from '@missal/db';
import {
  createSchoolSchema,
  type CreateSchoolInput,
  type PlatformSchool,
} from '@missal/domain';
import { asc, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import { CurrentUser, PlatformOnly } from '../../core/context/decorators';
import type { UserContext } from '../../core/context/request-context';
import { PLATFORM_DB } from '../../core/database/tokens';
import { ApiException } from '../../core/errors/api-exception';
import { MailService } from '../../core/mail/mail.service';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { hashToken } from '../invitations/invitations.service';

/**
 * Plattform-Admin: Schulen anlegen und den ersten Schul-Admin einladen.
 * Läuft als missal_platform und sieht deshalb keine personenbezogenen Daten.
 */
@Controller('platform/schools')
@PlatformOnly()
export class PlatformController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PLATFORM_DB) private readonly db: Database,
    private readonly mail: MailService,
  ) {}

  @Get()
  async list(): Promise<PlatformSchool[]> {
    const rows = await this.db
      .select({
        id: schools.id,
        name: schools.name,
        slug: schools.slug,
        city: schools.city,
        status: schools.status,
        createdAt: schools.createdAt,
      })
      .from(schools)
      .orderBy(asc(schools.name));
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  @Post()
  async create(
    @Body(new ZodPipe(createSchoolSchema)) input: CreateSchoolInput,
    @CurrentUser() current: UserContext | undefined,
  ): Promise<PlatformSchool & { invitationUrl: string }> {
    const [taken] = await this.db
      .select({ id: schools.id })
      .from(schools)
      .where(eq(schools.slug, input.slug))
      .limit(1);
    if (taken) throw new ApiException('SLUG_TAKEN');

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + this.env.INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    const school = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(schools)
        .values({
          name: input.name,
          slug: input.slug,
          city: input.city ?? null,
        })
        .returning();
      if (!created) throw new ApiException('INTERNAL');
      await tx.insert(invitations).values({
        schoolId: created.id,
        email: input.firstAdminEmail,
        roles: ['school_admin'],
        tokenHash: hashToken(token),
        expiresAt,
      });
      return created;
    });

    const url = `${this.env.WEB_ORIGIN}/invite/${token}`;
    await this.mail.sendInvitation(
      input.firstAdminEmail,
      {
        url,
        school: school.name,
        expires: expiresAt.toLocaleDateString('de-DE', {
          timeZone: 'Europe/Berlin',
        }),
      },
      current?.user.locale ?? 'de',
    );
    return {
      id: school.id,
      name: school.name,
      slug: school.slug,
      city: school.city,
      status: school.status,
      createdAt: school.createdAt.toISOString(),
      invitationUrl: url,
    };
  }
}
