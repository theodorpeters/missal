import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessGuard } from './access.guard';
import { ContextService } from './context.service';

@Global()
@Module({
  providers: [ContextService, { provide: APP_GUARD, useClass: AccessGuard }],
  exports: [ContextService],
})
export class ContextModule {}
