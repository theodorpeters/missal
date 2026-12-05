import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DEVICE_TYPES,
  deviceModelInputSchema,
  locationInputSchema,
  type DeviceModelItem,
  type DeviceType,
  type LocationItem,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';

/** Modelle und Standorte anlegen, umbenennen und (wenn unbenutzt) löschen. */
@Component({
  selector: 'missal-catalog-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/devices" class="back"
        >← {{ t('devices.detail.back') }}</a
      >
      <h1>{{ t('devices.catalog.title') }}</h1>
      @if (message()) {
        <p class="message" role="status">{{ message() }}</p>
      }
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('devices.catalog.models') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            @if (models().length) {
              <ul class="items" data-testid="model-list">
                @for (m of models(); track m.id) {
                  <li>
                    <span class="grow">
                      <strong>{{ m.manufacturer }} {{ m.name }}</strong>
                      <span class="muted">
                        · {{ t('devices.types.' + m.type) }} ·
                        {{ m.deviceCount }}
                        {{ t('devices.catalog.devices') }}</span
                      >
                      @if (m.summary) {
                        <br /><span class="muted">{{ m.summary }}</span>
                      }
                    </span>
                    <button
                      mat-icon-button
                      type="button"
                      (click)="editModel(m)"
                      [attr.aria-label]="
                        t('devices.catalog.edit', {
                          name: m.manufacturer + ' ' + m.name,
                        })
                      "
                    >
                      <mat-icon aria-hidden="true">edit</mat-icon>
                    </button>
                    @if (m.deviceCount === 0) {
                      <button
                        mat-icon-button
                        type="button"
                        (click)="deleteModel(m)"
                        [attr.aria-label]="
                          t('devices.catalog.delete', {
                            name: m.manufacturer + ' ' + m.name,
                          })
                        "
                      >
                        <mat-icon aria-hidden="true">delete</mat-icon>
                      </button>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="muted">{{ t('devices.catalog.noModels') }}</p>
            }
            <form
              [formGroup]="modelForm"
              (ngSubmit)="saveModel()"
              class="form"
              novalidate
            >
              <div class="row">
                <mat-form-field>
                  <mat-label>{{ t('devices.catalog.manufacturer') }}</mat-label>
                  <input
                    matInput
                    formControlName="manufacturer"
                    autocomplete="off"
                  />
                  @if (errorKey(modelForm.controls.manufacturer); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field>
                  <mat-label>{{ t('devices.catalog.name') }}</mat-label>
                  <input matInput formControlName="name" autocomplete="off" />
                  @if (errorKey(modelForm.controls.name); as key) {
                    <mat-error>{{ t(key) }}</mat-error>
                  }
                </mat-form-field>
              </div>
              <mat-form-field>
                <mat-label>{{ t('devices.catalog.type') }}</mat-label>
                <mat-select formControlName="type">
                  @for (type of types; track type) {
                    <mat-option [value]="type">{{
                      t('devices.types.' + type)
                    }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('devices.catalog.summary') }}</mat-label>
                <input matInput formControlName="summary" autocomplete="off" />
                <mat-hint>{{ t('devices.catalog.summaryHint') }}</mat-hint>
              </mat-form-field>
              <div class="buttons">
                <button mat-flat-button type="submit" [disabled]="busy()">
                  {{
                    editingModel()
                      ? t('devices.catalog.save')
                      : t('devices.catalog.addModel')
                  }}
                </button>
                @if (editingModel()) {
                  <button mat-button type="button" (click)="cancelModel()">
                    {{ t('devices.catalog.cancel') }}
                  </button>
                }
              </div>
            </form>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('devices.catalog.locations') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            @if (locations().length) {
              <ul class="items" data-testid="location-list">
                @for (l of locations(); track l.id) {
                  <li>
                    <span class="grow">
                      <strong>{{ l.name }}</strong>
                      <span class="muted">
                        · {{ l.deviceCount }}
                        {{ t('devices.catalog.devices') }}</span
                      >
                      @if (l.description) {
                        <br /><span class="muted">{{ l.description }}</span>
                      }
                    </span>
                    <button
                      mat-icon-button
                      type="button"
                      (click)="editLocation(l)"
                      [attr.aria-label]="
                        t('devices.catalog.edit', { name: l.name })
                      "
                    >
                      <mat-icon aria-hidden="true">edit</mat-icon>
                    </button>
                    @if (l.deviceCount === 0) {
                      <button
                        mat-icon-button
                        type="button"
                        (click)="deleteLocation(l)"
                        [attr.aria-label]="
                          t('devices.catalog.delete', { name: l.name })
                        "
                      >
                        <mat-icon aria-hidden="true">delete</mat-icon>
                      </button>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="muted">{{ t('devices.catalog.noLocations') }}</p>
            }
            <form
              [formGroup]="locationForm"
              (ngSubmit)="saveLocation()"
              class="form"
              novalidate
            >
              <mat-form-field>
                <mat-label>{{ t('devices.catalog.name') }}</mat-label>
                <input matInput formControlName="name" autocomplete="off" />
                <mat-hint>{{ t('devices.catalog.locationHint') }}</mat-hint>
                @if (errorKey(locationForm.controls.name); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('devices.catalog.description') }}</mat-label>
                <input
                  matInput
                  formControlName="description"
                  autocomplete="off"
                />
              </mat-form-field>
              <div class="buttons">
                <button mat-flat-button type="submit" [disabled]="busy()">
                  {{
                    editingLocation()
                      ? t('devices.catalog.save')
                      : t('devices.catalog.addLocation')
                  }}
                </button>
                @if (editingLocation()) {
                  <button mat-button type="button" (click)="cancelLocation()">
                    {{ t('devices.catalog.cancel') }}
                  </button>
                }
              </div>
            </form>
          </mat-card-content>
        </mat-card>
      </div>
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
      gap: 16px;
      align-items: start;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .items {
      list-style: none;
      padding: 0;
      margin: 12px 0;
    }
    .items li {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 6px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .grow {
      flex: 1;
      min-width: 0;
    }
    .form {
      display: grid;
      gap: 4px;
      margin-top: 16px;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
    }
    .buttons {
      display: flex;
      gap: 8px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .message {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
  `,
})
export class CatalogPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly errorKey = errorKey;
  protected readonly types = DEVICE_TYPES;

  protected readonly models = signal<DeviceModelItem[]>([]);
  protected readonly locations = signal<LocationItem[]>([]);
  protected readonly editingModel = signal<string | null>(null);
  protected readonly editingLocation = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  private readonly m = deviceModelInputSchema.shape;
  protected readonly modelForm = this.fb.group({
    manufacturer: ['', zodValidator(this.m.manufacturer)],
    name: ['', zodValidator(this.m.name)],
    type: ['tablet' as DeviceType],
    summary: [''],
  });
  private readonly l = locationInputSchema.shape;
  protected readonly locationForm = this.fb.group({
    name: ['', zodValidator(this.l.name)],
    description: [''],
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    const [models, locations] = await Promise.all([
      firstValueFrom(
        this.http.get<DeviceModelItem[]>('/api/school/device-models'),
      ),
      firstValueFrom(this.http.get<LocationItem[]>('/api/school/locations')),
    ]);
    this.models.set(models);
    this.locations.set(locations);
  }

  private async run(
    request: () => Promise<unknown>,
    form?: {
      get(path: string): import('@angular/forms').AbstractControl | null;
    },
    messageKey = 'devices.catalog.saved',
  ): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      await request();
      await this.load();
      this.message.set(this.transloco.translate(messageKey));
      return true;
    } catch (e) {
      const err = toUiError(e);
      if (form) applyServerErrors(form, err.fields);
      this.error.set(err.messageKey);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected editModel(m: DeviceModelItem): void {
    this.editingModel.set(m.id);
    this.modelForm.setValue({
      manufacturer: m.manufacturer,
      name: m.name,
      type: m.type,
      summary: m.summary ?? '',
    });
  }

  protected cancelModel(): void {
    this.editingModel.set(null);
    this.modelForm.reset({
      manufacturer: '',
      name: '',
      type: 'tablet',
      summary: '',
    });
  }

  protected async saveModel(): Promise<void> {
    if (this.modelForm.invalid) return this.modelForm.markAllAsTouched();
    const body = this.modelForm.getRawValue();
    const id = this.editingModel();
    const ok = await this.run(
      () =>
        firstValueFrom(
          id
            ? this.http.put(`/api/school/device-models/${id}`, body)
            : this.http.post('/api/school/device-models', body),
        ),
      this.modelForm,
    );
    if (ok) this.cancelModel();
  }

  protected deleteModel(m: DeviceModelItem): Promise<boolean> {
    return this.run(
      () =>
        firstValueFrom(this.http.delete(`/api/school/device-models/${m.id}`)),
      undefined,
      'devices.catalog.deleted',
    );
  }

  protected editLocation(l: LocationItem): void {
    this.editingLocation.set(l.id);
    this.locationForm.setValue({
      name: l.name,
      description: l.description ?? '',
    });
  }

  protected cancelLocation(): void {
    this.editingLocation.set(null);
    this.locationForm.reset({ name: '', description: '' });
  }

  protected async saveLocation(): Promise<void> {
    if (this.locationForm.invalid) return this.locationForm.markAllAsTouched();
    const body = this.locationForm.getRawValue();
    const id = this.editingLocation();
    const ok = await this.run(
      () =>
        firstValueFrom(
          id
            ? this.http.put(`/api/school/locations/${id}`, body)
            : this.http.post('/api/school/locations', body),
        ),
      this.locationForm,
    );
    if (ok) this.cancelLocation();
  }

  protected deleteLocation(l: LocationItem): Promise<boolean> {
    return this.run(
      () => firstValueFrom(this.http.delete(`/api/school/locations/${l.id}`)),
      undefined,
      'devices.catalog.deleted',
    );
  }
}
