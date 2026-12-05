import { Injectable } from '@nestjs/common';
import {
  deviceModels,
  deviceSets,
  devices,
  locations,
  type Transaction,
} from '@missal/db';
import {
  can,
  type DeviceSetDetail,
  type DeviceSetInput,
  type DeviceSetListItem,
} from '@missal/domain';
import { and, asc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { InventoryService } from './inventory.service';

/**
 * Gerätesätze: Klassensätze, Koffer und Ladewagen. Ein Gerät gehört zu höchstens
 * einem Satz; ausgeliehen wird ein Satz, indem alle verfügbaren Geräte daraus
 * einer Ausleihe zugewiesen werden.
 */
@Injectable()
export class DeviceSetsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  list(ctx: SchoolContext): Promise<DeviceSetListItem[]> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, (tx) => this.rows(tx));
  }

  get(ctx: SchoolContext, id: string): Promise<DeviceSetDetail> {
    this.assertSchoolScope(ctx);
    return this.tenantDb.run(ctx, (tx) => this.detail(tx, id));
  }

  create(
    ctx: SchoolContext,
    input: DeviceSetInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.validate(tx, input);
      const [row] = await tx
        .insert(deviceSets)
        .values({ schoolId: ctx.school.id, ...input })
        .returning({ id: deviceSets.id });
      if (!row) throw new ApiException('INTERNAL');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_set.create',
          entityType: 'device_set',
          entityId: row.id,
          after: input,
        },
        requestId,
      );
      return row;
    });
  }

  update(
    ctx: SchoolContext,
    id: string,
    input: DeviceSetInput,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const before = await this.find(tx, id);
      await this.validate(tx, input, id);
      await tx.update(deviceSets).set(input).where(eq(deviceSets.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_set.update',
          entityType: 'device_set',
          entityId: id,
          before: {
            name: before.name,
            kind: before.kind,
            locationId: before.locationId,
          },
          after: input,
        },
        requestId,
      );
    });
  }

  /** Satz auflösen; die Geräte bleiben im Inventar, nur ohne Satz. */
  remove(ctx: SchoolContext, id: string, requestId?: string): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const before = await this.find(tx, id);
      const freed = await tx
        .update(devices)
        .set({ deviceSetId: null })
        .where(eq(devices.deviceSetId, id))
        .returning({ id: devices.id });
      await tx.delete(deviceSets).where(eq(deviceSets.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device_set.delete',
          entityType: 'device_set',
          entityId: id,
          before: { name: before.name, devices: freed.length },
        },
        requestId,
      );
    });
  }

  addDevices(
    ctx: SchoolContext,
    id: string,
    deviceIds: string[],
    requestId?: string,
  ): Promise<DeviceSetDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const set = await this.find(tx, id);
      const ids = [...new Set(deviceIds)];
      const rows = await tx
        .select({
          id: devices.id,
          setId: devices.deviceSetId,
          status: devices.status,
        })
        .from(devices)
        .where(inArray(devices.id, ids))
        .for('update');
      if (
        rows.length !== ids.length ||
        rows.some((r) => r.status === 'retired')
      )
        throw new ApiException('NOT_FOUND');
      if (rows.some((r) => r.setId && r.setId !== id)) {
        throw new ApiException('VALIDATION_FAILED', {
          deviceIds: 'deviceSets.validation.otherSet',
        });
      }
      const added = rows.filter((r) => r.setId !== id).map((r) => r.id);
      if (added.length > 0) {
        await tx
          .update(devices)
          .set({ deviceSetId: id })
          .where(inArray(devices.id, added));
        for (const deviceId of added) {
          await this.audit.record(
            tx,
            ctx,
            {
              action: 'device.set_add',
              entityType: 'device',
              entityId: deviceId,
              after: { setId: id, setName: set.name },
            },
            requestId,
          );
        }
      }
      return this.detail(tx, id);
    });
  }

  removeDevice(
    ctx: SchoolContext,
    id: string,
    deviceId: string,
    requestId?: string,
  ): Promise<DeviceSetDetail> {
    return this.tenantDb.run(ctx, async (tx) => {
      const set = await this.find(tx, id);
      const [row] = await tx
        .update(devices)
        .set({ deviceSetId: null })
        .where(and(eq(devices.id, deviceId), eq(devices.deviceSetId, id)))
        .returning({ id: devices.id });
      if (!row) throw new ApiException('NOT_FOUND');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'device.set_remove',
          entityType: 'device',
          entityId: deviceId,
          before: { setId: id, setName: set.name },
        },
        requestId,
      );
      return this.detail(tx, id);
    });
  }

  // -------------------------------------------------------------------------

  private assertSchoolScope(ctx: SchoolContext): void {
    if (!can(ctx.permissions, 'device.view', 'school'))
      throw new ApiException('FORBIDDEN');
  }

  private async find(tx: Transaction, id: string) {
    const [row] = await tx
      .select()
      .from(deviceSets)
      .where(eq(deviceSets.id, id));
    if (!row) throw new ApiException('NOT_FOUND');
    return row;
  }

  private async validate(
    tx: Transaction,
    input: DeviceSetInput,
    ownId?: string,
  ): Promise<void> {
    const [same] = await tx
      .select({ id: deviceSets.id })
      .from(deviceSets)
      .where(
        and(
          sql`lower(${deviceSets.name}) = lower(${input.name})`,
          ownId ? ne(deviceSets.id, ownId) : undefined,
        ),
      );
    if (same) {
      throw new ApiException('VALIDATION_FAILED', {
        name: 'deviceSets.validation.nameTaken',
      });
    }
    if (input.locationId) {
      const [loc] = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, input.locationId));
      if (!loc) {
        throw new ApiException('VALIDATION_FAILED', {
          locationId: 'validation.invalid',
        });
      }
    }
  }

  private async rows(
    tx: Transaction,
    where?: SQL,
  ): Promise<DeviceSetListItem[]> {
    const rows = await tx
      .select({
        id: deviceSets.id,
        name: deviceSets.name,
        kind: deviceSets.kind,
        locationId: locations.id,
        locationName: locations.name,
        deviceCount:
          sql<number>`count(${devices.id}) filter (where ${devices.status} <> 'retired')`.mapWith(
            Number,
          ),
        availableCount:
          sql<number>`count(${devices.id}) filter (where ${devices.status} = 'available')`.mapWith(
            Number,
          ),
      })
      .from(deviceSets)
      .leftJoin(locations, eq(locations.id, deviceSets.locationId))
      .leftJoin(devices, eq(devices.deviceSetId, deviceSets.id))
      .where(where)
      .groupBy(deviceSets.id, locations.id)
      .orderBy(asc(deviceSets.name));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      location:
        r.locationId && r.locationName
          ? { id: r.locationId, name: r.locationName }
          : null,
      deviceCount: r.deviceCount,
      availableCount: r.availableCount,
    }));
  }

  private async detail(tx: Transaction, id: string): Promise<DeviceSetDetail> {
    const [set] = await this.rows(tx, eq(deviceSets.id, id));
    if (!set) throw new ApiException('NOT_FOUND');
    const rows = await tx
      .select({
        device: devices,
        model: deviceModels,
        location: { id: locations.id, name: locations.name },
      })
      .from(devices)
      .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
      .leftJoin(locations, eq(locations.id, devices.locationId))
      .where(and(eq(devices.deviceSetId, id), ne(devices.status, 'retired')))
      .orderBy(asc(devices.inventoryNumber));
    return {
      ...set,
      devices: rows.map((r) =>
        this.inventory.toListItem(r.device, r.model, r.location, {
          id: set.id,
          name: set.name,
        }),
      ),
    };
  }
}
