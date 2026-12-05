import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  authClient,
  authErrorKey,
  type AuthResult,
} from '../../core/auth-client';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';
import { errorKey } from '../../shared/zod-validator';

/** Zweiter Schritt der Anmeldung: Code aus der Authenticator-App. */
@Component({
  selector: 'missal-two-factor-verify-page',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    TranslocoDirective,
    AuthCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-auth-card [title]="t('twoFactor.verifyTitle')">
        <p>{{ t('twoFactor.verifyIntro') }}</p>
        @if (error()) {
          <p class="error" role="alert">{{ t(error()!) }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="verify()" class="form" novalidate>
          <mat-form-field>
            <mat-label>{{ t('twoFactor.code') }}</mat-label>
            <input
              matInput
              formControlName="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              required
            />
            @if (errorKey(form.controls.code); as key) {
              <mat-error>{{ t(key) }}</mat-error>
            }
          </mat-form-field>
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ t('twoFactor.verify') }}
          </button>
        </form>
      </missal-auth-card>
    </ng-container>
  `,
  styles: `
    .form {
      display: grid;
      gap: 8px;
    }
    .error {
      color: var(--mat-sys-error);
      margin: 0;
    }
  `,
})
export class TwoFactorVerifyPage {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  protected readonly errorKey = errorKey;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  protected async verify(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.busy.set(true);
    const result = (await authClient.twoFactor.verifyTotp({
      code: this.form.getRawValue().code,
    })) as AuthResult;
    this.busy.set(false);
    const key = authErrorKey(result);
    if (key) {
      this.error.set(
        key === 'login.invalidCredentials' ? 'twoFactor.invalidCode' : key,
      );
      return;
    }
    await this.session.refresh();
    await this.router.navigate(['/']);
  }
}
