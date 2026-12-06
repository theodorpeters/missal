import {
  Body,
  Controller,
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
import {
  createTicketSchema,
  TICKET_PHOTO_MAX_BYTES,
  ticketActionSchema,
  ticketCommentSchema,
  ticketListQuerySchema,
  type CreateTicketInput,
  type ReportableDevice,
  type TicketActionInput,
  type TicketCommentInput,
  type TicketDetail,
  type TicketListQuery,
  type TicketListResponse,
} from '@missal/domain';
import type { Response } from 'express';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { TicketsService } from './tickets.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

/**
 * Problemmeldungen. Sichtbarkeit nach Reichweite von `ticket.view` (eigene,
 * eigene Klassen, ganze Schule); was jemand am Ticket tun darf, prüft der Service.
 */
@Controller('school/tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  @RequirePermission('ticket.view')
  list(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(ticketListQuerySchema)) query: TicketListQuery,
  ): Promise<TicketListResponse> {
    return this.tickets.list(ctx, query);
  }

  @Get('reportable-devices')
  @RequirePermission('ticket.create')
  reportable(
    @Ctx() ctx: SchoolContext,
    @Query('q') q?: string,
  ): Promise<ReportableDevice[]> {
    return this.tickets.reportableDevices(ctx, q?.slice(0, 100));
  }

  @Get(':id')
  @RequirePermission('ticket.view')
  get(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
  ): Promise<TicketDetail> {
    return this.tickets.get(ctx, id);
  }

  @Post()
  @RequirePermission('ticket.create')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(createTicketSchema)) body: CreateTicketInput,
    @Req() req: Req,
  ): Promise<{ id: string; number: number }> {
    return this.tickets.create(ctx, body, req.id);
  }

  @Post(':id/comments')
  @HttpCode(200)
  @RequirePermission('ticket.view')
  comment(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ticketCommentSchema)) body: TicketCommentInput,
  ): Promise<TicketDetail> {
    return this.tickets.comment(ctx, id, body);
  }

  @Post(':id/actions')
  @HttpCode(200)
  @RequirePermission('ticket.view')
  act(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ticketActionSchema)) body: TicketActionInput,
    @Req() req: Req,
  ): Promise<TicketDetail> {
    return this.tickets.act(ctx, id, body, req.id);
  }

  /** Foto (JPEG, PNG, WebP, HEIC bis 10 MB); wird verkleinert und ohne Metadaten gespeichert. */
  @Post(':id/photos')
  @HttpCode(200)
  @RequirePermission('ticket.view')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: TICKET_PHOTO_MAX_BYTES, files: 1 },
    }),
  )
  addPhoto(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: { buffer: Buffer; originalname?: string } | undefined,
    @Req() req: Req,
  ): Promise<TicketDetail> {
    if (!file) {
      throw new ApiException('VALIDATION_FAILED', {
        file: 'tickets.validation.photo',
      });
    }
    return this.tickets.addPhoto(ctx, id, file, req.id);
  }

  @Get(':id/photos/:photoId')
  @RequirePermission('ticket.view')
  async photo(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Param('photoId', uuid) photoId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.tickets.photo(ctx, id, photoId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return new StreamableFile(file.body);
  }
}
