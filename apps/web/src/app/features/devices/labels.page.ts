import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import type { DeviceLabel } from '@missal/domain';
import { toDataURL } from 'qrcode';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';

interface Label extends DeviceLabel {
  qr: string;
}

/**
 * Druckansicht für QR-Etiketten (A4, 3 × 8 à 70 × 37 mm). Liegt außerhalb der
 * App-Hülle, damit beim Drucken nur die Etiketten auf dem Papier landen.
 */
@Component({
  selector: 'missal-labels-page',
  imports: [RouterLink, MatButtonModule, MatIconModule, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="toolbar no-print">
        <a mat-button routerLink="/devices">← {{ t('devices.labels.back') }}</a>
        <h1>{{ t('devices.labels.title') }}</h1>
        <button
          mat-flat-button
          type="button"
          (click)="print()"
          [disabled]="!labels().length"
        >
          <mat-icon aria-hidden="true">print</mat-icon
          >{{ t('devices.labels.print') }}
        </button>
        <p class="hint">{{ t('devices.labels.hint') }}</p>
        @if (error()) {
          <p class="error" role="alert">{{ t(error()!) }}</p>
        }
      </div>
      @for (page of pages(); track $index) {
        <div class="sheet">
          @for (l of page; track l.id) {
            <div class="label" data-testid="label">
              <img [src]="l.qr" alt="" />
              <div class="text">
                <div class="number">{{ l.inventoryNumber }}</div>
                <div class="model">{{ l.model }}</div>
                <div class="school">{{ school() }}</div>
                <div class="found">{{ t('devices.labels.footer') }}</div>
              </div>
            </div>
          }
        </div>
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: block;
      background: var(--mat-sys-surface-container);
      min-height: 100dvh;
      padding-bottom: 24px;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      background: var(--mat-sys-surface);
    }
    .toolbar h1 {
      margin: 0;
      flex: 1;
      font: var(--mat-sys-title-large);
    }
    .hint {
      flex-basis: 100%;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      flex-basis: 100%;
      color: var(--mat-sys-error);
    }
    .sheet {
      width: 210mm;
      height: 297mm;
      margin: 16px auto;
      padding: 0.5mm 0;
      box-sizing: border-box;
      display: grid;
      grid-template-columns: repeat(3, 70mm);
      grid-template-rows: repeat(8, 37mm);
      align-content: start;
      background: #fff;
      color: #000;
      box-shadow: 0 1px 4px rgb(0 0 0 / 20%);
      break-after: page;
    }
    .label {
      display: flex;
      align-items: center;
      gap: 2mm;
      padding: 2mm 3mm;
      box-sizing: border-box;
      overflow: hidden;
      font-family: Inter, Arial, sans-serif;
    }
    .label img {
      width: 30mm;
      height: 30mm;
      flex: none;
    }
    .text {
      min-width: 0;
      line-height: 1.2;
    }
    .number {
      font-size: 12pt;
      font-weight: 700;
    }
    .model,
    .school {
      font-size: 7.5pt;
    }
    .found {
      margin-top: 1mm;
      font-size: 7pt;
      font-style: italic;
    }
    @media print {
      :host {
        background: none;
        padding: 0;
      }
      .no-print {
        display: none;
      }
      .sheet {
        margin: 0;
        box-shadow: none;
      }
    }
    @page {
      size: A4;
      margin: 0;
    }
  `,
})
export class LabelsPage implements OnInit {
  /** Kommagetrennte Geräte-IDs aus der Adresse (`?ids=…`). */
  readonly ids = input<string>('');

  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  protected readonly labels = signal<Label[]>([]);
  protected readonly pages = signal<Label[][]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly school = signal('');

  async ngOnInit(): Promise<void> {
    this.school.set(
      this.session.context()?.school.name ??
        (await this.session.loadContext())?.school.name ??
        '',
    );
    const ids = this.ids()
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (!ids.length) return;
    try {
      const data = await firstValueFrom(
        this.http.post<DeviceLabel[]>('/api/school/devices/labels', { ids }),
      );
      const labels = await Promise.all(
        data.map(async (l) => ({
          ...l,
          qr: await toDataURL(l.qrUrl, {
            margin: 0,
            width: 240,
            errorCorrectionLevel: 'M',
          }),
        })),
      );
      this.labels.set(labels);
      const pages: Label[][] = [];
      for (let i = 0; i < labels.length; i += 24)
        pages.push(labels.slice(i, i + 24));
      this.pages.set(pages);
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  protected print(): void {
    window.print();
  }
}
