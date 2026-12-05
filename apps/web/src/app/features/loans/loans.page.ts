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
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import {
  MatPaginatorIntl,
  MatPaginatorModule,
  type PageEvent,
} from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  LOAN_STATUS_GROUP_KEYS,
  type LoanListResponse,
  type LoanStatusGroup,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { MissalPaginatorIntl } from '../../core/paginator-intl';
import { MissalDatePipe } from '../../shared/date.pipe';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { LoanStatusComponent } from '../../shared/loan-status.component';

/** Ausleihen nach Gruppen: offen, ausgeliehen, zurück mit offenem Punkt, abgeschlossen. */
@Component({
  selector: 'missal-loans-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatChipsModule,
    MatIconModule,
    MatPaginatorModule,
    MatTableModule,
    TranslocoDirective,
    CanDirective,
    EmptyStateComponent,
    LoanStatusComponent,
    MissalDatePipe,
  ],
  providers: [{ provide: MatPaginatorIntl, useClass: MissalPaginatorIntl }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h1>{{ t('loans.title') }}</h1>
        <a
          mat-stroked-button
          routerLink="/loans/agreement"
          *missalCan="'agreement.template.manage'"
        >
          <mat-icon aria-hidden="true">draw</mat-icon
          >{{ t('agreements.template.title') }}
        </a>
        <a mat-flat-button routerLink="/loans/new" *missalCan="'loan.request'">
          <mat-icon aria-hidden="true">add</mat-icon>{{ t('loans.request') }}
        </a>
      </div>

      <mat-chip-listbox
        class="groups"
        [attr.aria-label]="t('loans.status')"
        [value]="group()"
        (change)="setGroup($event.value)"
      >
        @for (g of groups; track g) {
          <mat-chip-option [value]="g" [selectable]="g !== group()">
            {{ t('loans.groups.' + g) }} ({{ data()?.groupCounts?.[g] ?? 0 }})
          </mat-chip-option>
        }
      </mat-chip-listbox>

      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      @if (data(); as d) {
        @if (d.items.length) {
          <div class="table-wrap">
            <table mat-table [dataSource]="d.items">
              <ng-container matColumnDef="borrower">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.borrower') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <a [routerLink]="['/loans', row.id]" class="strong">{{
                    row.borrower.name
                  }}</a>
                </td>
              </ng-container>
              <ng-container matColumnDef="devices">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.devices') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  @for (dev of row.devices; track dev.id) {
                    <div>{{ dev.inventoryNumber }} · {{ dev.model }}</div>
                  } @empty {
                    <span class="muted">{{ t('loans.noDevice') }}</span>
                  }
                </td>
              </ng-container>
              <ng-container matColumnDef="kind">
                <th mat-header-cell *matHeaderCellDef>{{ t('loans.kind') }}</th>
                <td mat-cell *matCellDef="let row">
                  {{ t('loans.kinds.' + row.kind) }}
                </td>
              </ng-container>
              <ng-container matColumnDef="status">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.status') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <missal-loan-status
                    [status]="row.status"
                    [overdue]="row.overdue"
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="dueOn">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.dueOn') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.dueOn ? (row.dueOn | missalDate) : '–' }}
                </td>
              </ng-container>
              <ng-container matColumnDef="createdAt">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('loans.createdAt') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.createdAt | missalDate }}
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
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
            icon="assignment"
            [title]="t('loans.empty')"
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
    .groups {
      display: block;
      margin: 16px 0;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      min-width: 680px;
    }
    .strong {
      font-weight: 500;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class LoansPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly groups = LOAN_STATUS_GROUP_KEYS;
  protected readonly columns = [
    'borrower',
    'devices',
    'kind',
    'status',
    'dueOn',
    'createdAt',
  ];
  protected readonly group = signal<LoanStatusGroup>('open');
  protected readonly data = signal<LoanListResponse | null>(null);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => {
        const g = q.get('group') as LoanStatusGroup | null;
        this.group.set(g && (this.groups as string[]).includes(g) ? g : 'open');
        let params = new HttpParams().set('group', this.group());
        for (const key of ['page', 'pageSize']) {
          const v = q.get(key);
          if (v) params = params.set(key, v);
        }
        void this.load(params);
      });
  }

  private async load(params: HttpParams): Promise<void> {
    try {
      this.error.set(null);
      this.data.set(
        await firstValueFrom(
          this.http.get<LoanListResponse>('/api/school/loans', { params }),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected setGroup(group: LoanStatusGroup | null): void {
    if (!group) return;
    void this.router.navigate([], {
      queryParams: { group, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onPage(e: PageEvent): void {
    void this.router.navigate([], {
      queryParams: { page: e.pageIndex + 1, pageSize: e.pageSize },
      queryParamsHandling: 'merge',
    });
  }
}
