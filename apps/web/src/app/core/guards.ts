import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import type { Permission, Scope } from '@missal/domain';
import { SessionStore } from './session.store';

/** Angemeldet? Sonst zur Anmeldung. */
export const signedInGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const me = await session.loadMe();
  return me ? true : router.createUrlTree(['/login']);
};

/** Offene Pflichten zuerst erledigen: Passwortwechsel, dann 2FA. */
export const dutiesDoneGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  await session.loadMe();
  const duty = session.pendingDuty();
  if (duty === 'password') return router.createUrlTree(['/password']);
  if (duty === 'two-factor') return router.createUrlTree(['/setup/two-factor']);
  return true;
};

/** Schule gewählt und Kontext geladen? Sonst Auswahl. Plattform-Admins ohne Schule → Plattform. */
export const schoolGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const me = await session.loadMe();
  if (!session.selectedSchoolId()) {
    if (me?.user.isPlatformAdmin && me.memberships.length === 0)
      return router.createUrlTree(['/platform']);
    return router.createUrlTree(['/select-school']);
  }
  if (!session.context()) await session.loadContext();
  return session.context() ? true : router.createUrlTree(['/select-school']);
};

export function permissionGuard(
  permission: Permission,
  scope?: Scope,
): CanActivateFn {
  return () => {
    const session = inject(SessionStore);
    return session.can(permission, scope)
      ? true
      : inject(Router).createUrlTree(['/']);
  };
}

export const platformGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const me = await session.loadMe();
  return me?.user.isPlatformAdmin ? true : inject(Router).createUrlTree(['/']);
};
