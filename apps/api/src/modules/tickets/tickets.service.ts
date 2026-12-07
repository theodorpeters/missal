import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  attachments,
  auditLogs,
  deviceModels,
  devices,
  loanItems,
  loans,
  membershipRoles,
  memberships,
  ticketComments,
  tickets,
  users,
  type Transaction,
} from '@missal/db';
import {
  availableEvents,
  can,
  deviceMachine,
  TICKET_ACTIONS,
  TICKET_PHOTO_MAX,
  TICKET_PHOTO_MAX_BYTES,
  TICKET_STATUS_GROUPS,
  ticketMachine,
  todayInBerlin,
  transition,
  type CreateTicketInput,
  type DeviceEvent,
  type ReportableDevice,
  type TicketAction,
  type TicketActionInput,
  type TicketCommentInput,
  type TicketDetail,
  type TicketListItem,
  type TicketListQuery,
  type TicketListResponse,
  type TicketPerson,
  type TicketState,
} from '@missal/domain';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import sharp from 'sharp';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { visibleMembers } from '../../core/context/visible-members';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import {
  NotificationsService,
  type NewNotification,
} from '../../core/notifications/notifications.service';
import { StorageService } from '../../core/storage/storage.service';

type TicketRow = typeof tickets.$inferSelect;
const SYSTEM = { kind: 'system' } as const;

/** Schritte, die Meldende bei ihrem eigenen Ticket auslösen (über `ticket.reply`). */
const REPORTER_EVENTS: readonly TicketAction[] = ['close', 'reopen'];
/** Bei diesen Schritten bekommt die meldende Person eine Nachricht. */
const NOTIFY_REPORTER: readonly TicketAction[] = [
  'start_repair',
  'wait',
  'resolve',
  'dismiss',
];

/**
 * Problemmeldungen zu Geräten: melden (mit Fotos), Gespräch mit internen Notizen,
 * Bearbeitung über den Zustandsautomaten. Reparatur und Ergebnis setzen den
 * Gerätestatus (start_repair → in Reparatur, repair_done → verfügbar).
 */
@Injectable()
export class TicketsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  // -------------------------------------------------------------------------
  // Melden

  /** Geräte, zu denen die Person ein Problem melden darf. */
  reportableDevices(
    ctx: SchoolContext,
    q?: string,
  ): Promise<ReportableDevice[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      const borrowers = await visibleMembers(tx, ctx, 'ticket.create');
      const term = q?.trim();
      const base = tx
        .select({
          id: devices.id,
          inventoryNumber: devices.inventoryNumber,
          manufacturer: deviceModels.manufacturer,
          name: deviceModels.name,
        })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId));
      const search = term
        ? or(
            ilike(devices.inventoryNumber, `%${term}%`),
            ilike(devices.serialNumber, `%${term}%`),
            ilike(deviceModels.name, `%${term}%`),
          )
        : undefined;
      const rows =
        borrowers === null
          ? await base
              .where(and(ne(devices.status, 'retired'), search))
              .orderBy(asc(devices.inventoryNumber))
              .limit(20)
          : await base
              .innerJoin(
                loanItems,
                and(
                  eq(loanItems.deviceId, devices.id),
                  isNull(loanItems.releasedAt),
                ),
              )
              .innerJoin(loans, eq(loans.id, loanItems.loanId))
              .where(
                and(
                  inArray(loans.borrowerMembershipId, ensure(borrowers)),
                  search,
                ),
              )
              .orderBy(asc(devices.inventoryNumber))
              .limit(50);
      return rows.map((r) => ({
        id: r.id,
        inventoryNumber: r.inventoryNumber,
        model: `${r.manufacturer} ${r.name}`,
      }));
    });
  }

  create(
    ctx: SchoolContext,
    input: CreateTicketInput,
    requestId?: string,
  ): Promise<{ id: string; number: number }> {
    return this.tenantDb.run(ctx, async (tx) => {
      if (!ctx.membershipId) throw new ApiException('FORBIDDEN');
      if (input.deviceId) {
        const borrowers = await visibleMembers(tx, ctx, 'ticket.create');
        const ok =
          borrowers === null
            ? await this.deviceExists(tx, input.deviceId)
            : await this.deviceOnLoanTo(tx, input.deviceId, borrowers);
        if (!ok) {
          throw new ApiException('VALIDATION_FAILED', {
            deviceId: 'tickets.validation.device',
          });
        }
      }
      const ticket = await this.insertTicket(tx, ctx.school.id, {
        ...input,
        reporterMembershipId: ctx.membershipId,
        priority: input.category === 'loss_theft' ? 'high' : 'normal',
      });
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'ticket.create',
          entityType: 'ticket',
          entityId: ticket.id,
          after: {
            number: ticket.number,
            category: input.category,
            deviceId: input.deviceId,
          },
        },
        requestId,
      );
      await this.notifyDesk(tx, ctx.school.id, ticket, ctx.membershipId);
      return { id: ticket.id, number: ticket.number };
    });
  }

  /**
   * Schaden bei der Rückgabe: Die Ausgabe hat „Schaden festgestellt“ angegeben.
   * Je Gerät ein Ticket mit Bezug zur Ausleihe (läuft in deren Transaktion).
   */
  async createForDamagedReturn(
    tx: Transaction,
    ctx: SchoolContext,
    loanId: string,
    deviceIds: string[],
    title: string,
    notes: string | null,
  ): Promise<void> {
    if (!ctx.membershipId) return;
    for (const deviceId of deviceIds) {
      const ticket = await this.insertTicket(tx, ctx.school.id, {
        deviceId,
        loanId,
        category: 'other',
        title,
        description: notes,
        canStillWork: null,
        reporterMembershipId: ctx.membershipId,
        priority: 'normal',
      });
      await this.audit.record(tx, ctx, {
        action: 'ticket.create',
        entityType: 'ticket',
        entityId: ticket.id,
        after: { number: ticket.number, loanId, deviceId },
      });
    }
  }

  private async insertTicket(
    tx: Transaction,
    schoolId: string,
    values: Omit<typeof tickets.$inferInsert, 'schoolId' | 'number'>,
  ): Promise<TicketRow> {
    // Lesbare Nummer pro Schule, unter Sperre vergeben.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`tickets:${schoolId}`}))`,
    );
    const [last] = await tx
      .select({ n: sql<number>`coalesce(max(${tickets.number}), 0)` })
      .from(tickets);
    const [row] = await tx
      .insert(tickets)
      .values({ ...values, schoolId, number: Number(last?.n ?? 0) + 1 })
      .returning();
    if (!row) throw new ApiException('INTERNAL');
    return row;
  }

  // -------------------------------------------------------------------------
  // Lesen

  list(
    ctx: SchoolContext,
    query: TicketListQuery,
  ): Promise<TicketListResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const reporters = await visibleMembers(tx, ctx, 'ticket.view');
      const scope =
        reporters === null
          ? undefined
          : inArray(tickets.reporterMembershipId, ensure(reporters));
      const term = query.q?.replace(/^#/, '').trim();
      const filters: (SQL | undefined)[] = [
        scope,
        query.mine && ctx.membershipId
          ? eq(tickets.assigneeMembershipId, ctx.membershipId)
          : undefined,
        query.deviceId ? eq(tickets.deviceId, query.deviceId) : undefined,
        term
          ? /^\d+$/.test(term)
            ? eq(tickets.number, Number(term))
            : ilike(tickets.title, `%${term}%`)
          : undefined,
      ];
      const groupFilter =
        query.group === 'all'
          ? undefined
          : inArray(tickets.status, [...TICKET_STATUS_GROUPS[query.group]]);
      const where = and(...filters, groupFilter);

      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(tickets)
        .where(where);
      const rows = await tx
        .select()
        .from(tickets)
        .where(where)
        .orderBy(desc(tickets.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);
      const counts = await tx
        .select({ status: tickets.status, n: count() })
        .from(tickets)
        .where(and(...filters))
        .groupBy(tickets.status);
      const sum = (states: readonly TicketState[]) =>
        counts
          .filter((c) => states.includes(c.status))
          .reduce((a, c) => a + c.n, 0);
      return {
        items: await this.toItems(tx, rows),
        total,
        page: query.page,
        pageSize: query.pageSize,
        groupCounts: {
          open: sum(TICKET_STATUS_GROUPS.open),
          done: sum(TICKET_STATUS_GROUPS.done),
          all: counts.reduce((a, c) => a + c.n, 0),
        },
      };
    });
  }

  get(ctx: SchoolContext, id: string): Promise<TicketDetail> {
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, ctx, id));
  }

  private async load(
    tx: Transaction,
    ctx: SchoolContext,
    id: string,
    lock = false,
  ): Promise<TicketRow> {
    const q = tx.select().from(tickets).where(eq(tickets.id, id));
    const [row] = lock ? await q.for('update') : await q;
    if (!row || !(await this.mayView(tx, ctx, row)))
      throw new ApiException('NOT_FOUND');
    return row;
  }

  private async mayView(
    tx: Transaction,
    ctx: SchoolContext,
    t: TicketRow,
  ): Promise<boolean> {
    const reporters = await visibleMembers(tx, ctx, 'ticket.view');
    return reporters === null || reporters.includes(t.reporterMembershipId);
  }

  private async detail(
    tx: Transaction,
    ctx: SchoolContext,
    id: string,
  ): Promise<TicketDetail> {
    const t = await this.load(tx, ctx, id);
    const [item] = await this.toItems(tx, [t]);
    if (!item) throw new ApiException('NOT_FOUND');
    const p = ctx.permissions;
    const internal = can(p, 'ticket.internal', 'school');
    const manage = can(p, 'ticket.manage', 'school');
    const isReporter = t.reporterMembershipId === ctx.membershipId;

    const comments = await tx
      .select()
      .from(ticketComments)
      .where(
        and(
          eq(ticketComments.ticketId, id),
          internal ? undefined : eq(ticketComments.isInternal, false),
        ),
      )
      .orderBy(asc(ticketComments.createdAt));
    const photos = await tx
      .select({
        id: attachments.id,
        fileName: attachments.fileName,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(this.photoWhere(id))
      .orderBy(asc(attachments.createdAt));
    const log = await tx
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        action: auditLogs.action,
        actor: auditLogs.actorMembershipId,
      })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.entityType, 'ticket'), eq(auditLogs.entityId, id)),
      )
      .orderBy(asc(auditLogs.createdAt));
    const staff = manage ? await this.staff(tx) : [];
    const names = await this.names(tx, [
      ...comments.flatMap((c) =>
        c.authorMembershipId ? [c.authorMembershipId] : [],
      ),
      ...log.flatMap((l) => (l.actor ? [l.actor] : [])),
    ]);

    const open = t.status !== 'closed';
    return {
      ...item,
      description: t.description,
      canStillWork: t.canStillWork,
      waitingReason: t.waitingReason,
      damageCause: t.damageCause,
      externalVendor: t.externalVendor,
      externalReference: t.externalReference,
      costCents: t.costCents,
      isWarrantyCase: t.isWarrantyCase,
      resolvedAt: t.resolvedAt?.toISOString() ?? null,
      closedAt: t.closedAt?.toISOString() ?? null,
      loanId: t.loanId,
      comments: comments.map((c) => ({
        id: c.id,
        author: c.authorMembershipId
          ? {
              membershipId: c.authorMembershipId,
              name: names.get(c.authorMembershipId) ?? '',
            }
          : null,
        body: c.body,
        internal: c.isInternal,
        createdAt: c.createdAt.toISOString(),
      })),
      photos: photos.map((ph) => ({
        id: ph.id,
        fileName: ph.fileName,
        createdAt: ph.createdAt.toISOString(),
      })),
      actions: this.actionsFor(ctx, t),
      can: {
        comment:
          open &&
          (manage || (can(p, 'ticket.reply') && (isReporter || !manage))),
        internal: open && internal,
        addPhoto:
          open && (manage || isReporter) && photos.length < TICKET_PHOTO_MAX,
        damageCause: can(p, 'ticket.damage_cause', 'school'),
      },
      staff,
      history: log.map((l) => ({
        id: l.id,
        at: l.at.toISOString(),
        action: l.action,
        actor: l.actor ? (names.get(l.actor) ?? null) : null,
      })),
    };
  }

  /** Erlaubte Schritte: Automat plus „nur die meldende Person“ für close/reopen. */
  private actionsFor(ctx: SchoolContext, t: TicketRow): TicketAction[] {
    const actor = { kind: 'user' as const, permissions: ctx.permissions };
    const manage = can(ctx.permissions, 'ticket.manage', 'school');
    const isReporter = t.reporterMembershipId === ctx.membershipId;
    return availableEvents(ticketMachine, t.status, actor).filter(
      (e): e is TicketAction =>
        (TICKET_ACTIONS as readonly string[]).includes(e) &&
        (manage ||
          (REPORTER_EVENTS.includes(e as TicketAction) && isReporter) ||
          (e === 'dismiss' &&
            can(ctx.permissions, 'ticket.dismiss', 'school'))),
    );
  }

  private async toItems(
    tx: Transaction,
    rows: TicketRow[],
  ): Promise<TicketListItem[]> {
    if (rows.length === 0) return [];
    const deviceIds = rows.flatMap((r) => (r.deviceId ? [r.deviceId] : []));
    const deviceRows = deviceIds.length
      ? await tx
          .select({
            id: devices.id,
            inventoryNumber: devices.inventoryNumber,
            manufacturer: deviceModels.manufacturer,
            name: deviceModels.name,
          })
          .from(devices)
          .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
          .where(inArray(devices.id, deviceIds))
      : [];
    const names = await this.names(
      tx,
      rows.flatMap((r) => [
        r.reporterMembershipId,
        ...(r.assigneeMembershipId ? [r.assigneeMembershipId] : []),
      ]),
    );
    const person = (id: string): TicketPerson => ({
      membershipId: id,
      name: names.get(id) ?? '',
    });
    return rows.map((r) => {
      const d = deviceRows.find((x) => x.id === r.deviceId);
      return {
        id: r.id,
        number: r.number,
        title: r.title,
        category: r.category,
        priority: r.priority,
        status: r.status,
        device: d
          ? {
              id: d.id,
              inventoryNumber: d.inventoryNumber,
              model: `${d.manufacturer} ${d.name}`,
            }
          : null,
        reporter: person(r.reporterMembershipId),
        assignee: r.assigneeMembershipId
          ? person(r.assigneeMembershipId)
          : null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        version: r.version,
      };
    });
  }

  private async names(
    tx: Transaction,
    membershipIds: string[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(membershipIds)];
    if (ids.length === 0) return new Map();
    const rows = await tx
      .select({ id: memberships.id, name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(inArray(memberships.id, ids));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** Geräteausgabe und Schul-Admins, die ein Ticket übernehmen können. */
  private async staff(tx: Transaction): Promise<TicketPerson[]> {
    const rows = await tx
      .selectDistinct({ id: memberships.id, name: users.name })
      .from(membershipRoles)
      .innerJoin(memberships, eq(memberships.id, membershipRoles.membershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          inArray(membershipRoles.role, ['device_issuer', 'school_admin']),
          eq(memberships.status, 'active'),
        ),
      )
      .orderBy(asc(users.name));
    return rows.map((r) => ({ membershipId: r.id, name: r.name }));
  }

  // -------------------------------------------------------------------------
  // Gespräch

  comment(
    ctx: SchoolContext,
    id: string,
    input: TicketCommentInput,
  ): Promise<TicketDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const t = await this.load(tx, ctx, id, true);
      const detail = await this.detail(tx, ctx, id);
      if (!detail.can.comment || !ctx.membershipId)
        throw new ApiException('FORBIDDEN');
      if (input.internal && !detail.can.internal)
        throw new ApiException('FORBIDDEN');
      await tx.insert(ticketComments).values({
        schoolId: ctx.school.id,
        ticketId: id,
        authorMembershipId: ctx.membershipId,
        body: input.body,
        isInternal: input.internal,
      });
      const fromReporter = t.reporterMembershipId === ctx.membershipId;
      if (
        fromReporter &&
        t.status === 'waiting' &&
        t.waitingReason === 'reporter'
      ) {
        // Antwort der meldenden Person: zurück in die Prüfung.
        const next = transition(
          ticketMachine,
          t.status,
          'reporter_replied',
          SYSTEM,
        );
        await tx
          .update(tickets)
          .set({ status: next, waitingReason: null, version: t.version + 1 })
          .where(eq(tickets.id, id));
        await this.audit.recordSystem(tx, ctx.school.id, {
          action: 'ticket.reporter_replied',
          entityType: 'ticket',
          entityId: id,
          before: { status: t.status },
          after: { status: next },
        });
      } else {
        await tx
          .update(tickets)
          .set({ updatedAt: new Date() })
          .where(eq(tickets.id, id));
      }
      if (!input.internal) {
        const to = fromReporter
          ? t.assigneeMembershipId
          : t.reporterMembershipId;
        if (to && to !== ctx.membershipId) {
          await this.notifications.create(tx, ctx.school.id, [
            this.update(to, t),
          ]);
        }
      }
      return this.detail(tx, ctx, id);
    });
  }

  // -------------------------------------------------------------------------
  // Bearbeiten

  act(
    ctx: SchoolContext,
    id: string,
    input: TicketActionInput,
    requestId?: string,
  ): Promise<TicketDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const t = await this.load(tx, ctx, id, true);
      if (t.version !== input.version) throw new ApiException('STALE');
      if (!this.actionsFor(ctx, t).includes(input.event))
        throw new ApiException('FORBIDDEN');
      const actor = { kind: 'user' as const, permissions: ctx.permissions };
      const next = transition(ticketMachine, t.status, input.event, actor);
      const now = new Date();
      const set: Partial<typeof tickets.$inferInsert> = {
        status: next,
        version: t.version + 1,
      };

      switch (input.event) {
        case 'triage': {
          if (input.priority) set.priority = input.priority;
          const assignee =
            input.assigneeMembershipId === undefined
              ? (t.assigneeMembershipId ?? ctx.membershipId)
              : input.assigneeMembershipId;
          if (
            assignee &&
            !(await this.staff(tx)).some((s) => s.membershipId === assignee)
          ) {
            throw new ApiException('VALIDATION_FAILED', {
              assigneeMembershipId: 'validation.invalid',
            });
          }
          set.assigneeMembershipId = assignee ?? null;
          break;
        }
        case 'start_repair':
          await this.moveDevice(tx, ctx, t, 'start_repair');
          set.externalVendor = input.externalVendor;
          set.externalReference = input.externalReference;
          set.waitingReason = null;
          break;
        case 'wait':
          set.waitingReason = input.waitingReason;
          break;
        case 'resume_review':
        case 'resume_repair':
          set.waitingReason = null;
          break;
        case 'resolve':
          if (
            input.damageCause &&
            !can(ctx.permissions, 'ticket.damage_cause', 'school')
          )
            throw new ApiException('FORBIDDEN');
          if (t.status === 'in_repair') {
            await this.moveDevice(
              tx,
              ctx,
              t,
              input.repairOutcome === 'available'
                ? 'repair_done'
                : 'mark_defective',
            );
          }
          set.resolvedAt = now;
          set.waitingReason = null;
          if (input.damageCause !== undefined)
            set.damageCause = input.damageCause;
          if (input.costCents !== undefined) set.costCents = input.costCents;
          if (input.isWarrantyCase !== undefined)
            set.isWarrantyCase = input.isWarrantyCase;
          break;
        case 'close':
          set.closedAt = now;
          break;
        case 'reopen':
          set.reopenedCount = t.reopenedCount + 1;
          set.resolvedAt = null;
          set.closedAt = null;
          break;
        case 'dismiss':
          set.closedAt = now;
          set.waitingReason = null;
          break;
      }
      if (
        !set.assigneeMembershipId &&
        !t.assigneeMembershipId &&
        ctx.membershipId &&
        can(ctx.permissions, 'ticket.manage', 'school') &&
        input.event !== 'triage'
      ) {
        // Wer ein Ticket bearbeitet, übernimmt es, solange niemand zugewiesen ist.
        set.assigneeMembershipId = ctx.membershipId;
      }

      await tx.update(tickets).set(set).where(eq(tickets.id, id));
      if (input.comment && ctx.membershipId) {
        await tx.insert(ticketComments).values({
          schoolId: ctx.school.id,
          ticketId: id,
          authorMembershipId: ctx.membershipId,
          body: input.comment,
        });
      }
      await this.audit.record(
        tx,
        ctx,
        {
          action: `ticket.${input.event}`,
          entityType: 'ticket',
          entityId: id,
          before: { status: t.status },
          after: {
            status: next,
            ...(set.priority ? { priority: set.priority } : {}),
            ...(set.waitingReason ? { waitingReason: set.waitingReason } : {}),
          },
        },
        requestId,
      );
      if (
        NOTIFY_REPORTER.includes(input.event) &&
        t.reporterMembershipId !== ctx.membershipId &&
        (input.event !== 'wait' || input.waitingReason === 'reporter')
      ) {
        await this.notifications.create(tx, ctx.school.id, [
          this.update(t.reporterMembershipId, t),
        ]);
      }
      return this.detail(tx, ctx, id);
    });
  }

  /** Gerätestatus passend zum Ticket ändern (als System, über den Automaten). */
  private async moveDevice(
    tx: Transaction,
    ctx: SchoolContext,
    t: TicketRow,
    event: DeviceEvent,
  ): Promise<void> {
    if (!t.deviceId) return;
    const [d] = await tx
      .select({ id: devices.id, status: devices.status })
      .from(devices)
      .where(eq(devices.id, t.deviceId))
      .for('update');
    if (!d) return;
    if (event === 'start_repair' && d.status === 'in_repair') return;
    if (
      event === 'start_repair' &&
      (d.status === 'loaned' || d.status === 'reserved')
    )
      throw new ApiException('DEVICE_ON_LOAN');
    const next = transition(deviceMachine, d.status, event, SYSTEM);
    await tx.update(devices).set({ status: next }).where(eq(devices.id, d.id));
    await this.audit.record(tx, ctx, {
      action: `device.${event}`,
      entityType: 'device',
      entityId: d.id,
      before: { status: d.status },
      after: { status: next, ticket: t.number },
    });
  }

  // -------------------------------------------------------------------------
  // Fotos

  addPhoto(
    ctx: SchoolContext,
    id: string,
    file: { buffer: Buffer; originalname?: string },
    requestId?: string,
  ): Promise<TicketDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.load(tx, ctx, id, true);
      const detail = await this.detail(tx, ctx, id);
      if (!detail.can.addPhoto || !ctx.membershipId)
        throw new ApiException('FORBIDDEN');
      const image = await reencodePhoto(file.buffer);
      const key = StorageService.key(
        ctx.school.id,
        'tickets',
        id,
        `${randomUUID()}.jpg`,
      );
      await this.storage.put(key, image, 'image/jpeg');
      await tx.insert(attachments).values({
        schoolId: ctx.school.id,
        ownerType: 'ticket',
        ownerId: id,
        storageKey: key,
        fileName: photoName(file.originalname),
        mimeType: 'image/jpeg',
        sizeBytes: image.length,
        sha256: createHash('sha256').update(image).digest('hex'),
        uploadedByMembershipId: ctx.membershipId,
      });
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'ticket.photo_add',
          entityType: 'ticket',
          entityId: id,
          after: { bytes: image.length },
        },
        requestId,
      );
      return this.detail(tx, ctx, id);
    });
  }

  photo(
    ctx: SchoolContext,
    id: string,
    photoId: string,
  ): Promise<{ body: Buffer; contentType: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.load(tx, ctx, id);
      const [row] = await tx
        .select({ key: attachments.storageKey })
        .from(attachments)
        .where(and(this.photoWhere(id), eq(attachments.id, photoId)));
      const file = row ? await this.storage.get(row.key) : null;
      if (!file) throw new ApiException('NOT_FOUND');
      return file;
    });
  }

  private photoWhere(ticketId: string): SQL | undefined {
    return and(
      eq(attachments.ownerType, 'ticket'),
      eq(attachments.ownerId, ticketId),
      isNull(attachments.deletedAt),
    );
  }

  // -------------------------------------------------------------------------
  // Hilfen

  private async deviceExists(tx: Transaction, id: string): Promise<boolean> {
    const [d] = await tx
      .select({ id: devices.id })
      .from(devices)
      .where(and(eq(devices.id, id), ne(devices.status, 'retired')));
    return d !== undefined;
  }

  private async deviceOnLoanTo(
    tx: Transaction,
    deviceId: string,
    borrowers: string[],
  ): Promise<boolean> {
    const [row] = await tx
      .select({ id: loanItems.deviceId })
      .from(loanItems)
      .innerJoin(loans, eq(loans.id, loanItems.loanId))
      .where(
        and(
          eq(loanItems.deviceId, deviceId),
          isNull(loanItems.releasedAt),
          inArray(loans.borrowerMembershipId, ensure(borrowers)),
        ),
      );
    return row !== undefined;
  }

  private update(recipient: string, t: TicketRow): NewNotification {
    return {
      recipientMembershipId: recipient,
      type: 'ticket.updated',
      payload: { on: todayInBerlin(), ticketId: t.id, number: t.number },
    };
  }

  /** Neue Meldung: Geräteausgabe (sonst Schul-Admins) bekommt Bescheid. */
  private async notifyDesk(
    tx: Transaction,
    schoolId: string,
    t: TicketRow,
    reporter: string,
  ): Promise<void> {
    for (const role of ['device_issuer', 'school_admin'] as const) {
      const rows = await tx
        .selectDistinct({ id: memberships.id })
        .from(membershipRoles)
        .innerJoin(
          memberships,
          eq(memberships.id, membershipRoles.membershipId),
        )
        .where(
          and(eq(membershipRoles.role, role), eq(memberships.status, 'active')),
        );
      const recipients = rows.map((r) => r.id).filter((r) => r !== reporter);
      if (rows.length > 0) {
        await this.notifications.create(
          tx,
          schoolId,
          recipients.map((r) => ({
            recipientMembershipId: r,
            type: 'ticket.created' as const,
            payload: { on: todayInBerlin(), ticketId: t.id, number: t.number },
          })),
        );
        return;
      }
    }
  }
}

/** Leere Liste wäre für `inArray` ungültig; eine Null-UUID findet nichts. */
function ensure(ids: string[]): string[] {
  return ids.length ? ids : ['00000000-0000-0000-0000-000000000000'];
}

function photoName(original?: string): string {
  const base = (original ?? 'foto')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .slice(0, 60);
  return `${base || 'foto'}.jpg`;
}

/**
 * Foto neu kodieren: drehen nach EXIF, höchstens 2000 px, JPEG, ohne Metadaten
 * (Standort, Kamera). Nimmt JPEG, PNG, WebP und HEIC, soweit sharp sie lesen kann.
 */
export async function reencodePhoto(input: Buffer): Promise<Buffer> {
  if (input.length === 0 || input.length > TICKET_PHOTO_MAX_BYTES) {
    throw new ApiException('VALIDATION_FAILED', {
      file: 'tickets.validation.photo',
    });
  }
  try {
    const meta = await sharp(input).metadata();
    if (!meta.format || !['jpeg', 'png', 'webp', 'heif'].includes(meta.format))
      throw new Error('format');
    return await sharp(input)
      .rotate()
      .resize({
        width: 2000,
        height: 2000,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new ApiException('VALIDATION_FAILED', {
      file: 'tickets.validation.photo',
    });
  }
}
