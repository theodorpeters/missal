import { Module } from '@nestjs/common';
import type { Database } from '@missal/db';
import { AuthModule as BetterAuthModule } from '@thallesp/nestjs-better-auth';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { AUTH_DB } from '../database/tokens';
import { MailService } from '../mail/mail.service';
import { createAuth } from './auth.factory';

/**
 * Bindet Better Auth unter /api/auth ein. Den globalen Guard der Bibliothek
 * schalten wir ab: Missal hat einen eigenen (AccessGuard), der zusätzlich
 * Schulkontext, 2FA-Pflicht und Berechtigungen prüft.
 */
@Module({
  imports: [
    BetterAuthModule.forRootAsync({
      isGlobal: true,
      disableGlobalAuthGuard: true,
      inject: [ENV, AUTH_DB, MailService],
      useFactory: (env: Env, db: Database, mail: MailService) => ({
        auth: createAuth({ env, db, mail }),
        bodyParser: {
          json: { limit: '1mb' },
          urlencoded: { limit: '1mb', extended: false },
        },
      }),
    }),
  ],
})
export class AuthModule {}
