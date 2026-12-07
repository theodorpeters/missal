import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import {
  agreementTemplateSchema,
  type AgreementTemplateInfo,
  type AgreementTemplateInput,
  type AgreementTemplateOverview,
} from '@missal/domain';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { AgreementsService } from './agreements.service';

type Req = { id?: string };

/** Vertragsvorlage der Schule. Speichern veröffentlicht eine neue Version. */
@Controller('school/agreement-templates')
export class AgreementTemplatesController {
  constructor(private readonly agreements: AgreementsService) {}

  @Get()
  @RequirePermission('agreement.template.manage')
  overview(@Ctx() ctx: SchoolContext): Promise<AgreementTemplateOverview> {
    return this.agreements.overview(ctx);
  }

  @Post()
  @RequirePermission('agreement.template.manage')
  publish(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(agreementTemplateSchema)) body: AgreementTemplateInput,
    @Req() req: Req,
  ): Promise<AgreementTemplateInfo> {
    return this.agreements.publish(ctx, body, req.id);
  }
}
