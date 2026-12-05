import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  agreementTemplates,
  classEnrollments,
  classes,
  deviceModels,
  devices,
  guardianLinks,
  loanAgreements,
  loanItems,
  loans,
  memberships,
  schools,
  signatures,
  users,
  type Transaction,
} from '@missal/db';
import {
  can,
  formatDate,
  needsAgreement,
  renderAgreement,
  requiredSignerRoles,
  SIGNATURE_MAX_BYTES,
  SIGNATURE_PREFIX,
  todayInBerlin,
  type AgreementTemplateInfo,
  type AgreementTemplateInput,
  type AgreementTemplateOverview,
  type LoanAgreementInfo,
  type SchoolSettings,
  type SignAgreementInput,
} from '@missal/domain';
import { translate } from '@missal/i18n';
import { and, asc, desc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { StorageService } from '../../core/storage/storage.service';

type LoanRow = typeof loans.$inferSelect;
type TemplateRow = typeof agreementTemplates.$inferSelect;
type PersonRole = 'borrower' | 'guardian';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Leihverträge: Vorlagen der Schule (versioniert), Vertrag je Ausleihe und
 * Unterschriften. Den Statuswechsel der Ausleihe macht `LoansService`.
 */
@Injectable()
export class AgreementsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // -------------------------------------------------------------------------
  // Vorlagen

  overview(ctx: SchoolContext): Promise<AgreementTemplateOverview> {
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(agreementTemplates)
        .orderBy(desc(agreementTemplates.version));
      const current = await this.currentTemplate(tx);
      return {
        current: current ? toInfo(current) : null,
        versions: rows.map((r) => ({
          id: r.id,
          version: r.version,
          title: r.title,
          publishedAt: r.publishedAt?.toISOString() ?? null,
          retiredAt: r.retiredAt?.toISOString() ?? null,
        })),
      };
    });
  }

  /** Neue Version veröffentlichen; die bisherige gilt nur noch für alte Verträge. */
  publish(
    ctx: SchoolContext,
    input: AgreementTemplateInput,
    requestId?: string,
  ): Promise<AgreementTemplateInfo> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [last] = await tx
        .select({ version: agreementTemplates.version })
        .from(agreementTemplates)
        .orderBy(desc(agreementTemplates.version))
        .limit(1)
        .for('update');
      const now = new Date();
      await tx
        .update(agreementTemplates)
        .set({ retiredAt: now })
        .where(
          and(
            isNotNull(agreementTemplates.publishedAt),
            isNull(agreementTemplates.retiredAt),
          ),
        );
      const [row] = await tx
        .insert(agreementTemplates)
        .values({
          schoolId: ctx.school.id,
          version: (last?.version ?? 0) + 1,
          title: input.title,
          bodyMarkdown: input.bodyMarkdown,
          publishedAt: now,
          createdByMembershipId: ctx.membershipId,
        })
        .returning();
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'agreement.template.publish',
          entityType: 'agreement_template',
          entityId: row.id,
          after: { version: row.version, title: row.title },
        },
        requestId,
      );
      return toInfo(row);
    });
  }

  private async currentTemplate(tx: Transaction): Promise<TemplateRow | null> {
    const [row] = await tx
      .select()
      .from(agreementTemplates)
      .where(
        and(
          isNotNull(agreementTemplates.publishedAt),
          isNull(agreementTemplates.retiredAt),
        ),
      )
      .orderBy(desc(agreementTemplates.version))
      .limit(1);
    return row ?? null;
  }

  // -------------------------------------------------------------------------
  // Vertrag je Ausleihe

  /** Vorlage, falls diese Ausleihe einen Vertrag braucht, sonst null. */
  async templateFor(
    tx: Transaction,
    loan: LoanRow,
  ): Promise<TemplateRow | null> {
    const [school] = await tx
      .select({ settings: schools.settings })
      .from(schools)
      .where(eq(schools.id, loan.schoolId));
    if (!needsAgreement(loan.kind, school?.settings as SchoolSettings | null))
      return null;
    return this.currentTemplate(tx);
  }

  /** Vertragstext aus der Vorlage füllen und speichern (nach dem Zuweisen der Geräte). */
  async createForLoan(
    tx: Transaction,
    loan: LoanRow,
    template: TemplateRow,
  ): Promise<void> {
    const [borrower] = await tx
      .select({ name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.id, loan.borrowerMembershipId));
    const classRows = await tx
      .select({ name: classes.name })
      .from(classEnrollments)
      .innerJoin(classes, eq(classes.id, classEnrollments.classId))
      .where(
        and(
          eq(classEnrollments.membershipId, loan.borrowerMembershipId),
          isNull(classes.archivedAt),
        ),
      );
    const [school] = await tx
      .select({ name: schools.name })
      .from(schools)
      .where(eq(schools.id, loan.schoolId));
    const deviceRows = await tx
      .select({
        inventoryNumber: devices.inventoryNumber,
        serialNumber: devices.serialNumber,
        manufacturer: deviceModels.manufacturer,
        model: deviceModels.name,
      })
      .from(loanItems)
      .innerJoin(devices, eq(devices.id, loanItems.deviceId))
      .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
      .where(and(eq(loanItems.loanId, loan.id), isNull(loanItems.releasedAt)))
      .orderBy(asc(devices.inventoryNumber));

    const today = todayInBerlin();
    const text = renderAgreement(template.bodyMarkdown, {
      name: borrower?.name ?? '',
      class: classRows.map((c) => c.name).join(', '),
      school: school?.name ?? '',
      devices: deviceRows
        .map((d) =>
          translate('de', 'agreements.deviceLine', {
            inventoryNumber: d.inventoryNumber,
            device: `${d.manufacturer} ${d.model}`,
            serialNumber: d.serialNumber,
          }),
        )
        .join('\n'),
      startsOn: formatDate(loan.startsOn ?? today),
      dueOn: loan.dueOn
        ? formatDate(loan.dueOn)
        : translate('de', 'agreements.openEnd'),
      date: formatDate(today),
    });
    await tx.insert(loanAgreements).values({
      schoolId: loan.schoolId,
      loanId: loan.id,
      templateId: template.id,
      renderedText: text,
      contentSha256: sha256(text),
    });
  }

  /** Offenen Vertrag ungültig machen (Ausleihe storniert). */
  async voidOpen(tx: Transaction, loanId: string): Promise<void> {
    await tx
      .update(loanAgreements)
      .set({ status: 'voided', voidedAt: new Date() })
      .where(
        and(
          eq(loanAgreements.loanId, loanId),
          eq(loanAgreements.status, 'pending_signatures'),
        ),
      );
  }

  private async openAgreement(tx: Transaction, loanId: string) {
    const [row] = await tx
      .select()
      .from(loanAgreements)
      .where(
        and(
          eq(loanAgreements.loanId, loanId),
          ne(loanAgreements.status, 'voided'),
        ),
      );
    return row ?? null;
  }

  private async guardiansOf(
    tx: Transaction,
    studentMembershipId: string,
  ): Promise<{ membershipId: string; name: string }[]> {
    return tx
      .select({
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
        and(
          eq(guardianLinks.studentMembershipId, studentMembershipId),
          eq(memberships.status, 'active'),
        ),
      );
  }

  private async requiredRoles(
    tx: Transaction,
    loan: LoanRow,
  ): Promise<PersonRole[]> {
    const [m] = await tx
      .select({ minor: memberships.requiresGuardianConsent })
      .from(memberships)
      .where(eq(memberships.id, loan.borrowerMembershipId));
    return requiredSignerRoles(m?.minor ?? false) as PersonRole[];
  }

  /** Vertrag für die Detailseite, oder null ohne Vertrag. */
  async info(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
  ): Promise<LoanAgreementInfo | null> {
    const agreement = await this.openAgreement(tx, loan.id);
    if (!agreement) return null;
    const [template] = await tx
      .select({ title: agreementTemplates.title })
      .from(agreementTemplates)
      .where(eq(agreementTemplates.id, agreement.templateId));
    const roles = await this.requiredRoles(tx, loan);
    const signed = await tx
      .select({
        role: signatures.signerRole,
        name: users.name,
        signedAt: signatures.signedAt,
        method: signatures.method,
      })
      .from(signatures)
      .innerJoin(memberships, eq(memberships.id, signatures.signerMembershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(signatures.agreementId, agreement.id));
    const pending = agreement.status === 'pending_signatures';
    const missing = roles.filter((r) => !signed.some((s) => s.role === r));

    let canSign = false;
    let inPerson: LoanAgreementInfo['inPerson'] = [];
    if (pending && loan.status === 'awaiting_signature') {
      canSign = (await this.selfRole(tx, ctx, loan, missing)) !== null;
      if (can(ctx.permissions, 'loan.handover', 'school')) {
        inPerson = await this.inPersonCandidates(tx, loan, missing);
      }
    }
    return {
      id: agreement.id,
      status: agreement.status,
      title: template?.title ?? '',
      text: agreement.renderedText,
      contentSha256: agreement.contentSha256,
      signers: roles.map((role) => {
        const s = signed.find((x) => x.role === role);
        return {
          role,
          name: s?.name ?? null,
          signedAt: s?.signedAt.toISOString() ?? null,
          method: s?.method ?? null,
        };
      }),
      canSign,
      inPerson,
    };
  }

  /** In welcher Rolle kann die angemeldete Person selbst unterschreiben? */
  private async selfRole(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
    missing: PersonRole[],
  ): Promise<PersonRole | null> {
    if (!ctx.membershipId) return null;
    if (
      missing.includes('borrower') &&
      loan.borrowerMembershipId === ctx.membershipId &&
      can(ctx.permissions, 'agreement.sign', 'own')
    )
      return 'borrower';
    if (
      missing.includes('guardian') &&
      can(ctx.permissions, 'agreement.sign', 'children')
    ) {
      const guardians = await this.guardiansOf(tx, loan.borrowerMembershipId);
      if (guardians.some((g) => g.membershipId === ctx.membershipId))
        return 'guardian';
    }
    return null;
  }

  private async inPersonCandidates(
    tx: Transaction,
    loan: LoanRow,
    missing: PersonRole[],
  ): Promise<LoanAgreementInfo['inPerson']> {
    const out: LoanAgreementInfo['inPerson'] = [];
    if (missing.includes('borrower')) {
      const [b] = await tx
        .select({ name: users.name })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.id, loan.borrowerMembershipId));
      out.push({
        membershipId: loan.borrowerMembershipId,
        name: b?.name ?? '',
        role: 'borrower',
      });
    }
    if (missing.includes('guardian')) {
      for (const g of await this.guardiansOf(tx, loan.borrowerMembershipId)) {
        out.push({ ...g, role: 'guardian' });
      }
    }
    return out;
  }

  /**
   * Unterschrift speichern. Liefert true, wenn danach alle nötigen Unterschriften
   * da sind. Die Ausleihe muss gesperrt sein (FOR UPDATE) und auf Unterschrift warten.
   */
  async sign(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
    input: SignAgreementInput,
    requestId?: string,
  ): Promise<boolean> {
    const agreement = await this.openAgreement(tx, loan.id);
    if (!agreement || agreement.status !== 'pending_signatures')
      throw new ApiException('CONFLICT');
    if (agreement.contentSha256 !== input.contentSha256)
      throw new ApiException('STALE');

    const roles = await this.requiredRoles(tx, loan);
    const done = await tx
      .select({ role: signatures.signerRole })
      .from(signatures)
      .where(eq(signatures.agreementId, agreement.id));
    const missing = roles.filter((r) => !done.some((d) => d.role === r));

    let signer: { membershipId: string; role: PersonRole } | null = null;
    let witness: string | null = null;
    if (input.signerMembershipId) {
      // Vor Ort: Die Person unterschreibt am Gerät der Ausgabe.
      if (!can(ctx.permissions, 'loan.handover', 'school'))
        throw new ApiException('FORBIDDEN');
      const candidate = (await this.inPersonCandidates(tx, loan, missing)).find(
        (c) => c.membershipId === input.signerMembershipId,
      );
      if (!candidate) throw new ApiException('CONFLICT');
      signer = { membershipId: candidate.membershipId, role: candidate.role };
      witness = ctx.membershipId;
    } else {
      const role = await this.selfRole(tx, ctx, loan, missing);
      if (!role || !ctx.membershipId) throw new ApiException('FORBIDDEN');
      signer = { membershipId: ctx.membershipId, role };
    }

    const image = decodeSignature(input.image);
    const [row] = await tx
      .insert(signatures)
      .values({
        schoolId: loan.schoolId,
        agreementId: agreement.id,
        signerMembershipId: signer.membershipId,
        signerRole: signer.role,
        method: 'drawn',
        contentSha256: agreement.contentSha256,
      })
      .returning({ id: signatures.id });
    if (!row) throw new ApiException('INTERNAL');
    const key = StorageService.key(
      loan.schoolId,
      'signatures',
      agreement.id,
      `${row.id}.png`,
    );
    await this.storage.put(key, image, 'image/png');
    await tx
      .update(signatures)
      .set({ imageKey: key })
      .where(eq(signatures.id, row.id));
    await this.audit.record(
      tx,
      ctx,
      {
        action: 'agreement.sign',
        entityType: 'loan',
        entityId: loan.id,
        after: {
          role: signer.role,
          signerMembershipId: signer.membershipId,
          witnessMembershipId: witness,
        },
      },
      requestId,
    );

    const complete = missing.every((r) => r === signer.role);
    if (complete) {
      await tx
        .update(loanAgreements)
        .set({ status: 'completed', completedAt: new Date() })
        .where(eq(loanAgreements.id, agreement.id));
    }
    return complete;
  }
}

function toInfo(row: TemplateRow): AgreementTemplateInfo {
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    bodyMarkdown: row.bodyMarkdown,
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

/** Data-URL → PNG-Bytes. Prüft Größe und Dateikopf, damit nur echte PNGs gespeichert werden. */
export function decodeSignature(dataUrl: string): Buffer {
  const bytes = Buffer.from(dataUrl.slice(SIGNATURE_PREFIX.length), 'base64');
  if (
    bytes.length < 100 ||
    bytes.length > SIGNATURE_MAX_BYTES ||
    !bytes.subarray(0, 8).equals(PNG_MAGIC)
  ) {
    throw new ApiException('VALIDATION_FAILED', {
      image: 'agreements.validation.image',
    });
  }
  return bytes;
}
