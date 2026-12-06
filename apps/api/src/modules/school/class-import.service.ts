import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  classEnrollments,
  classes,
  membershipRoles,
  memberships,
  users,
} from '@missal/db';
import {
  generateStartPassword,
  parseClassList,
  usernameFor,
  type ClassImportInput,
  type ClassImportPreview,
  type ClassImportPreviewRow,
  type ClassImportResult,
} from '@missal/domain';
import { and, eq, isNull } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { UserAccountsService } from '../../core/auth/user-accounts.service';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { InvitationsService } from '../invitations/invitations.service';
import { ClassesService } from './classes.service';

const key = (s: string) => s.trim().toLowerCase();

/**
 * Klassenlisten per CSV: erst Vorschau, dann Import. Ohne E-Mail entsteht ein
 * Konto mit Benutzername und Startpasswort, mit E-Mail eine Einladung. Wer schon
 * (mit gleichem Namen) in der Klasse ist, wird übersprungen; fehlende Klassen
 * werden angelegt.
 */
@Injectable()
export class ClassImportService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly tenantDb: TenantDb,
    private readonly accounts: UserAccountsService,
    private readonly invitations: InvitationsService,
    private readonly classes: ClassesService,
    private readonly audit: AuditService,
  ) {}

  async preview(
    ctx: SchoolContext,
    input: ClassImportInput,
  ): Promise<ClassImportPreview> {
    const parsed = parseClassList(input.csv);
    const known = await this.tenantDb.run(ctx, async (tx) => {
      const cls = await tx
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(
          and(
            eq(classes.schoolYear, input.schoolYear),
            isNull(classes.archivedAt),
          ),
        );
      const enrolled = await tx
        .select({
          className: classes.name,
          given: users.givenName,
          family: users.familyName,
        })
        .from(classEnrollments)
        .innerJoin(classes, eq(classes.id, classEnrollments.classId))
        .innerJoin(
          memberships,
          eq(memberships.id, classEnrollments.membershipId),
        )
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(classes.schoolYear, input.schoolYear));
      return {
        classNames: new Set(cls.map((c) => key(c.name))),
        people: new Set(
          enrolled.map(
            (e) => `${key(e.className)}|${key(e.given)}|${key(e.family)}`,
          ),
        ),
      };
    });

    const taken = new Set<string>();
    const rows: ClassImportPreviewRow[] = [];
    for (const r of parsed.rows) {
      const exists = known.people.has(
        `${key(r.className)}|${key(r.givenName)}|${key(r.familyName)}`,
      );
      let username: string | null = null;
      if (!exists && !r.email) {
        username = await this.freeUsername(
          ctx.school.slug,
          usernameFor(r.givenName, r.familyName),
          taken,
        );
        taken.add(username);
      }
      rows.push({
        ...r,
        action: exists ? 'existing' : r.email ? 'invite' : 'create',
        username,
        error: null,
      });
    }
    for (const e of parsed.errors) {
      rows.push({
        line: e.line,
        givenName: '',
        familyName: '',
        className: '',
        email: null,
        minor: true,
        action: 'error',
        username: null,
        error: e.key,
      });
    }
    rows.sort((a, b) => a.line - b.line);
    const newClasses = [
      ...new Map(
        parsed.rows
          .filter((r) => !known.classNames.has(key(r.className)))
          .map((r) => [key(r.className), r.className]),
      ).values(),
    ];
    const count = (a: ClassImportPreviewRow['action']) =>
      rows.filter((r) => r.action === a).length;
    return {
      rows,
      newClasses,
      counts: {
        create: count('create'),
        invite: count('invite'),
        existing: count('existing'),
        error: count('error'),
      },
    };
  }

  async run(
    ctx: SchoolContext,
    input: ClassImportInput,
    requestId?: string,
  ): Promise<ClassImportResult> {
    const preview = await this.preview(ctx, input);
    const valid = preview.rows.filter((r) => r.action !== 'error');

    // Klassen anlegen bzw. finden
    const classIds = await this.tenantDb.run(ctx, async (tx) => {
      const map = new Map<string, { id: string; schoolYear: string }>();
      const existing = await tx
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(
          and(
            eq(classes.schoolYear, input.schoolYear),
            isNull(classes.archivedAt),
          ),
        );
      for (const c of existing)
        map.set(key(c.name), { id: c.id, schoolYear: input.schoolYear });
      for (const name of preview.newClasses) {
        const id = await this.classes.insertClass(tx, ctx.school.id, {
          name,
          schoolYear: input.schoolYear,
        });
        map.set(key(name), { id, schoolYear: input.schoolYear });
      }
      return map;
    });

    const accounts: ClassImportResult['accounts'] = [];
    let invited = 0;
    for (const r of valid) {
      const cls = classIds.get(key(r.className));
      if (!cls) continue;
      if (r.action === 'invite' && r.email) {
        await this.invitations.create(
          ctx,
          { email: r.email, roles: ['student'], classId: cls.id },
          requestId,
        );
        invited++;
      } else if (r.action === 'create' && r.username) {
        const startPassword = generateStartPassword((n) => randomBytes(n));
        const userId = await this.accounts.createUser({
          givenName: r.givenName,
          familyName: r.familyName,
          username: {
            schoolId: ctx.school.id,
            schoolSlug: ctx.school.slug,
            local: r.username,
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
                requiresGuardianConsent: r.minor,
              })
              .returning({ id: memberships.id });
            if (!m) throw new Error('membership');
            await tx.insert(membershipRoles).values({
              membershipId: m.id,
              schoolId: ctx.school.id,
              role: 'student',
              grantedByMembershipId: ctx.membershipId,
            });
            await this.classes.enroll(tx, ctx.school.id, cls, [m.id]);
            await this.audit.record(
              tx,
              ctx,
              {
                action: 'user.import',
                entityType: 'membership',
                entityId: m.id,
                after: { classId: cls.id, line: r.line },
              },
              requestId,
            );
          });
        } catch (error) {
          await this.accounts.deleteUser(userId);
          throw error;
        }
        accounts.push({
          name: `${r.givenName} ${r.familyName}`,
          className: r.className,
          username: r.username,
          startPassword,
        });
      }
    }
    await this.tenantDb.run(ctx, (tx) =>
      this.audit.record(
        tx,
        ctx,
        {
          action: 'class.import',
          entityType: 'school',
          entityId: ctx.school.id,
          after: {
            created: accounts.length,
            invited,
            existing: preview.counts.existing,
            classesCreated: preview.newClasses.length,
          },
        },
        requestId,
      ),
    );
    const query = new URLSearchParams({ school: ctx.school.slug });
    return {
      accounts,
      invited,
      existing: preview.counts.existing,
      classesCreated: preview.newClasses.length,
      loginUrl: `${this.env.WEB_ORIGIN}/login?${query.toString()}`,
    };
  }

  /** Freier Benutzername: Vorschlag, sonst mit Zahl dahinter. */
  private async freeUsername(
    slug: string,
    base: string,
    reserved: Set<string>,
  ): Promise<string> {
    for (let i = 1; i < 100; i++) {
      const candidate = i === 1 ? base : `${base}${i}`;
      if (reserved.has(candidate)) continue;
      if (!(await this.accounts.isUsernameTaken(slug, candidate)))
        return candidate;
    }
    return `${base}${randomBytes(2).toString('hex')}`;
  }
}
