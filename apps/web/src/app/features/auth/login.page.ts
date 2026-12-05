import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router } from '@angular/router';
import { toInternalUsername } from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  authClient,
  authErrorKey,
  type AuthResult,
} from '../../core/auth-client';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';
import { errorKey } from '../../shared/zod-validator';

/** Anmeldung: E-Mail + Passwort, Schulkürzel + Benutzername oder Link per E-Mail. */
@Component({
  selector: 'missal-login-page',
  imports: [
    ReactiveFormsModule,
    MatTabsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    TranslocoDirective,
    AuthCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-auth-card [title]="t('login.title')">
        <p>{{ t('login.intro') }}</p>
        @if (error()) {
          <p class="error" role="alert">{{ t(error()!) }}</p>
        }
        <mat-tab-group
          [selectedIndex]="tab()"
          (selectedIndexChange)="tab.set($event); error.set(null)"
          mat-stretch-tabs="false"
          mat-align-tabs="start"
        >
          <mat-tab [label]="t('login.tabEmail')">
            <form
              [formGroup]="emailForm"
              (ngSubmit)="signInWithEmail()"
              class="form"
              novalidate
            >
              <mat-form-field>
                <mat-label>{{ t('login.email') }}</mat-label>
                <input
                  matInput
                  type="email"
                  formControlName="email"
                  autocomplete="username"
                  required
                />
                @if (errorKey(emailForm.controls.email); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('login.password') }}</mat-label>
                <input
                  matInput
                  type="password"
                  formControlName="password"
                  autocomplete="current-password"
                  required
                />
                @if (errorKey(emailForm.controls.password); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('login.submit') }}
              </button>
            </form>
          </mat-tab>
          <mat-tab [label]="t('login.tabUsername')">
            <form
              [formGroup]="usernameForm"
              (ngSubmit)="signInWithUsername()"
              class="form"
              novalidate
            >
              <mat-form-field>
                <mat-label>{{ t('login.schoolSlug') }}</mat-label>
                <input
                  matInput
                  formControlName="school"
                  autocomplete="organization"
                  autocapitalize="none"
                  required
                />
                <mat-hint>{{ t('login.schoolSlugHint') }}</mat-hint>
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('login.username') }}</mat-label>
                <input
                  matInput
                  formControlName="username"
                  autocomplete="username"
                  autocapitalize="none"
                  required
                />
              </mat-form-field>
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
                {{ t('login.submit') }}
              </button>
            </form>
          </mat-tab>
          <mat-tab [label]="t('login.tabMagicLink')">
            <form
              [formGroup]="magicForm"
              (ngSubmit)="sendMagicLink()"
              class="form"
              novalidate
            >
              <p>{{ t('login.magicLinkIntro') }}</p>
              <mat-form-field>
                <mat-label>{{ t('login.email') }}</mat-label>
                <input
                  matInput
                  type="email"
                  formControlName="email"
                  autocomplete="email"
                  required
                />
              </mat-form-field>
              @if (magicSent()) {
                <p role="status" class="ok">{{ t('login.magicLinkSent') }}</p>
              }
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('login.magicLinkSubmit') }}
              </button>
            </form>
          </mat-tab>
        </mat-tab-group>
        <p class="hint">{{ t('login.forgotPassword') }}</p>
      </missal-auth-card>
    </ng-container>
  `,
  styles: `
    .form {
      display: grid;
      gap: 8px;
      padding-top: 16px;
    }
    .error {
      color: var(--mat-sys-error);
      margin: 0;
    }
    .ok {
      color: var(--mat-sys-primary);
      margin: 0;
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class LoginPage implements OnInit {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(SessionStore);

  protected readonly errorKey = errorKey;
  protected readonly tab = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly magicSent = signal(false);

  protected readonly emailForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly usernameForm = this.fb.group({
    school: ['', Validators.required],
    username: ['', Validators.required],
    password: ['', Validators.required],
  });
  protected readonly magicForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
  });

  ngOnInit(): void {
    // Login-Karte: /login?school=…&user=… füllt das Benutzername-Formular vor.
    const params = this.route.snapshot.queryParamMap;
    if (params.get('school') || params.get('user')) {
      this.usernameForm.patchValue({
        school: params.get('school') ?? '',
        username: params.get('user') ?? '',
      });
      this.tab.set(1);
    }
  }

  protected async signInWithEmail(): Promise<void> {
    if (this.emailForm.invalid) return this.emailForm.markAllAsTouched();
    const { email, password } = this.emailForm.getRawValue();
    await this.run(() =>
      authClient.signIn.email({ email: email.trim().toLowerCase(), password }),
    );
  }

  protected async signInWithUsername(): Promise<void> {
    if (this.usernameForm.invalid) return this.usernameForm.markAllAsTouched();
    const { school, username, password } = this.usernameForm.getRawValue();
    await this.run(() =>
      authClient.signIn.username({
        username: toInternalUsername(school, username),
        password,
      }),
    );
  }

  protected async sendMagicLink(): Promise<void> {
    if (this.magicForm.invalid) return this.magicForm.markAllAsTouched();
    this.busy.set(true);
    this.error.set(null);
    const result = (await authClient.signIn.magicLink({
      email: this.magicForm.getRawValue().email.trim().toLowerCase(),
      callbackURL: '/',
    })) as AuthResult;
    this.busy.set(false);
    if (result.error && result.error.status === 429)
      this.error.set('login.tooManyRequests');
    else this.magicSent.set(true);
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    const result = (await action()) as AuthResult & {
      data?: { twoFactorRedirect?: boolean } | null;
    };
    this.busy.set(false);
    const key = authErrorKey(result);
    if (key) {
      this.error.set(key);
      return;
    }
    if (result.data?.twoFactorRedirect) {
      await this.router.navigate(['/login/two-factor']);
      return;
    }
    await this.session.refresh();
    await this.router.navigate(['/']);
  }
}
