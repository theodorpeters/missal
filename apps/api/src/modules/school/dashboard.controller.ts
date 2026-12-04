import { Controller, Get } from '@nestjs/common';
import type { DashboardResponse } from '@missal/domain';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { DashboardService } from './dashboard.service';

@Controller('school/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission('dashboard.view')
  get(@Ctx() ctx: SchoolContext): Promise<DashboardResponse> {
    return this.dashboard.build(ctx);
  }
}
