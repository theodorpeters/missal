import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { EmptyStateComponent } from '../../shared/empty-state.component';

/** Platzhalter für Bereiche aus Phase 1 (Inventar, Ausleihe, Termine, Tickets). */
@Component({
  selector: 'missal-phase-one-page',
  imports: [TranslocoDirective, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-empty-state
        icon="construction"
        [title]="t('empty.phaseOneTitle')"
        [text]="t('empty.phaseOneText')"
      />
    </ng-container>
  `,
})
export class PhaseOnePage {}
