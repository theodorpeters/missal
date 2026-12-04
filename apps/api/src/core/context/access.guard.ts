import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  can,
  requiresTwoFactor,
  SCHOOL_HEADER,
  type Permission,
} from '@missal/domain';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from '../auth/auth.factory';
import { ApiException } from '../errors/api-exception';
import { ContextService } from './context.service';
import {
  ALLOW_DURING_SETUP,
  NO_SCHOOL,
  PERMISSION,
  PLATFORM_ONLY,
  PUBLIC,
} from './decorators';
import type { RequestWithContext, SessionUser } from './request-context';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ein globaler Guard für jede Route, in dieser Reihenfolge:
 * 1. Sitzung lesen (Better Auth). Ohne Sitzung nur @Public-Routen.
 * 2. Offene Pflichten: eigenes Passwort, 2FA für Admins (außer @AllowDuringSetup).
 * 3. Plattform-Routen: nur Plattform-Admins.
 * 4. Schulkontext aus dem Header x-missal-school, Mitgliedschaft prüfen.
 * 5. Berechtigung prüfen (@RequirePermission).
 *
 * Die Oberfläche blendet zusätzlich aus, was jemand nicht darf. Entscheidend ist
 * aber immer diese Prüfung auf dem Server.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService<Auth>,
    private readonly contexts: ContextService,
  ) {}

  private flag(key: string, ctx: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(key, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) ?? false
    );
  }

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const req = execution.switchToHttp().getRequest<RequestWithContext>();
    const isPublic = this.flag(PUBLIC, execution);

    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!session) {
      if (isPublic) return true;
      throw new ApiException('UNAUTHENTICATED');
    }
    const user = session.user as unknown as SessionUser;
    if (user.status !== 'active') throw new ApiException('UNAUTHENTICATED');
    const userCtx = { user, sessionId: session.session.id };
    req.missal = { user: userCtx };
    if (isPublic) return true;

    const duringSetup = this.flag(ALLOW_DURING_SETUP, execution);
    if (!duringSetup && user.mustChangePassword)
      throw new ApiException('PASSWORD_CHANGE_REQUIRED');

    if (this.flag(PLATFORM_ONLY, execution)) {
      if (!user.isPlatformAdmin) throw new ApiException('FORBIDDEN');
      if (!user.twoFactorEnabled) throw new ApiException('TWO_FACTOR_REQUIRED');
      return true;
    }
    if (this.flag(NO_SCHOOL, execution)) return true;

    const header = req.headers[SCHOOL_HEADER];
    const schoolId = Array.isArray(header) ? header[0] : header;
    if (!schoolId || !UUID.test(schoolId))
      throw new ApiException('NO_SCHOOL_SELECTED');

    const school = await this.contexts.resolve(userCtx, schoolId);
    if (
      !duringSetup &&
      requiresTwoFactor(school.roles, user.isPlatformAdmin) &&
      !user.twoFactorEnabled
    ) {
      throw new ApiException('TWO_FACTOR_REQUIRED');
    }

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION,
      [execution.getHandler(), execution.getClass()],
    );
    if (permission && !can(school.permissions, permission))
      throw new ApiException('FORBIDDEN');

    req.missal.school = school;
    return true;
  }
}
