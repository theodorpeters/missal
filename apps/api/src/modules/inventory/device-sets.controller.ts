import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  deviceSetDevicesSchema,
  deviceSetInputSchema,
  type DeviceSetDetail,
  type DeviceSetDevicesInput,
  type DeviceSetInput,
  type DeviceSetListItem,
} from '@missal/domain';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { DeviceSetsService } from './device-sets.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

@Controller('school/device-sets')
export class DeviceSetsController {
  constructor(private readonly sets: DeviceSetsService) {}

  @Get()
  @RequirePermission('device.view')
  list(@Ctx() ctx: SchoolContext): Promise<DeviceSetListItem[]> {
    return this.sets.list(ctx);
  }

  @Get(':id')
  @RequirePermission('device.view')
  get(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
  ): Promise<DeviceSetDetail> {
    return this.sets.get(ctx, id);
  }

  @Post()
  @RequirePermission('device_set.manage')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(deviceSetInputSchema)) input: DeviceSetInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.sets.create(ctx, input, req.id);
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('device_set.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deviceSetInputSchema)) input: DeviceSetInput,
    @Req() req: Req,
  ): Promise<void> {
    return this.sets.update(ctx, id, input, req.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('device_set.manage')
  remove(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.sets.remove(ctx, id, req.id);
  }

  @Post(':id/devices')
  @HttpCode(200)
  @RequirePermission('device_set.manage')
  addDevices(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deviceSetDevicesSchema)) input: DeviceSetDevicesInput,
    @Req() req: Req,
  ): Promise<DeviceSetDetail> {
    return this.sets.addDevices(ctx, id, input.deviceIds, req.id);
  }

  @Delete(':id/devices/:deviceId')
  @RequirePermission('device_set.manage')
  removeDevice(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Param('deviceId', uuid) deviceId: string,
    @Req() req: Req,
  ): Promise<DeviceSetDetail> {
    return this.sets.removeDevice(ctx, id, deviceId, req.id);
  }
}
