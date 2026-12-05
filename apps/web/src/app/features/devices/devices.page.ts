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
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import {
  MatPaginatorIntl,
  MatPaginatorModule,
  type PageEvent,
} from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  DEVICE_PAGE_SIZES,
  DEVICE_STATES,
  type DeviceListResponse,
  type DeviceModelItem,
  type DeviceState,
  type LocationItem,
} from '@missal/domain';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { MissalPaginatorIntl } from '../../core/paginator-intl';
import { SessionStore } from '../../core/session.store';
import { DeviceStatusComponent } from '../../shared/device-status.component';
import { downloadText } from '../../shared/download';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { MissalDatePipe } from '../../shared/date.pipe';

/** Geräteliste mit Suche, Filtern, Seiten, Auswahl für Etiketten und Export. */
@Component({
  selector: 'missal-devices-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatTableModule,
    TranslocoDirective,
    CanDirective,
    DeviceStatusComponent,
    EmptyStateComponent,
    MissalDatePipe,
  ],
  // Hier statt global, damit der Paginator nicht ins erste Bundle wandert.
  providers: [{ provide: MatPaginatorIntl, useClass: MissalPaginatorIntl }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h1>{{ t('devices.title') }}</h1>
        <div class="actions">
          <a
            mat-flat-button
            routerLink="/devices/new"
            *missalCan="'device.manage'; scope: 'school'"
          >
            <mat-icon aria-hidden="true">add</mat-icon
            >{{ t('devices.newDevice') }}
          </a>
          <a
            mat-stroked-button
            routerLink="/devices/import"
            *missalCan="'device.import_export'; scope: 'school'"
          >
            <mat-icon aria-hidden="true">upload_file</mat-icon
            >{{ t('devices.import.open') }}
          </a>
          <button
            mat-stroked-button
            type="button"
            (click)="exportCsv()"
            *missalCan="'device.import_export'; scope: 'school'"
          >
            <mat-icon aria-hidden="true">download</mat-icon
            >{{ t('devices.export') }}
          </button>
          <a mat-stroked-button routerLink="/devices/sets">
            <mat-icon aria-hidden="true">inventory_2</mat-icon
            >{{ t('deviceSets.title') }}
          </a>
          <a
            mat-stroked-button
            routerLink="/devices/catalog"
            *missalCan="'device.manage'; scope: 'school'"
          >
            <mat-icon aria-hidden="true">category</mat-icon
            >{{ t('devices.catalog.open') }}
          </a>
        </div>
      </div>

      <div class="filters">
        <mat-form-field class="search" subscriptSizing="dynamic">
          <mat-label>{{ t('devices.search') }}</mat-label>
          <mat-icon matPrefix aria-hidden="true">search</mat-icon>
          <input
            matInput
            type="search"
            [formControl]="search"
            autocomplete="off"
            data-testid="device-search"
          />
          <mat-hint>{{ t('devices.searchHint') }}</mat-hint>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>{{ t('devices.model') }}</mat-label>
          <mat-select
            [value]="modelId()"
            (selectionChange)="setFilter('modelId', $event.value)"
          >
            <mat-option [value]="null">{{ t('devices.anyModel') }}</mat-option>
            @for (m of models(); track m.id) {
              <mat-option [value]="m.id"
                >{{ m.manufacturer }} {{ m.name }}</mat-option
              >
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>{{ t('devices.location') }}</mat-label>
          <mat-select
            [value]="locationId()"
            (selectionChange)="setFilter('locationId', $event.value)"
          >
            <mat-option [value]="null">{{
              t('devices.anyLocation')
            }}</mat-option>
            @for (l of locations(); track l.id) {
              <mat-option [value]="l.id">{{ l.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>

      <mat-chip-listbox
        class="statuses"
        [attr.aria-label]="t('devices.status')"
        [value]="status()"
        (change)="setFilter('status', $event.value ?? null)"
      >
        <mat-chip-option [value]="null" [selected]="status() === null">{{
          t('devices.allStatuses')
        }}</mat-chip-option>
        @for (s of statuses; track s) {
          @if (counts()[s] || status() === s) {
            <mat-chip-option [value]="s"
              >{{ t('devices.statuses.' + s) }} ({{
                counts()[s] ?? 0
              }})</mat-chip-option
            >
          }
        }
      </mat-chip-listbox>

      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }

      @if (data(); as d) {
        <div class="bar">
          <span class="muted" role="status">{{
            t('devices.total', { count: d.total })
          }}</span>
          @if (canPrint()) {
            <button
              mat-stroked-button
              type="button"
              [disabled]="selected().size === 0"
              (click)="printLabels()"
              data-testid="print-labels"
            >
              <mat-icon aria-hidden="true">qr_code_2</mat-icon>
              {{ t('devices.printLabels', { count: selected().size }) }}
            </button>
          }
        </div>

        @if (d.items.length) {
          <div class="table-wrap">
            <table mat-table [dataSource]="d.items">
              <ng-container matColumnDef="select">
                <th mat-header-cell *matHeaderCellDef>
                  <mat-checkbox
                    [checked]="allSelected()"
                    [indeterminate]="selected().size > 0 && !allSelected()"
                    (change)="toggleAll()"
                    [aria-label]="t('devices.selectAll')"
                  />
                </th>
                <td mat-cell *matCellDef="let row">
                  <mat-checkbox
                    [checked]="selected().has(row.id)"
                    (change)="toggle(row.id)"
                    [aria-label]="
                      t('devices.select', { number: row.inventoryNumber })
                    "
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="inventoryNumber">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.inventoryNumber') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <a [routerLink]="['/devices', row.id]" class="strong">{{
                    row.inventoryNumber
                  }}</a>
                </td>
              </ng-container>
              <ng-container matColumnDef="model">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.model') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.model.manufacturer }} {{ row.model.name }}
                </td>
              </ng-container>
              <ng-container matColumnDef="serialNumber">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.serialNumber') }}
                </th>
                <td mat-cell *matCellDef="let row" class="mono">
                  {{ row.serialNumber }}
                </td>
              </ng-container>
              <ng-container matColumnDef="location">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.location') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{ row.location?.name ?? '–' }}
                </td>
              </ng-container>
              <ng-container matColumnDef="status">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.status') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  <missal-device-status [status]="row.status" />
                </td>
              </ng-container>
              <ng-container matColumnDef="warrantyUntil">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('devices.warrantyUntil') }}
                </th>
                <td mat-cell *matCellDef="let row">
                  {{
                    row.warrantyUntil ? (row.warrantyUntil | missalDate) : '–'
                  }}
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
            [pageSizeOptions]="pageSizes"
            (page)="onPage($event)"
          />
        } @else {
          <missal-empty-state
            icon="devices"
            [title]="t('devices.empty')"
            [text]="hasFilters() ? '' : t('devices.emptyStart')"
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
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 16px;
    }
    .filters .search {
      flex: 1 1 280px;
    }
    .filters mat-form-field:not(.search) {
      flex: 0 1 220px;
    }
    .statuses {
      display: block;
      margin: 12px 0;
    }
    .bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 8px 0;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      min-width: 720px;
    }
    .strong {
      font-weight: 500;
    }
    .mono {
      font-family: ui-monospace, monospace;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DevicesPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionStore);

  protected readonly statuses = DEVICE_STATES;
  protected readonly pageSizes = [...DEVICE_PAGE_SIZES];
  protected readonly search = new FormControl('', { nonNullable: true });

  protected readonly data = signal<DeviceListResponse | null>(null);
  protected readonly models = signal<DeviceModelItem[]>([]);
  protected readonly locations = signal<LocationItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());

  protected readonly status = signal<DeviceState | null>(null);
  protected readonly modelId = signal<string | null>(null);
  protected readonly locationId = signal<string | null>(null);

  protected readonly canPrint = computed(() =>
    this.session.can('device.labels.print', 'school'),
  );
  protected readonly columns = computed(() => [
    ...(this.canPrint() ? ['select'] : []),
    'inventoryNumber',
    'model',
    'serialNumber',
    'location',
    'status',
    'warrantyUntil',
  ]);
  protected readonly counts = computed(() => this.data()?.statusCounts ?? {});
  protected readonly allSelected = computed(() => {
    const items = this.data()?.items ?? [];
    return items.length > 0 && items.every((d) => this.selected().has(d.id));
  });
  protected readonly hasFilters = computed(
    () =>
      !!(
        this.status() ||
        this.modelId() ||
        this.locationId() ||
        this.search.value
      ),
  );

  async ngOnInit(): Promise<void> {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => {
        this.status.set((q.get('status') as DeviceState | null) ?? null);
        this.modelId.set(q.get('modelId'));
        this.locationId.set(q.get('locationId'));
        if (this.search.value !== (q.get('q') ?? ''))
          this.search.setValue(q.get('q') ?? '', { emitEvent: false });
        void this.load(q);
      });
    this.search.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.navigate({ q: q.trim() || null, page: null }));
    const [models, locations] = await Promise.all([
      firstValueFrom(
        this.http.get<DeviceModelItem[]>('/api/school/device-models'),
      ),
      firstValueFrom(this.http.get<LocationItem[]>('/api/school/locations')),
    ]);
    this.models.set(models);
    this.locations.set(locations);
  }

  private async load(q: import('@angular/router').ParamMap): Promise<void> {
    let params = new HttpParams();
    for (const key of [
      'q',
      'status',
      'modelId',
      'locationId',
      'page',
      'pageSize',
    ]) {
      const v = q.get(key);
      if (v) params = params.set(key, v);
    }
    try {
      this.error.set(null);
      this.data.set(
        await firstValueFrom(
          this.http.get<DeviceListResponse>('/api/school/devices', { params }),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  private navigate(params: Record<string, string | number | null>): void {
    void this.router.navigate([], {
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected setFilter(
    key: 'status' | 'modelId' | 'locationId',
    value: string | null,
  ): void {
    this.navigate({ [key]: value, page: null });
  }

  protected onPage(e: PageEvent): void {
    this.navigate({ page: e.pageIndex + 1, pageSize: e.pageSize });
  }

  protected toggle(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    const ids = (this.data()?.items ?? []).map((d) => d.id);
    const next = new Set(this.selected());
    if (this.allSelected()) for (const id of ids) next.delete(id);
    else for (const id of ids) next.add(id);
    this.selected.set(next);
  }

  protected printLabels(): void {
    void this.router.navigate(['/devices/labels'], {
      queryParams: { ids: [...this.selected()].join(',') },
    });
  }

  protected async exportCsv(): Promise<void> {
    try {
      const csv = await firstValueFrom(
        this.http.get('/api/school/devices/export.csv', {
          responseType: 'blob',
        }),
      );
      downloadText(csv, 'missal-geraete.csv');
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }
}
