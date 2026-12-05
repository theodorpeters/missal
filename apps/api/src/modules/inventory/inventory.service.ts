import { Inject, Injectable } from '@nestjs/common';
import {
  accessories,
  auditLogs,
  deviceModels,
  devices,
  deviceSets,
  loanItems,
  loans,
  locations,
  memberships,
  users,
  type Transaction,
} from '@missal/db';
import {
  availableEvents,
  can,
  DEVICE_CSV_HEADER,
  deviceMachine,
  generateQrToken,
  MANUAL_DEVICE_EVENTS,
  parseDeviceImport,
  qrUrl,
  toCsv,
  transition,
  type AccessoryInput,
  type AccessoryItem,
  type DeviceCsvColumn,
  type DeviceDetail,
  type DeviceHistoryEntry,
  type DeviceImportResult,
  type DeviceInput,
  type DeviceLabel,
  type DeviceListItem,
  type DeviceListQuery,
  type DeviceListResponse,
  type DeviceModelInput,
  type DeviceModelItem,
  type DeviceState,
  type LocationInput,
  type LocationItem,
  type ManualDeviceEvent,
} from '@missal/domain';
import {
  and,
  asc,
  count,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';

type DeviceRow = typeof devices.$inferSelect;

/** Felder, die beim Bearbeiten im Verlauf als Änderung erscheinen. */
const TRACKED_FIELDS = [
  'inventoryNumber',
  'serialNumber',
  'modelId',
  'condition',
  'locationId',
  'purchasedOn',
  'warrantyUntil',
  'mdmId',
  'notes',
] as const satisfies readonly (keyof DeviceRow)[];

function snapshot(row: DeviceRow): Record<string, unknown> {
  return Object.fromEntries(TRACKED_FIELDS.map((f) => [f, row[f]]));
}

function diff(before: DeviceRow, after: DeviceRow) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const f of TRACKED_FIELDS) {
    if (before[f] !== after[f]) {
      b[f] = before[f];
      a[f] = after[f];
    }
  }
  return { before: b, after: a };
}

/** Escaped `%` und `_` für LIKE-Suchen. */
function likeTerm(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Inventar einer Schule. Alle Abfragen laufen über TenantDb, also unter
 * Row-Level Security der aktuellen Schule.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  /**
   * Geräte sehen Lehrkräfte, Schüler und Eltern später über ihre Ausleihen.
   * Die Inventarseiten selbst sind für die Schulweite gedacht.
   */
  assertSchoolScope(ctx: SchoolContext): void {
    if (!can(ctx.permissions, 'device.view', 'school')) {
      throw new ApiException('FORBIDDEN');
    }
  }

  // -------------------------------------------------------------------------
  // Standorte

  listLocations(ctx: SchoolContext): Promise<LocationItem[]> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select({
          id: locations.id,
          name: locations.name,
          description: locations.description,
          archivedAt: locations.archivedAt,
          deviceCount:
            sql<number>`count(${devices.id}) filter (where ${devices.retiredAt} is null)`.mapWith(
              Number,
            ),
        })
        .from(locations)
        .leftJoin(devices, eq(devices.locationId, locations.id))
        .groupBy(locations.id)
        .orderBy(asc(locations.name));
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        deviceCount: r.deviceCount,
        archived: r.archivedAt !== null,
      }));
    });
  }

  createLocation(
    ctx: SchoolContext,
    input: LocationInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .insert(locations)
        .values({ schoolId: ctx.school.id, ...input })
        .returning();
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'location.create',
          entityType: 'location',
          entityId: row.id,
          after: input,
        },
        requestId,
      );
      return { id: row.id };
    });
  }

  updateLocation(
    ctx: SchoolContext,
    id: string,
    input: LocationInput,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(locations)
        .where(eq(locations.id, id));
      if (!before) throw new ApiException('NOT_FOUND');
      await tx.update(locations).set(input).where(eq(locations.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'location.update',
          entityType: 'location',
          entityId: id,
          before: { name: before.name, description: before.description },
          after: input,
        },
        requestId,
      );
    });
  }

  deleteLocation(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(locations)
        .where(eq(locations.id, id));
      if (!before) throw new ApiException('NOT_FOUND');
      const [used] = await tx
        .select({ n: count() })
        .from(devices)
        .where(eq(devices.locationId, id));
      const [usedBySet] = await tx
        .select({ n: count() })
        .from(deviceSets)
        .where(eq(deviceSets.locationId, id));
      if ((used?.n ?? 0) > 0 || (usedBySet?.n ?? 0) > 0)
        throw new ApiException('IN_USE');
      await tx.delete(locations).where(eq(locations.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'location.delete',
          entityType: 'location',
          entityId: id,
          before: { name: before.name },
        },
        requestId,
      );
    });
  }

  // -------------------------------------------------------------------------
  // Modelle

  listModels(ctx: SchoolContext): Promise<DeviceModelItem[]> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select({
          id: deviceModels.id,
          manufacturer: deviceModels.manufacturer,
          name: deviceModels.name,
          type: deviceModels.type,
          summary: deviceModels.summary,
          deviceCount:
            sql<number>`count(${devices.id}) filter (where ${devices.retiredAt} is null)`.mapWith(
              Number,
            ),
        })
        .from(deviceModels)
        .leftJoin(devices, eq(devices.modelId, deviceModels.id))
        .groupBy(deviceModels.id)
        .orderBy(asc(deviceModels.manufacturer), asc(deviceModels.name));
      return rows;
    });
  }

  createModel(
    ctx: SchoolContext,
    input: DeviceModelInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .insert(deviceModels)
        .values({ schoolId: ctx.school.id, ...input })
        .returning();
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_model.create',
          entityType: 'device_model',
          entityId: row.id,
          after: input,
        },
        requestId,
      );
      return { id: row.id };
    });
  }

  updateModel(
    ctx: SchoolContext,
    id: string,
    input: DeviceModelInput,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(deviceModels)
        .where(eq(deviceModels.id, id));
      if (!before) throw new ApiException('NOT_FOUND');
      await tx.update(deviceModels).set(input).where(eq(deviceModels.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_model.update',
          entityType: 'device_model',
          entityId: id,
          before: {
            manufacturer: before.manufacturer,
            name: before.name,
            type: before.type,
            summary: before.summary,
          },
          after: input,
        },
        requestId,
      );
    });
  }

  deleteModel(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(deviceModels)
        .where(eq(deviceModels.id, id));
      if (!before) throw new ApiException('NOT_FOUND');
      const [used] = await tx
        .select({ n: count() })
        .from(devices)
        .where(eq(devices.modelId, id));
      if ((used?.n ?? 0) > 0) throw new ApiException('IN_USE');
      await tx.delete(deviceModels).where(eq(deviceModels.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_model.delete',
          entityType: 'device_model',
          entityId: id,
          before: { manufacturer: before.manufacturer, name: before.name },
        },
        requestId,
      );
    });
  }

  // -------------------------------------------------------------------------
  // Geräte: Liste und Details

  listDevices(
    ctx: SchoolContext,
    query: DeviceListQuery,
  ): Promise<DeviceListResponse> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, async (tx) => {
      const filters: (SQL | undefined)[] = [
        query.modelId ? eq(devices.modelId, query.modelId) : undefined,
        query.locationId ? eq(devices.locationId, query.locationId) : undefined,
        query.setId ? eq(devices.deviceSetId, query.setId) : undefined,
      ];
      if (query.q) {
        const term = likeTerm(query.q);
        filters.push(
          or(
            ilike(devices.inventoryNumber, term),
            ilike(devices.serialNumber, term),
            ilike(deviceModels.name, term),
            ilike(deviceModels.manufacturer, term),
          ),
        );
      }
      // Ausgemusterte Geräte erscheinen nur, wenn man ausdrücklich nach ihnen filtert.
      const statusFilter = query.status
        ? eq(devices.status, query.status)
        : ne(devices.status, 'retired');

      const counts = await tx
        .select({ status: devices.status, n: count() })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
        .where(and(...filters))
        .groupBy(devices.status);
      const statusCounts: Partial<Record<DeviceState, number>> = {};
      for (const c of counts) statusCounts[c.status] = c.n;

      const where = and(...filters, statusFilter);
      const [totalRow] = await tx
        .select({ n: count() })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
        .where(where);

      const rows = await tx
        .select({
          device: devices,
          model: deviceModels,
          location: { id: locations.id, name: locations.name },
          set: { id: deviceSets.id, name: deviceSets.name },
        })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
        .leftJoin(locations, eq(locations.id, devices.locationId))
        .leftJoin(deviceSets, eq(deviceSets.id, devices.deviceSetId))
        .where(where)
        .orderBy(asc(devices.inventoryNumber))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);

      return {
        items: rows.map((r) =>
          this.toListItem(r.device, r.model, r.location, r.set),
        ),
        total: totalRow?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
        statusCounts,
      };
    });
  }

  toListItem(
    d: DeviceRow,
    m: typeof deviceModels.$inferSelect,
    l: { id: string | null; name: string | null } | null,
    set: { id: string | null; name: string | null } | null = null,
  ): DeviceListItem {
    return {
      id: d.id,
      inventoryNumber: d.inventoryNumber,
      serialNumber: d.serialNumber,
      status: d.status,
      condition: d.condition,
      model: {
        id: m.id,
        manufacturer: m.manufacturer,
        name: m.name,
        type: m.type,
      },
      location: l?.id && l.name ? { id: l.id, name: l.name } : null,
      set: set?.id && set.name ? { id: set.id, name: set.name } : null,
      warrantyUntil: d.warrantyUntil,
    };
  }

  getDevice(ctx: SchoolContext, id: string): Promise<DeviceDetail> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, (tx) => this.loadDetail(tx, ctx, id));
  }

  private async loadDetail(
    tx: Transaction,
    ctx: SchoolContext,
    id: string,
  ): Promise<DeviceDetail> {
    const [row] = await tx
      .select({
        device: devices,
        model: deviceModels,
        location: { id: locations.id, name: locations.name },
        set: { id: deviceSets.id, name: deviceSets.name },
      })
      .from(devices)
      .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
      .leftJoin(locations, eq(locations.id, devices.locationId))
      .leftJoin(deviceSets, eq(deviceSets.id, devices.deviceSetId))
      .where(eq(devices.id, id));
    if (!row) throw new ApiException('NOT_FOUND');
    const d = row.device;

    const acc = await tx
      .select()
      .from(accessories)
      .where(eq(accessories.deviceId, id))
      .orderBy(asc(accessories.createdAt));

    const [loan] = await tx
      .select({
        id: loans.id,
        dueOn: loans.dueOn,
        givenName: users.givenName,
        familyName: users.familyName,
      })
      .from(loanItems)
      .innerJoin(loans, eq(loans.id, loanItems.loanId))
      .innerJoin(memberships, eq(memberships.id, loans.borrowerMembershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(loanItems.deviceId, id), isNull(loanItems.releasedAt)))
      .limit(1);

    const events = ctx.supportAccess
      ? []
      : availableEvents(deviceMachine, d.status, {
          kind: 'user',
          permissions: ctx.permissions,
        }).filter((e): e is ManualDeviceEvent =>
          (MANUAL_DEVICE_EVENTS as readonly string[]).includes(e),
        );

    return {
      ...this.toListItem(d, row.model, row.location, row.set),
      qrToken: d.qrToken,
      qrUrl: qrUrl(this.env.WEB_ORIGIN, d.qrToken),
      purchasedOn: d.purchasedOn,
      mdmId: d.mdmId,
      notes: d.notes,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
      accessories: acc.map((a): AccessoryItem => ({
        id: a.id,
        type: a.type,
        label: a.label,
        serialNumber: a.serialNumber,
        status: a.status,
      })),
      currentLoan: loan
        ? {
            id: loan.id,
            borrower: `${loan.givenName ?? ''} ${loan.familyName ?? ''}`.trim(),
            dueOn: loan.dueOn,
          }
        : null,
      events,
      history: await this.history(tx, id),
    };
  }

  /** Verlauf aus dem Audit-Log: das Gerät selbst und sein Zubehör. */
  private async history(
    tx: Transaction,
    deviceId: string,
  ): Promise<DeviceHistoryEntry[]> {
    const rows = await tx
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        action: auditLogs.action,
        actorKind: auditLogs.actorKind,
        before: auditLogs.before,
        after: auditLogs.after,
        givenName: users.givenName,
        familyName: users.familyName,
      })
      .from(auditLogs)
      .leftJoin(memberships, eq(memberships.id, auditLogs.actorMembershipId))
      .leftJoin(users, eq(users.id, memberships.userId))
      .where(
        or(
          and(
            eq(auditLogs.entityType, 'device'),
            eq(auditLogs.entityId, deviceId),
          ),
          and(
            eq(auditLogs.entityType, 'accessory'),
            or(
              sql`${auditLogs.after}->>'deviceId' = ${deviceId}`,
              sql`${auditLogs.before}->>'deviceId' = ${deviceId}`,
            ),
          ),
        ),
      )
      .orderBy(sql`${auditLogs.createdAt} desc`)
      .limit(200);

    return rows.map((r) => {
      const before = (r.before ?? {}) as Record<string, unknown>;
      const after = (r.after ?? {}) as Record<string, unknown>;
      const changes =
        r.action === 'device.update' || r.action === 'device.transition'
          ? Object.keys(after)
              .filter((k) => k !== 'event')
              .map((field) => ({
                field,
                from: before[field] ?? null,
                to: after[field] ?? null,
              }))
          : [];
      return {
        id: r.id,
        at: r.at.toISOString(),
        action: r.action,
        actor:
          r.actorKind === 'user' && r.givenName
            ? `${r.givenName} ${r.familyName ?? ''}`.trim()
            : null,
        actorKind: r.actorKind,
        changes,
      };
    });
  }

  // -------------------------------------------------------------------------
  // Geräte: anlegen, bearbeiten, Status, QR-Code

  private async assertReferences(
    tx: Transaction,
    input: DeviceInput,
  ): Promise<void> {
    const [model] = await tx
      .select({ id: deviceModels.id })
      .from(deviceModels)
      .where(eq(deviceModels.id, input.modelId));
    if (!model)
      throw new ApiException('VALIDATION_FAILED', {
        modelId: 'validation.invalid',
      });
    if (input.locationId) {
      const [loc] = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, input.locationId));
      if (!loc)
        throw new ApiException('VALIDATION_FAILED', {
          locationId: 'validation.invalid',
        });
    }
  }

  private async assertUnique(
    tx: Transaction,
    input: DeviceInput,
    exceptId?: string,
  ): Promise<void> {
    const notSelf = exceptId ? ne(devices.id, exceptId) : undefined;
    const [inv] = await tx
      .select({ id: devices.id })
      .from(devices)
      .where(
        and(
          sql`lower(${devices.inventoryNumber}) = lower(${input.inventoryNumber})`,
          notSelf,
        ),
      );
    if (inv)
      throw new ApiException('INVENTORY_NUMBER_TAKEN', {
        inventoryNumber: 'errors.INVENTORY_NUMBER_TAKEN',
      });
    const [ser] = await tx
      .select({ id: devices.id })
      .from(devices)
      .where(and(eq(devices.serialNumber, input.serialNumber), notSelf));
    if (ser)
      throw new ApiException('SERIAL_NUMBER_TAKEN', {
        serialNumber: 'errors.SERIAL_NUMBER_TAKEN',
      });
  }

  createDevice(
    ctx: SchoolContext,
    input: DeviceInput,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.assertReferences(tx, input);
      await this.assertUnique(tx, input);
      const [row] = await tx
        .insert(devices)
        .values({
          schoolId: ctx.school.id,
          qrToken: generateQrToken(),
          ...input,
        })
        .returning();
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device.create',
          entityType: 'device',
          entityId: row.id,
          after: snapshot(row),
        },
        requestId,
      );
      return this.loadDetail(tx, ctx, row.id);
    });
  }

  updateDevice(
    ctx: SchoolContext,
    id: string,
    input: DeviceInput,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(devices)
        .where(eq(devices.id, id))
        .for('update');
      if (!before) throw new ApiException('NOT_FOUND');
      if (before.status === 'retired') throw new ApiException('CONFLICT');
      await this.assertReferences(tx, input);
      await this.assertUnique(tx, input, id);
      const [after] = await tx
        .update(devices)
        .set(input)
        .where(eq(devices.id, id))
        .returning();
      if (!after) throw new ApiException('NOT_FOUND');
      const changes = diff(before, after);
      if (Object.keys(changes.after).length) {
        await this.audit.record(
          tx,
          ctx,
          {
            action: 'device.update',
            entityType: 'device',
            entityId: id,
            ...changes,
          },
          requestId,
        );
      }
      return this.loadDetail(tx, ctx, id);
    });
  }

  transitionDevice(
    ctx: SchoolContext,
    id: string,
    event: ManualDeviceEvent,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(devices)
        .where(eq(devices.id, id))
        .for('update');
      if (!before) throw new ApiException('NOT_FOUND');
      const next = transition(deviceMachine, before.status, event, {
        kind: 'user',
        permissions: ctx.permissions,
      });
      await tx
        .update(devices)
        .set({
          status: next,
          retiredAt: next === 'retired' ? new Date() : null,
        })
        .where(and(eq(devices.id, id), eq(devices.status, before.status)));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device.transition',
          entityType: 'device',
          entityId: id,
          before: { status: before.status },
          after: { status: next, event },
        },
        requestId,
      );
      return this.loadDetail(tx, ctx, id);
    });
  }

  renewQrToken(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .update(devices)
        .set({ qrToken: generateQrToken() })
        .where(eq(devices.id, id))
        .returning({ id: devices.id });
      if (!row) throw new ApiException('NOT_FOUND');
      // Keine Token im Audit-Log: wer es lesen kann, soll damit nichts anfangen können.
      await this.audit.record(
        tx,
        ctx,
        { action: 'device.qr_renew', entityType: 'device', entityId: id },
        requestId,
      );
      return this.loadDetail(tx, ctx, id);
    });
  }

  /** Für den QR-Scan einer angemeldeten Person: Token → Gerät dieser Schule. */
  findByQrToken(ctx: SchoolContext, token: string): Promise<{ id: string }> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(eq(devices.qrToken, token));
      if (!row) throw new ApiException('NOT_FOUND');
      return row;
    });
  }

  // -------------------------------------------------------------------------
  // Zubehör

  addAccessory(
    ctx: SchoolContext,
    deviceId: string,
    input: AccessoryInput,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [device] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(eq(devices.id, deviceId));
      if (!device) throw new ApiException('NOT_FOUND');
      const [row] = await tx
        .insert(accessories)
        .values({ schoolId: ctx.school.id, deviceId, ...input })
        .returning({ id: accessories.id });
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'accessory.create',
          entityType: 'accessory',
          entityId: row?.id,
          after: { deviceId, ...input },
        },
        requestId,
      );
      return this.loadDetail(tx, ctx, deviceId);
    });
  }

  updateAccessory(
    ctx: SchoolContext,
    id: string,
    input: AccessoryInput,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(accessories)
        .where(eq(accessories.id, id));
      if (!before?.deviceId) throw new ApiException('NOT_FOUND');
      await tx.update(accessories).set(input).where(eq(accessories.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'accessory.update',
          entityType: 'accessory',
          entityId: id,
          before: {
            deviceId: before.deviceId,
            type: before.type,
            label: before.label,
            status: before.status,
          },
          after: { deviceId: before.deviceId, ...input },
        },
        requestId,
      );
      return this.loadDetail(tx, ctx, before.deviceId);
    });
  }

  removeAccessory(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<DeviceDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select()
        .from(accessories)
        .where(eq(accessories.id, id));
      if (!before?.deviceId) throw new ApiException('NOT_FOUND');
      await tx.delete(accessories).where(eq(accessories.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'accessory.delete',
          entityType: 'accessory',
          entityId: id,
          before: {
            deviceId: before.deviceId,
            type: before.type,
            label: before.label,
          },
        },
        requestId,
      );
      return this.loadDetail(tx, ctx, before.deviceId);
    });
  }

  // -------------------------------------------------------------------------
  // Etiketten, Export, Import

  labels(ctx: SchoolContext, ids: string[]): Promise<DeviceLabel[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select({ device: devices, model: deviceModels })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
        .where(inArray(devices.id, ids))
        .orderBy(asc(devices.inventoryNumber));
      return rows.map((r) => ({
        id: r.device.id,
        inventoryNumber: r.device.inventoryNumber,
        model: `${r.model.manufacturer} ${r.model.name}`,
        qrUrl: qrUrl(this.env.WEB_ORIGIN, r.device.qrToken),
      }));
    });
  }

  exportCsv(ctx: SchoolContext): Promise<string> {
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select({
          device: devices,
          model: deviceModels,
          location: locations.name,
        })
        .from(devices)
        .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
        .leftJoin(locations, eq(locations.id, devices.locationId))
        .orderBy(asc(devices.inventoryNumber));
      const cols = Object.keys(DEVICE_CSV_HEADER) as DeviceCsvColumn[];
      const german = (iso: string | null) =>
        iso ? iso.split('-').reverse().join('.') : '';
      return toCsv([
        [...cols.map((c) => DEVICE_CSV_HEADER[c]), 'Status'],
        ...rows.map((r) => [
          r.device.inventoryNumber,
          r.device.serialNumber,
          r.model.manufacturer,
          r.model.name,
          r.model.type,
          r.location ?? '',
          r.device.condition,
          german(r.device.purchasedOn),
          german(r.device.warrantyUntil),
          r.device.notes ?? '',
          r.device.status,
        ]),
      ]);
    });
  }

  /**
   * Prüft (dryRun) oder importiert eine Geräte-CSV. Fehlerfreie Zeilen werden
   * importiert, fehlerhafte übersprungen. Fehlende Modelle und Standorte werden
   * angelegt. Alles in einer Transaktion: Entweder kommen alle fehlerfreien
   * Zeilen an oder keine.
   */
  importDevices(
    ctx: SchoolContext,
    csv: string,
    dryRun: boolean,
    requestId?: string,
  ): Promise<DeviceImportResult> {
    const parsed = parseDeviceImport(csv);
    return this.tenantDb.run(ctx, async (tx) => {
      const empty: DeviceImportResult = {
        missingColumns: parsed.missingColumns,
        lines: parsed.lines,
        newModels: [],
        newLocations: [],
        valid: 0,
        invalid: parsed.lines.length,
        imported: dryRun ? null : 0,
      };
      if (parsed.missingColumns.length || parsed.lines.length === 0)
        return empty;

      // Dubletten zum Bestand
      const candidates = parsed.lines.filter((l) => l.data);
      const invNumbers = candidates.map(
        (l) => l.data?.inventoryNumber.toLowerCase() ?? '',
      );
      const serials = candidates.map((l) => l.data?.serialNumber ?? '');
      const existing = invNumbers.length
        ? await tx
            .select({
              inv: devices.inventoryNumber,
              serial: devices.serialNumber,
            })
            .from(devices)
            .where(
              or(
                inArray(sql`lower(${devices.inventoryNumber})`, invNumbers),
                inArray(devices.serialNumber, serials),
              ),
            )
        : [];
      const takenInv = new Set(existing.map((e) => e.inv.toLowerCase()));
      const takenSerial = new Set(existing.map((e) => e.serial));
      for (const l of candidates) {
        if (!l.data) continue;
        if (takenInv.has(l.data.inventoryNumber.toLowerCase())) {
          l.errors.inventoryNumber = 'devices.import.duplicateExisting';
        }
        if (takenSerial.has(l.data.serialNumber)) {
          l.errors.serialNumber = 'devices.import.duplicateExisting';
        }
        if (Object.keys(l.errors).length) l.data = null;
      }

      const valid = parsed.lines.filter((l) => l.data);
      const modelKey = (m: string, n: string) =>
        JSON.stringify([m.toLowerCase(), n.toLowerCase()]);
      const models = await tx.select().from(deviceModels);
      const modelIds = new Map(
        models.map((m) => [modelKey(m.manufacturer, m.name), m.id]),
      );
      const locs = await tx.select().from(locations);
      const locationIds = new Map(
        locs.map((l) => [l.name.toLowerCase(), l.id]),
      );

      const newModels = new Map<
        string,
        { manufacturer: string; name: string; type: DeviceModelItem['type'] }
      >();
      const newLocations = new Map<string, string>();
      for (const l of valid) {
        const d = l.data;
        if (!d) continue;
        const key = modelKey(d.manufacturer, d.model);
        if (!modelIds.has(key) && !newModels.has(key)) {
          newModels.set(key, {
            manufacturer: d.manufacturer,
            name: d.model,
            type: d.type,
          });
        }
        if (
          d.location &&
          !locationIds.has(d.location.toLowerCase()) &&
          !newLocations.has(d.location.toLowerCase())
        ) {
          newLocations.set(d.location.toLowerCase(), d.location);
        }
      }

      const result: DeviceImportResult = {
        missingColumns: [],
        lines: parsed.lines,
        newModels: [...newModels.values()].map(
          (m) => `${m.manufacturer} ${m.name}`,
        ),
        newLocations: [...newLocations.values()],
        valid: valid.length,
        invalid: parsed.lines.length - valid.length,
        imported: null,
      };
      if (dryRun || valid.length === 0) {
        return { ...result, imported: dryRun ? null : 0 };
      }

      for (const [key, m] of newModels) {
        const [row] = await tx
          .insert(deviceModels)
          .values({ schoolId: ctx.school.id, ...m })
          .returning({ id: deviceModels.id });
        if (row) modelIds.set(key, row.id);
        await this.audit.record(
          tx,
          ctx,
          {
            action: 'device_model.create',
            entityType: 'device_model',
            entityId: row?.id,
            after: m,
          },
          requestId,
        );
      }
      for (const [key, name] of newLocations) {
        const [row] = await tx
          .insert(locations)
          .values({ schoolId: ctx.school.id, name })
          .returning({ id: locations.id });
        if (row) locationIds.set(key, row.id);
        await this.audit.record(
          tx,
          ctx,
          {
            action: 'location.create',
            entityType: 'location',
            entityId: row?.id,
            after: { name },
          },
          requestId,
        );
      }

      const values = valid.flatMap((l) => {
        const d = l.data;
        if (!d) return [];
        return [
          {
            schoolId: ctx.school.id,
            qrToken: generateQrToken(),
            inventoryNumber: d.inventoryNumber,
            serialNumber: d.serialNumber,
            modelId: modelIds.get(modelKey(d.manufacturer, d.model)) as string,
            locationId: d.location
              ? (locationIds.get(d.location.toLowerCase()) ?? null)
              : null,
            condition: d.condition,
            purchasedOn: d.purchasedOn,
            warrantyUntil: d.warrantyUntil,
            notes: d.notes,
          },
        ];
      });
      const inserted = await tx.insert(devices).values(values).returning();
      for (const row of inserted) {
        await this.audit.record(
          tx,
          ctx,
          {
            action: 'device.import',
            entityType: 'device',
            entityId: row.id,
            after: snapshot(row),
          },
          requestId,
        );
      }
      return { ...result, imported: inserted.length };
    });
  }
}
