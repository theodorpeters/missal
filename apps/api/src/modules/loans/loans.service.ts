import { Injectable } from '@nestjs/common';
import {
  auditLogs,
  classEnrollments,
  classStaff,
  deviceModels,
  deviceSets,
  devices,
  guardianLinks,
  handoverProtocols,
  loanItems,
  loans,
  signingLinks,
  memberships,
  users,
  type Transaction,
} from '@missal/db';
import {
  availableEvents,
  can,
  deviceMachine,
  isOverdue,
  LOAN_STATUS_GROUP_KEYS,
  LOAN_STATUS_GROUPS,
  loanMachine,
  todayInBerlin,
  transition,
  type CreateLoanInput,
  type DeviceCondition,
  type DeviceEvent,
  type LoanAction,
  type LoanDetail,
  type LoanEvent,
  type LoanListItem,
  type LoanListQuery,
  type LoanListResponse,
  type LoanPerson,
  type LoanStatusGroup,
  type Permission,
  type SignAgreementInput,
  type CreateSigningLinkInput,
  type CreatedSigningLink,
  type LinkSignInput,
  type LinkSigningView,
} from '@missal/domain';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  type SQL,
} from 'drizzle-orm';
import { translate } from '@missal/i18n';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { TicketsService } from '../tickets/tickets.service';
import { AgreementsService, type AgreementFile } from './agreements.service';

type LoanRow = typeof loans.$inferSelect;
type Checklist = {
  label: string;
  accessoryId?: string;
  checked: boolean;
  note?: string;
}[];

const NO_ID = '00000000-0000-0000-0000-000000000000';
const SYSTEM = { kind: 'system' } as const;

/** Statuswechsel, die Menschen auslösen; die anderen macht das System. */
const ACTIONS: readonly LoanAction[] = [
  'approve',
  'reject',
  'assign_device_without_agreement',
  'issue',
  'extend',
  'return',
  'close',
  'cancel',
];

export interface HandoverInput {
  version: number;
  condition: DeviceCondition;
  checklist: Checklist;
  notes: string | null;
  damageFound?: boolean;
}

/**
 * Ausleihen: beantragen, entscheiden, Geräte zuweisen, ausgeben, zurücknehmen.
 * Status nur über `loanMachine`, Gerätestatus parallel über `deviceMachine`.
 * Jede Änderung prüft die Version (optimistisches Sperren) und landet im Audit-Log.
 */
@Injectable()
export class LoansService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly agreements: AgreementsService,
    private readonly tickets: TicketsService,
  ) {}

  // -------------------------------------------------------------------------
  // Sichtbarkeit

  /**
   * Wessen Ausleihen darf die Person sehen? `null` heißt: alle der Schule.
   * Sonst: sich selbst, Schüler eigener Klassen, eigene Kinder – je nach Umfang.
   */
  private async visibleBorrowers(
    tx: Transaction,
    ctx: SchoolContext,
    permission: Permission,
  ): Promise<string[] | null> {
    const p = ctx.permissions;
    if (can(p, permission, 'school')) return null;
    const me = ctx.membershipId;
    if (!me) return [];
    const ids = new Set<string>();
    if (can(p, permission, 'own') || can(p, 'loan.request', 'own')) ids.add(me);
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

  private async mayAct(
    tx: Transaction,
    ctx: SchoolContext,
    permission: Permission,
    loan: LoanRow,
  ): Promise<boolean> {
    if (!can(ctx.permissions, permission)) return false;
    const visible = await this.visibleBorrowers(tx, ctx, permission);
    if (visible === null) return true;
    if (
      permission === 'loan.cancel' &&
      loan.requestedByMembershipId === ctx.membershipId
    )
      return true;
    return visible.includes(loan.borrowerMembershipId);
  }

  // -------------------------------------------------------------------------
  // Lesen

  list(ctx: SchoolContext, query: LoanListQuery): Promise<LoanListResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const visible = await this.visibleBorrowers(tx, ctx, 'loan.view');
      const base: (SQL | undefined)[] = [
        visible
          ? inArray(
              loans.borrowerMembershipId,
              visible.length ? visible : [NO_ID],
            )
          : undefined,
        query.borrowerMembershipId
          ? eq(loans.borrowerMembershipId, query.borrowerMembershipId)
          : undefined,
      ];

      const counts = await tx
        .select({ status: loans.status, n: count() })
        .from(loans)
        .where(and(...base))
        .groupBy(loans.status);
      const groupCounts = Object.fromEntries(
        LOAN_STATUS_GROUP_KEYS.map((g) => [g, 0]),
      ) as Record<LoanStatusGroup, number>;
      for (const c of counts) {
        for (const g of LOAN_STATUS_GROUP_KEYS) {
          if ((LOAN_STATUS_GROUPS[g] as readonly string[]).includes(c.status))
            groupCounts[g] += c.n;
        }
      }

      const where = and(
        ...base,
        query.status
          ? eq(loans.status, query.status)
          : inArray(loans.status, [...LOAN_STATUS_GROUPS[query.group]]),
      );
      const [total] = await tx.select({ n: count() }).from(loans).where(where);
      const rows = await tx
        .select()
        .from(loans)
        .where(where)
        .orderBy(
          query.group === 'active' ? asc(loans.dueOn) : desc(loans.createdAt),
        )
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);

      return {
        items: await this.toListItems(tx, rows),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
        groupCounts,
      };
    });
  }

  get(ctx: SchoolContext, id: string): Promise<LoanDetail> {
    return this.tenantDb.run(ctx, (tx) => this.loadDetail(tx, ctx, id));
  }

  private async people(
    tx: Transaction,
    ids: (string | null)[],
  ): Promise<Map<string, LoanPerson>> {
    const wanted = [...new Set(ids.filter((v): v is string => !!v))];
    if (!wanted.length) return new Map();
    const rows = await tx
      .select({
        id: memberships.id,
        givenName: users.givenName,
        familyName: users.familyName,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(inArray(memberships.id, wanted));
    return new Map(
      rows.map((r) => [
        r.id,
        {
          membershipId: r.id,
          name: `${r.givenName ?? ''} ${r.familyName ?? ''}`.trim(),
        },
      ]),
    );
  }

  private async toListItems(
    tx: Transaction,
    rows: LoanRow[],
  ): Promise<LoanListItem[]> {
    if (!rows.length) return [];
    const people = await this.people(
      tx,
      rows.map((r) => r.borrowerMembershipId),
    );
    const items = await tx
      .select({
        loanId: loanItems.loanId,
        releasedAt: loanItems.releasedAt,
        id: devices.id,
        inventoryNumber: devices.inventoryNumber,
        manufacturer: deviceModels.manufacturer,
        name: deviceModels.name,
        type: deviceModels.type,
        setId: deviceSets.id,
        setName: deviceSets.name,
      })
      .from(loanItems)
      .innerJoin(devices, eq(devices.id, loanItems.deviceId))
      .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
      .leftJoin(deviceSets, eq(deviceSets.id, devices.deviceSetId))
      .where(
        inArray(
          loanItems.loanId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(devices.inventoryNumber));
    const today = todayInBerlin();
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      kind: r.kind,
      borrower: people.get(r.borrowerMembershipId) ?? {
        membershipId: r.borrowerMembershipId,
        name: '',
      },
      devices: items
        .filter((i) => i.loanId === r.id)
        .map((i) => ({
          id: i.id,
          inventoryNumber: i.inventoryNumber,
          model: `${i.manufacturer} ${i.name}`,
          type: i.type,
          set: i.setId && i.setName ? { id: i.setId, name: i.setName } : null,
          open: i.releasedAt === null,
        })),
      requestedDeviceType: r.requestedDeviceType,
      startsOn: r.startsOn,
      dueOn: r.dueOn,
      overdue:
        (r.status === 'active' || r.status === 'overdue') &&
        isOverdue(r.dueOn, today),
      createdAt: r.createdAt.toISOString(),
      version: r.version,
    }));
  }

  private async loadDetail(
    tx: Transaction,
    ctx: SchoolContext,
    id: string,
  ): Promise<LoanDetail> {
    const [loan] = await tx.select().from(loans).where(eq(loans.id, id));
    if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
      throw new ApiException('NOT_FOUND');
    const [item] = await this.toListItems(tx, [loan]);
    if (!item) throw new ApiException('NOT_FOUND');

    const protocols = await tx
      .select()
      .from(handoverProtocols)
      .where(eq(handoverProtocols.loanId, id))
      .orderBy(asc(handoverProtocols.performedAt));
    const log = await tx
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        action: auditLogs.action,
        actorMembershipId: auditLogs.actorMembershipId,
      })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'loan'), eq(auditLogs.entityId, id)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    const people = await this.people(tx, [
      loan.requestedByMembershipId,
      loan.decidedByMembershipId,
      ...protocols.map((p) => p.performedByMembershipId),
      ...log.map((l) => l.actorMembershipId),
    ]);

    const actions: LoanAction[] = [];
    if (!ctx.supportAccess) {
      const actor = { kind: 'user' as const, permissions: ctx.permissions };
      for (const event of availableEvents(loanMachine, loan.status, actor)) {
        if (!(ACTIONS as readonly string[]).includes(event)) continue;
        const t = loanMachine.transitions.find(
          (x) => x.event === event && x.from.includes(loan.status),
        );
        const permission = t?.by.find((b): b is Permission => b !== 'system');
        if (permission && (await this.mayAct(tx, ctx, permission, loan)))
          actions.push(event as LoanAction);
      }
    }

    return {
      ...item,
      reason: loan.reason,
      requestedBy: people.get(loan.requestedByMembershipId) ?? {
        membershipId: loan.requestedByMembershipId,
        name: '',
      },
      decidedBy: loan.decidedByMembershipId
        ? (people.get(loan.decidedByMembershipId) ?? null)
        : null,
      decidedAt: loan.decidedAt?.toISOString() ?? null,
      rejectionReason: loan.rejectionReason,
      activatedAt: loan.activatedAt?.toISOString() ?? null,
      returnedAt: loan.returnedAt?.toISOString() ?? null,
      closedAt: loan.closedAt?.toISOString() ?? null,
      cancelledAt: loan.cancelledAt?.toISOString() ?? null,
      cancellationReason: loan.cancellationReason,
      handovers: protocols.map((p) => ({
        id: p.id,
        kind: p.kind,
        performedBy: people.get(p.performedByMembershipId)?.name ?? null,
        performedAt: p.performedAt.toISOString(),
        condition: p.condition,
        checklist: p.checklist,
        damageFound: p.damageFound,
        notes: p.notes,
      })),
      actions,
      agreement: await this.agreements.info(tx, ctx, loan),
      history: log.map((l) => ({
        id: l.id,
        at: l.at.toISOString(),
        action: l.action,
        actor: l.actorMembershipId
          ? (people.get(l.actorMembershipId)?.name ?? null)
          : null,
      })),
    };
  }

  // -------------------------------------------------------------------------
  // Beantragen

  create(
    ctx: SchoolContext,
    input: CreateLoanInput,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      if (!ctx.membershipId) throw new ApiException('FORBIDDEN');
      const borrower = input.borrowerMembershipId ?? ctx.membershipId;
      if (
        borrower !== ctx.membershipId &&
        !can(ctx.permissions, 'loan.request', 'school')
      ) {
        throw new ApiException('FORBIDDEN');
      }
      const [member] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(eq(memberships.id, borrower), eq(memberships.status, 'active')),
        );
      if (!member)
        throw new ApiException('VALIDATION_FAILED', {
          borrowerMembershipId: 'validation.invalid',
        });

      const [loan] = await tx
        .insert(loans)
        .values({
          schoolId: ctx.school.id,
          kind: input.kind,
          status: 'requested',
          borrowerMembershipId: borrower,
          requestedByMembershipId: ctx.membershipId,
          requestedDeviceType: input.requestedDeviceType,
          reason: input.reason,
          startsOn: input.startsOn,
          dueOn: input.dueOn,
        })
        .returning();
      if (!loan) throw new ApiException('INTERNAL');
      await this.record(
        tx,
        ctx,
        loan.id,
        'loan.request',
        null,
        { status: 'requested' },
        requestId,
      );
      return this.loadDetail(tx, ctx, loan.id);
    });
  }

  // -------------------------------------------------------------------------
  // Statuswechsel

  /**
   * Vertrag unterschreiben. Sind danach alle Unterschriften da, wird die Ausleihe
   * abholbereit (Übergang „signatures_complete“ als System).
   */
  sign(
    ctx: SchoolContext,
    id: string,
    input: SignAgreementInput,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(eq(loans.id, id))
        .for('update');
      if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
        throw new ApiException('NOT_FOUND');
      if (loan.status !== 'awaiting_signature')
        throw new ApiException('CONFLICT');
      const complete = await this.agreements.sign(
        tx,
        ctx,
        loan,
        input,
        requestId,
      );
      if (complete) await this.signaturesComplete(tx, ctx.school.id, loan);
      return this.loadDetail(tx, ctx, id);
    });
  }

  /** Link zum Unterschreiben für Eltern ohne Konto erstellen (Geräteausgabe). */
  createSigningLink(
    ctx: SchoolContext,
    id: string,
    input: CreateSigningLinkInput,
    requestId?: string,
  ): Promise<CreatedSigningLink> {
    if (!can(ctx.permissions, 'loan.handover', 'school'))
      throw new ApiException('FORBIDDEN');
    return this.tenantDb.run(ctx, async (tx) => {
      const loan = await this.lockVisible(tx, ctx, id);
      return this.agreements.createLink(tx, ctx, loan, input, requestId);
    });
  }

  revokeSigningLink(
    ctx: SchoolContext,
    id: string,
    linkId: string,
    requestId?: string,
  ): Promise<LoanDetail> {
    if (!can(ctx.permissions, 'loan.handover', 'school'))
      throw new ApiException('FORBIDDEN');
    return this.tenantDb.run(ctx, async (tx) => {
      const loan = await this.lockVisible(tx, ctx, id);
      await this.agreements.revokeLink(tx, ctx, loan, linkId, requestId);
      return this.loadDetail(tx, ctx, id);
    });
  }

  /** Seite zum Unterschreiben ohne Anmeldung: was der Link zeigt. */
  async linkView(token: string): Promise<LinkSigningView> {
    const found = await this.agreements.findLink(token);
    if (!found) throw new ApiException('NOT_FOUND');
    return this.tenantDb.runSystem(found.schoolId, async (tx) => {
      const loan = await this.loanOfLink(tx, found.id);
      return this.agreements.linkView(tx, found.id, loan);
    });
  }

  /** Unterschrift über den Link; sind danach alle da, wird die Ausleihe abholbereit. */
  async signWithLink(token: string, input: LinkSignInput): Promise<void> {
    const found = await this.agreements.findLink(token);
    if (!found) throw new ApiException('NOT_FOUND');
    await this.tenantDb.runSystem(found.schoolId, async (tx) => {
      const loan = await this.loanOfLink(tx, found.id, true);
      const complete = await this.agreements.signWithLink(
        tx,
        found.id,
        loan,
        input,
      );
      if (complete) await this.signaturesComplete(tx, found.schoolId, loan);
    });
  }

  private async loanOfLink(
    tx: Transaction,
    linkId: string,
    lock = false,
  ): Promise<LoanRow> {
    const [link] = await tx
      .select({ loanId: signingLinks.loanId })
      .from(signingLinks)
      .where(eq(signingLinks.id, linkId));
    if (!link) throw new ApiException('NOT_FOUND');
    const query = tx.select().from(loans).where(eq(loans.id, link.loanId));
    const [loan] = lock ? await query.for('update') : await query;
    if (!loan) throw new ApiException('NOT_FOUND');
    return loan;
  }

  private async lockVisible(
    tx: Transaction,
    ctx: SchoolContext,
    id: string,
  ): Promise<LoanRow> {
    const [loan] = await tx
      .select()
      .from(loans)
      .where(eq(loans.id, id))
      .for('update');
    if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
      throw new ApiException('NOT_FOUND');
    return loan;
  }

  /** Papiervertrag als Scan hochladen; danach ist die Ausleihe abholbereit. */
  uploadAgreementScan(
    ctx: SchoolContext,
    id: string,
    bytes: Buffer,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(eq(loans.id, id))
        .for('update');
      if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
        throw new ApiException('NOT_FOUND');
      if (loan.status !== 'awaiting_signature')
        throw new ApiException('CONFLICT');
      await this.agreements.uploadScan(tx, ctx, loan, bytes, requestId);
      await this.signaturesComplete(tx, ctx.school.id, loan);
      return this.loadDetail(tx, ctx, id);
    });
  }

  /** Vertrag als Datei (PDF, Scan oder Entwurf zum Ausdrucken). */
  agreementDocument(ctx: SchoolContext, id: string): Promise<AgreementFile> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [loan] = await tx.select().from(loans).where(eq(loans.id, id));
      if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
        throw new ApiException('NOT_FOUND');
      const file = await this.agreements.document(tx, loan);
      if (!file) throw new ApiException('NOT_FOUND');
      return file;
    });
  }

  private async signaturesComplete(
    tx: Transaction,
    schoolId: string,
    loan: LoanRow,
  ): Promise<void> {
    const next = transition(
      loanMachine,
      loan.status,
      'signatures_complete',
      SYSTEM,
    );
    await tx
      .update(loans)
      .set({ status: next, version: loan.version + 1 })
      .where(eq(loans.id, loan.id));
    await this.audit.recordSystem(tx, schoolId, {
      action: 'loan.signatures_complete',
      entityType: 'loan',
      entityId: loan.id,
      before: { status: loan.status },
      after: { status: next },
    });
  }

  /**
   * Gemeinsamer Ablauf jeder Aktion: Ausleihe sperren, Version prüfen, Recht und
   * Umfang prüfen, Übergang über den Automaten, Felder setzen, Audit, Details.
   */
  private act(
    ctx: SchoolContext,
    id: string,
    version: number,
    eventOf:
      LoanEvent | ((tx: Transaction, loan: LoanRow) => Promise<LoanEvent>),
    apply: (tx: Transaction, loan: LoanRow) => Promise<Partial<LoanRow> | void>,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [loan] = await tx
        .select()
        .from(loans)
        .where(eq(loans.id, id))
        .for('update');
      if (!loan || !(await this.mayAct(tx, ctx, 'loan.view', loan)))
        throw new ApiException('NOT_FOUND');
      if (loan.version !== version) throw new ApiException('STALE');
      const event =
        typeof eventOf === 'function' ? await eventOf(tx, loan) : eventOf;

      const t = loanMachine.transitions.find(
        (x) => x.event === event && x.from.includes(loan.status),
      );
      const permission = t?.by.find((b): b is Permission => b !== 'system');
      const next = transition(loanMachine, loan.status, event, {
        kind: 'user',
        permissions: ctx.permissions,
      });
      if (permission && !(await this.mayAct(tx, ctx, permission, loan)))
        throw new ApiException('FORBIDDEN');

      const fields = (await apply(tx, loan)) ?? {};
      const finalStatus =
        (fields.status as LoanRow['status'] | undefined) ?? next;
      await tx
        .update(loans)
        .set({ ...fields, status: finalStatus, version: loan.version + 1 })
        .where(and(eq(loans.id, id), eq(loans.version, version)));
      await this.record(
        tx,
        ctx,
        id,
        `loan.${event}`,
        { status: loan.status },
        { status: finalStatus },
        requestId,
      );
      return this.loadDetail(tx, ctx, id);
    });
  }

  private async record(
    tx: Transaction,
    ctx: SchoolContext,
    loanId: string,
    action: string,
    before: unknown,
    after: unknown,
    requestId?: string,
  ): Promise<void> {
    await this.audit.record(
      tx,
      ctx,
      { action, entityType: 'loan', entityId: loanId, before, after },
      requestId,
    );
  }

  /** Gerätestatus über den Geräte-Automaten (als System) mitziehen. */
  private async moveDevices(
    tx: Transaction,
    deviceIds: string[],
    event: DeviceEvent,
    condition?: DeviceCondition,
  ): Promise<void> {
    if (!deviceIds.length) return;
    const rows = await tx
      .select()
      .from(devices)
      .where(inArray(devices.id, deviceIds))
      .for('update');
    for (const d of rows) {
      const next = transition(deviceMachine, d.status, event, SYSTEM);
      await tx
        .update(devices)
        .set({ status: next, ...(condition ? { condition } : {}) })
        .where(eq(devices.id, d.id));
    }
  }

  private async openDeviceIds(
    tx: Transaction,
    loanId: string,
  ): Promise<string[]> {
    const rows = await tx
      .select({ id: loanItems.deviceId })
      .from(loanItems)
      .where(and(eq(loanItems.loanId, loanId), isNull(loanItems.releasedAt)));
    return rows.map((r) => r.id);
  }

  approve(
    ctx: SchoolContext,
    id: string,
    version: number,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      'approve',
      async () => ({
        decidedByMembershipId: ctx.membershipId,
        decidedAt: new Date(),
      }),
      requestId,
    );
  }

  reject(
    ctx: SchoolContext,
    id: string,
    version: number,
    reason: string,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      'reject',
      async () => ({
        decidedByMembershipId: ctx.membershipId,
        decidedAt: new Date(),
        rejectionReason: reason,
      }),
      requestId,
    );
  }

  /**
   * Geräte reservieren. Braucht die Ausleihe einen Vertrag (veröffentlichte Vorlage),
   * wartet sie danach auf Unterschriften, sonst ist sie gleich abholbereit.
   */
  assign(
    ctx: SchoolContext,
    id: string,
    version: number,
    deviceIds: string[],
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      async (tx, loan) =>
        (await this.agreements.templateFor(tx, loan))
          ? 'assign_device'
          : 'assign_device_without_agreement',
      async (tx, loan) => {
        const rows = await tx
          .select()
          .from(devices)
          .where(inArray(devices.id, deviceIds))
          .for('update');
        if (
          rows.length !== deviceIds.length ||
          rows.some((d) => d.status !== 'available')
        ) {
          throw new ApiException('DEVICE_UNAVAILABLE');
        }
        await tx.insert(loanItems).values(
          deviceIds.map((deviceId) => ({
            schoolId: ctx.school.id,
            loanId: loan.id,
            deviceId,
          })),
        );
        await this.moveDevices(tx, deviceIds, 'reserve');
        const template = await this.agreements.templateFor(tx, loan);
        if (template) await this.agreements.createForLoan(tx, loan, template);
      },
      requestId,
    );
  }

  issue(
    ctx: SchoolContext,
    id: string,
    input: HandoverInput,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      input.version,
      'issue',
      async (tx, loan) => {
        const deviceIds = await this.openDeviceIds(tx, loan.id);
        if (!deviceIds.length) throw new ApiException('CONFLICT');
        await this.protocol(tx, ctx, loan.id, 'issue', input);
        await this.moveDevices(tx, deviceIds, 'issue', input.condition);
        return {
          activatedAt: new Date(),
          startsOn: loan.startsOn ?? todayInBerlin(),
        };
      },
      requestId,
    );
  }

  /** Rücknahme. Ohne Schaden wird die Ausleihe gleich abgeschlossen. */
  return(
    ctx: SchoolContext,
    id: string,
    input: HandoverInput,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      input.version,
      'return',
      async (tx, loan) => {
        const deviceIds = await this.openDeviceIds(tx, loan.id);
        await this.protocol(tx, ctx, loan.id, 'return', input);
        await this.moveDevices(
          tx,
          deviceIds,
          input.damageFound ? 'return_damaged' : 'return_ok',
          input.condition,
        );
        const now = new Date();
        await tx
          .update(loanItems)
          .set({ releasedAt: now })
          .where(
            and(eq(loanItems.loanId, loan.id), isNull(loanItems.releasedAt)),
          );
        if (input.damageFound) {
          // Schadensfall: je Gerät ein Ticket, damit die Reparatur nachverfolgt wird.
          await this.tickets.createForDamagedReturn(
            tx,
            ctx,
            loan.id,
            deviceIds,
            translate('de', 'tickets.damageOnReturn'),
            input.notes ?? null,
          );
          return { returnedAt: now };
        }
        // Kein Schaden: gleich abschließen (Übergang „close“ als System).
        transition(loanMachine, 'returned', 'close', SYSTEM);
        return { returnedAt: now, closedAt: now, status: 'closed' as const };
      },
      requestId,
    );
  }

  close(
    ctx: SchoolContext,
    id: string,
    version: number,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      'close',
      async () => ({ closedAt: new Date() }),
      requestId,
    );
  }

  cancel(
    ctx: SchoolContext,
    id: string,
    version: number,
    reason: string | null,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      'cancel',
      async (tx, loan) => {
        const deviceIds = await this.openDeviceIds(tx, loan.id);
        await this.agreements.voidOpen(tx, loan.id);
        await this.moveDevices(tx, deviceIds, 'release');
        await tx
          .update(loanItems)
          .set({ releasedAt: new Date() })
          .where(
            and(eq(loanItems.loanId, loan.id), isNull(loanItems.releasedAt)),
          );
        return { cancelledAt: new Date(), cancellationReason: reason };
      },
      requestId,
    );
  }

  extend(
    ctx: SchoolContext,
    id: string,
    version: number,
    dueOn: string,
    requestId?: string,
  ): Promise<LoanDetail> {
    return this.act(
      ctx,
      id,
      version,
      'extend',
      async (_tx, loan) => {
        if (dueOn < todayInBerlin() || (loan.dueOn && dueOn <= loan.dueOn)) {
          throw new ApiException('VALIDATION_FAILED', {
            dueOn: 'validation.invalid',
          });
        }
        return { dueOn };
      },
      requestId,
    );
  }

  private async protocol(
    tx: Transaction,
    ctx: SchoolContext,
    loanId: string,
    kind: 'issue' | 'return',
    input: HandoverInput,
  ): Promise<void> {
    if (!ctx.membershipId) throw new ApiException('FORBIDDEN');
    await tx.insert(handoverProtocols).values({
      schoolId: ctx.school.id,
      loanId,
      kind,
      performedByMembershipId: ctx.membershipId,
      condition: input.condition,
      checklist: input.checklist,
      damageFound: kind === 'return' ? (input.damageFound ?? false) : false,
      notes: input.notes,
    });
  }
}
