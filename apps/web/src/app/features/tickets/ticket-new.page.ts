import { HttpClient, HttpParams } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  createTicketSchema,
  TICKET_CATEGORIES,
  TICKET_PHOTO_MAX,
  type ReportableDevice,
  type TicketCategory,
} from '@missal/domain';
import { debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Problem melden: Gerät, was los ist, kurze Beschreibung, optional Fotos. */
@Component({
  selector: 'missal-ticket-new-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/tickets" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('tickets.title') }}
      </a>
      <h1>{{ t('tickets.report') }}</h1>
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      <mat-card appearance="outlined">
        <mat-card-content>
          <form [formGroup]="form" (ngSubmit)="submit()">
            @if (staff()) {
              <mat-form-field>
                <mat-label>{{ t('tickets.form.deviceSearch') }}</mat-label>
                <mat-icon matPrefix aria-hidden="true">search</mat-icon>
                <input
                  matInput
                  type="search"
                  [formControl]="deviceSearch"
                  autocomplete="off"
                />
              </mat-form-field>
            }
            <mat-form-field>
              <mat-label>{{ t('tickets.form.device') }}</mat-label>
              <mat-select formControlName="deviceId">
                <mat-option [value]="null">{{
                  t('tickets.form.noDevice')
                }}</mat-option>
                @for (d of devices(); track d.id) {
                  <mat-option [value]="d.id"
                    >{{ d.inventoryNumber }} · {{ d.model }}</mat-option
                  >
                }
              </mat-select>
              @if (errorKey(form.controls.deviceId); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>

            <mat-form-field>
              <mat-label>{{ t('tickets.form.category') }}</mat-label>
              <mat-select formControlName="category">
                @for (c of categories; track c) {
                  <mat-option [value]="c">{{
                    t('tickets.categories.' + c)
                  }}</mat-option>
                }
              </mat-select>
              @if (errorKey(form.controls.category); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>

            <mat-form-field>
              <mat-label>{{ t('tickets.form.title') }}</mat-label>
              <input matInput formControlName="title" maxlength="120" />
              <mat-hint>{{ t('tickets.form.titleHint') }}</mat-hint>
              @if (errorKey(form.controls.title); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>

            <mat-form-field>
              <mat-label>{{ t('tickets.form.description') }}</mat-label>
              <textarea
                matInput
                rows="4"
                formControlName="description"
              ></textarea>
            </mat-form-field>

            <fieldset>
              <legend>{{ t('tickets.form.canStillWork') }}</legend>
              <mat-radio-group formControlName="canStillWork">
                <mat-radio-button [value]="true">{{
                  t('tickets.form.yes')
                }}</mat-radio-button>
                <mat-radio-button [value]="false">{{
                  t('tickets.form.no')
                }}</mat-radio-button>
              </mat-radio-group>
            </fieldset>

            <fieldset>
              <legend>{{ t('tickets.form.photos') }}</legend>
              <input
                #photoInput
                type="file"
                class="visually-hidden"
                tabindex="-1"
                aria-hidden="true"
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic"
                data-testid="ticket-photos"
                (change)="pick($any($event.target).files)"
              />
              <button
                mat-stroked-button
                type="button"
                (click)="photoInput.click()"
              >
                <mat-icon aria-hidden="true">add_a_photo</mat-icon>
                {{ t('tickets.form.addPhotos') }}
              </button>
              @if (photos().length) {
                <p class="hint" role="status">
                  {{ t('tickets.form.chosen', { count: photos().length }) }}
                </p>
              }
            </fieldset>

            <button mat-flat-button type="submit" [disabled]="busy()">
              {{ t('tickets.form.submit') }}
            </button>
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
      max-width: 640px;
    }
    form {
      display: grid;
      gap: 8px;
    }
    fieldset {
      border: 0;
      padding: 0;
      margin: 0 0 8px;
      display: grid;
      gap: 8px;
      justify-items: start;
    }
    legend {
      font: var(--mat-sys-body-large);
      margin-bottom: 4px;
    }
    mat-radio-group {
      display: flex;
      gap: 16px;
    }
    .hint {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class TicketNewPage implements OnInit {
  /** Vorauswahl aus der Adresse (?deviceId=…), z. B. von der Geräteseite. */
  readonly deviceId = input<string>();

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly categories = TICKET_CATEGORIES;
  protected readonly staff = computed(() =>
    this.session.can('ticket.create', 'school'),
  );
  protected readonly devices = signal<ReportableDevice[]>([]);
  protected readonly photos = signal<File[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly deviceSearch = this.fb.nonNullable.control('');
  protected readonly form = this.fb.group({
    deviceId: this.fb.control<string | null>(null),
    category: this.fb.control<TicketCategory | null>(null, [
      zodValidator(createTicketSchema.shape.category),
    ]),
    title: this.fb.nonNullable.control('', [
      zodValidator(createTicketSchema.shape.title),
    ]),
    description: this.fb.nonNullable.control(''),
    canStillWork: this.fb.control<boolean | null>(null),
  });

  constructor() {
    this.deviceSearch.valueChanges
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((q) => void this.loadDevices(q));
  }

  ngOnInit(): void {
    void this.loadDevices(this.deviceId() ?? '', this.deviceId());
  }

  private async loadDevices(q: string, preselect?: string): Promise<void> {
    try {
      let params = new HttpParams();
      if (q.trim()) params = params.set('q', q.trim());
      const list = await firstValueFrom(
        this.http.get<ReportableDevice[]>(
          '/api/school/tickets/reportable-devices',
          { params },
        ),
      );
      // Ausgewähltes Gerät in der Liste behalten.
      const current = this.devices().find(
        (d) => d.id === this.form.controls.deviceId.value,
      );
      this.devices.set(
        current && !list.some((d) => d.id === current.id)
          ? [current, ...list]
          : list,
      );
      const pick =
        preselect && list.some((d) => d.id === preselect)
          ? preselect
          : !this.staff() && list.length === 1 && !preselect
            ? list[0]?.id
            : undefined;
      if (pick) this.form.controls.deviceId.setValue(pick);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected pick(files: FileList | null): void {
    this.photos.set([...(files ?? [])].slice(0, TICKET_PHOTO_MAX));
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const v = this.form.getRawValue();
      const created = await firstValueFrom(
        this.http.post<{ id: string; number: number }>('/api/school/tickets', {
          ...v,
          description: v.description || null,
        }),
      );
      for (const file of this.photos()) {
        const body = new FormData();
        body.append('file', file, file.name);
        await firstValueFrom(
          this.http.post(`/api/school/tickets/${created.id}/photos`, body),
        );
      }
      await this.router.navigate(['/tickets', created.id], {
        queryParams: { created: created.number },
      });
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
