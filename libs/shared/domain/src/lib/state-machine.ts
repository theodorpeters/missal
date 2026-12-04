import { can, type Permission, type PermissionSet } from './permissions';

/**
 * Ein Zustandsautomat ist eine Liste erlaubter Übergänge.
 * Die API setzt ihn durch, das Frontend zeigt damit nur erlaubte Knöpfe an.
 *
 * `by` sagt, wer den Übergang auslösen darf:
 * - eine Berechtigung, z. B. `loan.approve`
 * - `system` für automatische Übergänge (geplante Jobs, Folgen anderer Aktionen)
 *
 * Fachliche Bedingungen („kein offenes Ticket“) prüft der Service vor dem Übergang.
 */
export interface Transition<State extends string, Event extends string> {
  readonly from: readonly State[];
  readonly event: Event;
  readonly to: State;
  readonly by: readonly (Permission | 'system')[];
}

export interface StateMachine<State extends string, Event extends string> {
  readonly name: string;
  readonly states: readonly State[];
  readonly initial: State;
  readonly final: readonly State[];
  readonly transitions: readonly Transition<State, Event>[];
}

export type Actor =
  { kind: 'system' } | { kind: 'user'; permissions: PermissionSet };

export class TransitionError extends Error {
  constructor(
    readonly code: 'INVALID_TRANSITION' | 'FORBIDDEN_TRANSITION',
    message: string,
  ) {
    super(message);
    this.name = 'TransitionError';
  }
}

export function defineMachine<State extends string, Event extends string>(
  machine: StateMachine<State, Event>,
): StateMachine<State, Event> {
  for (const t of machine.transitions) {
    for (const s of [...t.from, t.to]) {
      if (!machine.states.includes(s)) {
        throw new Error(
          `${machine.name}: unknown state "${s}" in transition "${t.event}"`,
        );
      }
    }
    for (const s of t.from) {
      if (machine.final.includes(s)) {
        throw new Error(
          `${machine.name}: transition "${t.event}" starts in final state "${s}"`,
        );
      }
    }
  }
  return machine;
}

function findTransition<State extends string, Event extends string>(
  machine: StateMachine<State, Event>,
  from: State,
  event: Event,
): Transition<State, Event> | undefined {
  return machine.transitions.find(
    (t) => t.event === event && t.from.includes(from),
  );
}

function actorMay(
  actor: Actor,
  by: readonly (Permission | 'system')[],
): boolean {
  if (actor.kind === 'system') return by.includes('system');
  return by.some((b) => b !== 'system' && can(actor.permissions, b));
}

/** Prüft einen Übergang und liefert den Zielzustand oder wirft einen `TransitionError`. */
export function transition<State extends string, Event extends string>(
  machine: StateMachine<State, Event>,
  from: State,
  event: Event,
  actor: Actor,
): State {
  const t = findTransition(machine, from, event);
  if (!t) {
    throw new TransitionError(
      'INVALID_TRANSITION',
      `${machine.name}: "${event}" is not allowed in state "${from}"`,
    );
  }
  if (!actorMay(actor, t.by)) {
    throw new TransitionError(
      'FORBIDDEN_TRANSITION',
      `${machine.name}: actor may not trigger "${event}" in state "${from}"`,
    );
  }
  return t.to;
}

/** Welche Aktionen kann dieser Akteur im aktuellen Zustand auslösen? */
export function availableEvents<State extends string, Event extends string>(
  machine: StateMachine<State, Event>,
  from: State,
  actor: Actor,
): Event[] {
  return machine.transitions
    .filter((t) => t.from.includes(from) && actorMay(actor, t.by))
    .map((t) => t.event);
}
