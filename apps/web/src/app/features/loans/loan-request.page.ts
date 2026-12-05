import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  createLoanSchema,
  DEVICE_TYPES,
  LOAN_KINDS,
  type DeviceType,
  type LoanDetail,
  type LoanKind,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';

interface Member {
  membershipId: string;
  givenName: string;
  familyName: string;
  classes: string[];
}

/** Antrag stellen: für sich selbst, oder (Schul-Admin) für eine andere Person. */
@Component({
  selector: 'missal-loan-request-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/loans" class="back"
        >← {{ t('loans.detail.back') }}</a
      >
      <h1>{{ t('loans.form.title') }}</h1>
      <p class="muted">{{ t('loans.form.intro') }}</p>
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      <mat-card appearance="outlined">
        <mat-card-content>
          <form
            [formGroup]="form"
            (ngSubmit)="submit()"
            class="form"
            novalidate
          >
            @if (forOthers()) {
              <mat-form-field>
                <mat-label>{{ t('loans.form.forWhom') }}</mat-label>
                <mat-select formControlName="borrowerMembershipId">
                  <mat-option [value]="null">{{
                    t('loans.form.self')
                  }}</mat-option>
                  @for (m of members(); track m.membershipId) {
                    <mat-option [value]="m.membershipId">
                      {{ m.givenName }} {{ m.familyName }}
                      @if (m.classes.length) {
                        ({{ m.classes.join(', ') }})
                      }
                    </mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            <mat-radio-group
              formControlName="kind"
              [attr.aria-label]="t('loans.kind')"
              class="kinds"
            >
              @for (k of kinds; track k) {
                <mat-radio-button [value]="k">{{
                  t('loans.kinds.' + k)
                }}</mat-radio-button>
              }
            </mat-radio-group>
            <mat-form-field>
              <mat-label>{{ t('loans.form.deviceType') }}</mat-label>
              <mat-select formControlName="requestedDeviceType">
                <mat-option [value]="null">{{
                  t('loans.form.anyType')
                }}</mat-option>
                @for (type of types; track type) {
                  <mat-option [value]="type">{{
                    t('devices.types.' + type)
                  }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <div class="row">
              <mat-form-field>
                <mat-label
                  >{{ t('loans.startsOn') }} ({{
                    t('common.optional')
                  }})</mat-label
                >
                <input
                  matInput
                  formControlName="startsOn"
                  inputmode="numeric"
                  autocomplete="off"
                />
                <mat-hint>{{ t('devices.dateHint') }}</mat-hint>
                @if (errorKey(form.controls.startsOn); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label
                  >{{ t('loans.dueOn') }}
                  @if (kind() === 'long_term') {
                    ({{ t('common.optional') }})
                  }
                </mat-label>
                <input
                  matInput
                  formControlName="dueOn"
                  inputmode="numeric"
                  autocomplete="off"
                />
                <mat-hint>{{ t('devices.dateHint') }}</mat-hint>
                @if (errorKey(form.controls.dueOn); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
            </div>
            <mat-form-field>
              <mat-label>{{ t('loans.form.reason') }}</mat-label>
              <textarea matInput formControlName="reason" rows="3"></textarea>
              <mat-hint>{{ t('loans.form.reasonHint') }}</mat-hint>
            </mat-form-field>
            <div class="buttons">
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('loans.form.submit') }}
              </button>
              <a mat-button routerLink="/loans">{{ t('loans.form.cancel') }}</a>
            </div>
          </form>
        </mat-card-content>
      </mat-card>
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    mat-card {
      max-width: 640px;
    }
    .form {
      display: grid;
      gap: 8px;
      padding-top: 8px;
    }
    .kinds {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      margin-bottom: 8px;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
    }
    .buttons {
      display: flex;
      gap: 8px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class LoanRequestPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly kinds = LOAN_KINDS;
  protected readonly types = DEVICE_TYPES;

  protected readonly members = signal<Member[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly forOthers = computed(() =>
    this.session.can('loan.request', 'school'),
  );

  private readonly s = createLoanSchema.shape;
  protected readonly form = this.fb.group({
    borrowerMembershipId: this.fb.control<string | null>(null),
    kind: this.fb.nonNullable.control<LoanKind>('long_term'),
    requestedDeviceType: this.fb.control<DeviceType | null>(null),
    startsOn: this.fb.nonNullable.control('', zodValidator(this.s.startsOn)),
    dueOn: this.fb.nonNullable.control('', zodValidator(this.s.dueOn)),
    reason: this.fb.nonNullable.control('', zodValidator(this.s.reason)),
  });
  protected readonly kind = toSignal(this.form.controls.kind.valueChanges, {
    initialValue: 'long_term' as LoanKind,
  });

  async ngOnInit(): Promise<void> {
    if (this.forOthers()) {
      const members = await firstValueFrom(
        this.http.get<Member[]>('/api/school/members'),
      );
      this.members.set(members);
    }
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const parsed = createLoanSchema.safeParse(this.form.getRawValue());
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        fields[String(issue.path[0])] = issue.message;
      applyServerErrors(this.form, fields);
      return this.form.markAllAsTouched();
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const loan = await firstValueFrom(
        this.http.post<LoanDetail>(
          '/api/school/loans',
          this.form.getRawValue(),
        ),
      );
      await this.router.navigate(['/loans', loan.id]);
    } catch (e) {
      const err = toUiError(e);
      applyServerErrors(this.form, err.fields);
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
