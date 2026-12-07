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
} from '@nestjs/common';
import {
  attendanceSchema,
  bookAppointmentSchema,
  cancelAppointmentSchema,
  dayQuerySchema,
  holidayInputSchema,
  seriesInputSchema,
  slotQuerySchema,
  type AppointmentItem,
  type AppointmentSlotItem,
  type BookAppointmentInput,
  type DayListResponse,
  type HolidayInput,
  type MyAppointmentsResponse,
  type OfficeHoursResponse,
  type SeriesInput,
} from '@missal/domain';
import type { z } from 'zod';
import { Ctx, RequirePermission } from '../../core/context/decorators';
import type { SchoolContext } from '../../core/context/request-context';
import { ApiException } from '../../core/errors/api-exception';
import { ZodPipe } from '../../core/validation/zod.pipe';
import { AppointmentsService } from './appointments.service';

type Req = { id?: string };
const uuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiException('NOT_FOUND'),
});

/**
 * Termine: buchen (`appointment.book`), Tagesliste und Sprechzeiten
 * (`appointment.day_list`, Geräteausgabe), Anwesenheit (`appointment.attendance`),
 * Ferien (`school.settings.manage`).
 */
@Controller('school/appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get('mine')
  @RequirePermission('appointment.book')
  mine(@Ctx() ctx: SchoolContext): Promise<MyAppointmentsResponse> {
    return this.appointments.mine(ctx);
  }

  @Get('slots')
  @RequirePermission('appointment.book')
  slots(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(slotQuerySchema)) q: z.output<typeof slotQuerySchema>,
  ): Promise<AppointmentSlotItem[]> {
    return this.appointments.slots(ctx, q.purpose);
  }

  @Post()
  @RequirePermission('appointment.book')
  book(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(bookAppointmentSchema)) body: BookAppointmentInput,
    @Req() req: Req,
  ): Promise<AppointmentItem> {
    return this.appointments.book(ctx, body, req.id);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermission('appointment.book')
  cancel(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(cancelAppointmentSchema))
    body: z.output<typeof cancelAppointmentSchema>,
    @Req() req: Req,
  ): Promise<void> {
    return this.appointments.cancel(ctx, id, body.reason, req.id);
  }

  @Get('day')
  @RequirePermission('appointment.day_list')
  day(
    @Ctx() ctx: SchoolContext,
    @Query(new ZodPipe(dayQuerySchema)) q: z.output<typeof dayQuerySchema>,
  ): Promise<DayListResponse> {
    return this.appointments.day(ctx, q.date);
  }

  @Post(':id/attendance')
  @HttpCode(204)
  @RequirePermission('appointment.attendance')
  attendance(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(attendanceSchema))
    body: z.output<typeof attendanceSchema>,
    @Req() req: Req,
  ): Promise<void> {
    return this.appointments.attendance(ctx, id, body.event, req.id);
  }

  @Post('slots/:id/cancel')
  @HttpCode(204)
  @RequirePermission('appointment.day_list')
  cancelSlot(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(cancelAppointmentSchema))
    body: z.output<typeof cancelAppointmentSchema>,
    @Req() req: Req,
  ): Promise<void> {
    return this.appointments.cancelSlot(ctx, id, body.reason, req.id);
  }

  @Get('hours')
  @RequirePermission('appointment.day_list')
  hours(@Ctx() ctx: SchoolContext): Promise<OfficeHoursResponse> {
    return this.appointments.officeHours(ctx);
  }

  @Post('series')
  @RequirePermission('appointment.day_list')
  createSeries(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(seriesInputSchema)) body: SeriesInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.appointments.createSeries(ctx, body, req.id);
  }

  @Post('series/:id/end')
  @HttpCode(204)
  @RequirePermission('appointment.day_list')
  endSeries(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.appointments.endSeries(ctx, id, req.id);
  }

  @Post('holidays')
  @RequirePermission('school.settings.manage')
  addHoliday(
    @Ctx() ctx: SchoolContext,
    @Body(new ZodPipe(holidayInputSchema)) body: HolidayInput,
    @Req() req: Req,
  ): Promise<{ id: string }> {
    return this.appointments.addHoliday(ctx, body, req.id);
  }

  @Delete('holidays/:id')
  @HttpCode(204)
  @RequirePermission('school.settings.manage')
  removeHoliday(
    @Ctx() ctx: SchoolContext,
    @Param('id', uuid) id: string,
    @Req() req: Req,
  ): Promise<void> {
    return this.appointments.removeHoliday(ctx, id, req.id);
  }
}
