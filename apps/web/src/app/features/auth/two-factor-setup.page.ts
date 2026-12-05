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
import { toDataURL } from 'qrcode';
import {
  authClient,
  authErrorKey,
  type AuthResult,
} from '../../core/auth-client';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';
import { errorKey } from '../../shared/zod-validator';

/**
 * Einrichtung der Zwei-Faktor-Anmeldung (TOTP). Pflicht für Schul- und Plattform-Admins.
 * Der QR-Code wird im Browser erzeugt, das Geheimnis verlässt den Server nur hier.
 */
@Component({
  selector: 'missal-two-factor-setup-page',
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
      <missal-auth-card [title]="t('twoFactor.setupTitle')">
        <p>{{ t('twoFactor.setupIntro') }}</p>
        @if (error()) {
          <p class="error" role="alert">{{ t(error()!) }}</p>
        }

        @switch (step()) {
          @case ('password') {
            <form
              [formGroup]="passwordForm"
              (ngSubmit)="start()"
              class="form"
              novalidate
            >
              <p>{{ t('twoFactor.setupPassword') }}</p>
              <mat-form-field>
                <mat-label>{{ t('login.password') }}</mat-label>
                <input
                  matInput
                  type="password"
                  formControlName="password"
                  autocomplete="current-password"
                  required
                />
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('common.next') }}
              </button>
            </form>
          }
          @case ('scan') {
            <p>{{ t('twoFactor.setupScan') }}</p>
            <img
              class="qr"
              [src]="qr()"
              [alt]="t('twoFactor.setupScan')"
              width="200"
              height="200"
            />
            <p>{{ t('twoFactor.setupManual') }}</p>
            <code class="secret" data-testid="totp-secret">{{ secret() }}</code>
            <form
              [formGroup]="codeForm"
              (ngSubmit)="verify()"
              class="form"
              novalidate
            >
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
                @if (errorKey(codeForm.controls.code); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('twoFactor.verify') }}
              </button>
            </form>
          }
          @case ('done') {
            <p role="status">{{ t('twoFactor.setupDone') }}</p>
            <h2>{{ t('twoFactor.backupCodesTitle') }}</h2>
            <p>{{ t('twoFactor.backupCodesIntro') }}</p>
            <ul class="codes">
              @for (code of backupCodes(); track code) {
                <li>
                  <code>{{ code }}</code>
                </li>
              }
            </ul>
            <button mat-flat-button type="button" (click)="finish()">
              {{ t('twoFactor.continue') }}
            </button>
          }
        }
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
    .qr {
      justify-self: center;
      background: #fff;
      padding: 8px;
      border-radius: 8px;
    }
    .secret {
      word-break: break-all;
      font-size: 0.95rem;
    }
    .codes {
      columns: 2;
      padding-left: 1.2em;
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 8px 0 0;
    }
  `,
})
export class TwoFactorSetupPage {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly errorKey = errorKey;
  protected readonly step = signal<'password' | 'scan' | 'done'>('password');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly qr = signal('');
  protected readonly secret = signal('');
  protected readonly backupCodes = signal<string[]>([]);
  protected readonly passwordForm = this.fb.group({
    password: ['', Validators.required],
  });
  protected readonly codeForm = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  protected async start(): Promise<void> {
    if (this.passwordForm.invalid) return this.passwordForm.markAllAsTouched();
    this.busy.set(true);
    this.error.set(null);
    const result = (await authClient.twoFactor.enable({
      password: this.passwordForm.getRawValue().password,
    })) as AuthResult & {
      data?: { totpURI: string; backupCodes: string[] } | null;
    };
    this.busy.set(false);
    if (result.error || !result.data) {
      this.error.set(authErrorKey(result) ?? 'errors.INTERNAL');
      return;
    }
    const uri = result.data.totpURI;
    this.secret.set(new URL(uri).searchParams.get('secret') ?? '');
    this.backupCodes.set(result.data.backupCodes);
    this.qr.set(await toDataURL(uri, { margin: 1, width: 200 }));
    this.step.set('scan');
  }

  protected async verify(): Promise<void> {
    if (this.codeForm.invalid) return this.codeForm.markAllAsTouched();
    this.busy.set(true);
    const result = (await authClient.twoFactor.verifyTotp({
      code: this.codeForm.getRawValue().code,
    })) as AuthResult;
    this.busy.set(false);
    if (result.error) {
      this.error.set('twoFactor.invalidCode');
      return;
    }
    this.error.set(null);
    this.step.set('done');
  }

  protected async finish(): Promise<void> {
    await this.session.refresh();
    await this.router.navigate(['/']);
  }
}
