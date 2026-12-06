import { Injectable } from '@nestjs/common';
import {
  appointments,
  appointmentSeries,
  appointmentSlots,
  deviceModels,
  devices,
  loanItems,
  loans,
  locations,
  memberships,
  notifications,
  schoolHolidays,
  schools,
  tickets,
  users,
  type Transaction,
} from '@missal/db';
import {
  addDays,
  appointmentMachine,
  berlinToUtc,
  can,
  expandSeries,
  loanPurpose,
  rruleWeekdays,
  SLOT_HORIZON_DAYS,
  seriesRrule,
  ticketPurpose,
  todayInBerlin,
  transition,
  type AppointmentItem,
  type AppointmentPurpose,
  type AppointmentSlotItem,
  type AppointmentSubject,
  type BookAppointmentInput,
  type DayListResponse,
  type HolidayInput,
  type MyAppointmentsResponse,
  type OfficeHoursResponse,
  type SchoolSettings,
  type SeriesInput,
} from '@missal/domain';
import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import type { SchoolContext } from '../../core/context/request-context';
import { TenantDb } from '../../core/database/tenant-db.service';
import { ApiException } from '../../core/errors/api-exception';
import {
  NotificationsService,
  type NewNotification,
} from '../../core/notifications/notifications.service';

type SlotRow = typeof appointmentSlots.$inferSelect;
type AppointmentRow = typeof appointments.$inferSelect;
const SYSTEM = { kind: 'system' } as const;

/**
 * Termine an der Geräteausgabe. Sprechzeiten sind wöchentliche Serien; daraus
 * entstehen Zeitfenster bis 8 Wochen im Voraus (bei Bedarf nachgefüllt, Ferien
 * ausgelassen). Gebucht wird immer für eine Ausleihe oder ein Ticket.
 */
@Injectable()
export class AppointmentsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // -------------------------------------------------------------------------
  // Buchen (Schüler, Personal)

  mine(ctx: SchoolContext): Promise<MyAppointmentsResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const me = ctx.membershipId;
      if (!me) return { upcoming: [], subjects: [] };
      const rows = await tx
        .select()
        .from(appointments)
        .innerJoin(
          appointmentSlots,
          eq(appointmentSlots.id, appointments.slotId),
        )
        .where(
          and(
            eq(appointments.attendeeMembershipId, me),
            eq(appointments.status, 'booked'),
            gt(appointmentSlots.endsAt, new Date()),
          ),
        )
        .orderBy(asc(appointmentSlots.startsAt));
      const upcoming = await this.toItems(
        tx,
        rows.map((r) => ({ a: r.appointments, s: r.appointment_slots })),
      );
      return { upcoming, subjects: await this.subjects(tx, me) };
    });
  }

  /** Ausleihen und Tickets der Person, für die gerade ein Termin passt und keiner gebucht ist. */
  private async subjects(
    tx: Transaction,
    me: string,
  ): Promise<AppointmentSubject[]> {
    const booked = await tx
      .select({ loanId: appointments.loanId, ticketId: appointments.ticketId })
      .from(appointments)
      .where(
        and(
          eq(appointments.attendeeMembershipId, me),
          eq(appointments.status, 'booked'),
        ),
      );
    const out: AppointmentSubject[] = [];
    const myLoans = await tx
      .select({ id: loans.id, status: loans.status })
      .from(loans)
      .where(
        and(
          eq(loans.borrowerMembershipId, me),
          inArray(loans.status, ['ready_for_pickup', 'active', 'overdue']),
        ),
      );
    const labels = await this.loanLabels(
      tx,
      myLoans.map((l) => l.id),
    );
    for (const l of myLoans) {
      const purpose = loanPurpose(l.status);
      if (!purpose || booked.some((b) => b.loanId === l.id)) continue;
      out.push({
        kind: 'loan',
        id: l.id,
        purpose,
        subject: labels.get(l.id) ?? '',
      });
    }
    const myTickets = await tx
      .select({
        id: tickets.id,
        status: tickets.status,
        number: tickets.number,
        title: tickets.title,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.reporterMembershipId, me),
          sql`${tickets.deviceId} is not null`,
          inArray(tickets.status, ['new', 'in_review', 'waiting', 'resolved']),
        ),
      );
    for (const t of myTickets) {
      const purpose = ticketPurpose(t.status);
      if (!purpose || booked.some((b) => b.ticketId === t.id)) continue;
      out.push({
        kind: 'ticket',
        id: t.id,
        purpose,
        subject: `#${t.number} ${t.title}`,
      });
    }
    return out;
  }

  /** Freie Zeitfenster für einen Zweck (ab jetzt bis 8 Wochen). */
  slots(
    ctx: SchoolContext,
    purpose: AppointmentPurpose,
  ): Promise<AppointmentSlotItem[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      const today = todayInBerlin();
      await this.ensureSlots(
        tx,
        ctx.school.id,
        today,
        addDays(today, SLOT_HORIZON_DAYS),
      );
      const rows = await tx
        .select({
          slot: appointmentSlots,
          location: { id: locations.id, name: locations.name },
          booked:
            sql<number>`(select count(*) from ${appointments} a where a.slot_id = ${appointmentSlots.id} and a.status = 'booked')`.mapWith(
              Number,
            ),
        })
        .from(appointmentSlots)
        .innerJoin(locations, eq(locations.id, appointmentSlots.locationId))
        .where(
          and(
            eq(appointmentSlots.purpose, purpose),
            isNull(appointmentSlots.cancelledAt),
            gt(appointmentSlots.startsAt, new Date()),
            lt(
              appointmentSlots.startsAt,
              berlinToUtc(addDays(today, SLOT_HORIZON_DAYS + 1), '00:00'),
            ),
          ),
        )
        .orderBy(asc(appointmentSlots.startsAt));
      return rows
        .filter((r) => r.booked < r.slot.capacity)
        .map((r) => ({
          id: r.slot.id,
          startsAt: r.slot.startsAt.toISOString(),
          endsAt: r.slot.endsAt.toISOString(),
          purpose: r.slot.purpose,
          location: r.location,
          capacity: r.slot.capacity,
          free: r.slot.capacity - r.booked,
        }));
    });
  }

  book(
    ctx: SchoolContext,
    input: BookAppointmentInput,
    requestId?: string,
  ): Promise<AppointmentItem> {
    return this.tenantDb.run(ctx, async (tx) => {
      const me = ctx.membershipId;
      if (!me) throw new ApiException('FORBIDDEN');
      const staff = can(ctx.permissions, 'appointment.book', 'school');
      const [slot] = await tx
        .select()
        .from(appointmentSlots)
        .where(eq(appointmentSlots.id, input.slotId))
        .for('update');
      if (!slot || slot.cancelledAt || slot.startsAt <= new Date())
        throw new ApiException('NOT_FOUND');
      if (!staff) await this.assertBeforeCutoff(tx, slot.startsAt);

      // Wofür? Ausleihe der Person oder ihr Ticket; Personal bucht für andere.
      let attendee: string;
      let purpose: AppointmentPurpose | null;
      if (input.loanId) {
        const [loan] = await tx
          .select()
          .from(loans)
          .where(eq(loans.id, input.loanId));
        if (!loan || (!staff && loan.borrowerMembershipId !== me))
          throw new ApiException('NOT_FOUND');
        attendee = loan.borrowerMembershipId;
        purpose = loanPurpose(loan.status);
      } else {
        const [ticket] = await tx
          .select()
          .from(tickets)
          .where(eq(tickets.id, input.ticketId ?? ''));
        if (!ticket || (!staff && ticket.reporterMembershipId !== me))
          throw new ApiException('NOT_FOUND');
        attendee = ticket.reporterMembershipId;
        purpose = ticket.deviceId ? ticketPurpose(ticket.status) : null;
      }
      if (purpose !== slot.purpose) {
        throw new ApiException('VALIDATION_FAILED', {
          slotId: 'appointments.validation.purpose',
        });
      }
      const [open] = await tx
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.status, 'booked'),
            input.loanId
              ? eq(appointments.loanId, input.loanId)
              : eq(appointments.ticketId, input.ticketId ?? ''),
          ),
        );
      if (open) throw new ApiException('CONFLICT');
      await this.assertFree(tx, slot);

      const [row] = await tx
        .insert(appointments)
        .values({
          schoolId: ctx.school.id,
          slotId: slot.id,
          attendeeMembershipId: attendee,
          bookedByMembershipId: me,
          loanId: input.loanId ?? null,
          ticketId: input.loanId ? null : (input.ticketId ?? null),
        })
        .onConflictDoNothing()
        .returning();
      if (!row) throw new ApiException('CONFLICT');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.book',
          entityType: 'appointment',
          entityId: row.id,
          after: {
            slotId: slot.id,
            loanId: row.loanId,
            ticketId: row.ticketId,
          },
        },
        requestId,
      );
      const [item] = await this.toItems(tx, [{ a: row, s: slot }]);
      if (!item) throw new ApiException('INTERNAL');
      return item;
    });
  }

  /**
   * Schüler buchen und sagen ab bis zu n Stunden vorher (Einstellung der Schule,
   * `appointments.selfServiceCutoffHours`, Standard 0). Danach nur die Ausgabe.
   */
  private async assertBeforeCutoff(
    tx: Transaction,
    startsAt: Date,
  ): Promise<void> {
    const [school] = await tx
      .select({ settings: schools.settings })
      .from(schools);
    const hours =
      (school?.settings as SchoolSettings | null)?.appointments
        ?.selfServiceCutoffHours ?? 0;
    if (startsAt.getTime() - Date.now() < hours * 3_600_000) {
      throw new ApiException('TOO_LATE');
    }
  }

  private async assertFree(tx: Transaction, slot: SlotRow): Promise<void> {
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(appointments)
      .where(
        and(
          eq(appointments.slotId, slot.id),
          eq(appointments.status, 'booked'),
        ),
      );
    if (n >= slot.capacity) throw new ApiException('SLOT_FULL');
  }

  cancel(
    ctx: SchoolContext,
    id: string,
    reason: string | null,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [a] = await tx
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .for('update');
      const staff = can(ctx.permissions, 'appointment.book', 'school');
      const own =
        a?.attendeeMembershipId === ctx.membershipId ||
        a?.bookedByMembershipId === ctx.membershipId;
      if (!a || (!staff && !own)) throw new ApiException('NOT_FOUND');
      if (!staff) {
        const [slot] = await tx
          .select({ startsAt: appointmentSlots.startsAt })
          .from(appointmentSlots)
          .where(eq(appointmentSlots.id, a.slotId));
        if (slot) await this.assertBeforeCutoff(tx, slot.startsAt);
      }
      const actor = { kind: 'user' as const, permissions: ctx.permissions };
      const next = transition(appointmentMachine, a.status, 'cancel', actor);
      await tx
        .update(appointments)
        .set({
          status: next,
          cancelledAt: new Date(),
          cancelledByMembershipId: ctx.membershipId,
          cancellationReason: reason,
        })
        .where(eq(appointments.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.cancel',
          entityType: 'appointment',
          entityId: id,
          before: { status: a.status },
          after: { status: next, reason },
        },
        requestId,
      );
      if (a.attendeeMembershipId !== ctx.membershipId) {
        await this.notifyCancelled(tx, ctx.school.id, [a]);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Tagesliste und Anwesenheit (Geräteausgabe)

  day(ctx: SchoolContext, date: string): Promise<DayListResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.ensureSlots(tx, ctx.school.id, date, date);
      const slots = await tx
        .select({
          slot: appointmentSlots,
          location: { id: locations.id, name: locations.name },
        })
        .from(appointmentSlots)
        .innerJoin(locations, eq(locations.id, appointmentSlots.locationId))
        .where(
          and(
            gte(appointmentSlots.startsAt, berlinToUtc(date, '00:00')),
            lt(
              appointmentSlots.startsAt,
              berlinToUtc(addDays(date, 1), '00:00'),
            ),
          ),
        )
        .orderBy(asc(appointmentSlots.startsAt));
      const rows = slots.length
        ? await tx
            .select()
            .from(appointments)
            .where(
              and(
                inArray(
                  appointments.slotId,
                  slots.map((s) => s.slot.id),
                ),
                sql`${appointments.status} <> 'cancelled'`,
              ),
            )
        : [];
      const items = await this.toItems(
        tx,
        rows.map((a) => ({
          a,
          s: slots.find((s) => s.slot.id === a.slotId)?.slot as SlotRow,
        })),
      );
      return {
        date,
        slots: slots.map(({ slot, location }) => ({
          id: slot.id,
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          purpose: slot.purpose,
          location,
          capacity: slot.capacity,
          cancelled: slot.cancelledAt !== null,
          appointments: items.filter((i) =>
            rows.some((r) => r.id === i.id && r.slotId === slot.id),
          ),
        })),
      };
    });
  }

  attendance(
    ctx: SchoolContext,
    id: string,
    event: 'complete' | 'mark_no_show',
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [a] = await tx
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .for('update');
      if (!a) throw new ApiException('NOT_FOUND');
      const actor = { kind: 'user' as const, permissions: ctx.permissions };
      const next = transition(appointmentMachine, a.status, event, actor);
      const now = new Date();
      await tx
        .update(appointments)
        .set({
          status: next,
          ...(event === 'complete' ? { completedAt: now } : { noShowAt: now }),
        })
        .where(eq(appointments.id, id));
      await this.audit.record(
        tx,
        ctx,
        {
          action: `appointment.${event}`,
          entityType: 'appointment',
          entityId: id,
          before: { status: a.status },
          after: { status: next },
        },
        requestId,
      );
    });
  }

  /** Einzelnes Zeitfenster absagen (z. B. krank); Gebuchte bekommen eine E-Mail. */
  cancelSlot(
    ctx: SchoolContext,
    slotId: string,
    reason: string | null,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [slot] = await tx
        .select()
        .from(appointmentSlots)
        .where(eq(appointmentSlots.id, slotId))
        .for('update');
      if (!slot || slot.cancelledAt) throw new ApiException('NOT_FOUND');
      await this.cancelSlots(tx, ctx.school.id, [slot.id], reason);
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.slot_cancel',
          entityType: 'appointment_slot',
          entityId: slotId,
          after: { reason },
        },
        requestId,
      );
    });
  }

  // -------------------------------------------------------------------------
  // Sprechzeiten und Ferien

  officeHours(ctx: SchoolContext): Promise<OfficeHoursResponse> {
    return this.tenantDb.run(ctx, async (tx) => {
      const today = todayInBerlin();
      const series = await tx
        .select({
          s: appointmentSeries,
          location: { id: locations.id, name: locations.name },
        })
        .from(appointmentSeries)
        .innerJoin(locations, eq(locations.id, appointmentSeries.locationId))
        .where(
          or(
            isNull(appointmentSeries.validUntil),
            gte(appointmentSeries.validUntil, today),
          ),
        )
        .orderBy(asc(appointmentSeries.startTime));
      const holidays = await tx
        .select()
        .from(schoolHolidays)
        .where(gte(schoolHolidays.endsOn, today))
        .orderBy(asc(schoolHolidays.startsOn));
      const locs = await tx
        .select({ id: locations.id, name: locations.name })
        .from(locations)
        .where(isNull(locations.archivedAt))
        .orderBy(asc(locations.name));
      return {
        series: series.map(({ s, location }) => ({
          id: s.id,
          purpose: s.purpose,
          location,
          weekdays: rruleWeekdays(s.rrule),
          startTime: s.startTime.slice(0, 5),
          durationMinutes: s.durationMinutes,
          capacity: s.capacity,
          validFrom: s.validFrom,
          validUntil: s.validUntil,
        })),
        holidays: holidays.map((h) => ({
          id: h.id,
          name: h.name,
          startsOn: h.startsOn,
          endsOn: h.endsOn,
        })),
        canManageHolidays: can(
          ctx.permissions,
          'school.settings.manage',
          'school',
        ),
        locations: locs,
      };
    });
  }

  createSeries(
    ctx: SchoolContext,
    input: SeriesInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [loc] = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, input.locationId));
      if (!loc) {
        throw new ApiException('VALIDATION_FAILED', {
          locationId: 'validation.invalid',
        });
      }
      const [row] = await tx
        .insert(appointmentSeries)
        .values({
          schoolId: ctx.school.id,
          locationId: input.locationId,
          purpose: input.purpose,
          rrule: seriesRrule(input.weekdays),
          startTime: input.startTime,
          durationMinutes: input.durationMinutes,
          capacity: input.capacity,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
          createdByMembershipId: ctx.membershipId,
        })
        .returning({ id: appointmentSeries.id });
      if (!row) throw new ApiException('INTERNAL');
      const today = todayInBerlin();
      await this.ensureSlots(
        tx,
        ctx.school.id,
        today,
        addDays(today, SLOT_HORIZON_DAYS),
      );
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.series_create',
          entityType: 'appointment_series',
          entityId: row.id,
          after: { ...input },
        },
        requestId,
      );
      return row;
    });
  }

  /** Serie beenden: ab morgen keine neuen Zeitfenster; leere künftige fallen weg. */
  endSeries(ctx: SchoolContext, id: string, requestId?: string): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const today = todayInBerlin();
      const [s] = await tx
        .select()
        .from(appointmentSeries)
        .where(eq(appointmentSeries.id, id))
        .for('update');
      if (!s) throw new ApiException('NOT_FOUND');
      await tx
        .update(appointmentSeries)
        .set({ validUntil: s.validFrom > today ? s.validFrom : today })
        .where(eq(appointmentSeries.id, id));
      // Künftige Fenster ohne Buchung löschen; gebuchte bleiben bestehen.
      await tx.execute(sql`
        delete from ${appointmentSlots}
        where ${appointmentSlots.seriesId} = ${id}
          and ${appointmentSlots.startsAt} >= ${berlinToUtc(addDays(today, 1), '00:00')}
          and not exists (select 1 from ${appointments} a where a.slot_id = ${appointmentSlots.id})`);
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.series_end',
          entityType: 'appointment_series',
          entityId: id,
        },
        requestId,
      );
    });
  }

  /** Ferien eintragen: Zeitfenster darin werden abgesagt, Gebuchte informiert. */
  addHoliday(
    ctx: SchoolContext,
    input: HolidayInput,
    requestId?: string,
  ): Promise<{ id: string }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .insert(schoolHolidays)
        .values({ schoolId: ctx.school.id, ...input })
        .returning({ id: schoolHolidays.id });
      if (!row) throw new ApiException('INTERNAL');
      const inRange = await tx
        .select({ id: appointmentSlots.id })
        .from(appointmentSlots)
        .where(
          and(
            isNull(appointmentSlots.cancelledAt),
            gte(
              appointmentSlots.startsAt,
              berlinToUtc(input.startsOn, '00:00'),
            ),
            lt(
              appointmentSlots.startsAt,
              berlinToUtc(addDays(input.endsOn, 1), '00:00'),
            ),
          ),
        );
      await this.cancelSlots(
        tx,
        ctx.school.id,
        inRange.map((s) => s.id),
        input.name,
      );
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.holiday_add',
          entityType: 'school_holiday',
          entityId: row.id,
          after: { ...input },
        },
        requestId,
      );
      return row;
    });
  }

  removeHoliday(
    ctx: SchoolContext,
    id: string,
    requestId?: string,
  ): Promise<void> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .delete(schoolHolidays)
        .where(eq(schoolHolidays.id, id))
        .returning();
      if (!row) throw new ApiException('NOT_FOUND');
      await this.audit.record(
        tx,
        ctx,
        {
          action: 'appointment.holiday_remove',
          entityType: 'school_holiday',
          entityId: id,
          before: {
            name: row.name,
            startsOn: row.startsOn,
            endsOn: row.endsOn,
          },
        },
        requestId,
      );
    });
  }

  // -------------------------------------------------------------------------
  // Täglicher Lauf: Erinnerung am Vortag, Zeitfenster nachfüllen

  /** Für den täglichen Lauf (ohne angemeldete Person). Schickt nichts doppelt. */
  daily(schoolId: string, today: string): Promise<number> {
    return this.tenantDb.runSystem(schoolId, async (tx) => {
      await this.ensureSlots(
        tx,
        schoolId,
        today,
        addDays(today, SLOT_HORIZON_DAYS),
      );
      const tomorrow = addDays(today, 1);
      const rows = await tx
        .select({
          a: appointments,
          s: appointmentSlots,
          place: locations.name,
        })
        .from(appointments)
        .innerJoin(
          appointmentSlots,
          eq(appointmentSlots.id, appointments.slotId),
        )
        .innerJoin(locations, eq(locations.id, appointmentSlots.locationId))
        .where(
          and(
            eq(appointments.status, 'booked'),
            gte(appointmentSlots.startsAt, berlinToUtc(tomorrow, '00:00')),
            lt(
              appointmentSlots.startsAt,
              berlinToUtc(addDays(tomorrow, 1), '00:00'),
            ),
          ),
        );
      if (rows.length === 0) return 0;
      const sent = await tx
        .select({ id: sql<string>`${notifications.payload}->>'appointmentId'` })
        .from(notifications)
        .where(
          and(
            eq(notifications.type, 'appointment.reminder'),
            inArray(
              sql`${notifications.payload}->>'appointmentId'`,
              rows.map((r) => r.a.id),
            ),
          ),
        );
      const done = new Set(sent.map((s) => s.id));
      const items: NewNotification[] = rows
        .filter((r) => !done.has(r.a.id))
        .map((r) => ({
          recipientMembershipId: r.a.attendeeMembershipId,
          type: 'appointment.reminder',
          payload: {
            on: today,
            appointmentId: r.a.id,
            startsAt: r.s.startsAt.toISOString(),
            place: r.place,
          },
        }));
      await this.notifications.create(tx, schoolId, items);
      return items.length;
    });
  }

  // -------------------------------------------------------------------------
  // Hilfen

  /** Fehlende Zeitfenster der Serien im Zeitraum anlegen (unter Sperre, ohne Doppelte). */
  private async ensureSlots(
    tx: Transaction,
    schoolId: string,
    from: string,
    to: string,
  ): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`slots:${schoolId}`}))`,
    );
    const series = await tx
      .select()
      .from(appointmentSeries)
      .where(
        and(
          lte(appointmentSeries.validFrom, to),
          or(
            isNull(appointmentSeries.validUntil),
            gte(appointmentSeries.validUntil, from),
          ),
        ),
      );
    if (series.length === 0) return;
    const holidays = await tx
      .select({
        startsOn: schoolHolidays.startsOn,
        endsOn: schoolHolidays.endsOn,
      })
      .from(schoolHolidays)
      .where(
        and(lte(schoolHolidays.startsOn, to), gte(schoolHolidays.endsOn, from)),
      );
    const existing = await tx
      .select({
        seriesId: appointmentSlots.seriesId,
        startsAt: appointmentSlots.startsAt,
      })
      .from(appointmentSlots)
      .where(
        and(
          inArray(
            appointmentSlots.seriesId,
            series.map((s) => s.id),
          ),
          gte(appointmentSlots.startsAt, berlinToUtc(from, '00:00')),
          lt(appointmentSlots.startsAt, berlinToUtc(addDays(to, 1), '00:00')),
        ),
      );
    const have = new Set(
      existing.map((e) => `${e.seriesId}|${e.startsAt.getTime()}`),
    );
    const values = series.flatMap((s) =>
      expandSeries(s, from, to, holidays)
        .filter((w) => !have.has(`${s.id}|${w.startsAt.getTime()}`))
        .map((w) => ({
          schoolId,
          seriesId: s.id,
          locationId: s.locationId,
          purpose: s.purpose,
          startsAt: w.startsAt,
          endsAt: w.endsAt,
          capacity: s.capacity,
        })),
    );
    if (values.length > 0) await tx.insert(appointmentSlots).values(values);
  }

  private async cancelSlots(
    tx: Transaction,
    schoolId: string,
    slotIds: string[],
    reason: string | null,
  ): Promise<void> {
    if (slotIds.length === 0) return;
    await tx
      .update(appointmentSlots)
      .set({ cancelledAt: new Date(), cancellationReason: reason })
      .where(inArray(appointmentSlots.id, slotIds));
    const booked = await tx
      .select()
      .from(appointments)
      .where(
        and(
          inArray(appointments.slotId, slotIds),
          eq(appointments.status, 'booked'),
        ),
      );
    for (const a of booked) {
      const next = transition(appointmentMachine, a.status, 'cancel', SYSTEM);
      await tx
        .update(appointments)
        .set({
          status: next,
          cancelledAt: new Date(),
          cancellationReason: reason,
        })
        .where(eq(appointments.id, a.id));
    }
    await this.notifyCancelled(tx, schoolId, booked);
  }

  private async notifyCancelled(
    tx: Transaction,
    schoolId: string,
    rows: AppointmentRow[],
  ): Promise<void> {
    if (rows.length === 0) return;
    const slots = await tx
      .select({
        id: appointmentSlots.id,
        startsAt: appointmentSlots.startsAt,
        place: locations.name,
      })
      .from(appointmentSlots)
      .innerJoin(locations, eq(locations.id, appointmentSlots.locationId))
      .where(
        inArray(
          appointmentSlots.id,
          rows.map((r) => r.slotId),
        ),
      );
    await this.notifications.create(
      tx,
      schoolId,
      rows.map((a) => {
        const s = slots.find((x) => x.id === a.slotId);
        return {
          recipientMembershipId: a.attendeeMembershipId,
          type: 'appointment.cancelled' as const,
          payload: {
            on: todayInBerlin(),
            appointmentId: a.id,
            startsAt: s?.startsAt.toISOString(),
            place: s?.place,
          },
        };
      }),
    );
  }

  private async toItems(
    tx: Transaction,
    rows: { a: AppointmentRow; s: SlotRow }[],
  ): Promise<AppointmentItem[]> {
    if (rows.length === 0) return [];
    const people = await tx
      .select({ id: memberships.id, name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        inArray(
          memberships.id,
          rows.map((r) => r.a.attendeeMembershipId),
        ),
      );
    const locs = await tx
      .select({ id: locations.id, name: locations.name })
      .from(locations)
      .where(
        inArray(
          locations.id,
          rows.map((r) => r.s.locationId),
        ),
      );
    const loanLabels = await this.loanLabels(
      tx,
      rows.flatMap((r) => (r.a.loanId ? [r.a.loanId] : [])),
    );
    const ticketIds = rows.flatMap((r) => (r.a.ticketId ? [r.a.ticketId] : []));
    const ticketRows = ticketIds.length
      ? await tx
          .select({
            id: tickets.id,
            number: tickets.number,
            title: tickets.title,
          })
          .from(tickets)
          .where(inArray(tickets.id, ticketIds))
      : [];
    return rows.map(({ a, s }) => {
      const tk = ticketRows.find((x) => x.id === a.ticketId);
      return {
        id: a.id,
        status: a.status,
        purpose: s.purpose,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        location: locs.find((l) => l.id === s.locationId) ?? {
          id: s.locationId,
          name: '',
        },
        attendee: {
          membershipId: a.attendeeMembershipId,
          name: people.find((p) => p.id === a.attendeeMembershipId)?.name ?? '',
        },
        loanId: a.loanId,
        ticketId: a.ticketId,
        subject: a.loanId
          ? (loanLabels.get(a.loanId) ?? '')
          : tk
            ? `#${tk.number} ${tk.title}`
            : '',
      };
    });
  }

  /** Ausleihe → „TAB-0001, TAB-0002“ (noch offene Geräte) oder die gewünschte Art. */
  private async loanLabels(
    tx: Transaction,
    loanIds: string[],
  ): Promise<Map<string, string>> {
    if (loanIds.length === 0) return new Map();
    const rows = await tx
      .select({
        loanId: loanItems.loanId,
        nr: devices.inventoryNumber,
        model: deviceModels.name,
      })
      .from(loanItems)
      .innerJoin(devices, eq(devices.id, loanItems.deviceId))
      .innerJoin(deviceModels, eq(deviceModels.id, devices.modelId))
      .where(
        and(inArray(loanItems.loanId, loanIds), isNull(loanItems.releasedAt)),
      )
      .orderBy(asc(devices.inventoryNumber));
    const map = new Map<string, string[]>();
    for (const r of rows)
      map.set(r.loanId, [...(map.get(r.loanId) ?? []), `${r.nr} (${r.model})`]);
    return new Map([...map].map(([k, v]) => [k, v.join(', ')]));
  }
}
