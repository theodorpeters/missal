import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { createDatabase, createPool, type Database } from '@missal/db';
import type { Pool } from 'pg';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { TenantDb } from './tenant-db.service';
import { APP_DB, AUTH_DB, PLATFORM_DB } from './tokens';

export { APP_DB, AUTH_DB, PLATFORM_DB };

const POOLS = Symbol('POOLS');

interface Pools {
  app: Pool;
  auth: Pool;
  platform: Pool;
}

@Global()
@Module({
  providers: [
    {
      provide: POOLS,
      inject: [ENV],
      useFactory: (env: Env): Pools => ({
        app: createPool(env.DATABASE_APP_URL, { max: 20 }),
        auth: createPool(env.DATABASE_AUTH_URL, { max: 10 }),
        platform: createPool(env.DATABASE_PLATFORM_URL, { max: 3 }),
      }),
    },
    {
      provide: APP_DB,
      inject: [POOLS],
      useFactory: (p: Pools): Database => createDatabase(p.app),
    },
    {
      provide: AUTH_DB,
      inject: [POOLS],
      useFactory: (p: Pools): Database => createDatabase(p.auth),
    },
    {
      provide: PLATFORM_DB,
      inject: [POOLS],
      useFactory: (p: Pools): Database => createDatabase(p.platform),
    },
    TenantDb,
  ],
  exports: [APP_DB, AUTH_DB, PLATFORM_DB, TenantDb],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(POOLS) private readonly pools: Pools) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([
      this.pools.app.end(),
      this.pools.auth.end(),
      this.pools.platform.end(),
    ]);
  }
}
