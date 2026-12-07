import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoDirective } from '@jsverse/transloco';
import type { LoanAgreementInfo, LoanDetail } from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { MissalDatePipe } from '../../shared/date.pipe';
import { SignaturePadComponent } from '../../shared/signature-pad.component';

type InPerson = LoanAgreementInfo['inPerson'][number];
/** Wer gerade unterschreibt: die angemeldete Person selbst oder jemand vor Ort. */
type Signing = { kind: 'self' } | { kind: 'inPerson'; person: InPerson };

/** Leihvertrag einer Ausleihe: Text, wer schon unterschrieben hat, Unterschriftenfeld. */
@Component({
  selector: 'missal-loan-agreement',
  imports: [
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatIconModule,
    MissalDatePipe,
    SignaturePadComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (loan().agreement; as a) {
        <mat-card appearance="outlined" data-testid="agreement">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('loans.agreement.title') }}</h2></mat-card-title
            >
            <mat-card-subtitle>{{ a.title }}</mat-card-subtitle>
          </mat-card-header>
          <mat-card-content>
            <ul class="signers" data-testid="agreement-signers">
              @for (s of a.signers; track s.role) {
                <li>
                  <mat-icon aria-hidden="true">{{
                    s.signedAt ? 'check_circle' : 'radio_button_unchecked'
                  }}</mat-icon>
                  <span>
                    <strong>{{ t('loans.agreement.roles.' + s.role) }}:</strong>
                    @if (s.signedAt) {
                      {{
                        t('loans.agreement.signedBy', {
                          name: s.name,
                          date: s.signedAt | missalDate: 'dateTime',
                        })
                      }}
                    } @else {
                      {{ t('loans.agreement.missing') }}
                    }
                  </span>
                </li>
              }
            </ul>

            <div
              class="text"
              tabindex="0"
              role="region"
              [attr.aria-label]="t('loans.agreement.text')"
              data-testid="agreement-text"
              [textContent]="a.text"
            ></div>

            @if (a.status === 'pending_signatures') {
              @if (signing(); as s) {
                <section class="panel" aria-labelledby="signing-title">
                  <h3 id="signing-title">
                    @if (s.kind === 'self') {
                      {{ t('loans.agreement.signSelf') }}
                    } @else {
                      {{
                        t('loans.agreement.signFor', {
                          name: s.person.name,
                          role: t('loans.agreement.roles.' + s.person.role),
                        })
                      }}
                    }
                  </h3>
                  @if (s.kind === 'inPerson') {
                    <p class="hint">{{ t('loans.agreement.handDevice') }}</p>
                  }
                  <mat-checkbox
                    [checked]="read()"
                    (change)="read.set($event.checked)"
                    data-testid="agreement-read"
                  >
                    {{ t('loans.agreement.read') }}
                  </mat-checkbox>
                  <missal-signature-pad (changed)="image.set($event)" />
                  <div class="buttons">
                    <button
                      mat-flat-button
                      type="button"
                      [disabled]="!read() || !image() || busy()"
                      (click)="submit(a.contentSha256)"
                    >
                      {{ t('loans.agreement.submit') }}
                    </button>
                    <button mat-button type="button" (click)="stop()">
                      {{ t('loans.actions.back') }}
                    </button>
                  </div>
                </section>
              } @else if (a.canSign || a.inPerson.length) {
                <div class="buttons">
                  @if (a.canSign) {
                    <button
                      mat-flat-button
                      type="button"
                      (click)="begin({ kind: 'self' })"
                    >
                      {{ t('loans.agreement.sign') }}
                    </button>
                  }
                  @for (p of a.inPerson; track p.membershipId) {
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="begin({ kind: 'inPerson', person: p })"
                    >
                      {{ t('loans.agreement.signInPerson', { name: p.name }) }}
                    </button>
                  }
                </div>
              }
            }
            @if (error(); as e) {
              <p class="error" role="alert">{{ t(e) }}</p>
            }
          </mat-card-content>
        </mat-card>
      }
    </ng-container>
  `,
  styles: `
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    h3 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .signers {
      list-style: none;
      padding: 0;
      margin: 8px 0 16px;
      display: grid;
      gap: 4px;
    }
    .signers li {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 360px;
      overflow: auto;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
      font: var(--mat-sys-body-medium);
    }
    .panel {
      margin-top: 16px;
      display: grid;
      gap: 12px;
    }
    .hint {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 16px;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class LoanAgreementComponent {
  readonly loan = input.required<LoanDetail>();
  /** Neuer Stand der Ausleihe nach einer Unterschrift. */
  readonly updated = output<LoanDetail>();

  private readonly http = inject(HttpClient);
  protected readonly signing = signal<Signing | null>(null);
  protected readonly read = signal(false);
  protected readonly image = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected begin(s: Signing): void {
    this.signing.set(s);
    this.read.set(false);
    this.image.set(null);
    this.error.set(null);
  }

  protected stop(): void {
    this.signing.set(null);
  }

  protected async submit(contentSha256: string): Promise<void> {
    const s = this.signing();
    const image = this.image();
    if (!s || !image) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const next = await firstValueFrom(
        this.http.post<LoanDetail>(`/api/school/loans/${this.loan().id}/sign`, {
          contentSha256,
          image,
          ...(s.kind === 'inPerson'
            ? { signerMembershipId: s.person.membershipId }
            : {}),
        }),
      );
      this.signing.set(null);
      this.updated.emit(next);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
