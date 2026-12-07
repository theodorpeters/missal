import type { SchoolRole } from './roles';

/**
 * Alle Berechtigungen. Im Code wird immer eine Berechtigung geprüft,
 * nie ein Rollenname: `can(ctx, 'loan.approve')`.
 */
export const PERMISSIONS = [
  // Plattform
  'school.create',
  'school.invite_admin',
  'platform.status.view',
  // Schule
  'school.settings.manage',
  'support.grant',
  'audit.view',
  'report.export',
  // Personen und Klassen
  'user.view',
  'user.invite',
  'user.create_without_email',
  'user.import',
  'user.roles.manage',
  'user.rectify',
  'user.export_own',
  'class.manage',
  'guardian.manage',
  // Inventar
  'device.view',
  'device.manage',
  'device.import_export',
  'device.labels.print',
  'device_set.manage',
  // Ausleihe und Verträge
  'loan.request',
  'loan.view',
  'loan.approve',
  'loan.assign_device',
  'loan.handover',
  'loan.extend',
  'loan.close',
  'loan.cancel',
  'agreement.sign',
  'agreement.upload_paper',
  'agreement.template.manage',
  // Termine
  'slot.manage',
  'appointment.book',
  'appointment.day_list',
  'appointment.attendance',
  // Tickets
  'ticket.create',
  'ticket.view',
  'ticket.reply',
  'ticket.internal',
  'ticket.manage',
  'ticket.damage_cause',
  'ticket.dismiss',
  // Startseite
  'dashboard.view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Umfang einer Berechtigung:
 * - `school`: die ganze Schule
 * - `class`: eigene Klassen (Lehrkraft)
 * - `children`: eigene Kinder (Erziehungsberechtigte)
 * - `own`: nur eigene Datensätze
 */
export type Scope = 'school' | 'class' | 'children' | 'own';

export type PermissionGrant = Partial<Record<Permission, readonly Scope[]>>;

const S: readonly Scope[] = ['school'];
const K: readonly Scope[] = ['class'];
const E: readonly Scope[] = ['own'];
const KI: readonly Scope[] = ['children'];
const E_KI: readonly Scope[] = ['own', 'children'];

/** Berechtigungen, die nur Plattform-Admins haben. Sie gelten außerhalb jeder Schule. */
export const PLATFORM_PERMISSIONS: readonly Permission[] = [
  'school.create',
  'school.invite_admin',
  'platform.status.view',
];

/**
 * Was ein Plattform-Admin während einer aktiven Support-Freigabe sieht: nur lesen.
 */
export const SUPPORT_READ_PERMISSIONS: PermissionGrant = {
  'audit.view': S,
  'user.view': S,
  'device.view': S,
  'loan.view': S,
  'ticket.view': S,
  'ticket.internal': S,
  'dashboard.view': S,
};

const SCHOOL_ADMIN: PermissionGrant = Object.fromEntries(
  PERMISSIONS.filter((p) => !PLATFORM_PERMISSIONS.includes(p)).map((p) => [
    p,
    p === 'user.export_own' ? E : S,
  ]),
) as PermissionGrant;

/**
 * Rolle → Berechtigungen mit Umfang. Quelle: Berechtigungsmatrix im Entwurfsdokument.
 * Offene Punkte (Rückfrage 6) sind hier bewusst eng gefasst: Die Geräteausgabe legt
 * keine Konten an, genehmigt nur, wenn die Schule es einstellt.
 */
export const ROLE_PERMISSIONS: Record<SchoolRole, PermissionGrant> = {
  school_admin: SCHOOL_ADMIN,
  device_issuer: {
    'user.view': S,
    'user.export_own': E,
    'device.view': S,
    'device.labels.print': S,
    'device_set.manage': S,
    'loan.view': S,
    'loan.assign_device': S,
    'loan.handover': S,
    'loan.close': S,
    'agreement.upload_paper': S,
    'appointment.book': S,
    'appointment.day_list': S,
    'appointment.attendance': S,
    'ticket.create': S,
    'ticket.view': S,
    'ticket.reply': S,
    'ticket.internal': S,
    'ticket.manage': S,
    'dashboard.view': S,
  },
  teacher: {
    'user.view': S,
    'user.invite': K,
    'user.create_without_email': K,
    'user.export_own': E,
    'device.view': S,
    'loan.request': E,
    'loan.view': S,
    'loan.cancel': E,
    'agreement.sign': E,
    'appointment.book': E,
    'ticket.create': S,
    'ticket.view': S,
    'ticket.reply': S,
    'dashboard.view': E,
  },
  student: {
    'user.view': E,
    'user.export_own': E,
    'device.view': E,
    'loan.request': E,
    'loan.view': E,
    'loan.cancel': E,
    'agreement.sign': E,
    'appointment.book': E,
    'ticket.create': E,
    'ticket.view': E,
    'ticket.reply': E,
    'dashboard.view': E,
  },
  guardian: {
    'user.view': E_KI,
    'user.export_own': E,
    'device.view': KI,
    'loan.view': KI,
    'agreement.sign': KI,
    'dashboard.view': E,
  },
};

/** Was Lehrkräfte sehen: die ganze Schule (Standard) oder nur ihre Klassen. */
export const TEACHER_SCOPES = ['school', 'class'] as const;
export type TeacherScope = (typeof TEACHER_SCOPES)[number];

/** Diese Berechtigungen der Lehrkraft gelten mit `teacherScope: 'class'` nur für eigene Klassen. */
const TEACHER_WIDE: readonly Permission[] = [
  'user.view',
  'device.view',
  'loan.view',
  'ticket.create',
  'ticket.view',
  'ticket.reply',
];

const TEACHER_CLASS_ONLY: PermissionGrant = Object.fromEntries(
  Object.entries(ROLE_PERMISSIONS.teacher).map(([p, scopes]) => [
    p,
    TEACHER_WIDE.includes(p as Permission) ? K : scopes,
  ]),
) as PermissionGrant;

/** Einstellbar pro Schule. */
export interface PermissionSettings {
  /** Wer darf Ausleihen genehmigen? (Teil A, 5.2) */
  approverRoles?: ReadonlyArray<'school_admin' | 'device_issuer' | 'teacher'>;
  /** Sehen Lehrkräfte die ganze Schule oder nur ihre Klassen? Standard: ganze Schule. */
  teacherScope?: TeacherScope;
}

export type PermissionSet = ReadonlyMap<Permission, ReadonlySet<Scope>>;

function addGrant(
  target: Map<Permission, Set<Scope>>,
  grant: PermissionGrant,
): void {
  for (const [permission, scopes] of Object.entries(grant) as [
    Permission,
    readonly Scope[],
  ][]) {
    const current = target.get(permission) ?? new Set<Scope>();
    for (const scope of scopes) current.add(scope);
    target.set(permission, current);
  }
}

/**
 * Berechnet die Berechtigungen einer Mitgliedschaft aus ihren Rollen.
 * Mehrere Rollen ergeben die Summe ihrer Berechtigungen.
 */
export function permissionsFor(
  roles: readonly SchoolRole[],
  settings: PermissionSettings = {},
): PermissionSet {
  const result = new Map<Permission, Set<Scope>>();
  for (const role of roles) {
    addGrant(
      result,
      role === 'teacher' && settings.teacherScope === 'class'
        ? TEACHER_CLASS_ONLY
        : ROLE_PERMISSIONS[role],
    );
  }

  const approvers = settings.approverRoles ?? ['school_admin'];
  if (roles.includes('device_issuer') && approvers.includes('device_issuer')) {
    addGrant(result, { 'loan.approve': S });
  }
  if (roles.includes('teacher') && approvers.includes('teacher')) {
    addGrant(result, { 'loan.approve': K });
  }
  return result;
}

export function supportPermissions(): PermissionSet {
  const result = new Map<Permission, Set<Scope>>();
  addGrant(result, SUPPORT_READ_PERMISSIONS);
  return result;
}

/**
 * Hat die Person die Berechtigung überhaupt (in irgendeinem Umfang)?
 * Mit `scope` wird zusätzlich geprüft, ob der Umfang reicht.
 * `school` deckt jeden anderen Umfang ab.
 */
export function can(
  permissions: PermissionSet,
  permission: Permission,
  scope?: Scope,
): boolean {
  const scopes = permissions.get(permission);
  if (!scopes || scopes.size === 0) return false;
  if (!scope) return true;
  return scopes.has('school') || scopes.has(scope);
}

/** Für die Übertragung ans Frontend (Map/Set sind nicht JSON-fähig). */
export function serializePermissions(
  permissions: PermissionSet,
): Partial<Record<Permission, Scope[]>> {
  const out: Partial<Record<Permission, Scope[]>> = {};
  for (const [permission, scopes] of permissions)
    out[permission] = [...scopes].sort();
  return out;
}

export function deserializePermissions(
  data: Partial<Record<Permission, Scope[]>>,
): PermissionSet {
  const result = new Map<Permission, Set<Scope>>();
  for (const [permission, scopes] of Object.entries(data) as [
    Permission,
    Scope[],
  ][]) {
    result.set(permission, new Set(scopes));
  }
  return result;
}
