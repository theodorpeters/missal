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
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  DEVICE_SET_KINDS,
  deviceSetInputSchema,
  type DeviceSetKind,
  type DeviceSetListItem,
  type LocationItem,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Liste der Gerätesätze; wer Geräte verwalten darf, legt hier neue an. */
@Component({
  selector: 'missal-device-sets-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    CanDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/devices" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('devices.title') }}
      </a>
      <h1>{{ t('deviceSets.title') }}</h1>
      <p class="sub">{{ t('deviceSets.intro') }}</p>
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }

      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-content>
            @if (sets(); as list) {
              @if (list.length === 0) {
                <p>{{ t('deviceSets.empty') }}</p>
              }
              <ul class="sets" data-testid="device-sets">
                @for (s of list; track s.id) {
                  <li>
                    <a [routerLink]="['/devices/sets', s.id]">{{ s.name }}</a>
                    <span class="muted">
                      {{ t('deviceSets.kinds.' + s.kind) }}
                      @if (s.location) {
                        · {{ s.location.name }}
                      }
                    </span>
                    <span>{{
                      t('deviceSets.count', {
                        count: s.deviceCount,
                        available: s.availableCount,
                      })
                    }}</span>
                  </li>
                }
              </ul>
            }
          </mat-card-content>
        </mat-card>

        <mat-card
          appearance="outlined"
          *missalCan="'device_set.manage'; scope: 'school'"
        >
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('deviceSets.new') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form" (ngSubmit)="create()">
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
                {{ t('deviceSets.create') }}
              </button>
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
    .sub,
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
      gap: 16px;
      align-items: start;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .sets {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .sets li {
      display: grid;
      gap: 2px;
    }
    .sets a {
      font: var(--mat-sys-title-small);
    }
    form {
      display: grid;
      gap: 4px;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DeviceSetsPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly errorKey = errorKey;
  protected readonly kinds = DEVICE_SET_KINDS;
  protected readonly sets = signal<DeviceSetListItem[] | null>(null);
  protected readonly locations = signal<LocationItem[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly fb = inject(FormBuilder);
  protected readonly form = this.fb.nonNullable.group({
    name: ['', zodValidator(deviceSetInputSchema.shape.name)],
    kind: this.fb.nonNullable.control<DeviceSetKind>('case'),
    locationId: this.fb.control<string | null>(null),
  });

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [sets, locations] = await Promise.all([
        firstValueFrom(
          this.http.get<DeviceSetListItem[]>('/api/school/device-sets'),
        ),
        firstValueFrom(this.http.get<LocationItem[]>('/api/school/locations')),
      ]);
      this.sets.set(sets);
      this.locations.set(locations.filter((l) => !l.archived));
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async create(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(
        this.http.post<{ id: string }>(
          '/api/school/device-sets',
          this.form.getRawValue(),
        ),
      );
      await this.router.navigate(['/devices/sets', id]);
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
}
