import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  memberships,
  notificationDeliveries,
  notificationPreferences,
  notifications,
  schools,
  users,
  type Transaction,
} from '@missal/db';
import {
  formatDate,
  isNotificationType,
  isPlaceholderEmail,
  type NotificationType,
} from '@missal/domain';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { TenantDb } from '../database/tenant-db.service';
import { MailService } from '../mail/mail.service';

/**
 * Inhalt einer Benachrichtigung: nur IDs, Daten und Inventarnummern, keine
 * sensiblen Texte. Namen und Schulname kommen erst beim Versand dazu.
 */
export interface NotificationPayload {
  /** Datum des Laufs, der die Nachricht erzeugt hat (JJJJ-MM-TT). */
  on: string;
  loanId?: string;
  dueOn?: string;
  devices?: string;
  /** Bei Nachrichten über eine andere Person, z. B. an die Klassenleitung. */
  aboutMembershipId?: string;
  count?: number;
  ticketId?: string;
  /** Lesbare Ticketnummer (#12). */
  number?: number;
  appointmentId?: string;
  /** Beginn eines Termins (ISO). */
  startsAt?: string;
  /** Ort eines Termins. */
  place?: string;
}

export interface NewNotification {
  recipientMembershipId: string;
  type: NotificationType;
  payload: NotificationPayload;
}

export interface DeliveryResult {
  sent: number;
  skipped: number;
  failed: number;
}

const MAIL_KEYS: Record<NotificationType, string> = {
  'loan.due_soon': 'mail.loanDueSoon',
  'loan.overdue': 'mail.loanOverdue',
  'loan.overdue_homeroom': 'mail.loanOverdueHomeroom',
  'loan.overdue_digest': 'mail.loanOverdueDigest',
  'ticket.created': 'mail.ticketCreated',
  'ticket.updated': 'mail.ticketUpdated',
  'appointment.reminder': 'mail.appointmentReminder',
  'appointment.cancelled': 'mail.appointmentCancelled',
};

/** Nach so vielen Fehlversuchen gilt eine E-Mail als gescheitert. */
export const MAX_ATTEMPTS = 5;

/**
 * Benachrichtigungen: anlegen (in der Transaktion des Anlasses) und per E-Mail
 * zustellen (danach, mit Wiederholung bei Fehlern).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: TenantDb,
    private readonly mail: MailService,
  ) {}

  /** Legt Nachrichten an. Eine E-Mail gibt es, wenn die Person sie nicht abbestellt hat. */
  async create(
    tx: Transaction,
    schoolId: string,
    items: readonly NewNotification[],
  ): Promise<void> {
    if (items.length === 0) return;
    const rows = await tx
      .insert(notifications)
      .values(items.map((i) => ({ ...i, schoolId })))
      .returning({
        id: notifications.id,
        recipient: notifications.recipientMembershipId,
        type: notifications.type,
      });
    const optedOut = await tx
      .select({
        membershipId: notificationPreferences.membershipId,
        type: notificationPreferences.type,
      })
      .from(notificationPreferences)
      .where(
        and(
          inArray(
            notificationPreferences.membershipId,
            rows.map((r) => r.recipient),
          ),
          eq(notificationPreferences.email, false),
        ),
      );
    const blocked = new Set(optedOut.map((o) => `${o.membershipId}|${o.type}`));
    const deliveries = rows
      .filter((r) => !blocked.has(`${r.recipient}|${r.type}`))
      .map((r) => ({
        schoolId,
        notificationId: r.id,
        channel: 'email' as const,
      }));
    if (deliveries.length > 0) {
      await tx.insert(notificationDeliveries).values(deliveries);
    }
  }

  /** Verschickt die offenen E-Mails einer Schule. */
  deliverPending(schoolId: string, limit = 200): Promise<DeliveryResult> {
    return this.db.runSystem(schoolId, async (tx) => {
      const result: DeliveryResult = { sent: 0, skipped: 0, failed: 0 };
      const pending = await tx
        .select({
          id: notificationDeliveries.id,
          attempts: notificationDeliveries.attempts,
          type: notifications.type,
          payload: notifications.payload,
          email: users.email,
          locale: users.locale,
          userStatus: users.status,
          membershipStatus: memberships.status,
        })
        .from(notificationDeliveries)
        .innerJoin(
          notifications,
          eq(notifications.id, notificationDeliveries.notificationId),
        )
        .innerJoin(
          memberships,
          eq(memberships.id, notifications.recipientMembershipId),
        )
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(notificationDeliveries.status, 'pending'),
            eq(notificationDeliveries.channel, 'email'),
            lt(notificationDeliveries.attempts, MAX_ATTEMPTS),
          ),
        )
        .orderBy(asc(notificationDeliveries.createdAt))
        .limit(limit)
        .for('update', { of: notificationDeliveries, skipLocked: true });
      if (pending.length === 0) return result;

      const [school] = await tx
        .select({ name: schools.name })
        .from(schools)
        .where(eq(schools.id, schoolId));
      const names = await this.namesOf(
        tx,
        pending.flatMap((p) => {
          const id = (p.payload as NotificationPayload).aboutMembershipId;
          return id ? [id] : [];
        }),
      );

      for (const p of pending) {
        const payload = p.payload as NotificationPayload;
        const reachable =
          isNotificationType(p.type) &&
          p.userStatus === 'active' &&
          p.membershipStatus === 'active' &&
          !isPlaceholderEmail(p.email);
        if (!reachable) {
          await this.mark(tx, p.id, { status: 'skipped' });
          result.skipped++;
          continue;
        }
        try {
          await this.mail.sendTemplate(
            p.email,
            p.locale,
            MAIL_KEYS[p.type as NotificationType],
            this.params(payload, school?.name ?? '', names),
          );
          await this.mark(tx, p.id, {
            status: 'sent',
            attempts: p.attempts + 1,
            sentAt: new Date(),
            lastError: null,
          });
          result.sent++;
        } catch (error) {
          const attempts = p.attempts + 1;
          // Nur der Fehlertyp, keine Adressen oder Inhalte.
          const lastError = error instanceof Error ? error.name : 'Error';
          await this.mark(tx, p.id, {
            status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
            attempts,
            lastError,
          });
          result.failed++;
        }
      }
      if (result.failed > 0) {
        this.logger.warn(`${result.failed} e-mail(s) failed, will retry`);
      }
      return result;
    });
  }

  private params(
    payload: NotificationPayload,
    school: string,
    names: ReadonlyMap<string, string>,
  ): Record<string, string> {
    const path = payload.appointmentId
      ? '/appointments'
      : payload.ticketId
        ? `/tickets/${payload.ticketId}`
        : payload.loanId
          ? `/loans/${payload.loanId}`
          : '/loans?group=active';
    return {
      school,
      url: `${this.env.WEB_ORIGIN}${path}`,
      dueOn: payload.dueOn ? formatDate(payload.dueOn) : '',
      devices: payload.devices ?? '',
      count: String(payload.count ?? 0),
      number: String(payload.number ?? ''),
      when: payload.startsAt ? formatDateTimeBerlin(payload.startsAt) : '',
      place: payload.place ?? '',
      name: payload.aboutMembershipId
        ? (names.get(payload.aboutMembershipId) ?? '')
        : '',
    };
  }

  private async namesOf(
    tx: Transaction,
    membershipIds: string[],
  ): Promise<Map<string, string>> {
    if (membershipIds.length === 0) return new Map();
    const rows = await tx
      .select({ id: memberships.id, name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(inArray(memberships.id, [...new Set(membershipIds)]));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async mark(
    tx: Transaction,
    id: string,
    fields: Partial<typeof notificationDeliveries.$inferInsert>,
  ): Promise<void> {
    await tx
      .update(notificationDeliveries)
      .set(fields)
      .where(eq(notificationDeliveries.id, id));
  }
}

/** ISO-Zeitpunkt → „TT.MM.JJJJ, HH:MM“ in Europe/Berlin. */
function formatDateTimeBerlin(iso: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}
