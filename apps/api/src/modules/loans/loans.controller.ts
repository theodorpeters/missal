import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  assignLoanSchema,
  cancelLoanSchema,
  createLoanSchema,
  decideLoanSchema,
  extendLoanSchema,
  issueLoanSchema,
  loanListQuerySchema,
  rejectLoanSchema,
  returnLoanSchema,
  type CreateLoanInput,
  type LoanDetail,
  type LoanListQuery,
  type LoanListResponse,
  SCAN_MAX_BYTES,
  signAgreementSchema,
  type SignAgreementInput,
  createSigningLinkSchema,
  linkSignSchema,
  type CreatedSigningLink,
  type CreateSigningLinkInput,
  type LinkSignInput,
  type LinkSigningView,
} from '@missal/domain';
import type { z } from 'zod';
import { Ctx, Public, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { LoansService } from './loans.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

/**
 * Ausleihen. Die Berechtigung am Endpunkt ist die Mindestanforderung; Umfang
 * (eigene, Klasse, Kinder) und erlaubte Übergänge prüft der LoansService.
 */
@Controller('school/loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  @RequirePermission('loan.view')
  list(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(loanListQuerySchema)) query: LoanListQuery,
  ): Promise<LoanListResponse> {
    return this.loans.list(ctx, query);
  }

  @Get(':id')
  @RequirePermission('loan.view')
  get(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
  ): Promise<LoanDetail> {
    return this.loans.get(ctx, id);
  }

  @Post()
  @RequirePermission('loan.request')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(createLoanSchema)) input: CreateLoanInput,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.create(ctx, input, req.id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('loan.approve')
  approve(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(decideLoanSchema))
    body: z.output<typeof decideLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.approve(ctx, id, body.version, req.id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('loan.approve')
  reject(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(rejectLoanSchema))
    body: z.output<typeof rejectLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.reject(ctx, id, body.version, body.reason, req.id);
  }

  @Post(':id/assign')
  @HttpCode(200)
  @RequirePermission('loan.assign_device')
  assign(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(assignLoanSchema))
    body: z.output<typeof assignLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.assign(ctx, id, body.version, body.deviceIds, req.id);
  }

  @Post(':id/issue')
  @HttpCode(200)
  @RequirePermission('loan.handover')
  issue(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(issueLoanSchema)) body: z.output<typeof issueLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.issue(ctx, id, body, req.id);
  }

  @Post(':id/return')
  @HttpCode(200)
  @RequirePermission('loan.handover')
  return(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(returnLoanSchema))
    body: z.output<typeof returnLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.return(ctx, id, body, req.id);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('loan.close')
  close(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(decideLoanSchema))
    body: z.output<typeof decideLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.close(ctx, id, body.version, req.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('loan.cancel')
  cancel(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(cancelLoanSchema))
    body: z.output<typeof cancelLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.cancel(ctx, id, body.version, body.reason, req.id);
  }

  /**
   * Nur `loan.view` als Tor: Wer unterschreiben darf (selbst, als Elternteil oder
   * vor Ort an der Ausgabe), prüft der Service genauer.
   */
  @Post(':id/sign')
  @HttpCode(200)
  @RequirePermission('loan.view')
  sign(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(signAgreementSchema)) body: SignAgreementInput,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.sign(ctx, id, body, req.id);
  }

  /** Vertrag herunterladen: fertig als PDF oder Scan, sonst Entwurf zum Ausdrucken. */
  @Get(':id/agreement')
  @RequirePermission('loan.view')
  async agreement(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.loans.agreementDocument(ctx, id);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="leihvertrag-${id.slice(0, 8)}.${file.extension}"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.body);
  }

  /** Scan eines unterschriebenen Papiervertrags (PDF, JPEG, PNG; höchstens 10 MB). */
  @Post(':id/agreement/scan')
  @HttpCode(200)
  @RequirePermission('agreement.upload_paper')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: SCAN_MAX_BYTES, files: 1 } }),
  )
  uploadScan(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    if (!file) {
      throw new ApiException('VALIDATION_FAILED', {
        file: 'agreements.validation.scan',
      });
    }
    return this.loans.uploadAgreementScan(ctx, id, file.buffer, req.id);
  }

  /** Link zum Unterschreiben für Eltern ohne Konto (Geräteausgabe). */
  @Post(':id/agreement/links')
  @RequirePermission('loan.handover')
  createSigningLink(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(createSigningLinkSchema)) body: CreateSigningLinkInput,
    @Req() req: Req,
  ): Promise<CreatedSigningLink> {
    return this.loans.createSigningLink(ctx, id, body, req.id);
  }

  @Delete(':id/agreement/links/:linkId')
  @RequirePermission('loan.handover')
  revokeSigningLink(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Param('linkId', uuid) linkId: string,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.revokeSigningLink(ctx, id, linkId, req.id);
  }

  @Post(':id/extend')
  @HttpCode(200)
  @RequirePermission('loan.extend')
  extend(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(extendLoanSchema))
    body: z.output<typeof extendLoanSchema>,
    @Req() req: Req,
  ): Promise<LoanDetail> {
    return this.loans.extend(ctx, id, body.version, body.dueOn, req.id);
  }
}

/**
 * Unterschreiben ohne Konto über einen Link. Das Token (256 Bit) ist der Schlüssel;
 * gespeichert ist nur sein Hash. Ungültig, abgelaufen oder benutzt: 404.
 */
@Controller('sign')
export class LinkSigningController {
  constructor(private readonly loans: LoansService) {}

  @Get(':token')
  @Public()
  view(@Param('token') token: string): Promise<LinkSigningView> {
    return this.loans.linkView(token);
  }

  @Post(':token')
  @Public()
  @HttpCode(204)
  sign(
    @Param('token') token: string,
    @Body(new ZodPipe(linkSignSchema)) body: LinkSignInput,
  ): Promise<void> {
    return this.loans.signWithLink(token, body);
  }
}
