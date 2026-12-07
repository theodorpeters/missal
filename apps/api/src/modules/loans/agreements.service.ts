import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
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
  signingLinks,
  users,
  type Database,
  type Transaction,
} from '@missal/db';
import {
  can,
  formatDate,
  needsAgreement,
  renderAgreement,
  requiredSignerRoles,
  SIGNATURE_MAX_BYTES,
  SCAN_MAX_BYTES,
  SCAN_TYPES,
  SIGNATURE_PREFIX,
  SIGNING_LINK_DAYS,
  SIGNING_TOKEN_PATTERN,
  type ScanType,
  todayInBerlin,
  type CreatedSigningLink,
  type CreateSigningLinkInput,
  type LinkSignInput,
  type LinkSigningView,
  type SigningLinkInfo,
  type AgreementTemplateInfo,
  type AgreementTemplateInput,
  type AgreementTemplateOverview,
  type LoanAgreementInfo,
  type SchoolSettings,
  type SignAgreementInput,
} from '@missal/domain';
import { translate } from '@missal/i18n';
import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import { APP_DB } from '../../core/database/tokens';
import { MailService } from '../../core/mail/mail.service';
import { StorageService } from '../../core/storage/storage.service';
import { renderAgreementPdf, type PdfSigner } from './agreement-pdf';

type LoanRow = typeof loans.$inferSelect;
type TemplateRow = typeof agreementTemplates.$inferSelect;
type PersonRole = 'borrower' | 'guardian';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Dateityp an den ersten Bytes erkennen, nicht an Name oder Angabe des Browsers. */
export function sniffScan(bytes: Buffer): ScanType | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png';
  return null;
}

export interface AgreementFile {
  body: Buffer;
  contentType: string;
  extension: string;
}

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
    private readonly mail: MailService,
    @Inject(ENV) private readonly env: Env,
    @Inject(APP_DB) private readonly db: Database,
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
    const signed = await this.signedRows(tx, agreement.id);
    const pending = agreement.status === 'pending_signatures';
    const paperRow = signed.find((s) => s.method === 'paper_scan');
    const missing = paperRow
      ? []
      : roles.filter((r) => !signed.some((s) => s.role === r));

    let canSign = false;
    let inPerson: LoanAgreementInfo['inPerson'] = [];
    const desk = can(ctx.permissions, 'loan.handover', 'school');
    const waiting = pending && loan.status === 'awaiting_signature';
    if (waiting) {
      canSign = (await this.selfRole(tx, ctx, loan, missing)) !== null;
      if (desk) inPerson = await this.inPersonCandidates(tx, loan, missing);
    }
    return {
      id: agreement.id,
      status: agreement.status,
      title: template?.title ?? '',
      text: agreement.renderedText,
      contentSha256: agreement.contentSha256,
      signers: roles.map((role) => {
        const s = signed.find((x) => x.role === role);
        if (paperRow && !s) {
          return {
            role,
            name: null,
            signedAt: paperRow.signedAt.toISOString(),
            method: 'paper_scan' as const,
            viaLink: false,
          };
        }
        return {
          role,
          name: s?.name ?? null,
          signedAt: s?.signedAt.toISOString() ?? null,
          method: s?.method ?? null,
          viaLink: s?.viaLink ?? false,
        };
      }),
      canSign,
      canUploadScan:
        pending &&
        loan.status === 'awaiting_signature' &&
        can(ctx.permissions, 'agreement.upload_paper', 'school'),
      paper: paperRow
        ? { checkedBy: paperRow.name, at: paperRow.signedAt.toISOString() }
        : null,
      inPerson,
      canCreateLink: desk && waiting && missing.includes('guardian'),
      links: desk ? await this.linksOf(tx, agreement.id) : [],
    };
  }

  /** Unterschriften mit Namen: aus dem Konto oder, über einen Link, wie eingetragen. */
  private async signedRows(tx: Transaction, agreementId: string) {
    const rows = await tx
      .select({
        role: signatures.signerRole,
        accountName: users.name,
        linkName: signatures.signerName,
        signedAt: signatures.signedAt,
        method: signatures.method,
        imageKey: signatures.imageKey,
      })
      .from(signatures)
      .leftJoin(memberships, eq(memberships.id, signatures.signerMembershipId))
      .leftJoin(users, eq(users.id, memberships.userId))
      .where(eq(signatures.agreementId, agreementId));
    return rows.map((r) => ({
      role: r.role,
      name: r.accountName ?? r.linkName ?? '',
      signedAt: r.signedAt,
      method: r.method,
      imageKey: r.imageKey,
      viaLink: r.accountName === null && r.linkName !== null,
    }));
  }

  private async linksOf(
    tx: Transaction,
    agreementId: string,
  ): Promise<SigningLinkInfo[]> {
    const rows = await tx
      .select()
      .from(signingLinks)
      .where(eq(signingLinks.agreementId, agreementId))
      .orderBy(desc(signingLinks.createdAt));
    return rows.map(toLinkInfo);
  }

  // -------------------------------------------------------------------------
  // Link zum Unterschreiben für Eltern ohne Konto

  /**
   * Link erstellen (Geräteausgabe). Nur solange die Unterschrift der Eltern fehlt.
   * Gespeichert wird nur der Hash des Tokens; die Adresse gibt es nur jetzt.
   */
  async createLink(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
    input: CreateSigningLinkInput,
    requestId?: string,
  ): Promise<CreatedSigningLink> {
    const agreement = await this.openAgreement(tx, loan.id);
    if (
      !agreement ||
      agreement.status !== 'pending_signatures' ||
      loan.status !== 'awaiting_signature'
    )
      throw new ApiException('CONFLICT');
    const roles = await this.requiredRoles(tx, loan);
    const signed = await this.signedRows(tx, agreement.id);
    if (
      !roles.includes('guardian') ||
      signed.some((s) => s.role === 'guardian' || s.method === 'paper_scan')
    )
      throw new ApiException('CONFLICT');

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SIGNING_LINK_DAYS * 86_400_000);
    const [row] = await tx
      .insert(signingLinks)
      .values({
        schoolId: loan.schoolId,
        loanId: loan.id,
        agreementId: agreement.id,
        signerRole: 'guardian',
        recipientName: input.name,
        recipientEmail: input.email ?? null,
        tokenHash: sha256(token),
        createdByMembershipId: ctx.membershipId,
        expiresAt,
      })
      .returning();
    if (!row) throw new ApiException('INTERNAL');
    await this.audit.record(
      tx,
      ctx,
      {
        action: 'agreement.link_create',
        entityType: 'loan',
        entityId: loan.id,
        after: { linkId: row.id, byMail: Boolean(input.email) },
      },
      requestId,
    );
    const url = `${this.env.WEB_ORIGIN}/sign/${token}`;
    let mailed = false;
    if (input.email) {
      const borrower = await this.borrowerName(tx, loan);
      mailed = await this.mail.sendTemplate(
        input.email,
        'de',
        'mail.signLink',
        {
          url,
          school: ctx.school.name,
          name: borrower,
          expires: expiresAt.toLocaleDateString('de-DE', {
            timeZone: 'Europe/Berlin',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          }),
        },
      );
    }
    return { link: toLinkInfo(row), url, mailed };
  }

  async revokeLink(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
    linkId: string,
    requestId?: string,
  ): Promise<void> {
    const [row] = await tx
      .update(signingLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(signingLinks.id, linkId),
          eq(signingLinks.loanId, loan.id),
          isNull(signingLinks.usedAt),
          isNull(signingLinks.revokedAt),
        ),
      )
      .returning({ id: signingLinks.id });
    if (!row) throw new ApiException('NOT_FOUND');
    await this.audit.record(
      tx,
      ctx,
      {
        action: 'agreement.link_revoke',
        entityType: 'loan',
        entityId: loan.id,
        after: { linkId },
      },
      requestId,
    );
  }

  /** Token → Link und Schule, ohne Schulkontext. Ungültige Tokens: null. */
  async findLink(
    token: string,
  ): Promise<{ id: string; schoolId: string } | null> {
    if (!SIGNING_TOKEN_PATTERN.test(token)) return null;
    const result = await this.db.execute<{ id: string; school_id: string }>(
      sql`select id, school_id from find_signing_link(${sha256(token)})`,
    );
    const row = result.rows[0];
    return row ? { id: row.id, schoolId: row.school_id } : null;
  }

  /**
   * Link laden und prüfen (unter RLS der Schule). Abgelaufen, benutzt,
   * zurückgezogen oder der Vertrag ist nicht mehr offen: NOT_FOUND.
   */
  async usableLink(tx: Transaction, linkId: string) {
    const [link] = await tx
      .select()
      .from(signingLinks)
      .where(eq(signingLinks.id, linkId));
    if (
      !link ||
      link.usedAt ||
      link.revokedAt ||
      link.expiresAt.getTime() <= Date.now()
    )
      throw new ApiException('NOT_FOUND');
    const [agreement] = await tx
      .select()
      .from(loanAgreements)
      .where(eq(loanAgreements.id, link.agreementId));
    if (!agreement || agreement.status !== 'pending_signatures')
      throw new ApiException('NOT_FOUND');
    return { link, agreement };
  }

  async linkView(
    tx: Transaction,
    linkId: string,
    loan: LoanRow,
  ): Promise<LinkSigningView> {
    const { link, agreement } = await this.usableLink(tx, linkId);
    const [template] = await tx
      .select({ title: agreementTemplates.title })
      .from(agreementTemplates)
      .where(eq(agreementTemplates.id, agreement.templateId));
    const [school] = await tx
      .select({ name: schools.name })
      .from(schools)
      .where(eq(schools.id, loan.schoolId));
    return {
      school: school?.name ?? '',
      title: template?.title ?? '',
      text: agreement.renderedText,
      contentSha256: agreement.contentSha256,
      borrowerName: await this.borrowerName(tx, loan),
      recipientName: link.recipientName,
      expiresAt: link.expiresAt.toISOString(),
    };
  }

  /**
   * Unterschrift über den Link. Die Ausleihe muss gesperrt sein (FOR UPDATE).
   * Liefert true, wenn danach alle nötigen Unterschriften da sind.
   */
  async signWithLink(
    tx: Transaction,
    linkId: string,
    loan: LoanRow,
    input: LinkSignInput,
  ): Promise<boolean> {
    const { link, agreement } = await this.usableLink(tx, linkId);
    if (loan.status !== 'awaiting_signature' || link.loanId !== loan.id)
      throw new ApiException('NOT_FOUND');
    if (agreement.contentSha256 !== input.contentSha256)
      throw new ApiException('STALE');
    const roles = await this.requiredRoles(tx, loan);
    const signed = await this.signedRows(tx, agreement.id);
    const missing = roles.filter((r) => !signed.some((s) => s.role === r));
    if (!missing.includes('guardian')) throw new ApiException('CONFLICT');

    const image = decodeSignature(input.image);
    const [row] = await tx
      .insert(signatures)
      .values({
        schoolId: loan.schoolId,
        agreementId: agreement.id,
        signerMembershipId: null,
        signerName: input.signerName,
        signerRole: 'guardian',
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
    await tx
      .update(signingLinks)
      .set({ usedAt: new Date(), signatureId: row.id })
      .where(eq(signingLinks.id, link.id));
    await this.audit.recordSystem(tx, loan.schoolId, {
      action: 'agreement.sign',
      entityType: 'loan',
      entityId: loan.id,
      after: { role: 'guardian', linkId: link.id },
    });
    const complete = missing.every((r) => r === 'guardian');
    if (complete) await this.complete(tx, loan, agreement);
    return complete;
  }

  private async borrowerName(tx: Transaction, loan: LoanRow): Promise<string> {
    const [b] = await tx
      .select({ name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.id, loan.borrowerMembershipId));
    return b?.name ?? '';
  }

  /** Alle Unterschriften da: fertiges PDF ablegen; danach ändert sich der Vertrag nicht mehr. */
  private async complete(
    tx: Transaction,
    loan: LoanRow,
    agreement: typeof loanAgreements.$inferSelect,
  ): Promise<void> {
    const pdf = await this.renderPdf(tx, loan, agreement, false);
    const pdfKey = StorageService.key(
      loan.schoolId,
      'agreements',
      agreement.id,
      'agreement.pdf',
    );
    await this.storage.put(pdfKey, pdf, 'application/pdf');
    await tx
      .update(loanAgreements)
      .set({ status: 'completed', completedAt: new Date(), pdfKey })
      .where(eq(loanAgreements.id, agreement.id));
    // Offene Links werden damit hinfällig.
    await tx
      .update(signingLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(signingLinks.agreementId, agreement.id),
          isNull(signingLinks.usedAt),
          isNull(signingLinks.revokedAt),
        ),
      );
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
    if (complete) await this.complete(tx, loan, agreement);
    return complete;
  }

  /**
   * Unterschriebenen Papiervertrag als Scan ablegen (Geräteausgabe). Ersetzt alle
   * fehlenden Unterschriften; die Ausgabe bestätigt mit ihrem Namen, dass alle
   * nötigen Personen auf Papier unterschrieben haben.
   */
  async uploadScan(
    tx: Transaction,
    ctx: SchoolContext,
    loan: LoanRow,
    bytes: Buffer,
    requestId?: string,
  ): Promise<void> {
    if (
      !can(ctx.permissions, 'agreement.upload_paper', 'school') ||
      !ctx.membershipId
    )
      throw new ApiException('FORBIDDEN');
    const agreement = await this.openAgreement(tx, loan.id);
    if (!agreement || agreement.status !== 'pending_signatures')
      throw new ApiException('CONFLICT');
    const type = bytes.length <= SCAN_MAX_BYTES ? sniffScan(bytes) : null;
    if (!type) {
      throw new ApiException('VALIDATION_FAILED', {
        file: 'agreements.validation.scan',
      });
    }
    const key = StorageService.key(
      loan.schoolId,
      'agreements',
      agreement.id,
      `scan.${SCAN_TYPES[type]}`,
    );
    await this.storage.put(key, bytes, type);
    await tx.insert(signatures).values({
      schoolId: loan.schoolId,
      agreementId: agreement.id,
      signerMembershipId: ctx.membershipId,
      signerRole: 'school',
      method: 'paper_scan',
      imageKey: key,
      contentSha256: agreement.contentSha256,
    });
    await tx
      .update(loanAgreements)
      .set({ status: 'completed', completedAt: new Date(), pdfKey: key })
      .where(eq(loanAgreements.id, agreement.id));
    await tx
      .update(signingLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(signingLinks.agreementId, agreement.id),
          isNull(signingLinks.usedAt),
          isNull(signingLinks.revokedAt),
        ),
      );
    await this.audit.record(
      tx,
      ctx,
      {
        action: 'agreement.paper_scan',
        entityType: 'loan',
        entityId: loan.id,
        after: { bytes: bytes.length, type },
      },
      requestId,
    );
  }

  /**
   * Vertrag zum Herunterladen: fertig unterschrieben die abgelegte Datei (PDF oder
   * Scan), sonst ein Entwurf zum Ausdrucken mit Linien für die Unterschriften.
   */
  async document(
    tx: Transaction,
    loan: LoanRow,
  ): Promise<AgreementFile | null> {
    const agreement = await this.openAgreement(tx, loan.id);
    if (!agreement) return null;
    if (agreement.pdfKey) {
      const stored = await this.storage.get(agreement.pdfKey);
      if (!stored) throw new ApiException('NOT_FOUND');
      const ext = agreement.pdfKey.split('.').pop() ?? 'pdf';
      return {
        body: stored.body,
        contentType: stored.contentType,
        extension: ext,
      };
    }
    return {
      body: await this.renderPdf(tx, loan, agreement, true),
      contentType: 'application/pdf',
      extension: 'pdf',
    };
  }

  private async renderPdf(
    tx: Transaction,
    loan: LoanRow,
    agreement: typeof loanAgreements.$inferSelect,
    draft: boolean,
  ): Promise<Buffer> {
    const [template] = await tx
      .select({ title: agreementTemplates.title })
      .from(agreementTemplates)
      .where(eq(agreementTemplates.id, agreement.templateId));
    const [school] = await tx
      .select({ name: schools.name })
      .from(schools)
      .where(eq(schools.id, loan.schoolId));
    const rows = (await this.signedRows(tx, agreement.id)).filter(
      (r) => r.method === 'drawn',
    );
    const signers: PdfSigner[] = [];
    for (const role of await this.requiredRoles(tx, loan)) {
      const row = rows.find((r) => r.role === role);
      const image = row?.imageKey ? await this.storage.get(row.imageKey) : null;
      signers.push({
        role,
        name: row?.name ?? null,
        signedAt: row?.signedAt ?? null,
        image: image?.body ?? null,
      });
    }
    return renderAgreementPdf({
      title: template?.title ?? '',
      school: school?.name ?? '',
      text: agreement.renderedText,
      contentSha256: agreement.contentSha256,
      signers,
      draft,
    });
  }
}

function toLinkInfo(row: typeof signingLinks.$inferSelect): SigningLinkInfo {
  return {
    id: row.id,
    name: row.recipientName,
    email: row.recipientEmail,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    usedAt: row.usedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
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
