import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { DashboardResponse } from '@missal/domain';
import { TranslocoDirective } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { toUiError } from '../../core/api-error';
import { SessionStore } from '../../core/session.store';

/** Startseite pro Rolle: Kennzahlen und „Was ist als Nächstes zu tun?“. */
@Component({
  selector: 'missal-dashboard-page',
  imports: [
    NgTemplateOutlet,
    MatCardModule,
    MatIconModule,
    RouterLink,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <h1>
        {{
          t('dashboard.greeting', { name: session.me()?.user?.givenName ?? '' })
        }}
      </h1>
      @if (error()) {
        <p class="error" role="alert">{{ t(error()!) }}</p>
      }
      @if (data(); as d) {
        <section class="cards" [attr.aria-label]="t('nav.dashboard')">
          @for (card of d.cards; track card.key) {
            <ng-template #body>
              <mat-card appearance="outlined">
                <mat-card-content>
                  <div class="count">{{ card.count ?? '–' }}</div>
                  <div class="label">
                    {{ t('dashboard.cards.' + card.key) }}
                  </div>
                </mat-card-content>
              </mat-card>
            </ng-template>
            @if (card.link; as link) {
              <a
                class="card-link"
                [routerLink]="linkPath(link)"
                [queryParams]="linkQuery(link)"
                [attr.data-testid]="'card-' + card.key"
              >
                <ng-container [ngTemplateOutlet]="body" />
              </a>
            } @else {
              <div class="card-link" [attr.data-testid]="'card-' + card.key">
                <ng-container [ngTemplateOutlet]="body" />
              </div>
            }
          }
        </section>
        <section class="next">
          <h2>{{ t('dashboard.nextStepsTitle') }}</h2>
          <ul>
            @for (step of d.nextSteps; track step) {
              <li>
                <mat-icon aria-hidden="true">arrow_forward</mat-icon>
                {{ t('dashboard.nextSteps.' + step) }}
              </li>
            }
          </ul>
        </section>
      } @else if (!error()) {
        <p>{{ t('common.loading') }}</p>
      }
    </ng-container>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-medium);
      margin: 0 0 16px;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 12px;
    }
    .card-link {
      text-decoration: none;
      color: inherit;
      border-radius: 12px;
    }
    .card-link:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .count {
      font: var(--mat-sys-display-small);
      color: var(--mat-sys-primary);
    }
    .label {
      font: var(--mat-sys-body-medium);
    }
    .next {
      margin-top: 24px;
    }
    .next h2 {
      font: var(--mat-sys-title-large);
    }
    .next ul {
      list-style: none;
      padding: 0;
      display: grid;
      gap: 8px;
    }
    .next li {
      display: flex;
      gap: 8px;
      align-items: flex-start;
    }
    .next li mat-icon {
      /* Sonst drückt ein umbrechender Text das Symbol zusammen (Smartphone). */
      flex: none;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class DashboardPage implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly session = inject(SessionStore);
  protected readonly data = signal<DashboardResponse | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.data.set(
        await firstValueFrom(
          this.http.get<DashboardResponse>('/api/school/dashboard'),
        ),
      );
    } catch (e) {
      this.error.set(toUiError(e).messageKey);
    }
  }

  /** Karten-Links dürfen Filter enthalten, z. B. `/devices?status=available`. */
  protected linkPath(link: string): string {
    return link.split('?')[0] ?? link;
  }

  protected linkQuery(link: string): Record<string, string> {
    return Object.fromEntries(new URLSearchParams(link.split('?')[1] ?? ''));
  }
}
