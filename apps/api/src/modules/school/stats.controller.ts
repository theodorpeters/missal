import { Controller, Get, Query } from '@nestjs/common';
import {
  can,
  statsQuerySchema,
  type StatsQuery,
  type UsageStatsResponse,
} from '@missal/domain';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { StatsService } from './stats.service';

/** Statistik ohne Personen (Schul-Admin). */
@Controller('school/stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  @RequirePermission('report.export')
  get(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(statsQuerySchema)) q: StatsQuery,
  ): Promise<UsageStatsResponse> {
    if (!can(ctx.permissions, 'report.export', 'school'))
      throw new ApiException('FORBIDDEN');
    return this.stats.year(ctx, q.year);
  }
}
