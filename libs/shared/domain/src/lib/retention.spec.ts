import {
  monthsBefore,
  RETENTION_DEFAULTS,
  retentionSettings,
} from './retention';
import { schoolSettingsSchema } from './schemas';

describe('Löschfristen', () => {
  it('nimmt Standardwerte, wenn die Schule nichts eingestellt hat', () => {
    expect(retentionSettings(undefined)).toEqual(RETENTION_DEFAULTS);
    expect(retentionSettings({ retention: { loansMonths: 18 } })).toEqual({
      ...RETENTION_DEFAULTS,
      loansMonths: 18,
    });
  });

  it('rechnet Monate zurück, auch am Monatsende', () => {
    expect(
      monthsBefore(new Date('2026-12-07T03:00:00Z'), 12).toISOString(),
    ).toBe('2025-12-07T03:00:00.000Z');
    expect(
      monthsBefore(new Date('2026-03-31T00:00:00Z'), 1).toISOString(),
    ).toBe('2026-02-28T00:00:00.000Z');
  });

  it('lässt keine Fristen unter dem Minimum zu', () => {
    const tooShort = schoolSettingsSchema.safeParse({
      retention: { loansMonths: 3 },
    });
    expect(tooShort.success).toBe(false);
    expect(tooShort.error?.issues[0]?.message).toBe('retention.validation.min');
    expect(
      schoolSettingsSchema.safeParse({ retention: { auditLogMonths: 6 } })
        .success,
    ).toBe(false);
    expect(
      schoolSettingsSchema.safeParse({
        retention: {
          loansMonths: 6,
          auditLogMonths: 12,
          appointmentsMonths: 1,
        },
      }).success,
    ).toBe(true);
  });
});
