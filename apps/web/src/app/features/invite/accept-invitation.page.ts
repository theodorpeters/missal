import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { acceptInvitationSchema, type InvitationPreview } from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';

/** Einladung annehmen: mit neuem Konto oder mit dem bestehenden. */
@Component({
  selector: 'missal-accept-invitation-page',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    RouterLink,
    TranslocoDirective,
    AuthCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-auth-card [title]="t('invite.title')">
        @if (invalid()) {
          <p role="alert">{{ t('invite.invalid') }}</p>
        } @else if (accepted()) {
          <p role="status">{{ t('invite.accepted') }}</p>
          <a mat-flat-button routerLink="/login">{{ t('login.submit') }}</a>
        } @else if (preview(); as p) {
          <p>{{ t('invite.intro', { school: p.schoolName }) }}</p>
          <p>
            {{ t('invite.rolesLabel') }}:
            @for (r of p.roles; track r; let last = $last) {
              {{ t('roles.' + r) }}{{ last ? '' : ', ' }}
            }
          </p>
          @if (error()) {
            <p class="error" role="alert">{{ t(error()!) }}</p>
          }
          @if (session.isSignedIn()) {
            <button
              mat-flat-button
              type="button"
              (click)="acceptWithAccount()"
              [disabled]="busy()"
            >
              {{ t('invite.acceptWithAccount') }}
            </button>
          } @else {
            <form
              [formGroup]="form"
              (ngSubmit)="accept()"
              class="form"
              novalidate
            >
              <mat-form-field>
                <mat-label>{{ t('invite.givenName') }}</mat-label>
                <input
                  matInput
                  formControlName="givenName"
                  autocomplete="given-name"
                  required
                />
                @if (errorKey(form.controls.givenName); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('invite.familyName') }}</mat-label>
                <input
                  matInput
                  formControlName="familyName"
                  autocomplete="family-name"
                  required
                />
                @if (errorKey(form.controls.familyName); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              @if (!p.email) {
                <mat-form-field>
                  <mat-label>{{ t('invite.email') }}</mat-label>
                  <input
                    matInput
                    type="email"
                    formControlName="email"
                    autocomplete="email"
                    required
                  />
                  @if (errorKey(form.controls.email); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
              }
              <mat-form-field>
                <mat-label>{{ t('invite.password') }}</mat-label>
                <input
                  matInput
                  type="password"
                  formControlName="password"
                  autocomplete="new-password"
                  required
                />
                <mat-hint>{{ t('validation.passwordTooShort') }}</mat-hint>
                @if (errorKey(form.controls.password); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('invite.submit') }}
              </button>
            </form>
            <p class="hint">
              {{ t('invite.alreadyHaveAccount') }}
              <a routerLink="/login">{{ t('login.submit') }}</a>
            </p>
          }
        } @else {
          <p>{{ t('common.loading') }}</p>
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
    .hint {
      font: var(--mat-sys-body-small);
    }
  `,
})
export class AcceptInvitationPage implements OnInit {
  readonly token = input.required<string>();
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);
  protected readonly errorKey = errorKey;
  protected readonly preview = signal<InvitationPreview | null>(null);
  protected readonly invalid = signal(false);
  protected readonly accepted = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly s = acceptInvitationSchema.shape;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    givenName: ['', zodValidator(this.s.givenName)],
    familyName: ['', zodValidator(this.s.familyName)],
    email: ['', zodValidator(this.s.email)],
    password: ['', zodValidator(this.s.password)],
  });

  async ngOnInit(): Promise<void> {
    await this.session.loadMe();
    try {
      this.preview.set(
        await firstValueFrom(
          this.http.get<InvitationPreview>(`/api/invitations/${this.token()}`),
        ),
      );
    } catch {
      this.invalid.set(true);
    }
  }

  protected async accept(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const value = this.form.getRawValue();
    await this.send({ ...value, email: value.email || undefined });
  }

  protected async acceptWithAccount(): Promise<void> {
    await this.send({});
  }

  private async send(body: object): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.http.post(`/api/invitations/${this.token()}/accept`, body),
      );
      if (this.session.isSignedIn()) {
        await this.session.refresh();
        await this.router.navigate(['/select-school']);
      } else {
        this.accepted.set(true);
      }
    } catch (e) {
      const err = toUiError(e);
      if (err.code === 'INVITATION_INVALID') this.invalid.set(true);
      applyServerErrors(this.form, err.fields);
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
