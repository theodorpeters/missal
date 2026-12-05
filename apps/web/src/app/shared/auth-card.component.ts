import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

/** Rahmen für Anmelde- und Einrichtungsseiten: zentriert, mobil volle Breite. */
@Component({
  selector: 'missal-auth-card',
  imports: [MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page" id="main">
      <mat-card appearance="outlined" class="card">
        <mat-card-header>
          <mat-card-title
            ><h1>{{ title() }}</h1></mat-card-title
          >
        </mat-card-header>
        <mat-card-content><ng-content /></mat-card-content>
      </mat-card>
    </main>
  `,
  styles: `
    .page {
      min-height: 100dvh;
      display: grid;
      grid-template-columns: minmax(0, 460px);
      justify-content: center;
      align-content: center;
      padding: 16px;
      box-sizing: border-box;
    }
    .card {
      min-width: 0;
    }
    h1 {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    mat-card-content {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
      padding-top: 16px;
    }
  `,
})
export class AuthCardComponent {
  readonly title = input.required<string>();
}
