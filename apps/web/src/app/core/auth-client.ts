import { createAuthClient } from 'better-auth/client';
import {
  magicLinkClient,
  twoFactorClient,
  usernameClient,
} from 'better-auth/client/plugins';

/**
 * Better-Auth-Client für Anmeldung, Magic Link und Zwei-Faktor-Anmeldung.
 * Web-App und API laufen unter derselben Adresse, die Cookies gehen automatisch mit.
 */
export const authClient = createAuthClient({
  baseURL:
    typeof window === 'undefined'
      ? 'http://localhost:4200'
      : window.location.origin,
  basePath: '/api/auth',
  plugins: [usernameClient(), magicLinkClient(), twoFactorClient()],
});

export type AuthResult = {
  error: { status?: number; code?: string; message?: string } | null;
};

/** Übersetzt Fehler von Better Auth in i18n-Schlüssel. */
export function authErrorKey(result: AuthResult): string | null {
  const error = result.error;
  if (!error) return null;
  if (error.code === 'ACCOUNT_LOCKED') return 'errors.ACCOUNT_LOCKED';
  if (error.status === 429) return 'login.tooManyRequests';
  if (
    error.status === 401 ||
    error.code === 'INVALID_EMAIL_OR_PASSWORD' ||
    error.code === 'INVALID_USERNAME_OR_PASSWORD'
  ) {
    return 'login.invalidCredentials';
  }
  if (error.code === 'INVALID_TWO_FACTOR_CODE' || error.code === 'INVALID_CODE')
    return 'twoFactor.invalidCode';
  return 'errors.INTERNAL';
}
