import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import type { DeviceState } from '@missal/domain';

/** Status eines Geräts als farbige Marke. Die Farbe ist nur Zusatz, der Text zählt. */
@Component({
  selector: 'missal-device-status',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    *transloco="let t"
    class="status"
    [class]="'status s-' + status()"
    >{{ t('devices.statuses.' + status()) }}</span
  >`,
  styles: `
    .status {
      display: inline-block;
      padding: 2px 10px;
      border-radius: 999px;
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
    }
    .s-available {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .s-reserved,
    .s-loaned {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .s-in_repair,
    .s-defective,
    .s-lost {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .s-retired {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class DeviceStatusComponent {
  readonly status = input.required<DeviceState>();
}
