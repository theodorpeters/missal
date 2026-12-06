import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  addDays,
  formatDate,
  parseDateInput,
  todayInBerlin,
  type AppointmentItem,
  type DayListResponse,
  type DayListSlot,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { MissalDatePipe } from '../../shared/date.pipe';

/** Tagesliste der Geräteausgabe: wer kommt wann, Anwesenheit, Zeitfenster absagen. */
@Component({
  selector: 'missal-day-list-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    CanDirective,
    MissalDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/appointments" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('appointments.title') }}
      </a>
      <h1>{{ t('appointments.day.title') }}</h1>
      <nav class="dates" [attr.aria-label]="t('appointments.day.date')">
        <button
          mat-icon-button
          type="button"
          [attr.aria-label]="t('appointments.day.previous')"
          (click)="go(-1)"
        >
          <mat-icon aria-hidden="true">chevron_left</mat-icon>
        </button>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>{{ t('appointments.day.date') }}</mat-label>
          <input
            matInput
            [formControl]="dateInput"
            (change)="typed()"
            data-testid="day-date"
          />
        </mat-form-field>
        <button
          mat-icon-button
          type="button"
          [attr.aria-label]="t('appointments.day.next')"
          (click)="go(1)"
        >
          <mat-icon aria-hidden="true">chevron_right</mat-icon>
        </button>
        <button mat-button type="button" (click)="show(today)">
          {{ t('appointments.day.today') }}
        </button>
      </nav>
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (data(); as d) {
        @if (d.slots.length === 0) {
          <p class="muted">{{ t('appointments.day.empty') }}</p>
        }
        <div class="slots" data-testid="day-slots">
          @for (s of d.slots; track s.id) {
            <mat-card appearance="outlined" [class.cancelled]="s.cancelled">
              <mat-card-header>
                <mat-card-title>
                  <h2>
                    {{ s.startsAt | missalDate: 'time' }}–{{
                      s.endsAt | missalDate: 'time'
                    }}
                    · {{ t('appointments.purposes.' + s.purpose) }}
                  </h2>
                </mat-card-title>
                <mat-card-subtitle>
                  {{ s.location.name }} ·
                  @if (s.cancelled) {
                    {{ t('appointments.day.slotCancelled') }}
                  } @else {
                    {{
                      t('appointments.day.seats', {
                        booked: booked(s),
                        capacity: s.capacity,
                      })
                    }}
                  }
                </mat-card-subtitle>
              </mat-card-header>
              <mat-card-content>
                <ul class="people">
                  @for (a of s.appointments; track a.id) {
                    <li>
                      <div>
                        <strong>{{ a.attendee.name }}</strong>
                        · {{ t('appointments.statuses.' + a.status) }}
                      </div>
                      <div class="muted">{{ a.subject }}</div>
                      <div class="buttons">
                        @if (a.loanId) {
                          <a mat-button [routerLink]="['/loans', a.loanId]">{{
                            t('appointments.day.open')
                          }}</a>
                        }
                        @if (a.ticketId) {
                          <a
                            mat-button
                            [routerLink]="['/tickets', a.ticketId]"
                            >{{ t('appointments.day.open') }}</a
                          >
                        }
                        @if (a.status === 'booked') {
                          <ng-container
                            *missalCan="
                              'appointment.attendance';
                              scope: 'school'
                            "
                          >
                            <button
                              mat-stroked-button
                              type="button"
                              [disabled]="busy()"
                              (click)="attend(a, 'complete')"
                            >
                              {{ t('appointments.day.complete') }}
                            </button>
                            <button
                              mat-button
                              type="button"
                              [disabled]="busy()"
                              (click)="attend(a, 'mark_no_show')"
                            >
                              {{ t('appointments.day.noShow') }}
                            </button>
                          </ng-container>
                        }
                      </div>
                    </li>
                  } @empty {
                    <li class="muted">
                      {{ t('appointments.day.noBookings') }}
                    </li>
                  }
                </ul>
                @if (!s.cancelled) {
                  @if (cancelling() === s.id) {
                    <div class="cancel">
                      <mat-form-field class="full">
                        <mat-label>{{
                          t('appointments.day.cancelReason')
                        }}</mat-label>
                        <input matInput [formControl]="reason" />
                      </mat-form-field>
                      <button
                        mat-flat-button
                        type="button"
                        [disabled]="busy()"
                        (click)="cancelSlot(s)"
                      >
                        {{ t('appointments.day.confirm') }}
                      </button>
                      <button
                        mat-button
                        type="button"
                        (click)="cancelling.set(null)"
                      >
                        {{ t('loans.actions.back') }}
                      </button>
                    </div>
                  } @else {
                    <button
                      mat-button
                      type="button"
                      (click)="cancelling.set(s.id)"
                    >
                      {{ t('appointments.day.cancelSlot') }}
                    </button>
                  }
                }
              </mat-card-content>
            </mat-card>
          }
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
    .dates {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      margin-bottom: 16px;
    }
    .slots {
      display: grid;
      gap: 12px;
    }
    .cancelled {
      opacity: 0.7;
    }
    .people {
      list-style: none;
      margin: 0 0 8px;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .buttons,
    .cancel {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
    }
    .full {
      flex: 1 1 260px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DayListPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly today = todayInBerlin();
  protected readonly date = signal(this.today);
  protected readonly data = signal<DayListResponse | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly cancelling = signal<string | null>(null);
  protected readonly dateInput = new FormControl('', { nonNullable: true });
  protected readonly reason = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => {
        const d = parseDateInput(q.get('date') ?? '') ?? this.today;
        this.date.set(d);
        this.dateInput.setValue(formatDate(d));
        void this.load();
      });
  }

  protected booked(s: DayListSlot): number {
    return s.appointments.filter((a) => a.status !== 'cancelled').length;
  }

  protected show(date: string): void {
    void this.router.navigate([], { queryParams: { date } });
  }

  protected go(days: number): void {
    this.show(addDays(this.date(), days));
  }

  protected typed(): void {
    const d = parseDateInput(this.dateInput.value);
    if (d) this.show(d);
  }

  private async load(): Promise<void> {
    try {
      this.error.set(null);
      this.data.set(
        await firstValueFrom(
          this.http.get<DayListResponse>('/api/school/appointments/day', {
            params: new HttpParams().set('date', this.date()),
          }),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async attend(
    a: AppointmentItem,
    event: 'complete' | 'mark_no_show',
  ): Promise<void> {
    await this.run(
      firstValueFrom(
        this.http.post(`/api/school/appointments/${a.id}/attendance`, {
          event,
        }),
      ),
    );
  }

  protected async cancelSlot(s: DayListSlot): Promise<void> {
    await this.run(
      firstValueFrom(
        this.http.post(`/api/school/appointments/slots/${s.id}/cancel`, {
          reason: this.reason.value || null,
        }),
      ),
    );
    this.cancelling.set(null);
    this.reason.setValue('');
  }

  private async run(call: Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await call;
      await this.load();
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
