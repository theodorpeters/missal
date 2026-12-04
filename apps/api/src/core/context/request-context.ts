import type { PermissionSet, SchoolRole } from '@missal/domain';

/** Die angemeldete Person, wie Better Auth sie liefert (mit unseren Zusatzfeldern). */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  givenName: string;
  familyName: string;
  username?: string | null;
  displayUsername?: string | null;
  locale: string;
  status: 'active' | 'locked' | 'deactivated';
  isPlatformAdmin: boolean;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
}

export interface UserContext {
  user: SessionUser;
  sessionId: string;
}

/** Kontext für Anfragen innerhalb einer Schule. */
export interface SchoolContext extends UserContext {
  school: {
    id: string;
    name: string;
    slug: string;
    settings: Record<string, unknown>;
  };
  /** Fehlt beim Support-Zugriff eines Plattform-Admins. */
  membershipId: string | null;
  roles: SchoolRole[];
  permissions: PermissionSet;
  /** Plattform-Admin mit Freigabe der Schule: nur lesend, im Audit-Log markiert. */
  supportAccess: boolean;
}

export type RequestWithContext = {
  missal?: { user?: UserContext; school?: SchoolContext };
  headers: Record<string, string | string[] | undefined>;
  id?: string;
};
