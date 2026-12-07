import { Module } from '@nestjs/common';
import { AuditModule } from '../core/audit/audit.module';
import { AuthModule } from '../core/auth/auth.module';
import { UserAccountsService } from '../core/auth/user-accounts.service';
import { ConfigModule } from '../core/config/config.module';
import { ContextModule } from '../core/context/context.module';
import { DatabaseModule } from '../core/database/database.module';
import { MailModule } from '../core/mail/mail.module';
import { NotificationsModule } from '../core/notifications/notifications.module';
import { StorageModule } from '../core/storage/storage.module';
import { AccountsController } from '../modules/accounts/accounts.controller';
import { HealthController } from '../modules/health/health.controller';
import {
  AccessoriesController,
  DeviceModelsController,
  DevicesController,
  LocationsController,
} from '../modules/inventory/inventory.controller';
import { InventoryService } from '../modules/inventory/inventory.service';
import { QrController } from '../modules/inventory/qr.controller';
import {
  ClassesController,
  ClassImportController,
  GuardianLinksController,
  SchoolSettingsController,
} from '../modules/school/classes.controller';
import { ClassImportService } from '../modules/school/class-import.service';
import { ClassesService } from '../modules/school/classes.service';
import { AppointmentsController } from '../modules/appointments/appointments.controller';
import { AppointmentsService } from '../modules/appointments/appointments.service';
import { TicketsController } from '../modules/tickets/tickets.controller';
import { TicketsService } from '../modules/tickets/tickets.service';
import { DeviceSetsController } from '../modules/inventory/device-sets.controller';
import { DeviceSetsService } from '../modules/inventory/device-sets.service';
import { AgreementTemplatesController } from '../modules/loans/agreement-templates.controller';
import { AgreementsService } from '../modules/loans/agreements.service';
import {
  LinkSigningController,
  LoansController,
} from '../modules/loans/loans.controller';
import { LoansService } from '../modules/loans/loans.service';
import { LoanRemindersScheduler } from '../modules/loans/loan-reminders.scheduler';
import { LoanRemindersService } from '../modules/loans/loan-reminders.service';
import { RetentionService } from '../modules/school/retention.service';
import { StatsController } from '../modules/school/stats.controller';
import { StatsService } from '../modules/school/stats.service';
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

/** Fachmodule liegen unter src/modules/ (Stand: docs/phase-1.md). */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    MailModule,
    NotificationsModule,
    StorageModule,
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
    LocationsController,
    DeviceModelsController,
    DevicesController,
    AccessoriesController,
    QrController,
    LoansController,
    LinkSigningController,
    DeviceSetsController,
    TicketsController,
    AppointmentsController,
    ClassesController,
    GuardianLinksController,
    ClassImportController,
    SchoolSettingsController,
    AgreementTemplatesController,
    StatsController,
  ],
  providers: [
    UserAccountsService,
    InvitationsService,
    DashboardService,
    InventoryService,
    LoansService,
    DeviceSetsService,
    TicketsService,
    AppointmentsService,
    ClassesService,
    ClassImportService,
    AgreementsService,
    StatsService,
    RetentionService,
    LoanRemindersService,
    LoanRemindersScheduler,
  ],
})
export class AppModule {}
