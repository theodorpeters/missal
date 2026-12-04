import { Module } from '@nestjs/common';
import { AuditModule } from '../core/audit/audit.module';
import { AuthModule } from '../core/auth/auth.module';
import { UserAccountsService } from '../core/auth/user-accounts.service';
import { ConfigModule } from '../core/config/config.module';
import { ContextModule } from '../core/context/context.module';
import { DatabaseModule } from '../core/database/database.module';
import { MailModule } from '../core/mail/mail.module';
import { AccountsController } from '../modules/accounts/accounts.controller';
import { HealthController } from '../modules/health/health.controller';
import {
  PublicInvitationsController,
  SchoolInvitationsController,
} from '../modules/invitations/invitations.controller';
import { InvitationsService } from '../modules/invitations/invitations.service';
import { MeController } from '../modules/me/me.controller';
import { PlatformController } from '../modules/platform/platform.controller';
import { DashboardController } from '../modules/school/dashboard.controller';
import { DashboardService } from '../modules/school/dashboard.service';
import { MembersController } from '../modules/school/members.controller';
import { SchoolController } from '../modules/school/school.controller';

/**
 * Phase 0: Fundament. Fachmodule (Inventar, Ausleihe, Termine, Tickets …) kommen
 * in Phase 1 jeweils als eigenes Modul unter src/modules/.
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    MailModule,
    AuditModule,
    AuthModule,
    ContextModule,
  ],
  controllers: [
    HealthController,
    MeController,
    SchoolController,
    DashboardController,
    MembersController,
    SchoolInvitationsController,
    PublicInvitationsController,
    AccountsController,
    PlatformController,
  ],
  providers: [UserAccountsService, InvitationsService, DashboardService],
})
export class AppModule {}
