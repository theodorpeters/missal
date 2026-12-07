import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  STATS_FIRST_YEAR,
  statsToCsv,
  type StatMetric,
  type StatsRow,
  type UsageStatsResponse,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { downloadText } from '../../shared/download';

/**
 * Statistik ohne Personen (Schul-Admin): Ausleihen, Meldungen und Termine eines
 * Jahres, auch wenn die Vorgänge nach der Löschfrist schon gelöscht sind.
 */
@Component({
  selector: 'missal-stats-page',
  imports: [
    TranslocoDirective,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <header class="head">
        <h1>{{ t('stats.title') }}</h1>
        <div class="tools">
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>{{ t('stats.year') }}</mat-label>
            <mat-select
              [value]="year()"
              (selectionChange)="select($event.value)"
            >
              @for (y of years; track y) {
                <mat-option [value]="y">{{ y }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <button
            mat-stroked-button
            type="button"
            [disabled]="!stats()"
            (click)="download()"
          >
            <mat-icon aria-hidden="true">download</mat-icon>
            {{ t('stats.download') }}
          </button>
        </div>
      </header>
      <p class="sub">{{ t('stats.intro') }}</p>

      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (stats(); as s) {
        @for (metric of metrics; track metric) {
          <section [attr.aria-labelledby]="'h-' + metric">
            <h2 [id]="'h-' + metric">{{ t('stats.metrics.' + metric) }}</h2>
            @if (rowsOf(metric).length) {
              <div class="table-wrap">
                <table [attr.data-testid]="'stats-' + metric">
                  <thead>
                    <tr>
                      <th scope="col">{{ t('stats.kind') }}</th>
                      <th scope="col" class="num">{{ t('stats.count') }}</th>
                      @if (metric === 'loan') {
                        <th scope="col" class="num">
                          {{ t('stats.avgDays') }}
                        </th>
                      }
                      @if (metric === 'ticket') {
                        <th scope="col" class="num">{{ t('stats.cost') }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of rowsOf(metric); track r.key) {
                      <tr>
                        <td>{{ label(r) }}</td>
                        <td class="num">{{ r.count }}</td>
                        @if (metric === 'loan') {
                          <td class="num">{{ avgDays(r) }}</td>
                        }
                        @if (metric === 'ticket') {
                          <td class="num">{{ euro(r.costCents) }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="sub">{{ t('stats.none') }}</p>
            }
          </section>
        }

        <section aria-labelledby="h-months">
          <h2 id="h-months">{{ t('stats.byMonth') }}</h2>
          <div class="table-wrap">
            <table data-testid="stats-months">
              <thead>
                <tr>
                  <th scope="col">{{ t('stats.month') }}</th>
                  <th scope="col" class="num">
                    {{ t('stats.metrics.loan') }}
                  </th>
                  <th scope="col" class="num">
                    {{ t('stats.metrics.ticket') }}
                  </th>
                  <th scope="col" class="num">
                    {{ t('stats.metrics.appointment') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (m of s.months; track m.month) {
                  <tr>
                    <td>{{ monthName(m.month) }}</td>
                    <td class="num">{{ m.loans }}</td>
                    <td class="num">{{ m.tickets }}</td>
                    <td class="num">{{ m.appointments }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      } @else if (!error()) {
        <p role="status">{{ t('common.loading') }}</p>
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: grid;
      gap: 16px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      align-items: center;
      justify-content: space-between;
    }
    h1 {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 8px 0;
      font: var(--mat-sys-title-medium);
    }
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .sub {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      border-collapse: collapse;
      min-width: 100%;
    }
    th,
    td {
      text-align: left;
      padding: 8px 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    th {
      font: var(--mat-sys-label-large);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class StatsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);

  protected readonly metrics: StatMetric[] = ['loan', 'ticket', 'appointment'];
  protected readonly years: number[] = (() => {
    const now = new Date().getFullYear();
    const list: number[] = [];
    for (let y = now; y >= STATS_FIRST_YEAR; y--) list.push(y);
    return list;
  })();
  protected readonly year = signal(new Date().getFullYear());
  protected readonly stats = signal<UsageStatsResponse | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly byMetric = computed(() => {
    const map = new Map<StatMetric, StatsRow[]>();
    for (const r of this.stats()?.rows ?? []) {
      map.set(r.metric, [...(map.get(r.metric) ?? []), r]);
    }
    return map;
  });

  ngOnInit(): void {
    void this.load();
  }

  protected select(year: number): void {
    this.year.set(year);
    void this.load();
  }

  private async load(): Promise<void> {
    this.error.set(null);
    this.stats.set(null);
    try {
      this.stats.set(
        await firstValueFrom(
          this.http.get<UsageStatsResponse>('/api/school/stats', {
            params: { year: this.year() },
          }),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected rowsOf(metric: StatMetric): StatsRow[] {
    return this.byMetric().get(metric) ?? [];
  }

  /** Lesbarer Name der Art, aus den vorhandenen Texten zusammengesetzt. */
  protected label(r: StatsRow): string {
    const t = (key: string) => this.transloco.translate(key);
    const [a, b] = r.key.split('.');
    if (r.metric === 'loan')
      return `${t('stats.loanKinds.' + a)} · ${t('loans.statuses.' + b)}`;
    if (r.metric === 'ticket') return t('stats.ticketCategories.' + a);
    return `${t('appointments.purposes.' + a)} · ${t('stats.appointmentStatuses.' + b)}`;
  }

  protected avgDays(r: StatsRow): string {
    return r.count && r.days ? String(Math.round(r.days / r.count)) : '–';
  }

  protected euro(cents: number): string {
    return (cents / 100).toLocaleString('de-DE', {
      style: 'currency',
      currency: 'EUR',
    });
  }

  protected monthName(month: string): string {
    return new Date(`${month}T12:00:00Z`).toLocaleDateString('de-DE', {
      month: 'long',
      timeZone: 'Europe/Berlin',
    });
  }

  protected download(): void {
    const s = this.stats();
    if (!s) return;
    const t = (key: string) => this.transloco.translate(key);
    const csv = statsToCsv(s, (r) => this.label(r), [
      t('stats.area'),
      t('stats.kind'),
      t('stats.count'),
      t('stats.avgDays'),
      t('stats.cost'),
    ]);
    downloadText('﻿' + csv, `statistik-${s.year}.csv`);
  }
}
