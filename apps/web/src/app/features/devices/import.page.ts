import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  DEVICE_CSV_HEADER,
  deviceImportTemplate,
  type DeviceCsvColumn,
  type DeviceImportLine,
  type DeviceImportResult,
} from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { downloadText } from '../../shared/download';

/**
 * Liest eine Datei als Text. Ältere Excel-Versionen speichern CSV in
 * Windows-1252 statt UTF-8; dann stehen in UTF-8 Ersatzzeichen (�) im Text.
 */
async function readCsvFile(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('\uFFFD')
    ? new TextDecoder('windows-1252').decode(bytes)
    : utf8;
}

/** CSV-Import: Datei wählen → prüfen (Vorschau mit Fehlern) → importieren. */
@Component({
  selector: 'missal-import-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatTableModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <a mat-button routerLink="/devices" class="back"
        >← {{ t('devices.detail.back') }}</a
      >
      <h1>{{ t('devices.import.title') }}</h1>
      <mat-card appearance="outlined">
        <mat-card-content>
          <p>{{ t('devices.import.intro') }}</p>
          <div class="buttons">
            <label
              class="file mdc-button mat-mdc-button-base mat-mdc-unelevated-button mat-primary"
            >
              <input
                type="file"
                accept=".csv,text/csv"
                (change)="choose($event)"
                data-testid="csv-input"
              />
              <mat-icon aria-hidden="true">upload_file</mat-icon>
              <span>{{ t('devices.import.chooseFile') }}</span>
            </label>
            <button mat-stroked-button type="button" (click)="template()">
              <mat-icon aria-hidden="true">download</mat-icon
              >{{ t('devices.import.template') }}
            </button>
          </div>
          @if (fileName()) {
            <p class="muted">
              {{ t('devices.import.fileChosen', { name: fileName() }) }}
            </p>
          }
        </mat-card-content>
      </mat-card>

      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }

      @if (result(); as r) {
        <section class="result" aria-live="polite">
          @if (r.missingColumns.length) {
            <p class="error" role="alert">
              {{
                t('devices.import.missingColumns', {
                  columns: columnNames(r.missingColumns),
                })
              }}
            </p>
          } @else if (r.imported !== null) {
            <p class="done" role="status" data-testid="import-done">
              {{ t('devices.import.done', { count: r.imported }) }}
            </p>
            <div class="buttons">
              <a mat-flat-button routerLink="/devices">{{
                t('devices.import.toList')
              }}</a>
              <button mat-button type="button" (click)="reset()">
                {{ t('devices.import.again') }}
              </button>
            </div>
          } @else {
            <p role="status" data-testid="import-summary">
              {{
                t('devices.import.summary', {
                  valid: r.valid,
                  invalid: r.invalid,
                })
              }}
            </p>
            @if (r.newModels.length) {
              <p>
                {{
                  t('devices.import.newModels', {
                    names: r.newModels.join(', '),
                  })
                }}
              </p>
            }
            @if (r.newLocations.length) {
              <p>
                {{
                  t('devices.import.newLocations', {
                    names: r.newLocations.join(', '),
                  })
                }}
              </p>
            }
            <div class="buttons">
              @if (r.valid > 0) {
                <button
                  mat-flat-button
                  type="button"
                  [disabled]="busy()"
                  (click)="run()"
                >
                  {{ t('devices.import.run', { count: r.valid }) }}
                </button>
              } @else {
                <p class="error">{{ t('devices.import.nothing') }}</p>
              }
              <button mat-button type="button" (click)="reset()">
                {{ t('devices.import.again') }}
              </button>
            </div>
            @if (problems().length) {
              <div class="table-wrap">
                <table
                  mat-table
                  [dataSource]="problems()"
                  data-testid="import-problems"
                >
                  <ng-container matColumnDef="line">
                    <th mat-header-cell *matHeaderCellDef>
                      {{ t('devices.import.line') }}
                    </th>
                    <td mat-cell *matCellDef="let l">{{ l.line }}</td>
                  </ng-container>
                  <ng-container matColumnDef="problems">
                    <th mat-header-cell *matHeaderCellDef>
                      {{ t('devices.import.problems') }}
                    </th>
                    <td mat-cell *matCellDef="let l">
                      <ul>
                        @for (p of describe(l); track p) {
                          <li>{{ p }}</li>
                        }
                      </ul>
                    </td>
                  </ng-container>
                  <tr
                    mat-header-row
                    *matHeaderRowDef="['line', 'problems']"
                  ></tr>
                  <tr
                    mat-row
                    *matRowDef="let row; columns: ['line', 'problems']"
                  ></tr>
                </table>
              </div>
            }
          }
        </section>
      }
    </ng-container>
  `,
  styles: `
    .back {
      margin-left: -12px;
    }
    mat-card {
      max-width: 820px;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .file {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      padding: 0 24px;
      height: 40px;
      border-radius: 20px;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font: var(--mat-sys-label-large);
    }
    .file:focus-within {
      outline: 3px solid var(--mat-sys-tertiary);
      outline-offset: 2px;
    }
    .file input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .result {
      margin-top: 16px;
      max-width: 820px;
    }
    .table-wrap {
      overflow-x: auto;
      margin-top: 12px;
    }
    td ul {
      margin: 4px 0;
      padding-left: 18px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .done {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
  `,
})
export class ImportPage {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);

  protected readonly fileName = signal<string | null>(null);
  protected readonly result = signal<DeviceImportResult | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private csv = '';

  protected readonly problems = computed(() =>
    (this.result()?.lines ?? []).filter(
      (l) => Object.keys(l.errors).length > 0,
    ),
  );

  protected template(): void {
    downloadText(deviceImportTemplate(), 'missal-vorlage-geraete.csv');
  }

  protected async choose(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.fileName.set(file.name);
    this.csv = await readCsvFile(file);
    await this.send(true);
  }

  protected run(): Promise<void> {
    return this.send(false);
  }

  private async send(dryRun: boolean): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      this.result.set(
        await firstValueFrom(
          this.http.post<DeviceImportResult>(
            `/api/school/devices/import?dryRun=${dryRun}`,
            { csv: this.csv },
          ),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    } finally {
      this.busy.set(false);
    }
  }

  protected reset(): void {
    this.result.set(null);
    this.fileName.set(null);
    this.csv = '';
  }

  protected columnNames(cols: DeviceCsvColumn[]): string {
    return cols.map((c) => DEVICE_CSV_HEADER[c]).join(', ');
  }

  protected describe(line: DeviceImportLine): string[] {
    return Object.entries(line.errors).map(([field, key]) => {
      const label =
        field in DEVICE_CSV_HEADER
          ? DEVICE_CSV_HEADER[field as DeviceCsvColumn]
          : '';
      const text = this.transloco.translate(key as string);
      return label ? `${label}: ${text}` : text;
    });
  }
}
