import {
  createLoanSchema,
  extendLoanSchema,
  isOverdue,
  LOAN_STATUS_GROUPS,
  loanListQuerySchema,
  returnLoanSchema,
  todayInBerlin,
} from './loans';
import { LOAN_STATES } from './machines';

describe('Ausleihe: Eingaben', () => {
  it('nimmt einen Antrag für sich selbst mit Standardwerten an', () => {
    expect(createLoanSchema.parse({ kind: 'long_term' })).toEqual({
      kind: 'long_term',
      borrowerMembershipId: null,
      requestedDeviceType: null,
      reason: null,
      startsOn: null,
      dueOn: null,
    });
  });

  it('verlangt bei kurzen Ausleihen ein Rückgabedatum nach dem Beginn', () => {
    const missing = createLoanSchema.safeParse({ kind: 'short_term' });
    expect(missing.error?.issues[0]).toMatchObject({
      path: ['dueOn'],
      message: 'validation.required',
    });
    const before = createLoanSchema.safeParse({
      kind: 'short_term',
      startsOn: '10.03.2026',
      dueOn: '09.03.2026',
    });
    expect(before.error?.issues[0]?.message).toBe(
      'loans.validation.dueBeforeStart',
    );
    expect(
      createLoanSchema.parse({ kind: 'short_term', dueOn: '13.03.2026' }).dueOn,
    ).toBe('2026-03-13');
  });

  it('verlangt die Version bei jeder Änderung', () => {
    expect(extendLoanSchema.safeParse({ dueOn: '01.01.2030' }).success).toBe(
      false,
    );
    expect(
      returnLoanSchema.parse({ version: 3, condition: 'good' }),
    ).toMatchObject({
      checklist: [],
      damageFound: false,
      notes: null,
    });
  });

  it('listet standardmäßig offene Ausleihen', () => {
    expect(loanListQuerySchema.parse({})).toEqual({
      group: 'open',
      page: 1,
      pageSize: 25,
    });
  });

  it('ordnet jeden Status genau einer Gruppe zu', () => {
    const grouped = Object.values(LOAN_STATUS_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...LOAN_STATES].sort());
  });
});

describe('Fristen', () => {
  it('rechnet „heute“ in Berlin, nicht in UTC', () => {
    expect(todayInBerlin(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(todayInBerlin(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
  });

  it('zählt den Fälligkeitstag noch nicht als überfällig', () => {
    expect(isOverdue('2026-03-10', '2026-03-10')).toBe(false);
    expect(isOverdue('2026-03-09', '2026-03-10')).toBe(true);
    expect(isOverdue(null, '2026-03-10')).toBe(false);
  });
});
