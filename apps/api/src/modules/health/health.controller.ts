import { Controller, Get, Inject } from '@nestjs/common';
import type { Database } from '@missal/db';
import { sql } from 'drizzle-orm';
import { Public } from '../../core/context/decorators';
import { APP_DB } from '../../core/database/tokens';

@Controller('health')
export class HealthController {
  constructor(@Inject(APP_DB) private readonly db: Database) {}

  /** Für Docker/Monitoring. Enthält keine Daten. */
  @Public()
  @Get()
  async health(): Promise<{ status: 'ok' }> {
    await this.db.execute(sql`select 1`);
    return { status: 'ok' };
  }
}
