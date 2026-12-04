import {
  accounts,
  rateLimits,
  sessions,
  twoFactors,
  users,
  verifications,
  type Database,
} from '@missal/db';
import { isValidInternalUsername, MIN_PASSWORD_LENGTH } from '@missal/domain';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins/magic-link';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { username } from 'better-auth/plugins/username';
import { eq, sql } from 'drizzle-orm';
import type { Env } from '../config/env';
import type { MailService } from '../mail/mail.service';

const SIGN_IN_PATHS = new Set(['/sign-in/email', '/sign-in/username']);

interface AuthDeps {
  env: Env;
  /** Verbindung als missal_auth */
  db: Database;
  mail: MailService;
}

type SignInBody = { email?: unknown; username?: unknown } | undefined;

async function findSignInUser(db: Database, body: SignInBody) {
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null;
  const name =
    typeof body?.username === 'string'
      ? body.username.trim().toLowerCase()
      : null;
  if (!email && !name) return undefined;
  const [user] = await db
    .select({
      id: users.id,
      status: users.status,
      lockedUntil: users.lockedUntil,
    })
    .from(users)
    .where(email ? eq(users.email, email) : eq(users.username, name as string))
    .limit(1);
  return user;
}

/**
 * Better Auth übernimmt Passwörter, Sitzungen, Magic Links, Benutzernamen und TOTP
 * (ADR 0003). Öffentliche Registrierung ist aus: Konten entstehen nur über
 * Einladungen oder durch die Schule.
 */
export function createAuth({ env, db, mail }: AuthDeps) {
  const production = env.NODE_ENV === 'production';

  return betterAuth({
    appName: 'Missal',
    // Web-App und API laufen unter einer Adresse (Reverse-Proxy, ADR 0002).
    baseURL: env.WEB_ORIGIN,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.WEB_ORIGIN],
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        users,
        sessions,
        accounts,
        verifications,
        two_factors: twoFactors,
        rate_limits: rateLimits,
      },
    }),
    user: {
      modelName: 'users',
      additionalFields: {
        givenName: { type: 'string', required: true, input: false },
        familyName: { type: 'string', required: true, input: false },
        locale: {
          type: 'string',
          required: false,
          defaultValue: 'de',
          input: false,
        },
        status: {
          type: 'string',
          required: false,
          defaultValue: 'active',
          input: false,
        },
        mustChangePassword: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
        isPlatformAdmin: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    session: {
      modelName: 'sessions',
      // Schulgeräte werden oft geteilt: Sitzungen laufen nach 3 Tagen ohne Nutzung ab.
      expiresIn: 60 * 60 * 24 * 3,
      updateAge: 60 * 60 * 12,
    },
    account: { modelName: 'accounts' },
    verification: { modelName: 'verifications' },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
    },
    rateLimit: {
      enabled: env.RATE_LIMIT_ENABLED,
      storage: 'database',
      modelName: 'rate_limits',
      window: 60,
      max: 100,
      // Die Grenzen gelten pro IP-Adresse. Eine ganze Schule surft meist über
      // eine einzige öffentliche Adresse (NAT): 30 Kinder melden sich zu
      // Stundenbeginn gleichzeitig an. Deshalb sind die Grenzen großzügig. Den
      // eigentlichen Schutz gegen Passwort-Raten übernimmt die Kontosperre pro
      // Konto (LOGIN_MAX_ATTEMPTS, siehe hooks unten).
      customRules: {
        '/sign-in/email': { window: 60, max: 120 },
        '/sign-in/username': { window: 60, max: 120 },
        '/sign-in/magic-link': { window: 300, max: 30 },
        '/two-factor/verify-totp': { window: 60, max: 30 },
      },
    },
    advanced: {
      database: { generateId: 'uuid' },
      useSecureCookies: production,
      cookiePrefix: 'missal',
      defaultCookieAttributes: {
        sameSite: 'lax',
        httpOnly: true,
        secure: production,
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Datensparsamkeit: IP-Adressen nicht in Sitzungen speichern.
          // (Das Rate-Limiting nutzt die IP weiterhin, aber nur flüchtig.)
          before: async (session) => ({
            data: { ...session, ipAddress: null },
          }),
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!SIGN_IN_PATHS.has(ctx.path)) return;
        const user = await findSignInUser(db, ctx.body as SignInBody);
        const locked = user?.lockedUntil && user.lockedUntil > new Date();
        if (user && (locked || user.status !== 'active')) {
          throw new APIError('FORBIDDEN', {
            message: 'Account locked',
            code: 'ACCOUNT_LOCKED',
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const returned = ctx.context.returned;
        const failed = returned instanceof APIError;

        if (SIGN_IN_PATHS.has(ctx.path)) {
          const user = await findSignInUser(db, ctx.body as SignInBody);
          if (!user) return;
          if (failed && returned.statusCode === 401) {
            // Sperre nach LOGIN_MAX_ATTEMPTS Fehlversuchen für LOGIN_LOCK_MINUTES Minuten.
            await db.execute(sql`
              update users set
                locked_until = case when failed_login_count + 1 >= ${env.LOGIN_MAX_ATTEMPTS}
                  then now() + make_interval(mins => ${env.LOGIN_LOCK_MINUTES}) else locked_until end,
                failed_login_count = case when failed_login_count + 1 >= ${env.LOGIN_MAX_ATTEMPTS}
                  then 0 else failed_login_count + 1 end
              where id = ${user.id}`);
          } else if (!failed) {
            await db
              .update(users)
              .set({
                failedLoginCount: 0,
                lockedUntil: null,
                lastLoginAt: new Date(),
              })
              .where(eq(users.id, user.id));
          }
          return;
        }

        if (ctx.path === '/change-password' && !failed) {
          const userId =
            (returned as { user?: { id?: string } } | undefined)?.user?.id ??
            ctx.context.session?.user.id;
          if (userId)
            await db
              .update(users)
              .set({ mustChangePassword: false })
              .where(eq(users.id, userId));
        }
      }),
    },
    plugins: [
      username({
        // Intern „<schulkürzel>~<benutzername>“, eindeutig über alle Schulen.
        usernameValidator: isValidInternalUsername,
        minUsernameLength: 5,
        maxUsernameLength: 80,
      }),
      magicLink({
        disableSignUp: true,
        expiresIn: 600,
        sendMagicLink: async ({ email, url }) => {
          const [user] = await db
            .select({ locale: users.locale })
            .from(users)
            .where(eq(users.email, email))
            .limit(1);
          if (user) await mail.sendMagicLink(email, url, user.locale);
        },
      }),
      twoFactor({
        issuer: 'Missal',
        schema: { twoFactor: { modelName: 'two_factors' } },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
