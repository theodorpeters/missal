import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { schools } from '@missal/db';
import {
  classImportSchema,
  classInputSchema,
  classMembersSchema,
  classStaffSchema,
  guardianLinkSchema,
  schoolSettingsSchema,
  type ClassDetail,
  type ClassImportInput,
  type ClassImportPreview,
  type ClassImportResult,
  type ClassInput,
  type ClassListItem,
  type SchoolSettings,
  type SchoolSettingsResponse,
} from '@missal/domain';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../core/audit/audit.service';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { ClassImportService } from './class-import.service';
import { ClassesService } from './classes.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

/** Klassen verwalten (`class.manage`, Schul-Admin). */
@Controller('school/classes')
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get()
  @RequirePermission('class.manage')
  list(
    @Ctx() ctx: SchoolContext,
    @Query('archived') archived?: string,
  ): Promise<ClassListItem[]> {
    return this.classes.list(ctx, archived === 'true');
  }

  @Get(':id')
  @RequirePermission('class.manage')
  get(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
  ): Promise<ClassDetail> {
    return this.classes.get(ctx, id);
  }

  @Post()
  @RequirePermission('class.manage')
  create(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(classInputSchema)) body: ClassInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.classes.create(ctx, body, req.id);
  }

  @Put(':id')
  @RequirePermission('class.manage')
  update(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(classInputSchema)) body: ClassInput,
    @Req() req: Req,
  ): Promise<ClassDetail> {
    return this.classes.update(ctx, id, body, req.id);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission('class.manage')
  archive(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ) {
    return this.classes.setArchived(ctx, id, true, req.id);
  }

  @Post(':id/unarchive')
  @HttpCode(200)
  @RequirePermission('class.manage')
  unarchive(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ) {
    return this.classes.setArchived(ctx, id, false, req.id);
  }

  @Post(':id/students')
  @HttpCode(200)
  @RequirePermission('class.manage')
  addStudents(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(classMembersSchema))
    body: z.output<typeof classMembersSchema>,
    @Req() req: Req,
  ): Promise<ClassDetail> {
    return this.classes.addStudents(ctx, id, body.membershipIds, req.id);
  }

  @Delete(':id/students/:membershipId')
  @RequirePermission('class.manage')
  removeStudent(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Param('membershipId', uuid) membershipId: string,
    @Req() req: Req,
  ): Promise<ClassDetail> {
    return this.classes.removeStudent(ctx, id, membershipId, req.id);
  }

  @Post(':id/staff')
  @HttpCode(200)
  @RequirePermission('class.manage')
  setStaff(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(classStaffSchema))
    body: z.output<typeof classStaffSchema>,
    @Req() req: Req,
  ): Promise<ClassDetail> {
    return this.classes.setStaff(ctx, id, body.membershipId, body.kind, req.id);
  }

  @Delete(':id/staff/:membershipId')
  @RequirePermission('class.manage')
  removeStaff(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Param('membershipId', uuid) membershipId: string,
    @Req() req: Req,
  ): Promise<ClassDetail> {
    return this.classes.setStaff(ctx, id, membershipId, null, req.id);
  }
}

/** Eltern mit Kindern verknüpfen (`guardian.manage`). */
@Controller('school/guardian-links')
export class GuardianLinksController {
  constructor(private readonly classes: ClassesService) {}

  @Post()
  @HttpCode(204)
  @RequirePermission('guardian.manage')
  link(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(guardianLinkSchema))
    body: z.output<typeof guardianLinkSchema>,
    @Req() req: Req,
  ): Promise<void> {
    return this.classes.linkGuardian(
      ctx,
      body.studentMembershipId,
      body.guardianMembershipId,
      req.id,
    );
  }

  @Delete(':studentId/:guardianId')
  @HttpCode(204)
  @RequirePermission('guardian.manage')
  unlink(
    @Ctx() ctx: SchoolContext,
    @Param('studentId', uuid) studentId: string,
    @Param('guardianId', uuid) guardianId: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.classes.unlinkGuardian(ctx, studentId, guardianId, req.id);
  }
}

/** Klassenlisten per CSV (`user.import`): erst Vorschau, dann Import. */
@Controller('school/class-import')
export class ClassImportController {
  constructor(private readonly imports: ClassImportService) {}

  @Post('preview')
  @HttpCode(200)
  @RequirePermission('user.import')
  preview(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(classImportSchema)) body: ClassImportInput,
  ): Promise<ClassImportPreview> {
    return this.imports.preview(ctx, body);
  }

  @Post()
  @RequirePermission('user.import')
  run(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(classImportSchema)) body: ClassImportInput,
    @Req() req: Req,
  ): Promise<ClassImportResult> {
    return this.imports.run(ctx, body, req.id);
  }
}

/** Einstellungen der Schule (`school.settings.manage`). */
@Controller('school/settings')
export class SchoolSettingsController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('school.settings.manage')
  get(@Ctx() ctx: SchoolContext): Promise<SchoolSettingsResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [s] = await tx
        .select({ name: schools.name, settings: schools.settings })
        .from(schools)
        .where(eq(schools.id, ctx.school.id));
      return {
        name: s?.name ?? '',
        settings: (s?.settings ?? {}) as SchoolSettings,
      };
    });
  }

  @Put()
  @RequirePermission('school.settings.manage')
  put(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(schoolSettingsSchema)) body: SchoolSettings,
    @Req() req: Req,
  ): Promise<SchoolSettingsResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select({ name: schools.name, settings: schools.settings })
        .from(schools)
        .where(eq(schools.id, ctx.school.id));
      await tx
        .update(schools)
        .set({ settings: body })
        .where(eq(schools.id, ctx.school.id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'school.settings_update',
          entityType: 'school',
          entityId: ctx.school.id,
          before: { settings: before?.settings ?? {} },
          after: { settings: body },
        },
        req.id,
      );
      return { name: before?.name ?? '', settings: body };
    });
  }
}
