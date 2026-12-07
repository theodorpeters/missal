import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import {
  MatPaginatorIntl,
  MatPaginatorModule,
  type PageEvent,
} from '@angular/material/paginator';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import type { TicketListResponse } from '@missal/domain';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { MissalPaginatorIntl } from '../../core/paginator-intl';
import { SessionStore } from '../../core/session.store';
import { MissalDatePipe } from '../../shared/date.pipe';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { TicketStatusComponent } from '../../shared/ticket-status.component';

type Group = 'open' | 'done' | 'all';
const GROUPS: readonly Group[] = ['open', 'done', 'all'];

/** Problemmeldungen: eigene, die der Klasse oder alle (je nach Recht). */
@Component({
  selector: 'missal-tickets-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatSlideToggleModule,
    MatTableModule,
    TranslocoDirective,
    CanDirective,
    EmptyStateComponent,
    TicketStatusComponent,
    MissalDatePipe,
  ],
  providers: [{ provide: MatPaginatorIntl, useClass: MissalPaginatorIntl }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h1>{{ t('tickets.title') }}</h1>
        <a
          mat-flat-button
          routerLink="/tickets/new"
          *missalCan="'ticket.create'"
        >
          <mat-icon aria-hidden="true">report_problem</mat-icon
          >{{ t('tickets.report') }}
        </a>
      </div>
      <p class="sub">{{ t('tickets.intro') }}</p>

      <div class="filters">
        <mat-chip-listbox
          [attr.aria-label]="t('tickets.title')"
          [value]="group()"
          (change)="set({ group: $event.value, page: null })"
        >
          @for (g of groups; track g) {
            <mat-chip-option [value]="g" [selectable]="g !== group()">
              {{ t('tickets.groups.' + g) }} ({{
                data()?.groupCounts?.[g] ?? 0
              }})
            </mat-chip-option>
          }
        </mat-chip-listbox>
        <mat-form-field subscriptSizing="dynamic" class="search">
          <mat-label>{{ t('tickets.search') }}</mat-label>
          <mat-icon matPrefix aria-hidden="true">search</mat-icon>
          <input matInput type="search" [formControl]="search" />
        </mat-form-field>
        @if (staff()) {
          <mat-slide-toggle
            [checked]="mine()"
            (change)="set({ mine: $event.checked ? 'true' : null, page: null })"
            >{{ t('tickets.mine') }}</mat-slide-toggle
          >
        }
      </div>

      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (data(); as d) {
        @if (d.items.length) {
          <div class="table-wrap">
            <table mat-table [dataSource]="d.items" data-testid="tickets">
              <ng-container matColumnDef="number">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('tickets.number') }}
                </th>
                <td mat-cell *matCellDef="let row">#{{ row.number }}</td>
              </ng-container>
              <ng-container matColumnDef="title">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('tickets.form.title') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <a [routerLink]="['/tickets', row.id]" class="strong">{{
                    row.title
                  }}</a>
                  <div class="muted">
                    {{ t('tickets.categories.' + row.category) }}
                    @if (staff() && row.priority !== 'normal') {
                      · {{ t('tickets.priorities.' + row.priority) }}
                    }
                  </div>
                </td>
              </ng-container>
              <ng-container matColumnDef="device">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('tickets.detail.device') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.device?.inventoryNumber ?? '–' }}
                </td>
              </ng-container>
              <ng-container matColumnDef="reporter">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('tickets.detail.reporter') }}
                </th>
                <td mat-cell *matCellDef="let row">{{ row.reporter.name }}</td>
              </ng-container>
              <ng-container matColumnDef="status">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.status') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <missal-ticket-status [status]="row.status" />
                </td>
              </ng-container>
              <ng-container matColumnDef="createdAt">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('tickets.detail.createdAt') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.createdAt | missalDate }}
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns()"></tr>
              <tr mat-row *matRowDef="let row; columns: columns()"></tr>
            </table>
          </div>
          <mat-paginator
            [length]="d.total"
            [pageIndex]="d.page - 1"
            [pageSize]="d.pageSize"
            [pageSizeOptions]="[25, 50, 100]"
            (page)="onPage($event)"
          />
        } @else {
          <missal-empty-state
            icon="task_alt"
            [title]="t('tickets.empty')"
            text=""
          />
        }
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
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 24px;
      align-items: center;
      margin: 8px 0 16px;
    }
    .search {
      flex: 1 1 240px;
      max-width: 420px;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      min-width: 640px;
    }
    .strong {
      font-weight: 500;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class TicketsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionStore);

  protected readonly groups = GROUPS;
  protected readonly staff = computed(() =>
    this.session.can('ticket.view', 'school'),
  );
  protected readonly columns = computed(() =>
    this.staff()
      ? ['number', 'title', 'device', 'reporter', 'status', 'createdAt']
      : ['number', 'title', 'device', 'status', 'createdAt'],
  );
  protected readonly group = signal<Group>('open');
  protected readonly mine = signal(false);
  protected readonly data = signal<TicketListResponse | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly search = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => {
        const g = q.get('group') as Group | null;
        this.group.set(g && GROUPS.includes(g) ? g : 'open');
        this.mine.set(q.get('mine') === 'true');
        this.search.setValue(q.get('q') ?? '', { emitEvent: false });
        let params = new HttpParams().set('group', this.group());
        for (const key of ['page', 'pageSize', 'mine', 'q', 'deviceId']) {
          const v = q.get(key);
          if (v) params = params.set(key, v);
        }
        void this.load(params);
      });
    this.search.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.set({ q: q.trim() || null, page: null }));
  }

  private async load(params: HttpParams): Promise<void> {
    try {
      this.error.set(null);
      this.data.set(
        await firstValueFrom(
          this.http.get<TicketListResponse>('/api/school/tickets', { params }),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected set(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], {
      queryParams,
      queryParamsHandling: 'merge',
    });
  }

  protected onPage(e: PageEvent): void {
    this.set({ page: String(e.pageIndex + 1), pageSize: String(e.pageSize) });
  }
}
