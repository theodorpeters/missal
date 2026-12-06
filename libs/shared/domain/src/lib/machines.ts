import { defineMachine } from './state-machine';

// ---------------------------------------------------------------------------
// Ausleihe
// ---------------------------------------------------------------------------
export const LOAN_STATES = [
  'requested',
  'rejected',
  'approved',
  'awaiting_signature',
  'ready_for_pickup',
  'active',
  'overdue',
  'returned',
  'closed',
  'cancelled',
] as const;
export type LoanState = (typeof LOAN_STATES)[number];
export type LoanEvent =
  | 'approve'
  | 'reject'
  | 'assign_device'
  | 'assign_device_without_agreement'
  | 'signatures_complete'
  | 'issue'
  | 'mark_overdue'
  | 'extend'
  | 'return'
  | 'close'
  | 'cancel';

/**
 * Den Schadensfall bildet ein Ticket mit Bezug zur Ausleihe ab: `close` ist erst
 * erlaubt, wenn es gelöst ist (Bedingung im Service, nicht im Automaten).
 */
export const loanMachine = defineMachine<LoanState, LoanEvent>({
  name: 'loan',
  states: LOAN_STATES,
  initial: 'requested',
  final: ['rejected', 'closed', 'cancelled'],
  transitions: [
    {
      from: ['requested'],
      event: 'approve',
      to: 'approved',
      by: ['loan.approve'],
    },
    {
      from: ['requested'],
      event: 'reject',
      to: 'rejected',
      by: ['loan.approve'],
    },
    {
      from: ['approved'],
      event: 'assign_device',
      to: 'awaiting_signature',
      by: ['loan.assign_device'],
    },
    {
      from: ['approved'],
      event: 'assign_device_without_agreement',
      to: 'ready_for_pickup',
      by: ['loan.assign_device'],
    },
    {
      from: ['awaiting_signature'],
      event: 'signatures_complete',
      to: 'ready_for_pickup',
      by: ['system'],
    },
    {
      from: ['ready_for_pickup'],
      event: 'issue',
      to: 'active',
      by: ['loan.handover'],
    },
    { from: ['active'], event: 'mark_overdue', to: 'overdue', by: ['system'] },
    {
      from: ['active', 'overdue'],
      event: 'extend',
      to: 'active',
      by: ['loan.extend'],
    },
    {
      from: ['active', 'overdue'],
      event: 'return',
      to: 'returned',
      by: ['loan.handover'],
    },
    {
      from: ['returned'],
      event: 'close',
      to: 'closed',
      by: ['loan.close', 'system'],
    },
    {
      from: ['requested', 'approved', 'awaiting_signature', 'ready_for_pickup'],
      event: 'cancel',
      to: 'cancelled',
      by: ['loan.cancel', 'system'],
    },
  ],
});

// ---------------------------------------------------------------------------
// Ticket
// ---------------------------------------------------------------------------
export const TICKET_STATES = [
  'new',
  'in_review',
  'in_repair',
  'waiting',
  'resolved',
  'closed',
] as const;
export type TicketState = (typeof TICKET_STATES)[number];
export type TicketEvent =
  | 'triage'
  | 'resolve'
  | 'start_repair'
  | 'wait'
  | 'reporter_replied'
  | 'resume_review'
  | 'resume_repair'
  | 'close'
  | 'reopen'
  | 'dismiss';

/**
 * `closed` ist hier kein Endzustand, weil Tickets wieder geöffnet werden können.
 * Wer als meldende Person nur eigene Tickets schließen oder öffnen darf, prüft der
 * Service über den Umfang `own` der Berechtigung `ticket.reply`.
 */
export const ticketMachine = defineMachine<TicketState, TicketEvent>({
  name: 'ticket',
  states: TICKET_STATES,
  initial: 'new',
  final: [],
  transitions: [
    { from: ['new'], event: 'triage', to: 'in_review', by: ['ticket.manage'] },
    {
      from: ['new', 'in_review'],
      event: 'resolve',
      to: 'resolved',
      by: ['ticket.manage'],
    },
    {
      from: ['in_review'],
      event: 'start_repair',
      to: 'in_repair',
      by: ['ticket.manage'],
    },
    {
      from: ['in_review', 'in_repair'],
      event: 'wait',
      to: 'waiting',
      by: ['ticket.manage'],
    },
    {
      from: ['waiting'],
      event: 'reporter_replied',
      to: 'in_review',
      by: ['system'],
    },
    {
      from: ['waiting'],
      event: 'resume_review',
      to: 'in_review',
      by: ['ticket.manage'],
    },
    {
      from: ['waiting'],
      event: 'resume_repair',
      to: 'in_repair',
      by: ['ticket.manage'],
    },
    {
      from: ['in_repair'],
      event: 'resolve',
      to: 'resolved',
      by: ['ticket.manage'],
    },
    {
      from: ['resolved'],
      event: 'close',
      to: 'closed',
      by: ['ticket.manage', 'ticket.reply', 'system'],
    },
    {
      from: ['resolved'],
      event: 'reopen',
      to: 'in_review',
      by: ['ticket.manage', 'ticket.reply'],
    },
    {
      from: ['closed'],
      event: 'reopen',
      to: 'in_review',
      by: ['ticket.manage'],
    },
    {
      from: ['new', 'in_review', 'waiting'],
      event: 'dismiss',
      to: 'closed',
      by: ['ticket.dismiss'],
    },
  ],
});

// ---------------------------------------------------------------------------
// Termin
// ---------------------------------------------------------------------------
export const APPOINTMENT_STATES = [
  'booked',
  'completed',
  'no_show',
  'cancelled',
] as const;
export type AppointmentState = (typeof APPOINTMENT_STATES)[number];
export type AppointmentEvent =
  'reschedule' | 'cancel' | 'complete' | 'mark_no_show';

export const appointmentMachine = defineMachine<
  AppointmentState,
  AppointmentEvent
>({
  name: 'appointment',
  states: APPOINTMENT_STATES,
  initial: 'booked',
  final: ['completed', 'no_show', 'cancelled'],
  transitions: [
    {
      from: ['booked'],
      event: 'reschedule',
      to: 'booked',
      by: ['appointment.book'],
    },
    {
      from: ['booked'],
      event: 'cancel',
      to: 'cancelled',
      by: ['appointment.book', 'system'],
    },
    {
      from: ['booked'],
      event: 'complete',
      to: 'completed',
      by: ['appointment.attendance', 'system'],
    },
    {
      from: ['booked'],
      event: 'mark_no_show',
      to: 'no_show',
      by: ['appointment.attendance'],
    },
  ],
});

// ---------------------------------------------------------------------------
// Gerät (folgt den drei Automaten oben)
// ---------------------------------------------------------------------------
export const DEVICE_STATES = [
  'available',
  'reserved',
  'loaned',
  'in_repair',
  'defective',
  'lost',
  'retired',
] as const;
export type DeviceState = (typeof DEVICE_STATES)[number];
export type DeviceEvent =
  | 'reserve'
  | 'release'
  | 'issue'
  | 'return_ok'
  | 'return_damaged'
  | 'start_repair'
  | 'repair_done'
  | 'mark_defective'
  | 'mark_lost'
  | 'found'
  | 'retire';

export const deviceMachine = defineMachine<DeviceState, DeviceEvent>({
  name: 'device',
  states: DEVICE_STATES,
  initial: 'available',
  final: ['retired'],
  transitions: [
    { from: ['available'], event: 'reserve', to: 'reserved', by: ['system'] },
    { from: ['reserved'], event: 'release', to: 'available', by: ['system'] },
    {
      from: ['available', 'reserved'],
      event: 'issue',
      to: 'loaned',
      by: ['system'],
    },
    { from: ['loaned'], event: 'return_ok', to: 'available', by: ['system'] },
    {
      from: ['loaned'],
      event: 'return_damaged',
      to: 'defective',
      by: ['system'],
    },
    {
      from: ['available', 'loaned', 'defective'],
      event: 'start_repair',
      to: 'in_repair',
      by: ['system'],
    },
    {
      from: ['in_repair'],
      event: 'repair_done',
      to: 'available',
      by: ['system'],
    },
    {
      from: ['available', 'in_repair'],
      event: 'mark_defective',
      to: 'defective',
      by: ['device.manage', 'system'],
    },
    {
      from: ['available', 'loaned', 'reserved'],
      event: 'mark_lost',
      to: 'lost',
      by: ['system', 'device.manage'],
    },
    { from: ['lost'], event: 'found', to: 'available', by: ['device.manage'] },
    {
      from: ['available', 'defective', 'lost'],
      event: 'retire',
      to: 'retired',
      by: ['device.manage'],
    },
  ],
});
