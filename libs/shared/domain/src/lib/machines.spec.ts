import {
  appointmentMachine,
  deviceMachine,
  loanMachine,
  ticketMachine,
} from './machines';
import { permissionsFor } from './permissions';
import {
  availableEvents,
  defineMachine,
  transition,
  TransitionError,
  type Actor,
} from './state-machine';

const admin: Actor = {
  kind: 'user',
  permissions: permissionsFor(['school_admin']),
};
const issuer: Actor = {
  kind: 'user',
  permissions: permissionsFor(['device_issuer']),
};
const student: Actor = {
  kind: 'user',
  permissions: permissionsFor(['student']),
};
const system: Actor = { kind: 'system' };

function expectError(fn: () => unknown, code: TransitionError['code']) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TransitionError);
    expect((e as TransitionError).code).toBe(code);
    return;
  }
  throw new Error('expected a TransitionError');
}

describe('Ausleihe', () => {
  it('läuft den Regelfall bis „abgeschlossen“', () => {
    let s = loanMachine.initial;
    s = transition(loanMachine, s, 'approve', admin);
    s = transition(loanMachine, s, 'assign_device', issuer);
    s = transition(loanMachine, s, 'signatures_complete', system);
    s = transition(loanMachine, s, 'issue', issuer);
    s = transition(loanMachine, s, 'mark_overdue', system);
    s = transition(loanMachine, s, 'extend', admin);
    s = transition(loanMachine, s, 'return', issuer);
    s = transition(loanMachine, s, 'close', issuer);
    expect(s).toBe('closed');
  });

  it('erlaubt Kurzzeit-Ausleihen ohne Vertrag', () => {
    expect(
      transition(
        loanMachine,
        'approved',
        'assign_device_without_agreement',
        issuer,
      ),
    ).toBe('ready_for_pickup');
  });

  it('lässt Schüler nicht genehmigen', () => {
    expectError(
      () => transition(loanMachine, 'requested', 'approve', student),
      'FORBIDDEN_TRANSITION',
    );
  });

  it('lässt die Geräteausgabe nicht genehmigen', () => {
    expectError(
      () => transition(loanMachine, 'requested', 'approve', issuer),
      'FORBIDDEN_TRANSITION',
    );
  });

  it('lässt Personen nicht „überfällig“ setzen', () => {
    expectError(
      () => transition(loanMachine, 'active', 'mark_overdue', admin),
      'FORBIDDEN_TRANSITION',
    );
  });

  it('verbietet Storno nach der Ausgabe', () => {
    expectError(
      () => transition(loanMachine, 'active', 'cancel', admin),
      'INVALID_TRANSITION',
    );
  });

  it('lässt Schüler vor der Abholung stornieren', () => {
    expect(transition(loanMachine, 'ready_for_pickup', 'cancel', student)).toBe(
      'cancelled',
    );
  });

  it('hat keine Übergänge aus Endzuständen', () => {
    for (const state of loanMachine.final) {
      expect(availableEvents(loanMachine, state, admin)).toEqual([]);
    }
  });

  it('zeigt Schülern im Zustand „beantragt“ nur „stornieren“', () => {
    expect(availableEvents(loanMachine, 'requested', student)).toEqual([
      'cancel',
    ]);
  });
});

describe('Ticket', () => {
  it('kann gelöst, geschlossen und wieder geöffnet werden', () => {
    let s = ticketMachine.initial;
    s = transition(ticketMachine, s, 'triage', issuer);
    s = transition(ticketMachine, s, 'start_repair', issuer);
    s = transition(ticketMachine, s, 'wait', issuer);
    s = transition(ticketMachine, s, 'resume_repair', issuer);
    s = transition(ticketMachine, s, 'resolve', issuer);
    s = transition(ticketMachine, s, 'reopen', student);
    expect(s).toBe('in_review');
  });

  it('lässt nur die Schule ein geschlossenes Ticket wieder öffnen', () => {
    expectError(
      () => transition(ticketMachine, 'closed', 'reopen', student),
      'FORBIDDEN_TRANSITION',
    );
    expect(transition(ticketMachine, 'closed', 'reopen', issuer)).toBe(
      'in_review',
    );
  });

  it('lässt nur Schul-Admins Tickets verwerfen', () => {
    expectError(
      () => transition(ticketMachine, 'new', 'dismiss', issuer),
      'FORBIDDEN_TRANSITION',
    );
    expect(transition(ticketMachine, 'new', 'dismiss', admin)).toBe('closed');
  });

  it('setzt nach einer Antwort automatisch zurück in Prüfung', () => {
    expect(
      transition(ticketMachine, 'waiting', 'reporter_replied', system),
    ).toBe('in_review');
  });
});

describe('Termin', () => {
  it('kann verschoben werden und bleibt gebucht', () => {
    expect(
      transition(appointmentMachine, 'booked', 'reschedule', student),
    ).toBe('booked');
  });
  it('lässt nur die Ausgabe „nicht erschienen“ markieren', () => {
    expectError(
      () => transition(appointmentMachine, 'booked', 'mark_no_show', student),
      'FORBIDDEN_TRANSITION',
    );
    expect(
      transition(appointmentMachine, 'booked', 'mark_no_show', issuer),
    ).toBe('no_show');
  });
});

describe('Gerät', () => {
  it('ist nach dem Ausmustern endgültig', () => {
    expect(transition(deviceMachine, 'available', 'retire', admin)).toBe(
      'retired',
    );
    expect(availableEvents(deviceMachine, 'retired', admin)).toEqual([]);
  });
});

describe('defineMachine', () => {
  it('lehnt unbekannte Zustände ab', () => {
    expect(() =>
      defineMachine({
        name: 'broken',
        states: ['a', 'b'] as const,
        initial: 'a',
        final: [],
        transitions: [
          { from: ['a'], event: 'go', to: 'c' as 'b', by: ['system'] },
        ],
      }),
    ).toThrow(/unknown state/);
  });
});
