import { Inject, Injectable } from '@nestjs/common';
import { accounts, users, type Database } from '@missal/db';
import { placeholderEmail, toInternalUsername } from '@missal/domain';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { AUTH_DB } from '../database/tokens';
import type { Auth } from './auth.factory';

export interface NewUser {
  givenName: string;
  familyName: string;
  email?: string;
  /** Für Konten ohne E-Mail */
  username?: { schoolId: string; schoolSlug: string; local: string };
  password: string;
  mustChangePassword: boolean;
  locale?: 'de' | 'en';
}

/**
 * Legt Personen mit Passwort an. Nur hier entstehen Konten: über Einladungen oder
 * durch die Schule (öffentliche Registrierung ist aus). Läuft als missal_auth.
 */
@Injectable()
export class UserAccountsService {
  constructor(
    @Inject(AUTH_DB) private readonly db: Database,
    private readonly auth: AuthService<Auth>,
  ) {}

  async findUserIdByEmail(email: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return row?.id ?? null;
  }

  async isUsernameTaken(schoolSlug: string, local: string): Promise<boolean> {
    const internal = toInternalUsername(schoolSlug, local);
    const [row] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, internal))
      .limit(1);
    return Boolean(row);
  }

  async createUser(input: NewUser): Promise<string> {
    const context = await this.auth.instance.$context;
    const passwordHash = await context.password.hash(input.password);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id,
        name: `${input.givenName} ${input.familyName}`,
        givenName: input.givenName,
        familyName: input.familyName,
        email: input.email?.toLowerCase() ?? placeholderEmail(id),
        emailVerified: Boolean(input.email),
        username: input.username
          ? toInternalUsername(input.username.schoolSlug, input.username.local)
          : null,
        displayUsername: input.username?.local ?? null,
        usernameSchoolId: input.username?.schoolId ?? null,
        mustChangePassword: input.mustChangePassword,
        locale: input.locale ?? 'de',
      });
      await tx.insert(accounts).values({
        accountId: id,
        providerId: 'credential',
        userId: id,
        password: passwordHash,
      });
    });
    return id;
  }

  /** Ausgleich, falls der zweite Schritt (Mitgliedschaft) scheitert. */
  async deleteUser(id: string): Promise<void> {
    await this.db.delete(users).where(eq(users.id, id));
  }
}
