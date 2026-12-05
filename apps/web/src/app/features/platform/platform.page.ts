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
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { createSchoolSchema, type PlatformSchool } from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import {
  applyServerErrors,
  errorKey,
  zodValidator,
} from '../../shared/zod-validator';
import { MissalDatePipe } from '../../shared/date.pipe';

/** Plattform-Admin: Schulen anlegen. Keine personenbezogenen Daten der Schulen sichtbar. */
@Component({
  selector: 'missal-platform-page',
  imports: [
    MissalDatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatListModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <h1>{{ t('platform.title') }}</h1>
      <p class="muted">{{ t('platform.noPersonalData') }}</p>
      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-header
            ><mat-card-title
              ><h2>{{ t('platform.createSchool') }}</h2></mat-card-title
            ></mat-card-header
          >
          <mat-card-content>
            @if (error()) {
              <p class="error" role="alert">{{ t(error()!) }}</p>
            }
            @if (created()) {
              <p role="status">{{ t('platform.created') }}</p>
            }
            <form
              [formGroup]="form"
              (ngSubmit)="create()"
              class="form"
              novalidate
            >
              <mat-form-field>
                <mat-label>{{ t('platform.name') }}</mat-label>
                <input matInput formControlName="name" />
                @if (errorKey(form.controls.name); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('platform.slug') }}</mat-label>
                <input matInput formControlName="slug" autocapitalize="none" />
                <mat-hint>{{ t('platform.slugHint') }}</mat-hint>
                @if (errorKey(form.controls.slug); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label
                  >{{ t('platform.city') }} ({{
                    t('common.optional')
                  }})</mat-label
                >
                <input matInput formControlName="city" />
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('platform.firstAdminEmail') }}</mat-label>
                <input
                  matInput
                  type="email"
                  formControlName="firstAdminEmail"
                />
                @if (errorKey(form.controls.firstAdminEmail); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('platform.createSchool') }}
              </button>
            </form>
          </mat-card-content>
        </mat-card>
        <mat-card appearance="outlined">
          <mat-card-content>
            @if (schools().length === 0) {
              <p>{{ t('platform.empty') }}</p>
            } @else {
              <mat-list>
                @for (s of schools(); track s.id) {
                  <mat-list-item>
                    <span matListItemTitle>{{ s.name }}</span>
                    <span matListItemLine
                      >{{ s.slug }} · {{ s.city ?? '–' }} ·
                      {{ t('platform.status.' + s.status) }} ·
                      {{ s.createdAt | missalDate }}</span
                    >
                  </mat-list-item>
                }
              </mat-list>
            }
          </mat-card-content>
        </mat-card>
      </div>
    </ng-container>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-medium);
      margin: 0 0 8px;
    }
    h2 {
      font: var(--mat-sys-title-large);
      margin: 0;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
    }
    .form {
      display: grid;
      gap: 8px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class PlatformPage implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly errorKey = errorKey;
  protected readonly schools = signal<PlatformSchool[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly created = signal(false);
  private readonly s = createSchoolSchema.shape;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', zodValidator(this.s.name)],
    slug: ['', zodValidator(this.s.slug)],
    city: [''],
    firstAdminEmail: ['', zodValidator(this.s.firstAdminEmail)],
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.schools.set(
        await firstValueFrom(
          this.http.get<PlatformSchool[]>('/api/platform/schools'),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.busy.set(true);
    this.error.set(null);
    this.created.set(false);
    const value = this.form.getRawValue();
    try {
      await firstValueFrom(
        this.http.post('/api/platform/schools', {
          ...value,
          city: value.city || undefined,
        }),
      );
      this.created.set(true);
      this.form.reset({ name: '', slug: '', city: '', firstAdminEmail: '' });
      await this.load();
    } catch (e) {
      const err = toUiError(e);
      if (err.code === 'SLUG_TAKEN')
        applyServerErrors(this.form, { slug: 'errors.SLUG_TAKEN' });
      applyServerErrors(this.form, err.fields);
      this.error.set(err.messageKey);
    } finally {
      this.busy.set(false);
    }
  }
}
