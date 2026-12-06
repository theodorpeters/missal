import { z } from 'zod';
import type { TicketState } from './machines';

/** Problemmeldungen (Tickets) zu Geräten. Werte wie in der Datenbank. */
export const TICKET_CATEGORIES = [
  'display',
  'battery',
  'keyboard',
  'software',
  'login',
  'network',
  'accessory_missing',
  'loss_theft',
  'other',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_WAITING_REASONS = [
  'reporter',
  'parts',
  'external_service',
] as const;
export type TicketWaitingReason = (typeof TICKET_WAITING_REASONS)[number];

export const DAMAGE_CAUSES = [
  'wear',
  'accident',
  'improper_use',
  'unknown',
] as const;
export type DamageCause = (typeof DAMAGE_CAUSES)[number];

/** Filter der Ticketliste. */
export const TICKET_STATUS_GROUPS = {
  open: ['new', 'in_review', 'in_repair', 'waiting'],
  done: ['resolved', 'closed'],
} as const satisfies Record<string, readonly TicketState[]>;
export type TicketStatusGroup = keyof typeof TICKET_STATUS_GROUPS | 'all';

/** Höchstens so viele Fotos je Ticket, je Foto höchstens so groß (vor dem Verkleinern). */
export const TICKET_PHOTO_MAX = 5;
export const TICKET_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .nullish()
    .transform((v) => (v ? v : null));

export const createTicketSchema = z.object({
  deviceId: z
    .uuid('validation.invalid')
    .nullish()
    .transform((v) => v ?? null),
  category: z.enum(TICKET_CATEGORIES, 'validation.required'),
  title: z
    .string('validation.required')
    .trim()
    .min(3, 'validation.tooShort')
    .max(120, 'validation.tooLong'),
  description: text(4000),
  /** „Kannst du noch damit arbeiten?“ */
  canStillWork: z
    .boolean()
    .nullish()
    .transform((v) => v ?? null),
});
export type CreateTicketInput = z.output<typeof createTicketSchema>;

export const ticketListQuerySchema = z.object({
  group: z.enum(['open', 'done', 'all']).default('open'),
  /** Nur Tickets, die mir zugewiesen sind (Personal). */
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  deviceId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => [25, 50, 100].includes(n))
    .default(25),
});
export type TicketListQuery = z.output<typeof ticketListQuerySchema>;

export const ticketCommentSchema = z.object({
  body: z
    .string('validation.required')
    .trim()
    .min(1, 'validation.required')
    .max(4000, 'validation.tooLong'),
  /** Interne Notiz, nur für das Personal sichtbar. */
  internal: z.boolean().default(false),
});
export type TicketCommentInput = z.output<typeof ticketCommentSchema>;

const version = z.number().int().min(0);
const comment = text(4000);

/** Was nach der Reparatur mit dem Gerät passiert. */
export const REPAIR_OUTCOMES = ['available', 'defective'] as const;
export type RepairOutcome = (typeof REPAIR_OUTCOMES)[number];

/** Ein Schritt im Ticket; welche erlaubt sind, liefert die API in `actions`. */
export const ticketActionSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('triage'),
    version,
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assigneeMembershipId: z.uuid().nullish(),
    comment,
  }),
  z.object({
    event: z.literal('start_repair'),
    version,
    externalVendor: text(200),
    externalReference: text(200),
    comment,
  }),
  z.object({
    event: z.literal('wait'),
    version,
    waitingReason: z.enum(TICKET_WAITING_REASONS, 'validation.required'),
    comment,
  }),
  z.object({ event: z.literal('resume_review'), version, comment }),
  z.object({ event: z.literal('resume_repair'), version, comment }),
  z.object({
    event: z.literal('resolve'),
    version,
    comment,
    /** Nur aus der Reparatur: Ist das Gerät wieder einsatzbereit? */
    repairOutcome: z.enum(REPAIR_OUTCOMES).default('available'),
    damageCause: z.enum(DAMAGE_CAUSES).nullish(),
    costCents: z.number().int().min(0).max(10_000_000).nullish(),
    isWarrantyCase: z.boolean().nullish(),
  }),
  z.object({ event: z.literal('close'), version, comment }),
  z.object({
    event: z.literal('reopen'),
    version,
    comment: z
      .string('validation.required')
      .trim()
      .min(1, 'validation.required')
      .max(4000, 'validation.tooLong'),
  }),
  z.object({
    event: z.literal('dismiss'),
    version,
    comment: z
      .string('validation.required')
      .trim()
      .min(1, 'validation.required')
      .max(4000, 'validation.tooLong'),
  }),
]);
export type TicketActionInput = z.output<typeof ticketActionSchema>;
export type TicketAction = TicketActionInput['event'];
export const TICKET_ACTIONS: readonly TicketAction[] = [
  'triage',
  'start_repair',
  'wait',
  'resume_review',
  'resume_repair',
  'resolve',
  'close',
  'reopen',
  'dismiss',
];

/** „12,50 €“ → 1250. Leer → null. */
export function parseEuroToCents(value: string): number | null {
  const v = value.trim().replace(/\s|€/g, '');
  if (!v) return null;
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(v)) return Number.NaN;
  return Math.round(Number.parseFloat(v.replace(',', '.')) * 100);
}
