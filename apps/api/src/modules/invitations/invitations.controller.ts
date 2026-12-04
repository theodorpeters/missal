import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  createInvitationSchema,
  type CreateInvitationInput,
  type CreatedInvitation,
  type InvitationPreview,
} from '@missal/domain';
import {
  Ctx,
  CurrentUser,
  Public,
  RequirePermission,
} from '../../core/context/decorators';
import type {
  RequestWithContext,
  SchoolContext,
  UserContext,
} from '../../core/context/request-context';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { InvitationsService } from './invitations.service';

@Controller('school/invitations')
export class SchoolInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @RequirePermission('user.invite')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(createInvitationSchema)) input: CreateInvitationInput,
    @Req() req: RequestWithContext,
  ): Promise<CreatedInvitation> {
    return this.invitations.create(ctx, input, req.id);
  }

  @Get()
  @RequirePermission('user.invite')
  list(@Ctx() ctx: SchoolContext) {
    return this.invitations.listPending(ctx);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('user.invite')
  async revoke(
    @Ctx() ctx: SchoolContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ): Promise<void> {
    await this.invitations.revoke(ctx, id, req.id);
  }
}

/** Öffentliche Routen für die Annahme. Eine vorhandene Sitzung wird genutzt. */
@Controller('invitations')
@Public()
export class PublicInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get(':token')
  preview(@Param('token') token: string): Promise<InvitationPreview> {
    return this.invitations.preview(token);
  }

  @Post(':token/accept')
  accept(
    @Param('token') token: string,
    @Body() body: unknown,
    @CurrentUser() current: UserContext | undefined,
  ): Promise<{ schoolId: string }> {
    return this.invitations.accept(token, body, current);
  }
}
