import {
  Directive,
  effect,
  inject,
  input,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
import type { Permission, Scope } from '@missal/domain';
import { SessionStore } from './session.store';

/**
 * Zeigt Inhalte nur, wenn die Berechtigung in der gewählten Schule vorhanden ist.
 *   <button *missalCan="'user.invite'">…</button>
 * Nur Komfort für die Oberfläche; die API prüft immer selbst.
 */
@Directive({ selector: '[missalCan]' })
export class CanDirective {
  private readonly session = inject(SessionStore);
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);

  readonly missalCan = input.required<Permission>();
  readonly missalCanScope = input<Scope | undefined>(undefined);
  private shown = false;

  constructor() {
    effect(() => {
      const allowed = this.session.can(this.missalCan(), this.missalCanScope());
      if (allowed && !this.shown) {
        this.container.createEmbeddedView(this.template);
        this.shown = true;
      } else if (!allowed && this.shown) {
        this.container.clear();
        this.shown = false;
      }
    });
  }
}
