import { inject, Pipe, type PipeTransform } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import type { SchoolRole } from '@missal/domain';

/**
 * `{{ roles | missalRoles }}` → „Lehrkraft, Geräteausgabe“ in der aktuellen
 * Sprache. Nicht „pure“, damit ein Sprachwechsel sofort sichtbar wird.
 */
@Pipe({ name: 'missalRoles', pure: false })
export class MissalRolesPipe implements PipeTransform {
  private readonly transloco = inject(TranslocoService);

  transform(roles: readonly SchoolRole[] | null | undefined): string {
    return (roles ?? [])
      .map((r) => this.transloco.translate(`roles.${r}`))
      .join(', ');
  }
}
