import type { Route } from '@angular/router';
import {
  dutiesDoneGuard,
  permissionGuard,
  platformGuard,
  schoolGuard,
  signedInGuard,
} from './core/guards';

const deviceForm = () =>
  import('./features/devices/device-form.page').then((m) => m.DeviceFormPage);

/**
 * Seiten laden erst, wenn sie gebraucht werden (lazy). Reihenfolge der Guards:
 * angemeldet → offene Pflichten erledigt → Schule gewählt → Berechtigung.
 */
export const appRoutes: Route[] = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'login/two-factor',
    loadComponent: () =>
      import('./features/auth/two-factor-verify.page').then(
        (m) => m.TwoFactorVerifyPage,
      ),
  },
  {
    path: 'invite/:token',
    loadComponent: () =>
      import('./features/invite/accept-invitation.page').then(
        (m) => m.AcceptInvitationPage,
      ),
  },
  {
    path: 'password',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/auth/change-password.page').then(
        (m) => m.ChangePasswordPage,
      ),
  },
  {
    path: 'setup/two-factor',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/auth/two-factor-setup.page').then(
        (m) => m.TwoFactorSetupPage,
      ),
  },
  {
    path: 'select-school',
    canActivate: [signedInGuard, dutiesDoneGuard],
    loadComponent: () =>
      import('./features/school/select-school.page').then(
        (m) => m.SelectSchoolPage,
      ),
  },
  {
    // Leihvertrag ohne Konto unterschreiben (Link für Eltern).
    path: 'sign/:token',
    loadComponent: () =>
      import('./features/sign/sign-link.page').then((m) => m.SignLinkPage),
  },
  {
    // Ziel der QR-Codes auf den Geräten; ohne Anmeldung erreichbar.
    path: 'q/:token',
    loadComponent: () =>
      import('./features/found/found.page').then((m) => m.FoundPage),
  },
  {
    // Druckansicht ohne App-Hülle; muss vor `devices/:id` stehen.
    path: 'devices/labels',
    canActivate: [signedInGuard, dutiesDoneGuard, schoolGuard],
    children: [
      {
        path: '',
        canActivate: [permissionGuard('device.labels.print', 'school')],
        loadComponent: () =>
          import('./features/devices/labels.page').then((m) => m.LabelsPage),
      },
    ],
  },
  {
    path: '',
    canActivate: [signedInGuard, dutiesDoneGuard],
    loadComponent: () =>
      import('./layout/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: 'platform',
        canActivate: [platformGuard],
        loadComponent: () =>
          import('./features/platform/platform.page').then(
            (m) => m.PlatformPage,
          ),
      },
      {
        path: 'account',
        loadComponent: () =>
          import('./features/account/account.page').then((m) => m.AccountPage),
      },
      {
        path: '',
        canActivate: [schoolGuard],
        children: [
          {
            path: '',
            pathMatch: 'full',
            loadComponent: () =>
              import('./features/dashboard/dashboard.page').then(
                (m) => m.DashboardPage,
              ),
          },
          {
            path: 'people',
            // Eigene Daten allein reichen nicht: Personen sieht, wer mindestens eine Klasse betreut.
            canActivate: [permissionGuard('user.view', 'class')],
            loadComponent: () =>
              import('./features/people/people.page').then((m) => m.PeoplePage),
          },
          {
            path: 'devices',
            canActivate: [permissionGuard('device.view', 'school')],
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./features/devices/devices.page').then(
                    (m) => m.DevicesPage,
                  ),
              },
              {
                path: 'new',
                canActivate: [permissionGuard('device.manage', 'school')],
                loadComponent: deviceForm,
              },
              {
                path: 'catalog',
                canActivate: [permissionGuard('device.manage', 'school')],
                loadComponent: () =>
                  import('./features/devices/catalog.page').then(
                    (m) => m.CatalogPage,
                  ),
              },
              {
                path: 'import',
                canActivate: [
                  permissionGuard('device.import_export', 'school'),
                ],
                loadComponent: () =>
                  import('./features/devices/import.page').then(
                    (m) => m.ImportPage,
                  ),
              },
              {
                path: 'sets',
                loadComponent: () =>
                  import('./features/devices/device-sets.page').then(
                    (m) => m.DeviceSetsPage,
                  ),
              },
              {
                path: 'sets/:id',
                loadComponent: () =>
                  import('./features/devices/device-set.page').then(
                    (m) => m.DeviceSetPage,
                  ),
              },
              {
                path: ':id/edit',
                canActivate: [permissionGuard('device.manage', 'school')],
                loadComponent: deviceForm,
              },
              {
                path: ':id',
                loadComponent: () =>
                  import('./features/devices/device-detail.page').then(
                    (m) => m.DeviceDetailPage,
                  ),
              },
            ],
          },
          {
            path: 'stats',
            canActivate: [permissionGuard('report.export', 'school')],
            loadComponent: () =>
              import('./features/stats/stats.page').then((m) => m.StatsPage),
          },
          {
            path: 'loans',
            canActivate: [permissionGuard('loan.view')],
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./features/loans/loans.page').then(
                    (m) => m.LoansPage,
                  ),
              },
              {
                path: 'new',
                canActivate: [permissionGuard('loan.request')],
                loadComponent: () =>
                  import('./features/loans/loan-request.page').then(
                    (m) => m.LoanRequestPage,
                  ),
              },
              {
                path: 'agreement',
                canActivate: [permissionGuard('agreement.template.manage')],
                loadComponent: () =>
                  import('./features/loans/agreement-template.page').then(
                    (m) => m.AgreementTemplatePage,
                  ),
              },
              {
                path: ':id',
                loadComponent: () =>
                  import('./features/loans/loan-detail.page').then(
                    (m) => m.LoanDetailPage,
                  ),
              },
            ],
          },
          {
            path: 'appointments',
            canActivate: [permissionGuard('appointment.book')],
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./features/appointments/appointments.page').then(
                    (m) => m.AppointmentsPage,
                  ),
              },
              {
                path: 'day',
                canActivate: [
                  permissionGuard('appointment.day_list', 'school'),
                ],
                loadComponent: () =>
                  import('./features/appointments/day-list.page').then(
                    (m) => m.DayListPage,
                  ),
              },
              {
                path: 'hours',
                canActivate: [
                  permissionGuard('appointment.day_list', 'school'),
                ],
                loadComponent: () =>
                  import('./features/appointments/office-hours.page').then(
                    (m) => m.OfficeHoursPage,
                  ),
              },
            ],
          },
          {
            path: 'tickets',
            canActivate: [permissionGuard('ticket.view')],
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./features/tickets/tickets.page').then(
                    (m) => m.TicketsPage,
                  ),
              },
              {
                path: 'new',
                canActivate: [permissionGuard('ticket.create')],
                loadComponent: () =>
                  import('./features/tickets/ticket-new.page').then(
                    (m) => m.TicketNewPage,
                  ),
              },
              {
                path: ':id',
                loadComponent: () =>
                  import('./features/tickets/ticket-detail.page').then(
                    (m) => m.TicketDetailPage,
                  ),
              },
            ],
          },
          {
            path: 'settings',
            canActivate: [permissionGuard('school.settings.manage')],
            loadComponent: () =>
              import('./features/settings/settings.page').then(
                (m) => m.SettingsPage,
              ),
          },
          {
            path: 'classes',
            canActivate: [permissionGuard('class.manage', 'school')],
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./features/classes/classes.page').then(
                    (m) => m.ClassesPage,
                  ),
              },
              {
                path: 'import',
                canActivate: [permissionGuard('user.import', 'school')],
                loadComponent: () =>
                  import('./features/classes/class-import.page').then(
                    (m) => m.ClassImportPage,
                  ),
              },
              {
                path: ':id',
                loadComponent: () =>
                  import('./features/classes/class-detail.page').then(
                    (m) => m.ClassDetailPage,
                  ),
              },
            ],
          },
        ],
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
