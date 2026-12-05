import { z } from 'zod';
import { DEVICE_CONDITIONS, DEVICE_TYPES, parseDateInput } from './inventory';
import { LOAN_STATES, type LoanState } from './machines';

/**
 * Ausleihe: Eingaberegeln und Gruppen für die Liste. Die Zustände und wer sie
 * wechseln darf, stehen im Automaten `loanMachine` (machines.ts).
 */

export const LOAN_KINDS = ['long_term', 'short_term'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];

/** Gruppen für die Reiter der Ausleihliste. */
export const LOAN_STATUS_GROUPS = {
  open: ['requested', 'approved', 'awaiting_signature', 'ready_for_pickup'],
  active: ['active', 'overdue'],
  returned: ['returned'],
  done: ['closed', 'rejected', 'cancelled'],
} as const satisfies Record<string, readonly LoanState[]>;
export type LoanStatusGroup = keyof typeof LOAN_STATUS_GROUPS;
export const LOAN_STATUS_GROUP_KEYS = Object.keys(
  LOAN_STATUS_GROUPS,
) as LoanStatusGroup[];

/** Ausleihen, deren Geräte noch nicht zurück sind. */
export const OPEN_LOAN_STATES: readonly LoanState[] = [
  'requested',
  'approved',
  'awaiting_signature',
  'ready_for_pickup',
  'active',
  'overdue',
];

const date = (message = 'validation.date') =>
  z.string().transform((v, ctx) => {
    const parsed = parseDateInput(v);
    if (!parsed) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return parsed;
  });
const optionalDate = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (v == null || v.trim() === '') return null;
    const parsed = parseDateInput(v);
    if (!parsed) {
      ctx.addIssue({ code: 'custom', message: 'validation.date' });
      return z.NEVER;
    }
    return parsed;
  });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .nullish()
    .transform((v) => (v ? v : null));

export const createLoanSchema = z
  .object({
    /** Fehlt: Die Person beantragt für sich selbst. */
    borrowerMembershipId: z
      .uuid('validation.invalid')
      .nullish()
      .transform((v) => v ?? null),
    kind: z.enum(LOAN_KINDS, 'validation.invalid'),
    requestedDeviceType: z
      .enum(DEVICE_TYPES, 'validation.invalid')
      .nullish()
      .transform((v) => v ?? null),
    reason: optionalText(500),
    startsOn: optionalDate,
    dueOn: optionalDate,
  })
  .refine((v) => v.kind !== 'short_term' || v.dueOn !== null, {
    message: 'validation.required',
    path: ['dueOn'],
  })
  .refine((v) => !v.startsOn || !v.dueOn || v.dueOn >= v.startsOn, {
    message: 'loans.validation.dueBeforeStart',
    path: ['dueOn'],
  });
export type CreateLoanInput = z.output<typeof createLoanSchema>;

/** Jede Statusänderung schickt die gesehene Version mit (optimistisches Sperren). */
const versioned = { version: z.number().int().min(0) };

export const decideLoanSchema = z.object({ ...versioned });
export const rejectLoanSchema = z.object({
  ...versioned,
  reason: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(500, 'validation.tooLong'),
});
export const cancelLoanSchema = z.object({
  ...versioned,
  reason: optionalText(500),
});

export const assignLoanSchema = z.object({
  ...versioned,
  deviceIds: z
    .array(z.uuid())
    .min(1, 'validation.required')
    // Ein ganzer Klassensatz soll in eine Ausleihe passen.
    .max(100, 'validation.tooLong')
    .refine((ids) => new Set(ids).size === ids.length, 'validation.invalid'),
});

export const handoverChecklistSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1).max(100),
      accessoryId: z.uuid().optional(),
      checked: z.boolean(),
      note: z.string().trim().max(200).optional(),
    }),
  )
  .max(50);

export const issueLoanSchema = z.object({
  ...versioned,
  condition: z.enum(DEVICE_CONDITIONS, 'validation.invalid'),
  checklist: handoverChecklistSchema.default([]),
  notes: optionalText(1000),
});

export const returnLoanSchema = z.object({
  ...versioned,
  condition: z.enum(DEVICE_CONDITIONS, 'validation.invalid'),
  checklist: handoverChecklistSchema.default([]),
  damageFound: z.boolean().default(false),
  notes: optionalText(1000),
});

export const extendLoanSchema = z.object({ ...versioned, dueOn: date() });

export const loanListQuerySchema = z.object({
  group: z
    .enum(LOAN_STATUS_GROUP_KEYS as [LoanStatusGroup, ...LoanStatusGroup[]])
    .default('open'),
  status: z.enum(LOAN_STATES).optional(),
  borrowerMembershipId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => [25, 50, 100].includes(n))
    .default(25),
});
export type LoanListQuery = z.output<typeof loanListQuerySchema>;

/** Heutiges Datum in Berlin als `JJJJ-MM-TT` (für Fristen). */
/** JJJJ-MM-TT → TT.MM.JJJJ (Anzeige, E-Mails, Verträge). */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function todayInBerlin(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Ist die Rückgabe überfällig? Der Fälligkeitstag selbst zählt noch nicht. */
export function isOverdue(
  dueOn: string | null,
  today = todayInBerlin(),
): boolean {
  return dueOn !== null && dueOn < today;
}
