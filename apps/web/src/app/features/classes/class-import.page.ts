import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  classImportSchema,
  currentSchoolYear,
  todayInBerlin,
  type ClassImportPreview,
  type ClassImportResult,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { downloadText } from '../../shared/download';
import { errorKey, zodValidator } from '../../shared/zod-validator';

/** Klassenliste per CSV: Datei wählen, prüfen, importieren, Zugangsdaten sichern. */
@Component({
  selector: 'missal-class-import-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/classes" class="back">
        <mat-icon aria-hidden="true">arrow_back</mat-icon
        >{{ t('classes.title') }}
      </a>
      <h1>{{ t('classes.import.title') }}</h1>
      <p class="sub">{{ t('classes.import.intro') }}</p>
      @if (error(); as e) {
        <p class="error" role="alert">{{ t(e) }}</p>
      }

      @if (result(); as r) {
        <mat-card appearance="outlined">
          <mat-card-content>
            <p role="status" data-testid="import-done">
              {{
                t('classes.import.done', {
                  created: r.accounts.length,
                  invited: r.invited,
                })
              }}
            </p>
            @if (r.accounts.length) {
              <p class="hint">{{ t('classes.import.credentialsHint') }}</p>
              <button mat-flat-button type="button" (click)="credentials(r)">
                <mat-icon aria-hidden="true">download</mat-icon>
                {{ t('classes.import.credentials') }}
              </button>
            }
          </mat-card-content>
        </mat-card>
      } @else {
        <mat-card appearance="outlined">
          <mat-card-content class="form">
            <mat-form-field>
              <mat-label>{{ t('classes.schoolYear') }}</mat-label>
              <input matInput [formControl]="year" />
              @if (errorKey(year); as key) {
                <mat-error>{{ t(key) }}</mat-error>
              }
            </mat-form-field>
            <input
              #file
              type="file"
              class="visually-hidden"
              tabindex="-1"
              aria-hidden="true"
              accept=".csv,text/csv"
              data-testid="import-file"
              (change)="pick($any($event.target).files)"
            />
            <div class="row">
              <button mat-stroked-button type="button" (click)="file.click()">
                <mat-icon aria-hidden="true">upload_file</mat-icon>
                {{ t('classes.import.file') }}
              </button>
              @if (fileName(); as n) {
                <span class="muted">{{ n }}</span>
              }
              <button
                mat-stroked-button
                type="button"
                [disabled]="!csv() || busy()"
                (click)="check()"
              >
                {{ t('classes.import.preview') }}
              </button>
            </div>
          </mat-card-content>
        </mat-card>

        @if (preview(); as p) {
          <p role="status" data-testid="import-counts">
            {{ t('classes.import.counts', p.counts) }}
          </p>
          @if (p.newClasses.length) {
            <p>
              {{
                t('classes.import.newClasses', {
                  names: p.newClasses.join(', '),
                })
              }}
            </p>
          }
          <div class="table-wrap">
            <table mat-table [dataSource]="p.rows">
              <ng-container matColumnDef="line">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('classes.import.line') }}
                </th>
                <td mat-cell *matCellDef="let r">{{ r.line }}</td>
              </ng-container>
              <ng-container matColumnDef="name">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('classes.name') }}
                </th>
                <td mat-cell *matCellDef="let r">
                  {{ r.givenName }} {{ r.familyName }}
                </td>
              </ng-container>
              <ng-container matColumnDef="class">
                <th mat-header-cell *matHeaderCellDef>
                  {{ t('classes.title') }}
                </th>
                <td mat-cell *matCellDef="let r">{{ r.className }}</td>
              </ng-container>
              <ng-container matColumnDef="action">
                <th mat-header-cell *matHeaderCellDef></th>
                <td mat-cell *matCellDef="let r" [class.error]="r.error">
                  @if (r.error) {
                    {{ t(r.error) }}
                  } @else {
                    {{ t('classes.import.actions.' + r.action) }}
                    @if (r.username) {
                      <span class="mono">({{ r.username }})</span>
                    }
                    @if (r.email) {
                      <span class="mono">({{ r.email }})</span>
                    }
                  }
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
            </table>
          </div>
          <button
            mat-flat-button
            type="button"
            [disabled]="busy() || p.counts.create + p.counts.invite === 0"
            (click)="run()"
          >
            {{ t('classes.import.run') }}
          </button>
        }
      }
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    .sub,
    .muted,
    .hint {
      color: var(--mat-sys-on-surface-variant);
    }
    mat-card {
      max-width: 720px;
      margin-bottom: 16px;
    }
    .form {
      display: grid;
      gap: 8px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .table-wrap {
      overflow-x: auto;
      margin-bottom: 16px;
    }
    table {
      min-width: 560px;
    }
    .mono {
      font-family: ui-monospace, monospace;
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
export class ClassImportPage {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  protected readonly errorKey = errorKey;
  protected readonly columns = ['line', 'name', 'class', 'action'];
  protected readonly year = new FormControl(
    currentSchoolYear(todayInBerlin()),
    {
      nonNullable: true,
      validators: zodValidator(classImportSchema.shape.schoolYear),
    },
  );
  protected readonly csv = signal<string | null>(null);
  protected readonly fileName = signal<string | null>(null);
  protected readonly preview = signal<ClassImportPreview | null>(null);
  protected readonly result = signal<ClassImportResult | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async pick(files: FileList | null): Promise<void> {
    const file = files?.item(0);
    this.preview.set(null);
    if (!file) return;
    this.fileName.set(file.name);
    this.csv.set(await file.text());
  }

  protected async check(): Promise<void> {
    await this.call(async (body) =>
      this.preview.set(
        await firstValueFrom(
          this.http.post<ClassImportPreview>(
            '/api/school/class-import/preview',
            body,
          ),
        ),
      ),
    );
  }

  protected async run(): Promise<void> {
    await this.call(async (body) =>
      this.result.set(
        await firstValueFrom(
          this.http.post<ClassImportResult>('/api/school/class-import', body),
        ),
      ),
    );
  }

  private async call(
    fn: (body: { csv: string; schoolYear: string }) => Promise<void>,
  ): Promise<void> {
    const csv = this.csv();
    this.year.markAsTouched();
    if (!csv || this.year.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn({ csv, schoolYear: this.year.value });
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  /** Zugangsdaten als CSV (Semikolon, mit BOM für Excel). */
  protected credentials(r: ClassImportResult): void {
    const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      this.transloco.translate('classes.import.columns'),
      ...r.accounts.map((a) =>
        [a.name, a.className, a.username, a.startPassword, r.loginUrl]
          .map(cell)
          .join(';'),
      ),
    ];
    downloadText('﻿' + lines.join('\r\n'), 'zugangsdaten.csv');
  }
}
