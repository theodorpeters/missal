import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import type { TicketState } from '@missal/domain';

/** Status einer Problemmeldung als Marke (Text, nicht nur Farbe). */
@Component({
  selector: 'missal-ticket-status',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    *transloco="let t"
    class="status"
    [class]="'status s-' + status()"
    data-testid="ticket-status"
    >{{ t('tickets.statuses.' + status()) }}</span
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
    .s-new,
    .s-waiting {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .s-in_review,
    .s-in_repair {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .s-resolved {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
  `,
})
export class TicketStatusComponent {
  readonly status = input.required<TicketState>();
}
