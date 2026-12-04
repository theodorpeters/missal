import { Controller, Get } from '@nestjs/common';
import {
  serializePermissions,
  type SchoolContextResponse,
} from '@missal/domain';
import { AllowDuringSetup, Ctx } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';

@Controller('school')
export class SchoolController {
  /** Rollen und Berechtigungen in der gewählten Schule, für das Frontend. */
  @Get('context')
  @AllowDuringSetup()
  context(@Ctx() ctx: SchoolContext): SchoolContextResponse {
    return {
      school: {
        id: ctx.school.id,
        name: ctx.school.name,
        slug: ctx.school.slug,
      },
      roles: ctx.roles,
      permissions: serializePermissions(ctx.permissions),
      supportAccess: ctx.supportAccess,
    };
  }
}
