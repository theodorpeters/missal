import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import type { Permission } from '@missal/domain';
import { ApiException } from '../errors/api-exception';
import type {
  RequestWithContext,
  SchoolContext,
  UserContext,
} from './request-context';

export const PUBLIC = 'missal:public';
export const NO_SCHOOL = 'missal:no-school';
export const ALLOW_DURING_SETUP = 'missal:allow-during-setup';
export const PLATFORM_ONLY = 'missal:platform-only';
export const PERMISSION = 'missal:permission';

/**
 * Standard für jede Route: angemeldet, Schule gewählt, Mitglied der Schule.
 * Abweichungen werden ausdrücklich markiert:
 */

/** Ohne Anmeldung erreichbar. Eine vorhandene Sitzung wird trotzdem gelesen. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Angemeldet, aber ohne Schulkontext (z. B. „Mein Konto“). */
export const NoSchool = () => SetMetadata(NO_SCHOOL, true);
/** Erreichbar, auch wenn noch 2FA oder ein Passwortwechsel aussteht. */
export const AllowDuringSetup = () => SetMetadata(ALLOW_DURING_SETUP, true);
/** Nur für Plattform-Admins mit aktiver Zwei-Faktor-Anmeldung, ohne Schulkontext. */
export const PlatformOnly = () => SetMetadata(PLATFORM_ONLY, true);
/** Verlangt eine Berechtigung in der gewählten Schule. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION, permission);

/** Schulkontext der Anfrage. Nur in Routen mit Schule verwenden. */
export const Ctx = createParamDecorator(
  (_: unknown, host: ExecutionContext): SchoolContext => {
    const ctx = host.switchToHttp().getRequest<RequestWithContext>()
      .missal?.school;
    if (!ctx) throw new ApiException('NO_SCHOOL_SELECTED');
    return ctx;
  },
);

/** Angemeldete Person. In @Public-Routen `undefined`, wenn niemand angemeldet ist. */
export const CurrentUser = createParamDecorator(
  (_: unknown, host: ExecutionContext): UserContext | undefined => {
    return host.switchToHttp().getRequest<RequestWithContext>().missal?.user;
  },
);
