/**
 * Rollen innerhalb einer Schule. Eine Person kann mehrere Rollen haben.
 * Der Plattform-Admin ist keine Schulrolle, sondern ein Merkmal der Person
 * (`users.is_platform_admin`).
 */
export const SCHOOL_ROLES = [
  'school_admin',
  'device_issuer',
  'teacher',
  'student',
  'guardian',
] as const;

export type SchoolRole = (typeof SCHOOL_ROLES)[number];

export function isSchoolRole(value: unknown): value is SchoolRole {
  return (
    typeof value === 'string' &&
    (SCHOOL_ROLES as readonly string[]).includes(value)
  );
}

/**
 * Zwei-Faktor-Anmeldung ist Pflicht für Plattform-Admins und Schul-Admins
 * (Masterprompt, Abschnitt 2).
 */
export function requiresTwoFactor(
  roles: readonly SchoolRole[],
  isPlatformAdmin: boolean,
): boolean {
  return isPlatformAdmin || roles.includes('school_admin');
}
