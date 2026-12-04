import { classStaff, type Transaction } from '@missal/db';
import { can, type Permission } from '@missal/domain';
import { and, eq } from 'drizzle-orm';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';

/**
 * Für Berechtigungen mit Umfang „Klasse“ (Lehrkraft): Darf die Person in dieser
 * Klasse handeln? Mit Umfang „Schule“ ist jede Klasse erlaubt.
 */
export async function assertClassScope(
  tx: Transaction,
  ctx: SchoolContext,
  permission: Permission,
  classId: string | undefined,
): Promise<void> {
  if (can(ctx.permissions, permission, 'school')) return;
  if (
    !can(ctx.permissions, permission, 'class') ||
    !ctx.membershipId ||
    !classId
  ) {
    throw new ApiException('FORBIDDEN');
  }
  const [row] = await tx
    .select({ classId: classStaff.classId })
    .from(classStaff)
    .where(
      and(
        eq(classStaff.classId, classId),
        eq(classStaff.membershipId, ctx.membershipId),
      ),
    )
    .limit(1);
  if (!row) throw new ApiException('FORBIDDEN');
}
