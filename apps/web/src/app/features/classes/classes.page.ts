import { HttpClient, HttpParams } from '@angular/common/http';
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
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  classInputSchema,
  currentSchoolYear,
  todayInBerlin,
  type ClassListItem,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Klassen der Schule; neue anlegen, Klassenliste importieren. */
@Component({
  selector: 'missal-classes-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSlideToggleModule,
    CanDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="head">
        <h1>{{ t('classes.title') }}</h1>
        <a
          mat-stroked-button
          routerLink="/classes/import"
          *missalCan="'user.import'; scope: 'school'"
        >
          <mat-icon aria-hidden="true">upload_file</mat-icon
          >{{ t('classes.importLink') }}
        </a>
      </div>
      <p class="sub">{{ t('classes.intro') }}</p>
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }
      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-content>
            <mat-slide-toggle
              [checked]="archived()"
              (change)="showArchived($event.checked)"
              >{{ t('classes.showArchived') }}</mat-slide-toggle
            >
            <ul class="list" data-testid="classes">
              @for (c of classes(); track c.id) {
                <li>
                  <a [routerLink]="['/classes', c.id]" class="strong">{{
                    c.name
                  }}</a>
                  <span class="muted">
                    {{ c.schoolYear }} ·
                    {{ t('classes.students', { count: c.studentCount }) }}
                    @if (c.archived) {
                      · {{ t('classes.archived') }}
                    }
                  </span>
                  @for (s of c.staff; track s.membershipId) {
                    <span class="muted"
                      >{{ t('classes.staffKinds.' + s.kind) }}:
                      {{ s.name }}</span
                    >
                  }
                </li>
              } @empty {
                <li class="muted">{{ t('classes.empty') }}</li>
              }
            </ul>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title
              ><h2>{{ t('classes.new') }}</h2></mat-card-title
            >
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form" (ngSubmit)="create()">
              <mat-form-field>
                <mat-label>{{ t('classes.name') }}</mat-label>
                <input matInput formControlName="name" />
                @if (errorKey(form.controls.name); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label>{{ t('classes.schoolYear') }}</mat-label>
                <input matInput formControlName="schoolYear" />
                @if (errorKey(form.controls.schoolYear); as key) {
                  <mat-error>{{ t(key) }}</mat-error>
                }
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ t('classes.create') }}
              </button>
            </form>
          </mat-card-content>
        </mat-card>
      </div>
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
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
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
    .list {
      list-style: none;
      margin: 16px 0 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .list li {
      display: grid;
      gap: 2px;
    }
    .strong {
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
export class ClassesPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  protected readonly errorKey = errorKey;
  protected readonly classes = signal<ClassListItem[]>([]);
  protected readonly archived = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = this.fb.nonNullable.group({
    name: ['', zodValidator(classInputSchema.shape.name)],
    schoolYear: [
      currentSchoolYear(todayInBerlin()),
      zodValidator(classInputSchema.shape.schoolYear),
    ],
  });

  constructor() {
    void this.load();
  }

  protected showArchived(on: boolean): void {
    this.archived.set(on);
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.classes.set(
        await firstValueFrom(
          this.http.get<ClassListItem[]>('/api/school/classes', {
            params: new HttpParams().set('archived', String(this.archived())),
          }),
        ),
      );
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
          '/api/school/classes',
          this.form.getRawValue(),
        ),
      );
      await this.router.navigate(['/classes', id]);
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
