import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { MIN_PASSWORD_LENGTH } from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  authClient,
  authErrorKey,
  type AuthResult,
} from '../../core/auth-client';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';
import { errorKey } from '../../shared/zod-validator';

/** Prüft, ob „wiederholen“ zum neuen Passwort passt. */
const sameAsNext = (control: AbstractControl) =>
  control.value === control.parent?.get('next')?.value
    ? null
    : { server: 'password.mismatch' };

/** Eigenes Passwort festlegen, Pflicht nach dem ersten Login mit Startpasswort. */
@Component({
  selector: 'missal-change-password-page',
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
      <missal-auth-card [title]="t('password.changeTitle')">
        <p>{{ t('password.changeIntro') }}</p>
        @if (error()) {
          <p class="error" role="alert">{{ t(error()!) }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="submit()" class="form" novalidate>
          <mat-form-field>
            <mat-label>{{ t('password.current') }}</mat-label>
            <input
              matInput
              type="password"
              formControlName="current"
              autocomplete="current-password"
              required
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>{{ t('password.new') }}</mat-label>
            <input
              matInput
              type="password"
              formControlName="next"
              autocomplete="new-password"
              required
            />
            @if (errorKey(form.controls.next); as key) {
              <mat-error>{{ t(key) }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>{{ t('password.repeat') }}</mat-label>
            <input
              matInput
              type="password"
              formControlName="repeat"
              autocomplete="new-password"
              required
            />
            @if (errorKey(form.controls.repeat); as key) {
              <mat-error>{{ t(key) }}</mat-error>
            }
          </mat-form-field>
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ t('password.submit') }}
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
export class ChangePasswordPage {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  protected readonly errorKey = errorKey;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    current: ['', Validators.required],
    next: [
      '',
      [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)],
    ],
    repeat: ['', [Validators.required, sameAsNext]],
  });

  protected async submit(): Promise<void> {
    this.form.controls.repeat.updateValueAndValidity();
    if (this.form.controls.next.errors?.['minlength'])
      this.form.controls.next.setErrors({
        server: 'validation.passwordTooShort',
      });
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.busy.set(true);
    const { current, next } = this.form.getRawValue();
    const result = (await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: true,
    })) as AuthResult;
    this.busy.set(false);
    const key = authErrorKey(result);
    if (key) {
      this.error.set(key);
      return;
    }
    await this.session.refresh();
    await this.router.navigate(['/']);
  }
}
