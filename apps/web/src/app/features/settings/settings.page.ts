import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DEFAULT_REMINDER_SETTINGS,
  RETENTION_DEFAULTS,
  RETENTION_MAXIMUM_MONTHS,
  RETENTION_MINIMUMS,
  retentionSettings,
  type RetentionKey,
  type SchoolSettings,
  type SchoolSettingsResponse,
  type TeacherScope,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';

const APPROVERS = ['school_admin', 'device_issuer', 'teacher'] as const;
type Approver = (typeof APPROVERS)[number];

/** „3, 1“ → [3, 1]; null bei ungültiger Eingabe. */
function parseDays(value: string): number[] | null {
  const parts = value
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const days = parts.map(Number);
  return days.every((d) => Number.isInteger(d) && d >= 0 && d <= 60)
    ? days
    : null;
}

/** Einstellungen der Schule: Ausleihe, Lehrkräfte, Erinnerungen, Termine, Datenschutz, Löschfristen. */
@Component({
  selector: 'missal-settings-page',
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <h1>{{ t('schoolSettings.title') }}</h1>
      <p class="sub">{{ name() }} · {{ t('schoolSettings.intro') }}</p>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      <form [formGroup]="form" (ngSubmit)="save()" class="grid">
        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('schoolSettings.loans.title') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content class="fields">
            <fieldset>
              <legend>{{ t('schoolSettings.loans.approvers') }}</legend>
              @for (r of approvers; track r) {
                <mat-checkbox
                  [checked]="approverRoles().includes(r)"
                  (change)="toggleApprover(r, $event.checked)"
                  >{{ t('roles.' + r) }}</mat-checkbox
                >
              }
            </fieldset>
            <mat-slide-toggle formControlName="shortTermRequiresAgreement">{{
              t('schoolSettings.loans.shortTermRequiresAgreement')
            }}</mat-slide-toggle>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('schoolSettings.people.title') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content class="fields">
            <fieldset>
              <legend id="teacher-scope">
                {{ t('schoolSettings.people.teacherScope') }}
              </legend>
              <mat-radio-group
                formControlName="teacherScope"
                aria-labelledby="teacher-scope"
                class="radios"
              >
                <mat-radio-button value="school">{{
                  t('schoolSettings.people.teacherScopeSchool')
                }}</mat-radio-button>
                <mat-radio-button value="class">{{
                  t('schoolSettings.people.teacherScopeClass')
                }}</mat-radio-button>
              </mat-radio-group>
            </fieldset>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>
                {{ t('schoolSettings.reminders.title') }}
              </h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content class="fields">
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.reminders.daysBeforeDue')
              }}</mat-label>
              <input matInput formControlName="daysBeforeDue" />
              @if (form.controls.daysBeforeDue.errors) {
                <mat-error>{{ t('schoolSettings.invalidDays') }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.reminders.overdueRepeatDays')
              }}</mat-label>
              <input
                matInput
                type="number"
                min="1"
                max="60"
                formControlName="overdueRepeatDays"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.reminders.notifyHomeroomAfterDays')
              }}</mat-label>
              <input
                matInput
                type="number"
                min="0"
                max="120"
                formControlName="notifyHomeroomAfterDays"
              />
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>
                {{ t('schoolSettings.appointments.title') }}
              </h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content class="fields">
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.appointments.cutoff')
              }}</mat-label>
              <input
                matInput
                type="number"
                min="0"
                max="168"
                formControlName="cutoff"
              />
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('schoolSettings.privacy.title') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content class="fields">
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.privacy.contactName')
              }}</mat-label>
              <input matInput formControlName="contactName" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.privacy.contactEmail')
              }}</mat-label>
              <input matInput type="email" formControlName="contactEmail" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.privacy.privacyPolicyUrl')
              }}</mat-label>
              <input matInput type="url" formControlName="privacyPolicyUrl" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{
                t('schoolSettings.privacy.imprintUrl')
              }}</mat-label>
              <input matInput type="url" formControlName="imprintUrl" />
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" class="wide">
          <mat-card-header>
            <mat-card-title
              ><h2>
                {{ t('schoolSettings.retention.title') }}
              </h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            <p class="sub">{{ t('schoolSettings.retention.intro') }}</p>
            <div class="retention" formGroupName="retention">
              @for (k of retentionKeys; track k) {
                <mat-form-field>
                  <mat-label>{{
                    t('schoolSettings.retention.' + k)
                  }}</mat-label>
                  <input
                    matInput
                    type="number"
                    [min]="minimums[k]"
                    [max]="maxMonths"
                    [formControlName]="k"
                  />
                  <mat-hint>{{
                    t('schoolSettings.retention.minimum', {
                      months: minimums[k],
                    })
                  }}</mat-hint>
                  @if (form.controls.retention.controls[k].errors) {
                    <mat-error>{{
                      t('retention.validation.min', { months: minimums[k] })
                    }}</mat-error>
                  }
                </mat-form-field>
              }
            </div>
            <p class="sub">{{ t('schoolSettings.retention.fixed') }}</p>
          </mat-card-content>
        </mat-card>

        <div class="wide">
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ t('schoolSettings.save') }}
          </button>
        </div>
      </form>
    </ng-container>
  `,
  styles: `
    h1 {
      margin: 0;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .sub {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .fields {
      display: grid;
      gap: 4px;
    }
    fieldset {
      border: 0;
      margin: 0 0 8px;
      padding: 0;
      display: grid;
    }
    legend {
      margin-bottom: 4px;
    }
    .radios {
      display: grid;
    }
    .retention {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
      gap: 8px 16px;
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class SettingsPage {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(FormBuilder);
  protected readonly approvers = APPROVERS;
  protected readonly retentionKeys = Object.keys(
    RETENTION_DEFAULTS,
  ) as RetentionKey[];
  protected readonly minimums = RETENTION_MINIMUMS;
  protected readonly maxMonths = RETENTION_MAXIMUM_MONTHS;
  protected readonly name = signal('');
  protected readonly approverRoles = signal<Approver[]>(['school_admin']);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  /** Alles, was die Seite nicht bearbeitet, bleibt erhalten. */
  private current: SchoolSettings = {};

  protected readonly form = this.fb.nonNullable.group({
    shortTermRequiresAgreement: false,
    teacherScope: 'school' as TeacherScope,
    daysBeforeDue: [
      DEFAULT_REMINDER_SETTINGS.daysBeforeDue.join(', '),
      (c: { value: string }) => (parseDays(c.value) ? null : { days: true }),
    ],
    overdueRepeatDays: DEFAULT_REMINDER_SETTINGS.overdueRepeatDays,
    notifyHomeroomAfterDays: DEFAULT_REMINDER_SETTINGS.notifyHomeroomAfterDays,
    cutoff: 0,
    contactName: '',
    contactEmail: '',
    privacyPolicyUrl: '',
    imprintUrl: '',
    retention: this.fb.nonNullable.group(
      Object.fromEntries(
        (Object.keys(RETENTION_DEFAULTS) as RetentionKey[]).map((k) => [
          k,
          [
            RETENTION_DEFAULTS[k] as number,
            [
              Validators.required,
              Validators.min(RETENTION_MINIMUMS[k]),
              Validators.max(RETENTION_MAXIMUM_MONTHS),
            ],
          ],
        ]),
      ) as Record<RetentionKey, [number, ReturnType<typeof Validators.min>[]]>,
    ),
  });

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<SchoolSettingsResponse>('/api/school/settings'),
      );
      const s = res.settings;
      this.current = s;
      this.name.set(res.name);
      this.approverRoles.set([...(s.loans?.approverRoles ?? ['school_admin'])]);
      this.form.reset({
        shortTermRequiresAgreement:
          s.loans?.shortTermRequiresAgreement ?? false,
        teacherScope: s.people?.teacherScope ?? 'school',
        daysBeforeDue: (
          s.reminders?.daysBeforeDue ?? DEFAULT_REMINDER_SETTINGS.daysBeforeDue
        ).join(', '),
        overdueRepeatDays:
          s.reminders?.overdueRepeatDays ??
          DEFAULT_REMINDER_SETTINGS.overdueRepeatDays,
        notifyHomeroomAfterDays:
          s.reminders?.notifyHomeroomAfterDays ??
          DEFAULT_REMINDER_SETTINGS.notifyHomeroomAfterDays,
        cutoff: s.appointments?.selfServiceCutoffHours ?? 0,
        contactName: s.privacy?.contactName ?? '',
        contactEmail: s.privacy?.contactEmail ?? '',
        privacyPolicyUrl: s.privacy?.privacyPolicyUrl ?? '',
        imprintUrl: s.privacy?.imprintUrl ?? '',
        retention: retentionSettings(s),
      });
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected toggleApprover(r: Approver, on: boolean): void {
    const next = new Set(this.approverRoles());
    if (on) next.add(r);
    else next.delete(r);
    this.approverRoles.set(APPROVERS.filter((a) => next.has(a)));
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    const days = parseDays(v.daysBeforeDue);
    if (!days || this.form.controls.retention.invalid) return;
    const privacy = Object.fromEntries(
      Object.entries({
        contactName: v.contactName.trim(),
        contactEmail: v.contactEmail.trim(),
        privacyPolicyUrl: v.privacyPolicyUrl.trim(),
        imprintUrl: v.imprintUrl.trim(),
      }).filter(([, value]) => value),
    );
    const settings: SchoolSettings = {
      ...this.current,
      loans: {
        ...this.current.loans,
        approverRoles: this.approverRoles().length
          ? this.approverRoles()
          : ['school_admin'],
        shortTermRequiresAgreement: v.shortTermRequiresAgreement,
      },
      people: { ...this.current.people, teacherScope: v.teacherScope },
      reminders: {
        daysBeforeDue: days,
        overdueRepeatDays: Number(v.overdueRepeatDays),
        notifyHomeroomAfterDays: Number(v.notifyHomeroomAfterDays),
      },
      appointments: { selfServiceCutoffHours: Number(v.cutoff) },
      privacy,
      retention: {
        ...this.current.retention,
        ...(Object.fromEntries(
          Object.entries(v.retention).map(([k, n]) => [k, Number(n)]),
        ) as Record<RetentionKey, number>),
      },
    };
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      await firstValueFrom(this.http.put('/api/school/settings', settings));
      this.message.set(this.transloco.translate('schoolSettings.saved'));
      await this.load();
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
