import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { SCHOOL_HEADER, type QrResolveResponse } from '@missal/domain';
import { firstValueFrom } from 'rxjs';
import { SessionStore } from '../../core/session.store';
import { AuthCardComponent } from '../../shared/auth-card.component';

/**
 * Ziel jedes QR-Codes (`/q/:token`). Ohne Anmeldung: nur der Hinweis, wem das
 * Gerät gehört. Angemeldet und berechtigt: weiter zur Geräteseite.
 */
@Component({
  selector: 'missal-found-page',
  imports: [RouterLink, MatButtonModule, TranslocoDirective, AuthCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <missal-auth-card [title]="t('found.title')">
        @if (state() === 'loading') {
          <p role="status">{{ t('common.loading') }}</p>
        } @else if (state() === 'unknown') {
          <p role="status">{{ t('found.unknown') }}</p>
        } @else {
          <p class="lead" data-testid="found-text">
            {{ t('found.text', { school: schoolName() }) }}
          </p>
          @if (!signedIn()) {
            <p class="muted">{{ t('found.signIn') }}</p>
            <a mat-stroked-button routerLink="/login">{{
              t('login.submit')
            }}</a>
          }
        }
      </missal-auth-card>
    </ng-container>
  `,
  styles: `
    .lead {
      font: var(--mat-sys-body-large);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class FoundPage implements OnInit {
  readonly token = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  protected readonly state = signal<'loading' | 'unknown' | 'found'>('loading');
  protected readonly schoolName = signal('');
  protected readonly signedIn = signal(false);

  async ngOnInit(): Promise<void> {
    let resolved: QrResolveResponse;
    try {
      resolved = await firstValueFrom(
        this.http.get<QrResolveResponse>(
          `/api/qr/${encodeURIComponent(this.token())}`,
        ),
      );
    } catch {
      this.state.set('unknown');
      return;
    }
    this.schoolName.set(resolved.schoolName);
    const me = await this.session.loadMe();
    this.signedIn.set(!!me);
    if (me?.memberships.some((m) => m.schoolId === resolved.schoolId)) {
      try {
        const device = await firstValueFrom(
          this.http.get<{ id: string }>(
            `/api/school/devices/by-qr/${encodeURIComponent(this.token())}`,
            {
              headers: { [SCHOOL_HEADER]: resolved.schoolId },
            },
          ),
        );
        if (this.session.selectedSchoolId() !== resolved.schoolId)
          this.session.selectSchoolId(resolved.schoolId);
        await this.router.navigate(['/devices', device.id], {
          replaceUrl: true,
        });
        return;
      } catch (e) {
        // Keine Berechtigung für die Geräteseite: Fundhinweis zeigen.
        if (!(e instanceof HttpErrorResponse)) throw e;
      }
    }
    this.state.set('found');
  }
}
