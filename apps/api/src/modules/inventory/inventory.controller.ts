import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  accessoryInputSchema,
  deviceImportRequestSchema,
  deviceInputSchema,
  deviceListQuerySchema,
  deviceModelInputSchema,
  deviceTransitionSchema,
  labelRequestSchema,
  locationInputSchema,
  QR_TOKEN_PATTERN,
  type AccessoryInput,
  type DeviceDetail,
  type DeviceImportResult,
  type DeviceInput,
  type DeviceLabel,
  type DeviceListQuery,
  type DeviceListResponse,
  type DeviceModelInput,
  type DeviceModelItem,
  type LocationInput,
  type LocationItem,
} from '@missal/domain';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { InventoryService } from './inventory.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

@Controller('school/locations')
export class LocationsController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermission('device.view')
  list(@Ctx() ctx: SchoolContext): Promise<LocationItem[]> {
    return this.inventory.listLocations(ctx);
  }

  @Post()
  @RequirePermission('device.manage')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(locationInputSchema)) input: LocationInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.inventory.createLocation(ctx, input, req.id);
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('device.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(locationInputSchema)) input: LocationInput,
    @Req() req: Req,
  ): Promise<void> {
    return this.inventory.updateLocation(ctx, id, input, req.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('device.manage')
  remove(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.inventory.deleteLocation(ctx, id, req.id);
  }
}

@Controller('school/device-models')
export class DeviceModelsController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermission('device.view')
  list(@Ctx() ctx: SchoolContext): Promise<DeviceModelItem[]> {
    return this.inventory.listModels(ctx);
  }

  @Post()
  @RequirePermission('device.manage')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(deviceModelInputSchema)) input: DeviceModelInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.inventory.createModel(ctx, input, req.id);
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('device.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deviceModelInputSchema)) input: DeviceModelInput,
    @Req() req: Req,
  ): Promise<void> {
    return this.inventory.updateModel(ctx, id, input, req.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('device.manage')
  remove(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.inventory.deleteModel(ctx, id, req.id);
  }
}

@Controller('school/devices')
export class DevicesController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermission('device.view')
  list(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(deviceListQuerySchema)) query: DeviceListQuery,
  ): Promise<DeviceListResponse> {
    return this.inventory.listDevices(ctx, query);
  }

  @Get('export.csv')
  @RequirePermission('device.import_export')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="missal-geraete.csv"')
  export(@Ctx() ctx: SchoolContext): Promise<string> {
    return this.inventory.exportCsv(ctx);
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermission('device.import_export')
  import(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(deviceImportRequestSchema)) body: { csv: string },
    @Query('dryRun') dryRun: string | undefined,
    @Req() req: Req,
  ): Promise<DeviceImportResult> {
    return this.inventory.importDevices(
      ctx,
      body.csv,
      dryRun !== 'false',
      req.id,
    );
  }

  @Post('labels')
  @HttpCode(200)
  @RequirePermission('device.labels.print')
  labels(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(labelRequestSchema)) body: { ids: string[] },
  ): Promise<DeviceLabel[]> {
    return this.inventory.labels(ctx, body.ids);
  }

  @Get('by-qr/:token')
  @RequirePermission('device.view')
  byQr(
    @Ctx() ctx: SchoolContext,
    @Param('token') token: string,
  ): Promise<{ id: string }> {
    if (!QR_TOKEN_PATTERN.test(token)) throw new ApiException('NOT_FOUND');
    return this.inventory.findByQrToken(ctx, token);
  }

  @Get(':id')
  @RequirePermission('device.view')
  get(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
  ): Promise<DeviceDetail> {
    return this.inventory.getDevice(ctx, id);
  }

  @Post()
  @RequirePermission('device.manage')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(deviceInputSchema)) input: DeviceInput,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.createDevice(ctx, input, req.id);
  }

  @Put(':id')
  @RequirePermission('device.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deviceInputSchema)) input: DeviceInput,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.updateDevice(ctx, id, input, req.id);
  }

  @Post(':id/transition')
  @HttpCode(200)
  @RequirePermission('device.manage')
  transition(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deviceTransitionSchema))
    body: { event: (typeof deviceTransitionSchema)['_output']['event'] },
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.transitionDevice(ctx, id, body.event, req.id);
  }

  @Post(':id/qr-token')
  @HttpCode(200)
  @RequirePermission('device.manage')
  renewQr(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.renewQrToken(ctx, id, req.id);
  }

  @Post(':id/accessories')
  @RequirePermission('device.manage')
  addAccessory(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(accessoryInputSchema)) input: AccessoryInput,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.addAccessory(ctx, id, input, req.id);
  }
}

@Controller('school/accessories')
export class AccessoriesController {
  constructor(private readonly inventory: InventoryService) {}

  @Put(':id')
  @RequirePermission('device.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(accessoryInputSchema)) input: AccessoryInput,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.updateAccessory(ctx, id, input, req.id);
  }

  @Delete(':id')
  @RequirePermission('device.manage')
  remove(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<DeviceDetail> {
    return this.inventory.removeAccessory(ctx, id, req.id);
  }
}
