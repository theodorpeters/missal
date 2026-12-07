import {
  can,
  deserializePermissions,
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  permissionsFor,
  serializePermissions,
  supportPermissions,
  type Permission,
  type Scope,
} from './permissions';
import { requiresTwoFactor, type SchoolRole } from './roles';

/**
 * Die Berechtigungsmatrix aus dem Entwurfsdokument, Zeile für Zeile.
 * Spalten: Schul-Admin, Geräteausgabe, Lehrkraft, Schüler/in, Erziehungsberechtigte.
 * Werte: S = Schule, K = Klasse, E = eigene, Ki = Kinder, E+Ki, - = nein.
 */
type Cell = 'S' | 'K' | 'E' | 'Ki' | 'E+Ki' | '-';
const MATRIX: Record<
  Exclude<Permission, (typeof PLATFORM_PERMISSIONS)[number]>,
  [Cell, Cell, Cell, Cell, Cell]
> = {
  'school.settings.manage': ['S', '-', '-', '-', '-'],
  'support.grant': ['S', '-', '-', '-', '-'],
  'audit.view': ['S', '-', '-', '-', '-'],
  'report.export': ['S', '-', '-', '-', '-'],
  'user.view': ['S', 'S', 'S', 'E', 'E+Ki'],
  'user.invite': ['S', '-', 'K', '-', '-'],
  'user.create_without_email': ['S', '-', 'K', '-', '-'],
  'user.import': ['S', '-', '-', '-', '-'],
  'user.roles.manage': ['S', '-', '-', '-', '-'],
  'user.rectify': ['S', '-', '-', '-', '-'],
  'user.export_own': ['E', 'E', 'E', 'E', 'E'],
  'class.manage': ['S', '-', '-', '-', '-'],
  'guardian.manage': ['S', '-', '-', '-', '-'],
  'device.view': ['S', 'S', 'S', 'E', 'Ki'],
  'device.manage': ['S', '-', '-', '-', '-'],
  'device.import_export': ['S', '-', '-', '-', '-'],
  'device.labels.print': ['S', 'S', '-', '-', '-'],
  'device_set.manage': ['S', 'S', '-', '-', '-'],
  'loan.request': ['S', '-', 'E', 'E', '-'],
  'loan.view': ['S', 'S', 'S', 'E', 'Ki'],
  'loan.approve': ['S', '-', '-', '-', '-'],
  'loan.assign_device': ['S', 'S', '-', '-', '-'],
  'loan.handover': ['S', 'S', '-', '-', '-'],
  'loan.extend': ['S', '-', '-', '-', '-'],
  'loan.close': ['S', 'S', '-', '-', '-'],
  'loan.cancel': ['S', '-', 'E', 'E', '-'],
  'agreement.sign': ['S', '-', 'E', 'E', 'Ki'],
  'agreement.upload_paper': ['S', 'S', '-', '-', '-'],
  'agreement.template.manage': ['S', '-', '-', '-', '-'],
  'slot.manage': ['S', '-', '-', '-', '-'],
  'appointment.book': ['S', 'S', 'E', 'E', '-'],
  'appointment.day_list': ['S', 'S', '-', '-', '-'],
  'appointment.attendance': ['S', 'S', '-', '-', '-'],
  'ticket.create': ['S', 'S', 'S', 'E', '-'],
  'ticket.view': ['S', 'S', 'S', 'E', '-'],
  'ticket.reply': ['S', 'S', 'S', 'E', '-'],
  'ticket.internal': ['S', 'S', '-', '-', '-'],
  'ticket.manage': ['S', 'S', '-', '-', '-'],
  'ticket.damage_cause': ['S', '-', '-', '-', '-'],
  'ticket.dismiss': ['S', '-', '-', '-', '-'],
  'dashboard.view': ['S', 'S', 'E', 'E', 'E'],
};

const ROLES: SchoolRole[] = [
  'school_admin',
  'device_issuer',
  'teacher',
  'student',
  'guardian',
];
const CELL_SCOPES: Record<Cell, Scope[]> = {
  S: ['school'],
  K: ['class'],
  E: ['own'],
  Ki: ['children'],
  'E+Ki': ['children', 'own'],
  '-': [],
};

describe('Berechtigungsmatrix', () => {
  for (const [permission, cells] of Object.entries(MATRIX) as [
    Permission,
    Cell[],
  ][]) {
    ROLES.forEach((role, index) => {
      const cell = cells[index] ?? '-';
      it(`${role} → ${permission} = ${cell}`, () => {
        const granted = permissionsFor([role]).get(permission);
        expect([...(granted ?? [])].sort()).toEqual(CELL_SCOPES[cell]);
      });
    });
  }

  it('deckt jede Schul-Berechtigung ab', () => {
    const schoolPermissions = PERMISSIONS.filter(
      (p) => !PLATFORM_PERMISSIONS.includes(p),
    );
    expect(Object.keys(MATRIX).sort()).toEqual([...schoolPermissions].sort());
  });

  it('gibt Schulrollen keine Plattform-Berechtigungen', () => {
    const all = permissionsFor(ROLES);
    for (const p of PLATFORM_PERMISSIONS) expect(can(all, p)).toBe(false);
  });
});

describe('permissionsFor', () => {
  it('summiert mehrere Rollen', () => {
    const perms = permissionsFor(['teacher', 'device_issuer']);
    expect(can(perms, 'loan.handover')).toBe(true);
    expect(can(perms, 'user.invite', 'class')).toBe(true);
    expect([...(perms.get('user.view') ?? [])].sort()).toEqual(['school']);
  });

  it('beschränkt Lehrkräfte auf ihre Klassen, wenn die Schule das einstellt', () => {
    const wide = permissionsFor(['teacher']);
    expect(can(wide, 'loan.view', 'school')).toBe(true);
    const narrow = permissionsFor(['teacher'], { teacherScope: 'class' });
    for (const p of [
      'user.view',
      'device.view',
      'loan.view',
      'ticket.create',
      'ticket.view',
      'ticket.reply',
    ] as const) {
      expect(can(narrow, p, 'school')).toBe(false);
      expect(can(narrow, p, 'class')).toBe(true);
    }
    expect(can(narrow, 'user.invite', 'class')).toBe(true);
    // Andere Rollen bleiben unberührt.
    const both = permissionsFor(['teacher', 'device_issuer'], {
      teacherScope: 'class',
    });
    expect(can(both, 'loan.view', 'school')).toBe(true);
  });

  it('lässt die Schule zusätzliche Genehmigende festlegen', () => {
    expect(can(permissionsFor(['device_issuer']), 'loan.approve')).toBe(false);
    const issuer = permissionsFor(['device_issuer'], {
      approverRoles: ['school_admin', 'device_issuer'],
    });
    expect(can(issuer, 'loan.approve', 'school')).toBe(true);
    const teacher = permissionsFor(['teacher'], { approverRoles: ['teacher'] });
    expect(can(teacher, 'loan.approve', 'class')).toBe(true);
    expect(can(teacher, 'loan.approve', 'school')).toBe(false);
  });
});

describe('can', () => {
  const perms = permissionsFor(['teacher'], { teacherScope: 'class' });
  it('prüft ohne Umfang nur, ob die Berechtigung existiert', () => {
    expect(can(perms, 'ticket.view')).toBe(true);
    expect(can(perms, 'device.manage')).toBe(false);
  });
  it('prüft den Umfang', () => {
    expect(can(perms, 'ticket.view', 'class')).toBe(true);
    expect(can(perms, 'ticket.view', 'school')).toBe(false);
  });
  it('lässt `school` jeden Umfang abdecken', () => {
    const admin = permissionsFor(['school_admin']);
    expect(can(admin, 'ticket.view', 'own')).toBe(true);
    expect(can(admin, 'ticket.view', 'class')).toBe(true);
  });
});

describe('Support-Zugriff', () => {
  it('ist nur lesend', () => {
    const perms = supportPermissions();
    expect(can(perms, 'loan.view')).toBe(true);
    for (const p of [
      'loan.approve',
      'device.manage',
      'ticket.manage',
      'user.invite',
    ] as Permission[]) {
      expect(can(perms, p)).toBe(false);
    }
  });
});

describe('Serialisierung', () => {
  it('übersteht den Weg über JSON', () => {
    const perms = permissionsFor(['guardian']);
    const back = deserializePermissions(
      JSON.parse(JSON.stringify(serializePermissions(perms))),
    );
    expect(can(back, 'agreement.sign', 'children')).toBe(true);
    expect(can(back, 'agreement.sign', 'own')).toBe(false);
  });
});

describe('requiresTwoFactor', () => {
  it('verlangt 2FA für Schul- und Plattform-Admins', () => {
    expect(requiresTwoFactor(['school_admin'], false)).toBe(true);
    expect(requiresTwoFactor(['student'], true)).toBe(true);
    expect(requiresTwoFactor(['teacher', 'device_issuer'], false)).toBe(false);
  });
});
