import { BreakpointObserver } from '@angular/cdk/layout';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import type { Permission, Scope } from '@missal/domain';
import { HttpClient } from '@angular/common/http';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { map } from 'rxjs';
import { SessionStore } from '../core/session.store';
import { ThemeService } from '../core/theme.service';

interface NavItem {
  path: string;
  icon: string;
  label: string;
  permission?: Permission;
  /** Mindest-Reichweite: 'class' heißt Klasse oder ganze Schule. */
  scope?: Scope;
}

const NAV: NavItem[] = [
  {
    path: '/',
    icon: 'home',
    label: 'nav.dashboard',
    permission: 'dashboard.view',
  },
  {
    path: '/devices',
    icon: 'devices',
    label: 'nav.devices',
    permission: 'device.view',
    scope: 'school',
  },
  {
    path: '/loans',
    icon: 'assignment',
    label: 'nav.loans',
    permission: 'loan.view',
  },
  {
    path: '/appointments',
    icon: 'event',
    label: 'nav.appointments',
    permission: 'appointment.book',
  },
  {
    path: '/tickets',
    icon: 'build',
    label: 'nav.tickets',
    permission: 'ticket.view',
  },
  {
    path: '/people',
    icon: 'group',
    label: 'nav.people',
    permission: 'user.view',
    scope: 'class',
  },
  {
    path: '/classes',
    icon: 'school',
    label: 'nav.classes',
    permission: 'class.manage',
    scope: 'school',
  },
  {
    path: '/stats',
    icon: 'bar_chart',
    label: 'nav.stats',
    permission: 'report.export',
    scope: 'school',
  },
  {
    path: '/settings',
    icon: 'settings',
    label: 'nav.settings',
    permission: 'school.settings.manage',
  },
];

/**
 * Grundlayout: oben die Leiste, links die Navigation (auf dem Handy als Schublade).
 * Menüpunkte erscheinen nur mit passender Berechtigung.
 */
@Component({
  selector: 'missal-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    MatDividerModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a class="skip-link" href="#main">{{ t('nav.skipToContent') }}</a>
      <mat-toolbar class="toolbar">
        @if (handset()) {
          <button
            mat-icon-button
            type="button"
            (click)="drawer.toggle()"
            [attr.aria-label]="t('nav.menu')"
          >
            <mat-icon>menu</mat-icon>
          </button>
        }
        <span class="brand">{{ t('app.name') }}</span>
        @if (session.context(); as ctx) {
          <span class="school" data-testid="school-name">{{
            ctx.school.name
          }}</span>
        }
        <span class="spacer"></span>
        <button
          mat-icon-button
          type="button"
          [matMenuTriggerFor]="userMenu"
          [attr.aria-label]="t('nav.account')"
        >
          <mat-icon>account_circle</mat-icon>
        </button>
        <mat-menu #userMenu="matMenu">
          <a mat-menu-item routerLink="/account"
            ><mat-icon>person</mat-icon>{{ t('nav.account') }}</a
          >
          @if ((session.me()?.memberships?.length ?? 0) > 1) {
            <a mat-menu-item routerLink="/select-school"
              ><mat-icon>swap_horiz</mat-icon>{{ t('nav.switchSchool') }}</a
            >
          }
          @if (session.me()?.user?.isPlatformAdmin) {
            <a mat-menu-item routerLink="/platform"
              ><mat-icon>domain</mat-icon>{{ t('nav.platform') }}</a
            >
          }
          <button mat-menu-item type="button" (click)="toggleLanguage()">
            <mat-icon>translate</mat-icon>{{ t('common.language') }}:
            {{ otherLanguage() === 'en' ? 'English' : 'Deutsch' }}
          </button>
          <button mat-menu-item type="button" (click)="theme.toggle()">
            <mat-icon>{{
              theme.dark() ? 'light_mode' : 'dark_mode'
            }}</mat-icon>{{ t('common.darkMode') }}
          </button>
          <mat-divider />
          <button
            mat-menu-item
            type="button"
            (click)="signOut()"
            data-testid="sign-out"
          >
            <mat-icon>logout</mat-icon>{{ t('nav.signOut') }}
          </button>
        </mat-menu>
      </mat-toolbar>

      <mat-sidenav-container class="container">
        <mat-sidenav
          #drawer
          [mode]="handset() ? 'over' : 'side'"
          [opened]="!handset()"
          class="sidenav"
        >
          <nav [attr.aria-label]="t('nav.menu')">
            <mat-nav-list>
              @for (item of nav(); track item.path) {
                <a
                  mat-list-item
                  [routerLink]="item.path"
                  routerLinkActive
                  #rla="routerLinkActive"
                  [routerLinkActiveOptions]="{ exact: item.path === '/' }"
                  [activated]="rla.isActive"
                  [attr.aria-current]="rla.isActive ? 'page' : null"
                  (click)="handset() && drawer.close()"
                >
                  <mat-icon matListItemIcon aria-hidden="true">{{
                    item.icon
                  }}</mat-icon>
                  <span matListItemTitle>{{ t(item.label) }}</span>
                </a>
              }
            </mat-nav-list>
          </nav>
        </mat-sidenav>
        <mat-sidenav-content>
          <main id="main" class="content" tabindex="-1">
            <router-outlet />
          </main>
        </mat-sidenav-content>
      </mat-sidenav-container>
    </ng-container>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 2;
      gap: 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .brand {
      font-weight: 700;
    }
    .school {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .spacer {
      flex: 1;
    }
    .container {
      flex: 1;
    }
    .sidenav {
      width: 240px;
      border-right: 1px solid var(--mat-sys-outline-variant);
    }
    .content {
      padding: 24px 16px;
      max-width: 1200px;
      margin: 0 auto;
      outline: none;
    }
    .skip-link {
      position: absolute;
      left: -9999px;
      top: 8px;
      z-index: 10;
      padding: 8px 16px;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      border-radius: 8px;
    }
    .skip-link:focus {
      left: 8px;
    }
    @media (min-width: 600px) {
      .content {
        padding: 32px;
      }
    }
  `,
})
export class ShellComponent {
  protected readonly session = inject(SessionStore);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);

  protected readonly handset = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959px)')
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  protected readonly nav = computed(() => {
    this.session.permissions();
    return NAV.filter(
      (item) =>
        !item.permission || this.session.can(item.permission, item.scope),
    );
  });

  protected otherLanguage(): 'de' | 'en' {
    return this.transloco.getActiveLang() === 'de' ? 'en' : 'de';
  }

  protected toggleLanguage(): void {
    const next = this.otherLanguage();
    this.transloco.setActiveLang(next);
    document.documentElement.lang = next;
    this.http
      .patch('/api/me', { locale: next })
      .subscribe({ error: () => undefined });
  }

  protected async signOut(): Promise<void> {
    await this.session.signOut();
    await this.router.navigate(['/login']);
  }
}
