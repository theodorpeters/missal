import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  APPOINTMENT_PURPOSES,
  formatDate,
  holidayInputSchema,
  seriesInputSchema,
  todayInBerlin,
  WEEKDAYS,
  type AppointmentPurpose,
  type HolidayItem,
  type OfficeHoursResponse,
  type SeriesItem,
  type Weekday,
} from '@missal/domain';
import { firstValueFrom, type Observable } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Sprechzeiten (wöchentliche Serien) und Ferien. */
@Component({
  selector: 'missal-office-hours-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/appointments" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('appointments.title') }}
      </a>
      <h1>{{ t('appointments.hours.title') }}</h1>
      <p class="sub">{{ t('appointments.hours.intro') }}</p>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (data(); as d) {
        <div class="grid">
          <mat-card appearance="outlined">
            <mat-card-content>
              <ul class="list" data-testid="series">
                @for (s of d.series; track s.id) {
                  <li>
                    <div>
                      <strong>{{
                        t('appointments.purposes.' + s.purpose)
                      }}</strong>
                      · {{ s.location.name }}
                    </div>
                    <div>{{ summary(s) }}</div>
                    <div class="muted">
                      {{
                        t('appointments.hours.since', {
                          from: date(s.validFrom),
                        })
                      }}
                      @if (s.validUntil) {
                        {{
                          t('appointments.hours.until', {
                            until: date(s.validUntil),
                          })
                        }}
                      }
                    </div>
                    @if (!s.validUntil || s.validUntil > today) {
                      <button
                        mat-button
                        type="button"
                        [disabled]="busy()"
                        (click)="end(s)"
                      >
                        {{ t('appointments.hours.end') }}
                      </button>
                    }
                  </li>
                } @empty {
                  <li class="muted">{{ t('appointments.hours.none') }}</li>
                }
              </ul>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('appointments.hours.new') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <form [formGroup]="form" (ngSubmit)="create()">
                <mat-form-field>
                  <mat-label>{{ t('appointments.hours.purpose') }}</mat-label>
                  <mat-select formControlName="purpose">
                    @for (p of purposes; track p) {
                      <mat-option [value]="p">{{
                        t('appointments.purposes.' + p)
                      }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field>
                  <mat-label>{{ t('appointments.hours.location') }}</mat-label>
                  <mat-select formControlName="locationId">
                    @for (l of d.locations; track l.id) {
                      <mat-option [value]="l.id">{{ l.name }}</mat-option>
                    }
                  </mat-select>
                  @if (errorKey(form.controls.locationId); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
                <fieldset>
                  <legend>{{ t('appointments.hours.weekdays') }}</legend>
                  <div class="days">
                    @for (w of weekdays; track w) {
                      <mat-checkbox
                        [checked]="days().includes(w)"
                        (change)="toggleDay(w, $event.checked)"
                        >{{ t('appointments.weekdays.' + w) }}</mat-checkbox
                      >
                    }
                  </div>
                </fieldset>
                <div class="row">
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.startTime')
                    }}</mat-label>
                    <input
                      matInput
                      formControlName="startTime"
                      inputmode="numeric"
                    />
                    @if (errorKey(form.controls.startTime); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.duration')
                    }}</mat-label>
                    <input
                      matInput
                      type="number"
                      min="5"
                      max="240"
                      formControlName="durationMinutes"
                    />
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.capacity')
                    }}</mat-label>
                    <input
                      matInput
                      type="number"
                      min="1"
                      max="50"
                      formControlName="capacity"
                    />
                  </mat-form-field>
                </div>
                <div class="row">
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.validFrom')
                    }}</mat-label>
                    <input matInput formControlName="validFrom" />
                    @if (errorKey(form.controls.validFrom); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.validUntil')
                    }}</mat-label>
                    <input matInput formControlName="validUntil" />
                    @if (errorKey(form.controls.validUntil); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                </div>
                <button
                  mat-flat-button
                  type="submit"
                  [disabled]="busy() || days().length === 0"
                >
                  {{ t('appointments.hours.create') }}
                </button>
              </form>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('appointments.hours.holidays') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ul class="list" data-testid="holidays">
                @for (h of d.holidays; track h.id) {
                  <li class="holiday">
                    <span
                      ><strong>{{ h.name }}</strong> · {{ date(h.startsOn) }}–{{
                        date(h.endsOn)
                      }}</span
                    >
                    @if (d.canManageHolidays) {
                      <button
                        mat-icon-button
                        type="button"
                        [attr.aria-label]="
                          t('appointments.hours.removeHoliday', {
                            name: h.name,
                          })
                        "
                        (click)="removeHoliday(h)"
                      >
                        <mat-icon aria-hidden="true">delete</mat-icon>
                      </button>
                    }
                  </li>
                } @empty {
                  <li class="muted">
                    {{ t('appointments.hours.noHolidays') }}
                  </li>
                }
              </ul>
              @if (d.canManageHolidays) {
                <form
                  class="row"
                  [formGroup]="holidayForm"
                  (ngSubmit)="addHoliday()"
                >
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.holidayName')
                    }}</mat-label>
                    <input matInput formControlName="name" />
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.holidayFrom')
                    }}</mat-label>
                    <input matInput formControlName="startsOn" />
                    @if (errorKey(holidayForm.controls.startsOn); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{
                      t('appointments.hours.holidayTo')
                    }}</mat-label>
                    <input matInput formControlName="endsOn" />
                    @if (errorKey(holidayForm.controls.endsOn); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                  <button mat-stroked-button type="submit" [disabled]="busy()">
                    {{ t('appointments.hours.addHoliday') }}
                  </button>
                </form>
              }
            </mat-card-content>
          </mat-card>
        </div>
      }
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .list {
      list-style: none;
      margin: 0 0 12px;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .holiday {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    form {
      display: grid;
      gap: 4px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 12px;
      align-items: baseline;
    }
    .row mat-form-field {
      flex: 1 1 140px;
    }
    fieldset {
      border: 0;
      margin: 0 0 8px;
      padding: 0;
    }
    legend {
      margin-bottom: 4px;
    }
    .days {
      display: flex;
      flex-wrap: wrap;
      gap: 0 8px;
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class OfficeHoursPage {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly purposes = APPOINTMENT_PURPOSES;
  protected readonly weekdays = WEEKDAYS;
  protected readonly today = todayInBerlin();
  protected readonly data = signal<OfficeHoursResponse | null>(null);
  protected readonly days = signal<Weekday[]>(['TU', 'TH']);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    purpose: this.fb.nonNullable.control<AppointmentPurpose>('pickup'),
    locationId: [''],
    startTime: ['10:00', zodValidator(seriesInputSchema.shape.startTime)],
    durationMinutes: [20],
    capacity: [4],
    validFrom: [formatDate(this.today)],
    validUntil: [''],
  });
  protected readonly holidayForm = this.fb.nonNullable.group({
    name: ['', zodValidator(holidayInputSchema.shape.name)],
    startsOn: [''],
    endsOn: [''],
  });

  constructor() {
    void this.load();
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  protected summary(s: SeriesItem): string {
    return this.transloco.translate('appointments.hours.summary', {
      days: s.weekdays
        .map((w) => this.transloco.translate('appointments.weekdays.' + w))
        .join(', '),
      time: s.startTime,
      minutes: s.durationMinutes,
      capacity: s.capacity,
    });
  }

  protected toggleDay(w: Weekday, on: boolean): void {
    const next = new Set(this.days());
    if (on) next.add(w);
    else next.delete(w);
    this.days.set(WEEKDAYS.filter((d) => next.has(d)));
  }

  private async load(): Promise<void> {
    try {
      const d = await firstValueFrom(
        this.http.get<OfficeHoursResponse>('/api/school/appointments/hours'),
      );
      this.data.set(d);
      if (!this.form.controls.locationId.value && d.locations[0]) {
        this.form.controls.locationId.setValue(d.locations[0].id);
      }
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async create(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    await this.run(
      this.http.post('/api/school/appointments/series', {
        ...this.form.getRawValue(),
        weekdays: this.days(),
      }),
      'appointments.hours.created',
      this.form,
    );
  }

  protected async end(s: SeriesItem): Promise<void> {
    await this.run(
      this.http.post(`/api/school/appointments/series/${s.id}/end`, {}),
      'appointments.hours.ended',
    );
  }

  protected async addHoliday(): Promise<void> {
    this.holidayForm.markAllAsTouched();
    if (this.holidayForm.invalid) return;
    const ok = await this.run(
      this.http.post(
        '/api/school/appointments/holidays',
        this.holidayForm.getRawValue(),
      ),
      'appointments.hours.holidayAdded',
      this.holidayForm,
    );
    if (ok) this.holidayForm.reset();
  }

  protected async removeHoliday(h: HolidayItem): Promise<void> {
    await this.run(
      this.http.delete(`/api/school/appointments/holidays/${h.id}`),
      null,
    );
  }

  private async run(
    call: Observable<unknown>,
    done: string | null,
    form?: { get(name: string): { setErrors(e: object): void } | null },
  ): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      await firstValueFrom(call);
      if (done) this.message.set(this.transloco.translate(done));
      await this.load();
      return true;
    } catch (e) {
      const err = toUiError(e);
      for (const [field, key] of Object.entries(err.fields)) {
        form?.get(field)?.setErrors({ server: key });
      }
      this.error.set(err.messageKey);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
