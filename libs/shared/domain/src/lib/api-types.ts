import type { Permission, Scope } from './permissions';
import type { SchoolRole } from './roles';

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
