import { Injectable } from '@nestjs/common';
import {
  classEnrollments,
  classes,
  classStaff,
  guardianLinks,
  membershipRoles,
  memberships,
  users,
  type Transaction,
} from '@missal/db';
import type {
  ClassDetail,
  ClassInput,
  ClassListItem,
  ClassStaffKind,
  SchoolRole,
} from '@missal/domain';
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';

/**
 * Klassen der Schule: anlegen, archivieren, Schüler und Lehrkräfte zuordnen,
 * Eltern mit Kindern verknüpfen. Ein Kind ist pro Schuljahr in einer Klasse.
 */
@Injectable()
export class ClassesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: SchoolContext, archived: boolean): Promise<ClassListItem[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select({
          c: classes,
          students:
            sql<number>`(select count(*) from ${classEnrollments} e where e.class_id = ${classes.id})`.mapWith(
              Number,
            ),
        })
        .from(classes)
        .where(
          archived ? isNotNull(classes.archivedAt) : isNull(classes.archivedAt),
        )
        .orderBy(asc(classes.schoolYear), asc(classes.name));
      const staff = await this.staffOf(
        tx,
        rows.map((r) => r.c.id),
      );
      return rows.map((r) => ({
        id: r.c.id,
        name: r.c.name,
        schoolYear: r.c.schoolYear,
        archived: r.c.archivedAt !== null,
        studentCount: r.students,
        staff: staff.get(r.c.id) ?? [],
      }));
    });
  }

  get(ctx: SchoolContext, id: string): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, id));
  }

  create(
    ctx: SchoolContext,
    input: ClassInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const id = await this.insertClass(tx, ctx.school.id, input);
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'class.create',
          entityType: 'class',
          entityId: id,
          after: input,
        },
        requestId,
      );
      return { id };
    });
  }

  /** Für den CSV-Import: Klasse anlegen, Name doppelt → Fehler `classes.validation.nameTaken`. */
  async insertClass(
    tx: Transaction,
    schoolId: string,
    input: ClassInput,
    ownId?: string,
  ): Promise<string> {
    const [same] = await tx
      .select({ id: classes.id })
      .from(classes)
      .where(
        and(
          eq(classes.schoolYear, input.schoolYear),
          sql`lower(${classes.name}) = lower(${input.name})`,
          ownId ? ne(classes.id, ownId) : undefined,
        ),
      );
    if (same) {
      throw new ApiException('VALIDATION_FAILED', {
        name: 'classes.validation.nameTaken',
      });
    }
    if (ownId) {
      await tx.update(classes).set(input).where(eq(classes.id, ownId));
      return ownId;
    }
    const [row] = await tx
      .insert(classes)
      .values({ schoolId, ...input })
      .returning({ id: classes.id });
    if (!row) throw new ApiException('INTERNAL');
    return row.id;
  }

  update(
    ctx: SchoolContext,
    id: string,
    input: ClassInput,
    requestId?: string,
  ): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.find(tx, id);
      await this.insertClass(tx, ctx.school.id, input, id);
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'class.update',
          entityType: 'class',
          entityId: id,
          after: input,
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  setArchived(
    ctx: SchoolContext,
    id: string,
    archived: boolean,
    requestId?: string,
  ): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.find(tx, id);
      await tx
        .update(classes)
        .set({ archivedAt: archived ? new Date() : null })
        .where(eq(classes.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: archived ? 'class.archive' : 'class.unarchive',
          entityType: 'class',
          entityId: id,
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  addStudents(
    ctx: SchoolContext,
    id: string,
    membershipIds: string[],
    requestId?: string,
  ): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const cls = await this.find(tx, id);
      const ids = [...new Set(membershipIds)];
      await this.assertRole(tx, ids, 'student');
      await this.enroll(tx, ctx.school.id, cls, ids);
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'class.students_add',
          entityType: 'class',
          entityId: id,
          after: { membershipIds: ids },
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  /** Einschreiben; Einschreibungen in andere aktive Klassen desselben Schuljahrs enden. */
  async enroll(
    tx: Transaction,
    schoolId: string,
    cls: { id: string; schoolYear: string },
    membershipIds: string[],
  ): Promise<void> {
    if (membershipIds.length === 0) return;
    await tx.execute(sql`
      delete from ${classEnrollments} e
      using ${classes} c
      where c.id = e.class_id
        and c.school_year = ${cls.schoolYear}
        and c.archived_at is null
        and c.id <> ${cls.id}
        and e.membership_id in (${sql.join(
          membershipIds.map((m) => sql`${m}`),
          sql`, `,
        )})`);
    await tx
      .insert(classEnrollments)
      .values(
        membershipIds.map((m) => ({
          schoolId,
          classId: cls.id,
          membershipId: m,
        })),
      )
      .onConflictDoNothing();
  }

  removeStudent(
    ctx: SchoolContext,
    id: string,
    membershipId: string,
    requestId?: string,
  ): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.find(tx, id);
      const removed = await tx
        .delete(classEnrollments)
        .where(
          and(
            eq(classEnrollments.classId, id),
            eq(classEnrollments.membershipId, membershipId),
          ),
        )
        .returning();
      if (removed.length === 0) throw new ApiException('NOT_FOUND');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'class.student_remove',
          entityType: 'class',
          entityId: id,
          before: { membershipId },
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  setStaff(
    ctx: SchoolContext,
    id: string,
    membershipId: string,
    kind: ClassStaffKind | null,
    requestId?: string,
  ): Promise<ClassDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.find(tx, id);
      await tx
        .delete(classStaff)
        .where(
          and(
            eq(classStaff.classId, id),
            eq(classStaff.membershipId, membershipId),
          ),
        );
      if (kind) {
        await this.assertRole(tx, [membershipId], 'teacher');
        await tx.insert(classStaff).values({
          schoolId: ctx.school.id,
          classId: id,
          membershipId,
          kind,
        });
      }
      await this.audit.record(
        tx,
        ctx,
        {
          action: kind ? 'class.staff_set' : 'class.staff_remove',
          entityType: 'class',
          entityId: id,
          after: { membershipId, kind },
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  linkGuardian(
    ctx: SchoolContext,
    studentMembershipId: string,
    guardianMembershipId: string,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.assertRole(tx, [studentMembershipId], 'student');
      await this.assertRole(tx, [guardianMembershipId], 'guardian');
      const [row] = await tx
        .insert(guardianLinks)
        .values({
          schoolId: ctx.school.id,
          studentMembershipId,
          guardianMembershipId,
          confirmedAt: new Date(),
          createdByMembershipId: ctx.membershipId,
        })
        .onConflictDoNothing()
        .returning({ id: guardianLinks.id });
      if (!row) return;
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'guardian.link',
          entityType: 'membership',
          entityId: studentMembershipId,
          after: { guardianMembershipId },
        },
        requestId,
      );
    });
  }

  unlinkGuardian(
    ctx: SchoolContext,
    studentMembershipId: string,
    guardianMembershipId: string,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const removed = await tx
        .delete(guardianLinks)
        .where(
          and(
            eq(guardianLinks.studentMembershipId, studentMembershipId),
            eq(guardianLinks.guardianMembershipId, guardianMembershipId),
          ),
        )
        .returning();
      if (removed.length === 0) throw new ApiException('NOT_FOUND');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'guardian.unlink',
          entityType: 'membership',
          entityId: studentMembershipId,
          before: { guardianMembershipId },
        },
        requestId,
      );
    });
  }

  // -------------------------------------------------------------------------

  private async find(tx: Transaction, id: string) {
    const [row] = await tx.select().from(classes).where(eq(classes.id, id));
    if (!row) throw new ApiException('NOT_FOUND');
    return row;
  }

  private async assertRole(
    tx: Transaction,
    membershipIds: string[],
    role: SchoolRole,
  ): Promise<void> {
    const rows = await tx
      .selectDistinct({ id: membershipRoles.membershipId })
      .from(membershipRoles)
      .innerJoin(memberships, eq(memberships.id, membershipRoles.membershipId))
      .where(
        and(
          inArray(membershipRoles.membershipId, membershipIds),
          eq(membershipRoles.role, role),
          eq(memberships.status, 'active'),
        ),
      );
    if (rows.length !== membershipIds.length) {
      throw new ApiException('VALIDATION_FAILED', {
        membershipId: `classes.validation.role.${role}`,
      });
    }
  }

  private async staffOf(tx: Transaction, classIds: string[]) {
    const map = new Map<string, ClassListItem['staff']>();
    if (classIds.length === 0) return map;
    const rows = await tx
      .select({
        classId: classStaff.classId,
        membershipId: classStaff.membershipId,
        kind: classStaff.kind,
        name: users.name,
      })
      .from(classStaff)
      .innerJoin(memberships, eq(memberships.id, classStaff.membershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(inArray(classStaff.classId, classIds))
      .orderBy(asc(classStaff.kind), asc(users.name));
    for (const r of rows) {
      map.set(r.classId, [
        ...(map.get(r.classId) ?? []),
        { membershipId: r.membershipId, name: r.name, kind: r.kind },
      ]);
    }
    return map;
  }

  private async detail(tx: Transaction, id: string): Promise<ClassDetail> {
    const c = await this.find(tx, id);
    const students = await tx
      .select({
        membershipId: memberships.id,
        name: users.name,
        username: users.displayUsername,
        email: users.email,
        minor: memberships.requiresGuardianConsent,
      })
      .from(classEnrollments)
      .innerJoin(memberships, eq(memberships.id, classEnrollments.membershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(classEnrollments.classId, id))
      .orderBy(asc(users.name));
    const links = students.length
      ? await tx
          .select({
            student: guardianLinks.studentMembershipId,
            membershipId: guardianLinks.guardianMembershipId,
            name: users.name,
          })
          .from(guardianLinks)
          .innerJoin(
            memberships,
            eq(memberships.id, guardianLinks.guardianMembershipId),
          )
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            inArray(
              guardianLinks.studentMembershipId,
              students.map((s) => s.membershipId),
            ),
          )
          .orderBy(asc(users.name))
      : [];
    const staff = await this.staffOf(tx, [id]);
    return {
      id: c.id,
      name: c.name,
      schoolYear: c.schoolYear,
      archived: c.archivedAt !== null,
      studentCount: students.length,
      staff: staff.get(id) ?? [],
      students: students.map((s) => ({
        membershipId: s.membershipId,
        name: s.name,
        username: s.username,
        requiresGuardianConsent: s.minor,
        guardians: links
          .filter((l) => l.student === s.membershipId)
          .map((l) => ({ membershipId: l.membershipId, name: l.name })),
      })),
    };
  }
}
