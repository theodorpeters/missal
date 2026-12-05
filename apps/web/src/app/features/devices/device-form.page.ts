import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  DEVICE_CONDITIONS,
  deviceInputSchema,
  type DeviceDetail,
  type DeviceModelItem,
  type LocationItem,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';

/** `JJJJ-MM-TT` → `TT.MM.JJJJ` für die Anzeige im Formular. */
function toGermanDate(iso: string | null): string {
  return iso ? iso.split('-').reverse().join('.') : '';
}

/** Gerät anlegen (`/devices/new`) oder bearbeiten (`/devices/:id/edit`). */
@Component({
  selector: 'missal-device-form-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a
        mat-button
        [routerLink]="id() ? ['/devices', id()] : '/devices'"
        class="back"
        >← {{ t('devices.detail.back') }}</a
      >
      <h1>
        {{ id() ? t('devices.form.editTitle') : t('devices.form.createTitle') }}
      </h1>

      @if (loaded() && models().length === 0) {
        <p class="hint" role="status">
          {{ t('devices.form.noModels') }}
          <a routerLink="/devices/catalog">{{ t('devices.catalog.open') }}</a>
        </p>
      }
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }

      <mat-card appearance="outlined">
        <mat-card-content>
          <form [formGroup]="form" (ngSubmit)="save()" class="form" novalidate>
            <mat-form-field>
              <mat-label>{{ t('devices.inventoryNumber') }}</mat-label>
              <input
                matInput
                formControlName="inventoryNumber"
                autocomplete="off"
              />
              @if (errorKey(form.controls.inventoryNumber); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{ t('devices.serialNumber') }}</mat-label>
              <input
                matInput
                formControlName="serialNumber"
                autocomplete="off"
              />
              @if (errorKey(form.controls.serialNumber); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{ t('devices.model') }}</mat-label>
              <mat-select formControlName="modelId">
                @for (m of models(); track m.id) {
                  <mat-option [value]="m.id"
                    >{{ m.manufacturer }} {{ m.name }}</mat-option
                  >
                }
              </mat-select>
              @if (errorKey(form.controls.modelId); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{ t('devices.condition') }}</mat-label>
              <mat-select formControlName="condition">
                @for (c of conditions; track c) {
                  <mat-option [value]="c">{{
                    t('devices.conditions.' + c)
                  }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label>{{ t('devices.location') }}</mat-label>
              <mat-select formControlName="locationId">
                <mat-option [value]="null">{{
                  t('devices.noLocation')
                }}</mat-option>
                @for (l of locations(); track l.id) {
                  <mat-option [value]="l.id">{{ l.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <div class="row">
              <mat-form-field>
                <mat-label
                  >{{ t('devices.purchasedOn') }} ({{
                    t('common.optional')
                  }})</mat-label
                >
                <input
                  matInput
                  formControlName="purchasedOn"
                  inputmode="numeric"
                  autocomplete="off"
                />
                <mat-hint>{{ t('devices.dateHint') }}</mat-hint>
                @if (errorKey(form.controls.purchasedOn); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label
                  >{{ t('devices.warrantyUntil') }} ({{
                    t('common.optional')
                  }})</mat-label
                >
                <input
                  matInput
                  formControlName="warrantyUntil"
                  inputmode="numeric"
                  autocomplete="off"
                />
                <mat-hint>{{ t('devices.dateHint') }}</mat-hint>
                @if (errorKey(form.controls.warrantyUntil); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
            </div>
            <mat-form-field>
              <mat-label
                >{{ t('devices.mdmId') }} ({{
                  t('common.optional')
                }})</mat-label
              >
              <input matInput formControlName="mdmId" autocomplete="off" />
            </mat-form-field>
            <mat-form-field>
              <mat-label
                >{{ t('devices.notes') }} ({{
                  t('common.optional')
                }})</mat-label
              >
              <textarea matInput formControlName="notes" rows="3"></textarea>
              <mat-hint>{{ t('devices.notesHint') }}</mat-hint>
              @if (errorKey(form.controls.notes); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>
            <div class="buttons">
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ id() ? t('devices.form.save') : t('devices.form.create') }}
              </button>
              <a
                mat-button
                [routerLink]="id() ? ['/devices', id()] : '/devices'"
                >{{ t('devices.form.cancel') }}</a
              >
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
      max-width: 720px;
    }
    .form {
      display: grid;
      gap: 8px;
      padding-top: 8px;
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
    .hint {
      padding: 12px 16px;
      border-radius: 12px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DeviceFormPage implements OnInit {
  /** Aus der Route (`/devices/:id/edit`); fehlt beim Anlegen. */
  readonly id = input<string | undefined>(undefined);

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly conditions = DEVICE_CONDITIONS;

  protected readonly models = signal<DeviceModelItem[]>([]);
  protected readonly locations = signal<LocationItem[]>([]);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly s = deviceInputSchema.shape;
  protected readonly form = this.fb.nonNullable.group({
    inventoryNumber: ['', zodValidator(this.s.inventoryNumber)],
    serialNumber: ['', zodValidator(this.s.serialNumber)],
    modelId: ['', zodValidator(this.s.modelId)],
    condition: ['good' as (typeof DEVICE_CONDITIONS)[number]],
    locationId: this.fb.control<string | null>(null),
    purchasedOn: ['', zodValidator(this.s.purchasedOn)],
    warrantyUntil: ['', zodValidator(this.s.warrantyUntil)],
    mdmId: ['', zodValidator(this.s.mdmId)],
    notes: ['', zodValidator(this.s.notes)],
  });

  async ngOnInit(): Promise<void> {
    const [models, locations] = await Promise.all([
      firstValueFrom(
        this.http.get<DeviceModelItem[]>('/api/school/device-models'),
      ),
      firstValueFrom(this.http.get<LocationItem[]>('/api/school/locations')),
    ]);
    this.models.set(models);
    this.locations.set(locations.filter((l) => !l.archived));
    const id = this.id();
    if (id) {
      const d = await firstValueFrom(
        this.http.get<DeviceDetail>(`/api/school/devices/${id}`),
      );
      this.form.setValue({
        inventoryNumber: d.inventoryNumber,
        serialNumber: d.serialNumber,
        modelId: d.model.id,
        condition: d.condition,
        locationId: d.location?.id ?? null,
        purchasedOn: toGermanDate(d.purchasedOn),
        warrantyUntil: toGermanDate(d.warrantyUntil),
        mdmId: d.mdmId ?? '',
        notes: d.notes ?? '',
      });
    } else if (models.length === 1 && models[0]) {
      this.form.controls.modelId.setValue(models[0].id);
    }
    this.loaded.set(true);
  }

  protected async save(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const parsed = deviceInputSchema.safeParse(this.form.getRawValue());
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
      const id = this.id();
      const saved = await firstValueFrom(
        id
          ? this.http.put<DeviceDetail>(
              `/api/school/devices/${id}`,
              this.form.getRawValue(),
            )
          : this.http.post<DeviceDetail>(
              '/api/school/devices',
              this.form.getRawValue(),
            ),
      );
      await this.router.navigate(['/devices', saved.id]);
    } catch (e) {
      const err = toUiError(e);
      applyServerErrors(this.form, err.fields);
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
