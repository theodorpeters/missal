import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoDirective } from '@jsverse/transloco';
import { linkSignSchema, type LinkSigningView } from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { MissalDatePipe } from '../../shared/date.pipe';
import { SignaturePadComponent } from '../../shared/signature-pad.component';

/**
 * Leihvertrag ohne Konto unterschreiben (`/sign/:token`), z. B. für Eltern.
 * Der Link gilt einmal und läuft ab; danach zeigt die Seite nur einen Hinweis.
 */
@Component({
  selector: 'missal-sign-link-page',
  imports: [
    TranslocoDirective,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MissalDatePipe,
    SignaturePadComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <main class="page">
        <h1>{{ t('signLink.title') }}</h1>
        @switch (state()) {
          @case ('loading') {
            <p role="status">{{ t('common.loading') }}</p>
          }
          @case ('invalid') {
            <p role="status" data-testid="sign-link-invalid">
              {{ t('signLink.invalid') }}
            </p>
          }
          @case ('done') {
            <p role="status" data-testid="sign-link-done">
              {{ t('signLink.done') }}
            </p>
          }
          @default {
            @if (view(); as v) {
              <p class="lead">
                {{
                  t('signLink.intro', {
                    school: v.school,
                    name: v.borrowerName,
                  })
                }}
              </p>
              <p class="muted">
                {{
                  t('signLink.validUntil', {
                    date: v.expiresAt | missalDate: 'date',
                  })
                }}
              </p>
              <h2>{{ v.title }}</h2>
              <div
                class="text"
                tabindex="0"
                role="region"
                [attr.aria-label]="t('loans.agreement.text')"
                data-testid="agreement-text"
                [textContent]="v.text"
              ></div>

              <mat-form-field class="name">
                <mat-label>{{ t('signLink.yourName') }}</mat-label>
                <input
                  matInput
                  autocomplete="name"
                  [value]="signerName()"
                  (input)="signerName.set($any($event.target).value)"
                />
                @if (fieldErrors()['signerName']; as e) {
                  <mat-hint class="error">{{ t(e) }}</mat-hint>
                }
              </mat-form-field>
              <mat-checkbox
                [checked]="confirmed()"
                (change)="confirmed.set($event.checked)"
                data-testid="sign-link-confirm"
              >
                {{ t('signLink.confirm', { name: v.borrowerName }) }}
              </mat-checkbox>
              <h2>{{ t('signLink.signature') }}</h2>
              <missal-signature-pad (changed)="image.set($event)" />
              @if (error(); as e) {
                <p class="error" role="alert">{{ t(e) }}</p>
              }
              <div class="buttons">
                <button
                  mat-flat-button
                  type="button"
                  [disabled]="!confirmed() || !image() || busy()"
                  (click)="submit(v.contentSha256)"
                >
                  {{ t('signLink.submit') }}
                </button>
              </div>
            }
          }
        }
      </main>
    </ng-container>
  `,
  styles: `
    .page {
      max-width: 760px;
      margin: 0 auto;
      padding: 24px 16px 48px;
      display: grid;
      gap: 12px;
    }
    h1 {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 8px 0 0;
      font: var(--mat-sys-title-medium);
    }
    .lead {
      font: var(--mat-sys-body-large);
      margin: 0;
    }
    .muted {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 50vh;
      overflow: auto;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
      font: var(--mat-sys-body-medium);
    }
    .name {
      max-width: 420px;
    }
    .buttons {
      display: flex;
      gap: 8px;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class SignLinkPage implements OnInit {
  readonly token = input.required<string>();

  private readonly http = inject(HttpClient);
  protected readonly state = signal<'loading' | 'invalid' | 'form' | 'done'>(
    'loading',
  );
  protected readonly view = signal<LinkSigningView | null>(null);
  protected readonly signerName = signal('');
  protected readonly confirmed = signal(false);
  protected readonly image = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  private get url(): string {
    return `/api/sign/${encodeURIComponent(this.token())}`;
  }

  async ngOnInit(): Promise<void> {
    try {
      this.view.set(
        await firstValueFrom(this.http.get<LinkSigningView>(this.url)),
      );
      this.state.set('form');
    } catch {
      this.state.set('invalid');
    }
  }

  protected async submit(contentSha256: string): Promise<void> {
    const parsed = linkSignSchema.safeParse({
      contentSha256,
      image: this.image(),
      signerName: this.signerName(),
      confirmed: this.confirmed(),
    });
    if (!parsed.success) {
      this.fieldErrors.set(
        Object.fromEntries(
          parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
        ),
      );
      return;
    }
    this.fieldErrors.set({});
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.http.post(this.url, parsed.data));
      this.state.set('done');
    } catch (e) {
      const err = toUiError(e);
      if (err.code === 'NOT_FOUND') this.state.set('invalid');
      this.fieldErrors.set(err.fields);
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
