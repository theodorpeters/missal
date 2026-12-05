import type { Route } from '@angular/router';
import {
  dutiesDoneGuard,
  permissionGuard,
  platformGuard,
  schoolGuard,
  signedInGuard,
} from './core/guards';

const phaseOne = () =>
  import('./features/placeholder/phase-one.page').then((m) => m.PhaseOnePage);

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
            canActivate: [permissionGuard('device.view')],
            loadComponent: phaseOne,
          },
          {
            path: 'loans',
            canActivate: [permissionGuard('loan.view')],
            loadComponent: phaseOne,
          },
          {
            path: 'appointments',
            canActivate: [permissionGuard('appointment.book')],
            loadComponent: phaseOne,
          },
          {
            path: 'tickets',
            canActivate: [permissionGuard('ticket.view')],
            loadComponent: phaseOne,
          },
          {
            path: 'settings',
            canActivate: [permissionGuard('school.settings.manage')],
            loadComponent: phaseOne,
          },
        ],
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
