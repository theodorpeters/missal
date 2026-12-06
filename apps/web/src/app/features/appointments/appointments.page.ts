import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatRadioModule } from '@angular/material/radio';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { formatDate } from '@missal/i18n';
import type {
  AppointmentItem,
  AppointmentSlotItem,
  AppointmentSubject,
  MyAppointmentsResponse,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { MissalDatePipe } from '../../shared/date.pipe';

interface SlotDay {
  date: string;
  slots: AppointmentSlotItem[];
}

/** Eigene Termine und Buchung (Abholen, Zurückgeben, Reparatur). */
@Component({
  selector: 'missal-appointments-page',
  imports: [
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatRadioModule,
    CanDirective,
    MissalDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h1>{{ t('appointments.title') }}</h1>
        <div class="links" *missalCan="'appointment.day_list'; scope: 'school'">
          <a mat-stroked-button routerLink="/appointments/day">
            <mat-icon aria-hidden="true">today</mat-icon
            >{{ t('appointments.staff.day') }}
          </a>
          <a mat-stroked-button routerLink="/appointments/hours">
            <mat-icon aria-hidden="true">schedule</mat-icon
            >{{ t('appointments.staff.hours') }}
          </a>
        </div>
      </div>
      <p class="sub">{{ t('appointments.intro') }}</p>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }

      @if (data(); as d) {
        <div class="grid">
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('appointments.mine') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              <ul class="list" data-testid="my-appointments">
                @for (a of d.upcoming; track a.id) {
                  <li>
                    <div>
                      <strong>{{ a.startsAt | missalDate: 'dateTime' }}</strong>
                      · {{ a.location.name }}
                    </div>
                    <div class="muted">
                      {{ t('appointments.purposes.' + a.purpose) }}:
                      {{ a.subject }}
                    </div>
                    <button
                      mat-button
                      type="button"
                      [disabled]="busy()"
                      (click)="cancel(a)"
                    >
                      {{ t('appointments.cancel') }}
                    </button>
                  </li>
                } @empty {
                  <li class="muted">{{ t('appointments.none') }}</li>
                }
              </ul>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('appointments.book') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (d.subjects.length === 0) {
                <p class="muted">{{ t('appointments.nothingToBook') }}</p>
              } @else {
                <mat-radio-group
                  class="subjects"
                  [attr.aria-label]="t('appointments.what')"
                  [value]="subject()?.id"
                  (change)="choose($event.value)"
                >
                  @for (s of d.subjects; track s.id) {
                    <mat-radio-button [value]="s.id">
                      {{ t('appointments.purposes.' + s.purpose) }}:
                      {{ s.subject }}
                    </mat-radio-button>
                  }
                </mat-radio-group>
              }
              @if (subject()) {
                @if (days().length === 0 && slotsLoaded()) {
                  <p class="muted">{{ t('appointments.noSlots') }}</p>
                }
                @for (day of days(); track day.date) {
                  <h3>{{ day.slots[0]?.startsAt | missalDate }}</h3>
                  <div class="slots" data-testid="slots">
                    @for (s of day.slots; track s.id) {
                      <button
                        mat-stroked-button
                        type="button"
                        [disabled]="busy()"
                        (click)="book(s)"
                      >
                        {{ s.startsAt | missalDate: 'time' }}
                        <span class="muted">
                          · {{ s.location.name }} ·
                          {{ t('appointments.free', { count: s.free }) }}</span
                        >
                      </button>
                    }
                  </div>
                }
              }
            </mat-card-content>
          </mat-card>
        </div>
      }
    </ng-container>
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }
    h1 {
      margin: 0;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    h3 {
      font: var(--mat-sys-title-small);
      margin: 16px 0 8px;
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .subjects {
      display: grid;
      gap: 4px;
    }
    .slots {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class AppointmentsPage implements OnInit {
  /** Vorauswahl aus der Adresse (?loanId=… oder ?ticketId=…). */
  readonly loanId = input<string>();
  readonly ticketId = input<string>();

  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  protected readonly data = signal<MyAppointmentsResponse | null>(null);
  protected readonly subject = signal<AppointmentSubject | null>(null);
  protected readonly slots = signal<AppointmentSlotItem[]>([]);
  protected readonly slotsLoaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  /** Zeitfenster nach Tag gruppiert (Tag in Berlin). */
  protected readonly days = computed<SlotDay[]>(() => {
    const out: SlotDay[] = [];
    for (const s of this.slots()) {
      const date = formatDate(s.startsAt);
      const last = out.at(-1);
      if (last?.date === date) last.slots.push(s);
      else out.push({ date, slots: [s] });
    }
    return out;
  });

  ngOnInit(): void {
    void this.load(this.loanId() ?? this.ticketId());
  }

  private async load(preselect?: string): Promise<void> {
    try {
      const d = await firstValueFrom(
        this.http.get<MyAppointmentsResponse>('/api/school/appointments/mine'),
      );
      this.data.set(d);
      const pick =
        d.subjects.find((s) => s.id === preselect) ??
        (d.subjects.length === 1 ? d.subjects[0] : undefined);
      if (pick) await this.choose(pick.id);
      else {
        this.subject.set(null);
        this.slots.set([]);
      }
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async choose(id: string): Promise<void> {
    const s = this.data()?.subjects.find((x) => x.id === id) ?? null;
    this.subject.set(s);
    this.slotsLoaded.set(false);
    if (!s) return;
    try {
      this.slots.set(
        await firstValueFrom(
          this.http.get<AppointmentSlotItem[]>(
            '/api/school/appointments/slots',
            { params: new HttpParams().set('purpose', s.purpose) },
          ),
        ),
      );
      this.slotsLoaded.set(true);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async book(slot: AppointmentSlotItem): Promise<void> {
    const s = this.subject();
    if (!s) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const a = await firstValueFrom(
        this.http.post<AppointmentItem>('/api/school/appointments', {
          slotId: slot.id,
          [s.kind === 'loan' ? 'loanId' : 'ticketId']: s.id,
        }),
      );
      this.message.set(
        this.transloco.translate('appointments.booked', {
          when: formatDate(a.startsAt, 'dateTime'),
          place: a.location.name,
        }),
      );
      await this.load();
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
      await this.choose(s.id);
    } finally {
      this.busy.set(false);
    }
  }

  protected async cancel(a: AppointmentItem): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.http.post(`/api/school/appointments/${a.id}/cancel`, {}),
      );
      this.message.set(this.transloco.translate('appointments.cancelled'));
      await this.load();
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
