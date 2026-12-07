import type {
  AccessoryStatus,
  AccessoryType,
  DeviceCondition,
  DeviceCsvColumn,
  DeviceImportLine,
  DeviceSetKind,
  DeviceType,
  ManualDeviceEvent,
} from './inventory';
import type { LoanKind, LoanStatusGroup } from './loans';
import type {
  AppointmentState,
  DeviceState,
  LoanEvent,
  LoanState,
  TicketState,
} from './machines';
import type { Permission, Scope } from './permissions';
import type { AppointmentPurpose, Weekday } from './appointments';
import type { ClassStaffKind } from './classes';
import type { SchoolSettings } from './schemas';
import type { SchoolRole } from './roles';
import type {
  DamageCause,
  TicketAction,
  TicketCategory,
  TicketPriority,
  TicketWaitingReason,
} from './tickets';

/**
 * Fehlercodes, die die API zurückgibt. Das Frontend übersetzt sie über
 * `errors.<CODE>` in den i18n-Dateien.
 */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'CONFLICT',
  'NO_SCHOOL_SELECTED',
  'NOT_A_MEMBER',
  'TWO_FACTOR_REQUIRED',
  'PASSWORD_CHANGE_REQUIRED',
  'ACCOUNT_LOCKED',
  'INVITATION_INVALID',
  'INVITATION_EMAIL_MISMATCH',
  'USERNAME_TAKEN',
  'EMAIL_TAKEN',
  'SLUG_TAKEN',
  'INVENTORY_NUMBER_TAKEN',
  'SERIAL_NUMBER_TAKEN',
  'IN_USE',
  'STALE',
  'DEVICE_UNAVAILABLE',
  'DEVICE_ON_LOAN',
  'SLOT_FULL',
  'TOO_LATE',
  'OPEN_LOANS',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  code: ErrorCode;
  /** Nur bei VALIDATION_FAILED: Feld → i18n-Schlüssel */
  fields?: Record<string, string>;
  requestId?: string;
}

/** Header, mit dem das Frontend die gewählte Schule mitschickt. */
export const SCHOOL_HEADER = 'x-missal-school';

export interface MembershipInfo {
  schoolId: string;
  schoolName: string;
  schoolSlug: string;
  roles: SchoolRole[];
}

export interface MeResponse {
  user: {
    id: string;
    givenName: string;
    familyName: string;
    email: string | null;
    username: string | null;
    locale: 'de' | 'en';
    isPlatformAdmin: boolean;
    twoFactorEnabled: boolean;
    mustChangePassword: boolean;
  };
  memberships: MembershipInfo[];
  /** Muss die Person 2FA einrichten, bevor sie weiterarbeiten darf? */
  twoFactorSetupRequired: boolean;
}

export interface SchoolContextResponse {
  school: { id: string; name: string; slug: string };
  roles: SchoolRole[];
  permissions: Partial<Record<Permission, Scope[]>>;
  supportAccess: boolean;
}

export interface DashboardCard {
  key: string;
  count: number | null;
  link: string | null;
}

export interface DashboardResponse {
  cards: DashboardCard[];
  nextSteps: string[];
}

export interface InvitationPreview {
  schoolName: string;
  roles: SchoolRole[];
  email: string | null;
  expiresAt: string;
}

export interface CreatedInvitation {
  id: string;
  url: string;
  expiresAt: string;
}

export interface CreatedAccountWithoutEmail {
  userId: string;
  schoolSlug: string;
  username: string;
  startPassword: string;
  loginUrl: string;
}

export interface PlatformSchool {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  status: 'active' | 'suspended';
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Inventar

export interface LocationItem {
  id: string;
  name: string;
  description: string | null;
  deviceCount: number;
  archived: boolean;
}

export interface DeviceModelItem {
  id: string;
  manufacturer: string;
  name: string;
  type: DeviceType;
  summary: string | null;
  deviceCount: number;
}

export interface DeviceListItem {
  id: string;
  inventoryNumber: string;
  serialNumber: string;
  status: DeviceState;
  condition: DeviceCondition;
  model: { id: string; manufacturer: string; name: string; type: DeviceType };
  location: { id: string; name: string } | null;
  /** Gerätesatz (Koffer, Ladewagen, Klassensatz), zu dem das Gerät gehört. */
  set: { id: string; name: string } | null;
  warrantyUntil: string | null;
}

export interface DeviceSetListItem {
  id: string;
  name: string;
  kind: DeviceSetKind;
  location: { id: string; name: string } | null;
  deviceCount: number;
  /** Davon gerade verfügbar (ausleihbar). */
  availableCount: number;
}

export interface DeviceSetDetail extends DeviceSetListItem {
  devices: DeviceListItem[];
}

export interface DeviceListResponse {
  items: DeviceListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Anzahl je Status über alle Seiten (für die Filterchips). */
  statusCounts: Partial<Record<DeviceState, number>>;
}

export interface AccessoryItem {
  id: string;
  type: AccessoryType;
  label: string | null;
  serialNumber: string | null;
  status: AccessoryStatus;
}

export interface DeviceHistoryEntry {
  id: string;
  at: string;
  action: string;
  /** Anzeigename der handelnden Person oder null bei System/Support. */
  actor: string | null;
  actorKind: 'user' | 'system' | 'platform_support';
  /** Geänderte Felder (nur für Bearbeitungen) */
  changes: { field: string; from: unknown; to: unknown }[];
}

export interface DeviceDetail extends DeviceListItem {
  qrToken: string;
  qrUrl: string;
  purchasedOn: string | null;
  mdmId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  accessories: AccessoryItem[];
  /** Offene Ausleihe, zu der das Gerät gerade gehört (reserviert oder verliehen). */
  currentLoan: { id: string; borrower: string; dueOn: string | null } | null;
  /** Statuswechsel, die die anfragende Person jetzt auslösen darf. */
  events: ManualDeviceEvent[];
  history: DeviceHistoryEntry[];
}

export interface DeviceImportResult {
  missingColumns: DeviceCsvColumn[];
  lines: DeviceImportLine[];
  /** Neu anzulegende Modelle und Standorte (Hersteller + Modell bzw. Name). */
  newModels: string[];
  newLocations: string[];
  valid: number;
  invalid: number;
  /** Nur nach dem echten Import gesetzt. */
  imported: number | null;
}

export interface DeviceLabel {
  id: string;
  inventoryNumber: string;
  model: string;
  qrUrl: string;
}

/** Öffentliche Antwort auf einen QR-Scan: nur die Schule, kein Gerät. */
export interface QrResolveResponse {
  schoolId: string;
  schoolName: string;
}

// ---------------------------------------------------------------------------
// Ausleihe

export interface LoanPerson {
  membershipId: string;
  name: string;
}

export interface LoanDevice {
  id: string;
  inventoryNumber: string;
  model: string;
  type: DeviceType;
  /** Gerätesatz, aus dem das Gerät stammt. */
  set: { id: string; name: string } | null;
  /** Noch beim Ausleihenden (nicht zurückgegeben). */
  open: boolean;
}

export interface LoanListItem {
  id: string;
  status: LoanState;
  kind: LoanKind;
  borrower: LoanPerson;
  devices: LoanDevice[];
  requestedDeviceType: DeviceType | null;
  startsOn: string | null;
  dueOn: string | null;
  /** Fälligkeit überschritten, auch wenn der tägliche Lauf den Status noch nicht gesetzt hat. */
  overdue: boolean;
  createdAt: string;
  version: number;
}

export interface LoanListResponse {
  items: LoanListItem[];
  total: number;
  page: number;
  pageSize: number;
  groupCounts: Record<LoanStatusGroup, number>;
}

export interface LoanHandover {
  id: string;
  kind: 'issue' | 'return';
  performedBy: string | null;
  performedAt: string;
  condition: DeviceCondition;
  checklist: {
    label: string;
    accessoryId?: string;
    checked: boolean;
    note?: string;
  }[];
  damageFound: boolean;
  notes: string | null;
}

/** Was die anfragende Person mit dieser Ausleihe jetzt tun darf. */
export type LoanAction = Exclude<
  LoanEvent,
  'signatures_complete' | 'mark_overdue' | 'assign_device'
>;

export interface LoanDetail extends LoanListItem {
  reason: string | null;
  requestedBy: LoanPerson;
  decidedBy: LoanPerson | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  activatedAt: string | null;
  returnedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  handovers: LoanHandover[];
  actions: LoanAction[];
  history: { id: string; at: string; action: string; actor: string | null }[];
  agreement: LoanAgreementInfo | null;
}

export interface LoanAgreementSigner {
  role: 'borrower' | 'guardian';
  /** Wer unterschrieben hat; null, solange es fehlt. */
  name: string | null;
  signedAt: string | null;
  method: 'drawn' | 'paper_scan' | null;
  /** Über einen Link ohne Konto unterschrieben. */
  viaLink: boolean;
}

export interface SigningLinkInfo {
  id: string;
  name: string;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedSigningLink {
  link: SigningLinkInfo;
  /** Nur jetzt sichtbar; gespeichert wird nur der Hash. */
  url: string;
  /** Ob der Link per E-Mail verschickt wurde. */
  mailed: boolean;
}

/** Was die Seite zum Unterschreiben ohne Anmeldung zeigt. */
export interface LinkSigningView {
  school: string;
  title: string;
  text: string;
  contentSha256: string;
  /** Für wen der Vertrag ist (das Kind). */
  borrowerName: string;
  /** Für wen der Link erstellt wurde. */
  recipientName: string;
  expiresAt: string;
}

export interface LoanAgreementInfo {
  id: string;
  status: 'pending_signatures' | 'completed' | 'voided';
  title: string;
  /** Ausgefüllter Vertragstext (Markdown), genau so wird unterschrieben. */
  text: string;
  contentSha256: string;
  signers: LoanAgreementSigner[];
  /** Die angemeldete Person kann jetzt selbst unterschreiben. */
  canSign: boolean;
  /** Geräteausgabe: unterschriebenen Papiervertrag als Scan hochladen. */
  canUploadScan: boolean;
  /** Auf Papier unterschrieben: wer den Scan hochgeladen hat. */
  paper: { checkedBy: string; at: string } | null;
  /** Vor Ort unterschreiben lassen (Geräteausgabe): wer kommt dafür infrage? */
  inPerson: {
    membershipId: string;
    name: string;
    role: 'borrower' | 'guardian';
  }[];
  /** Geräteausgabe: Link für Eltern ohne Konto erstellen (fehlt die Unterschrift der Eltern). */
  canCreateLink: boolean;
  /** Erstellte Links (nur für die Geräteausgabe). */
  links: SigningLinkInfo[];
}

export interface AgreementTemplateInfo {
  id: string;
  version: number;
  title: string;
  bodyMarkdown: string;
  publishedAt: string | null;
}

export interface AgreementTemplateOverview {
  current: AgreementTemplateInfo | null;
  versions: {
    id: string;
    version: number;
    title: string;
    publishedAt: string | null;
    retiredAt: string | null;
  }[];
}

// ---------------------------------------------------------------------------
// Tickets (Problemmeldungen)

export interface TicketPerson {
  membershipId: string;
  name: string;
}

export interface TicketListItem {
  id: string;
  /** Lesbare Nummer pro Schule (#12). */
  number: number;
  title: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketState;
  device: { id: string; inventoryNumber: string; model: string } | null;
  reporter: TicketPerson;
  assignee: TicketPerson | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface TicketListResponse {
  items: TicketListItem[];
  total: number;
  page: number;
  pageSize: number;
  groupCounts: Record<'open' | 'done' | 'all', number>;
}

export interface TicketComment {
  id: string;
  /** null = Systemnachricht (z. B. Statuswechsel). */
  author: TicketPerson | null;
  body: string;
  internal: boolean;
  createdAt: string;
}

export interface TicketPhoto {
  id: string;
  fileName: string;
  createdAt: string;
}

export interface TicketDetail extends TicketListItem {
  description: string | null;
  canStillWork: boolean | null;
  waitingReason: TicketWaitingReason | null;
  damageCause: DamageCause | null;
  externalVendor: string | null;
  externalReference: string | null;
  costCents: number | null;
  isWarrantyCase: boolean | null;
  resolvedAt: string | null;
  closedAt: string | null;
  loanId: string | null;
  comments: TicketComment[];
  photos: TicketPhoto[];
  /** Schritte, die die angemeldete Person jetzt auslösen darf. */
  actions: TicketAction[];
  can: {
    comment: boolean;
    internal: boolean;
    addPhoto: boolean;
    damageCause: boolean;
  };
  /** Personal, dem das Ticket zugewiesen werden kann (nur für `ticket.manage`). */
  staff: TicketPerson[];
  /** Statuswechsel aus dem Audit-Log. */
  history: { id: string; at: string; action: string; actor: string | null }[];
}

/** Gerät, zu dem die angemeldete Person ein Problem melden darf. */
export interface ReportableDevice {
  id: string;
  inventoryNumber: string;
  model: string;
}

// ---------------------------------------------------------------------------
// Termine

export interface AppointmentLocation {
  id: string;
  name: string;
}

export interface AppointmentSlotItem {
  id: string;
  startsAt: string;
  endsAt: string;
  purpose: AppointmentPurpose;
  location: AppointmentLocation;
  capacity: number;
  /** Noch freie Plätze. */
  free: number;
}

export interface AppointmentItem {
  id: string;
  status: AppointmentState;
  purpose: AppointmentPurpose;
  startsAt: string;
  endsAt: string;
  location: AppointmentLocation;
  attendee: { membershipId: string; name: string };
  loanId: string | null;
  ticketId: string | null;
  /** Kurz, worum es geht: Inventarnummern oder Ticketnummer und Titel. */
  subject: string;
}

/** Wofür die angemeldete Person gerade einen Termin buchen kann. */
export interface AppointmentSubject {
  kind: 'loan' | 'ticket';
  id: string;
  purpose: AppointmentPurpose;
  subject: string;
}

export interface MyAppointmentsResponse {
  upcoming: AppointmentItem[];
  subjects: AppointmentSubject[];
}

export interface DayListSlot {
  id: string;
  startsAt: string;
  endsAt: string;
  purpose: AppointmentPurpose;
  location: AppointmentLocation;
  capacity: number;
  cancelled: boolean;
  appointments: AppointmentItem[];
}

export interface DayListResponse {
  date: string;
  slots: DayListSlot[];
}

export interface SeriesItem {
  id: string;
  purpose: AppointmentPurpose;
  location: AppointmentLocation;
  weekdays: Weekday[];
  startTime: string;
  durationMinutes: number;
  capacity: number;
  validFrom: string;
  validUntil: string | null;
}

export interface HolidayItem {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

export interface OfficeHoursResponse {
  series: SeriesItem[];
  holidays: HolidayItem[];
  canManageHolidays: boolean;
  locations: AppointmentLocation[];
}

// ---------------------------------------------------------------------------
// Klassen, Eltern, Einstellungen

export interface ClassStaffItem {
  membershipId: string;
  name: string;
  kind: ClassStaffKind;
}

export interface ClassListItem {
  id: string;
  name: string;
  schoolYear: string;
  archived: boolean;
  studentCount: number;
  staff: ClassStaffItem[];
}

export interface ClassStudent {
  membershipId: string;
  name: string;
  /** Benutzername bei Konten ohne E-Mail, sonst null. */
  username: string | null;
  requiresGuardianConsent: boolean;
  guardians: { membershipId: string; name: string }[];
}

export interface ClassDetail extends ClassListItem {
  students: ClassStudent[];
}

export interface ClassImportPreviewRow {
  line: number;
  givenName: string;
  familyName: string;
  className: string;
  email: string | null;
  minor: boolean;
  /** create = Konto ohne E-Mail, invite = Einladung per E-Mail, existing = schon in der Klasse. */
  action: 'create' | 'invite' | 'existing' | 'error';
  username: string | null;
  error: string | null;
}

export interface ClassImportPreview {
  rows: ClassImportPreviewRow[];
  newClasses: string[];
  counts: Record<'create' | 'invite' | 'existing' | 'error', number>;
}

export interface ClassImportResult {
  /** Neue Konten mit Startpasswort – wird nur dieses eine Mal angezeigt. */
  accounts: {
    name: string;
    className: string;
    username: string;
    startPassword: string;
  }[];
  invited: number;
  existing: number;
  classesCreated: number;
  loginUrl: string;
}

export interface SchoolSettingsResponse {
  name: string;
  settings: SchoolSettings;
}
