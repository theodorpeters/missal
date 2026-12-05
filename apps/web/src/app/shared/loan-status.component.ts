import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import type { LoanState } from '@missal/domain';

/** Status einer Ausleihe als Marke; „überfällig“ zusätzlich als Text, nicht nur Farbe. */
@Component({
  selector: 'missal-loan-status',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    *transloco="let t"
    class="status"
    [class]="'status s-' + (overdue() ? 'overdue' : status())"
    >{{ t('loans.statuses.' + status()) }}
    @if (overdue() && status() !== 'overdue') {
      · {{ t('loans.overdue') }}
    }
  </span>`,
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
    .s-requested,
    .s-approved,
    .s-ready_for_pickup,
    .s-awaiting_signature {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .s-active {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .s-overdue,
    .s-returned {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class LoanStatusComponent {
  readonly status = input.required<LoanState>();
  readonly overdue = input(false);
}
