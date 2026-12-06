import {
  classEnrollments,
  classStaff,
  guardianLinks,
  type Transaction,
} from '@missal/db';
import { can, type Permission } from '@missal/domain';
import { eq } from 'drizzle-orm';
import type { SchoolContext } from './request-context';

/**
 * Mitgliedschaften, auf die sich ein Recht mit seiner Reichweite bezieht:
 * `null` = ganze Schule, sonst die Liste (selbst, eigene Klassen, eigene Kinder).
 * Wer das Recht in irgendeiner Reichweite hat, ist selbst immer enthalten.
 */
export async function visibleMembers(
  tx: Transaction,
  ctx: SchoolContext,
  permission: Permission,
): Promise<string[] | null> {
  const p = ctx.permissions;
  if (can(p, permission, 'school')) return null;
  const me = ctx.membershipId;
  if (!me || !can(p, permission)) return [];
  const ids = new Set<string>([me]);
  if (can(p, permission, 'class')) {
    const rows = await tx
      .select({ id: classEnrollments.membershipId })
      .from(classEnrollments)
      .innerJoin(classStaff, eq(classStaff.classId, classEnrollments.classId))
      .where(eq(classStaff.membershipId, me));
    for (const r of rows) ids.add(r.id);
  }
  if (can(p, permission, 'children')) {
    const rows = await tx
      .select({ id: guardianLinks.studentMembershipId })
      .from(guardianLinks)
      .where(eq(guardianLinks.guardianMembershipId, me));
    for (const r of rows) ids.add(r.id);
  }
  return [...ids];
}
