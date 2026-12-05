import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import {
  can,
  deserializePermissions,
  type MeResponse,
  type Permission,
  type SchoolContextResponse,
  type Scope,
} from '@missal/domain';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { readSetting, writeSetting } from './storage';

const SCHOOL_KEY = 'missal.school';

/**
 * Zustand der Anmeldung im Frontend: Wer ist angemeldet, welche Schule ist gewählt,
 * was darf die Person dort? Die Oberfläche blendet damit nur aus. Geprüft wird auf
 * dem Server.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);

  readonly me = signal<MeResponse | null>(null);
  readonly context = signal<SchoolContextResponse | null>(null);
  readonly selectedSchoolId = signal<string | null>(readSetting(SCHOOL_KEY));
  private loaded = false;

  readonly permissions = computed(() =>
    deserializePermissions(this.context()?.permissions ?? {}),
  );
  readonly isSignedIn = computed(() => this.me() !== null);
  readonly pendingDuty = computed<'password' | 'two-factor' | null>(() => {
    const me = this.me();
    if (!me) return null;
    if (me.user.mustChangePassword) return 'password';
    if (me.twoFactorSetupRequired) return 'two-factor';
    return null;
  });

  can(permission: Permission, scope?: Scope): boolean {
    return can(this.permissions(), permission, scope);
  }

  /** Lädt „Mein Konto“ einmal pro Seitenaufruf (oder erneut mit force). */
  async loadMe(force = false): Promise<MeResponse | null> {
    if (this.loaded && !force) return this.me();
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/me'));
      this.me.set(me);
      this.transloco.setActiveLang(me.user.locale);
      const selected = this.selectedSchoolId();
      if (!me.memberships.some((m) => m.schoolId === selected)) {
        this.selectSchoolId(
          me.memberships.length === 1
            ? (me.memberships[0]?.schoolId ?? null)
            : null,
        );
      }
    } catch {
      this.me.set(null);
    }
    this.loaded = true;
    return this.me();
  }

  async loadContext(): Promise<SchoolContextResponse | null> {
    if (!this.selectedSchoolId()) {
      this.context.set(null);
      return null;
    }
    try {
      this.context.set(
        await firstValueFrom(
          this.http.get<SchoolContextResponse>('/api/school/context'),
        ),
      );
    } catch {
      this.context.set(null);
    }
    return this.context();
  }

  selectSchoolId(id: string | null): void {
    this.selectedSchoolId.set(id);
    writeSetting(SCHOOL_KEY, id);
    this.context.set(null);
  }

  async signOut(): Promise<void> {
    // Better Auth erst bei Bedarf laden, das hält das erste Bundle kleiner.
    const { authClient } = await import('./auth-client');
    await authClient.signOut();
    this.me.set(null);
    this.context.set(null);
    this.loaded = false;
  }

  /** Nach Anmeldung, 2FA-Einrichtung oder Passwortwechsel neu laden. */
  async refresh(): Promise<void> {
    this.loaded = false;
    await this.loadMe(true);
    await this.loadContext();
  }
}
