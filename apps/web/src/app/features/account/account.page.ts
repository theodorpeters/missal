import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { SessionStore } from '../../core/session.store';

/** Mein Konto: 2FA-Status, Passwort. Datenexport folgt in Phase 1 (Betroffenenrechte). */
@Component({
  selector: 'missal-account-page',
  imports: [MatCardModule, MatButtonModule, RouterLink, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <h1>{{ t('account.title') }}</h1>
      @if (session.me(); as me) {
        <mat-card appearance="outlined">
          <mat-card-content class="content">
            <p>
              <strong>{{ me.user.givenName }} {{ me.user.familyName }}</strong>
            </p>
            <p>{{ me.user.email ?? me.user.username }}</p>
            <p>
              {{
                me.user.twoFactorEnabled
                  ? t('account.twoFactorOn')
                  : t('account.twoFactorOff')
              }}
            </p>
            <div class="actions">
              @if (!me.user.twoFactorEnabled) {
                <a mat-stroked-button routerLink="/setup/two-factor">{{
                  t('account.setupTwoFactor')
                }}</a>
              }
              <a mat-stroked-button routerLink="/password">{{
                t('account.changePassword')
              }}</a>
            </div>
          </mat-card-content>
        </mat-card>
      }
    </ng-container>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-medium);
      margin: 0 0 16px;
    }
    .content p {
      margin: 4px 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
  `,
})
export class AccountPage {
  protected readonly session = inject(SessionStore);
}
