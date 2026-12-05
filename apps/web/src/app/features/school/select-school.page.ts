import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatListModule } from '@angular/material/list';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';

/** Auswahl der Schule bei Mitgliedschaft in mehreren Schulen. */
@Component({
  selector: 'missal-select-school-page',
  imports: [
    MatListModule,
    MatButtonModule,
    TranslocoDirective,
    AuthCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-auth-card [title]="t('selectSchool.title')">
        @let memberships = session.me()?.memberships ?? [];
        @if (memberships.length === 0) {
          <p>{{ t('selectSchool.none') }}</p>
          <button mat-stroked-button type="button" (click)="signOut()">
            {{ t('nav.signOut') }}
          </button>
        } @else {
          <p>{{ t('selectSchool.intro') }}</p>
          <mat-action-list>
            @for (m of memberships; track m.schoolId) {
              <button mat-list-item type="button" (click)="choose(m.schoolId)">
                <span matListItemTitle>{{ m.schoolName }}</span>
                <span matListItemLine>
                  @for (r of m.roles; track r; let last = $last) {
                    {{ t('roles.' + r) }}{{ last ? '' : ', ' }}
                  }
                </span>
              </button>
            }
          </mat-action-list>
        }
      </missal-auth-card>
    </ng-container>
  `,
})
export class SelectSchoolPage {
  protected readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  protected async choose(schoolId: string): Promise<void> {
    this.session.selectSchoolId(schoolId);
    await this.session.loadContext();
    await this.router.navigate(['/']);
  }

  protected async signOut(): Promise<void> {
    await this.session.signOut();
    await this.router.navigate(['/login']);
  }
}
