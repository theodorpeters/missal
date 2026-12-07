import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DEVICE_SET_KINDS,
  deviceSetInputSchema,
  type DeviceListItem,
  type DeviceListResponse,
  type DeviceSetDetail,
  type DeviceSetKind,
  type LocationItem,
} from '@missal/domain';
import {
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  type Observable,
} from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { DeviceStatusComponent } from '../../shared/device-status.component';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Ein Gerätesatz: Geräte darin, bearbeiten, Geräte hinzufügen oder herausnehmen. */
@Component({
  selector: 'missal-device-set-page',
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
    DeviceStatusComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/devices/sets" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('deviceSets.title') }}
      </a>
      @if (message(); as m) {
        <p class="message" role="status">{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      @if (set(); as s) {
        <h1>{{ s.name }}</h1>
        <p class="sub" data-testid="set-summary">
          {{ t('deviceSets.kinds.' + s.kind) }}
          @if (s.location) {
            · {{ s.location.name }}
          }
          ·
          {{
            t('deviceSets.count', {
              count: s.deviceCount,
              available: s.availableCount,
            })
          }}
        </p>

        <div class="grid">
          <mat-card appearance="outlined" class="wide">
            <mat-card-header>
              <mat-card-title
                ><h2>{{ t('deviceSets.devices') }}</h2></mat-card-title
              >
            </mat-card-header>
            <mat-card-content>
              @if (s.devices.length === 0) {
                <p>{{ t('deviceSets.noDevices') }}</p>
              }
              <ul class="devices" data-testid="set-devices">
                @for (d of s.devices; track d.id) {
                  <li>
                    <a [routerLink]="['/devices', d.id]">{{
                      d.inventoryNumber
                    }}</a>
                    <span class="muted"
                      >{{ d.model.manufacturer }} {{ d.model.name }}</span
                    >
                    <missal-device-status [status]="d.status" />
                    @if (canManage()) {
                      <button
                        mat-icon-button
                        type="button"
                        [attr.aria-label]="
                          t('deviceSets.takeOut', { number: d.inventoryNumber })
                        "
                        (click)="takeOut(d)"
                      >
                        <mat-icon aria-hidden="true"
                          >remove_circle_outline</mat-icon
                        >
                      </button>
                    }
                  </li>
                }
              </ul>
            </mat-card-content>
          </mat-card>

          @if (canManage()) {
            <mat-card appearance="outlined">
              <mat-card-header>
                <mat-card-title
                  ><h2>{{ t('deviceSets.add') }}</h2></mat-card-title
                >
              </mat-card-header>
              <mat-card-content>
                <mat-form-field class="full">
                  <mat-label>{{ t('deviceSets.search') }}</mat-label>
                  <input
                    matInput
                    [formControl]="search"
                    autocomplete="off"
                    data-testid="set-device-search"
                  />
                </mat-form-field>
                @if (searched() && candidates().length === 0) {
                  <p>{{ t('deviceSets.noResults') }}</p>
                }
                <ul class="candidates" data-testid="set-candidates">
                  @for (d of candidates(); track d.id) {
                    <li>
                      <mat-checkbox
                        [checked]="picked().has(d.id)"
                        [disabled]="!!d.set"
                        (change)="toggle(d.id, $event.checked)"
                      >
                        {{ d.inventoryNumber }} · {{ d.model.name }}
                        @if (d.set) {
                          <span class="muted">
                            ({{
                              d.set.id === s.id
                                ? t('deviceSets.inThisSet')
                                : t('deviceSets.inOtherSet', {
                                    name: d.set.name,
                                  })
                            }})</span
                          >
                        }
                      </mat-checkbox>
                    </li>
                  }
                </ul>
                <button
                  mat-flat-button
                  type="button"
                  [disabled]="picked().size === 0 || busy()"
                  (click)="addPicked()"
                >
                  {{ t('deviceSets.addSelected', { count: picked().size }) }}
                </button>
              </mat-card-content>
            </mat-card>

            <mat-card appearance="outlined">
              <mat-card-header>
                <mat-card-title
                  ><h2>{{ t('deviceSets.edit') }}</h2></mat-card-title
                >
              </mat-card-header>
              <mat-card-content>
                <form [formGroup]="form" (ngSubmit)="save()">
                  <mat-form-field>
                    <mat-label>{{ t('deviceSets.name') }}</mat-label>
                    <input matInput formControlName="name" />
                    @if (errorKey(form.controls.name); as key) {
                      <mat-error>{{ t(key) }}</mat-error>
                    }
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{ t('deviceSets.kind') }}</mat-label>
                    <mat-select formControlName="kind">
                      @for (k of kinds; track k) {
                        <mat-option [value]="k">{{
                          t('deviceSets.kinds.' + k)
                        }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>{{ t('deviceSets.location') }}</mat-label>
                    <mat-select formControlName="locationId">
                      <mat-option [value]="null">{{
                        t('deviceSets.noLocation')
                      }}</mat-option>
                      @for (l of locations(); track l.id) {
                        <mat-option [value]="l.id">{{ l.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <button mat-flat-button type="submit" [disabled]="busy()">
                    {{ t('deviceSets.save') }}
                  </button>
                </form>
                <p class="muted remove-hint">
                  {{ t('deviceSets.removeHint') }}
                </p>
                @if (confirmRemove()) {
                  <button
                    mat-flat-button
                    type="button"
                    class="danger"
                    (click)="remove()"
                  >
                    {{ t('deviceSets.removeConfirm') }}
                  </button>
                } @else {
                  <button
                    mat-stroked-button
                    type="button"
                    (click)="confirmRemove.set(true)"
                  >
                    {{ t('deviceSets.remove') }}
                  </button>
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
    h1 {
      margin: 0;
    }
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .sub {
      margin: 4px 0 16px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .wide {
      grid-column: 1 / -1;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .devices,
    .candidates {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 4px;
    }
    .devices li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .candidates {
      margin-bottom: 12px;
    }
    .full {
      width: 100%;
    }
    form {
      display: grid;
      gap: 4px;
    }
    .remove-hint {
      margin: 16px 0 8px;
    }
    .danger {
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
    }
    .message {
      color: var(--mat-sys-primary);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DeviceSetPage {
  readonly id = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly kinds = DEVICE_SET_KINDS;

  protected readonly set = signal<DeviceSetDetail | null>(null);
  protected readonly locations = signal<LocationItem[]>([]);
  protected readonly candidates = signal<DeviceListItem[]>([]);
  protected readonly searched = signal(false);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly confirmRemove = signal(false);
  protected readonly canManage = computed(() =>
    this.session.can('device_set.manage', 'school'),
  );

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly form = this.fb.nonNullable.group({
    name: ['', zodValidator(deviceSetInputSchema.shape.name)],
    kind: this.fb.nonNullable.control<DeviceSetKind>('case'),
    locationId: this.fb.control<string | null>(null),
  });

  constructor() {
    effect(() => void this.load(this.id()));
    this.search.valueChanges
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((q) => void this.find(q));
  }

  private async load(id: string): Promise<void> {
    this.error.set(null);
    try {
      const set = await firstValueFrom(
        this.http.get<DeviceSetDetail>(`/api/school/device-sets/${id}`),
      );
      this.show(set);
      if (this.canManage()) {
        const locations = await firstValueFrom(
          this.http.get<LocationItem[]>('/api/school/locations'),
        );
        this.locations.set(locations.filter((l) => !l.archived));
      }
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  private show(set: DeviceSetDetail): void {
    this.set.set(set);
    this.form.reset({
      name: set.name,
      kind: set.kind,
      locationId: set.location?.id ?? null,
    });
  }

  private async find(q: string): Promise<void> {
    const term = q.trim();
    if (!term) {
      this.candidates.set([]);
      this.searched.set(false);
      return;
    }
    const params = new HttpParams().set('q', term).set('pageSize', 25);
    try {
      const res = await firstValueFrom(
        this.http.get<DeviceListResponse>('/api/school/devices', { params }),
      );
      this.candidates.set(res.items);
      this.searched.set(true);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.picked());
    if (on) next.add(id);
    else next.delete(id);
    this.picked.set(next);
  }

  protected async addPicked(): Promise<void> {
    await this.run(
      this.http.post<DeviceSetDetail>(
        `/api/school/device-sets/${this.id()}/devices`,
        { deviceIds: [...this.picked()] },
      ),
    );
    this.picked.set(new Set());
    await this.find(this.search.value);
  }

  protected async takeOut(d: DeviceListItem): Promise<void> {
    await this.run(
      this.http.delete<DeviceSetDetail>(
        `/api/school/device-sets/${this.id()}/devices/${d.id}`,
      ),
    );
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.http.put(
          `/api/school/device-sets/${this.id()}`,
          this.form.getRawValue(),
        ),
      );
      this.message.set(this.transloco.translate('deviceSets.saved'));
      await this.load(this.id());
    } catch (e) {
      const err = toUiError(e);
      for (const [field, key] of Object.entries(err.fields)) {
        this.form.get(field)?.setErrors({ server: key });
      }
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.delete(`/api/school/device-sets/${this.id()}`),
      );
      await this.router.navigate(['/devices/sets']);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  private async run(call: Observable<DeviceSetDetail>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      this.show(await firstValueFrom(call));
    } catch (e) {
      const err = toUiError(e);
      this.error.set(Object.values(err.fields)[0] ?? err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
