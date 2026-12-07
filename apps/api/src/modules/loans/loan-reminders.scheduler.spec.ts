import type { Env } from '../../core/config/env';
import { LoanRemindersScheduler } from './loan-reminders.scheduler';
import type { RetentionService } from '../school/retention.service';
import type { LoanRemindersService } from './loan-reminders.service';

function setup() {
  const reminders = {
    run: vi.fn().mockResolvedValue({
      schools: 1,
      markedOverdue: 0,
      dueSoon: 0,
      overdue: 0,
      homeroom: 0,
      digests: 0,
      appointments: 0,
    }),
    deliverAll: vi.fn().mockResolvedValue(undefined),
  };
  const retention = { run: vi.fn().mockResolvedValue({ loans: 0 }) };
  const scheduler = new LoanRemindersScheduler(
    { JOBS_ENABLED: true, REMINDER_HOUR: 7 } as Env,
    reminders as unknown as LoanRemindersService,
    retention as unknown as RetentionService,
  );
  return { scheduler, reminders, retention };
}

describe('LoanRemindersScheduler', () => {
  it('startet den Lauf erst ab der eingestellten Stunde und nur einmal am Tag', async () => {
    const { scheduler, reminders } = setup();
    // 05:30 UTC = 06:30 in Berlin (Winterzeit)
    await scheduler.tick(new Date('2026-12-07T05:30:00Z'));
    expect(reminders.run).not.toHaveBeenCalled();
    expect(reminders.deliverAll).toHaveBeenCalledTimes(1);

    await scheduler.tick(new Date('2026-12-07T06:05:00Z'));
    await scheduler.tick(new Date('2026-12-07T15:00:00Z'));
    expect(reminders.run).toHaveBeenCalledTimes(1);
    expect(reminders.run).toHaveBeenCalledWith('2026-12-07');

    await scheduler.tick(new Date('2026-12-08T07:00:00Z'));
    expect(reminders.run).toHaveBeenLastCalledWith('2026-12-08');
  });

  it('wendet einmal am Tag die Löschfristen an, Fehler dort stören nicht', async () => {
    const { scheduler, retention } = setup();
    retention.run.mockRejectedValueOnce(new Error('storage down'));
    await scheduler.tick(new Date('2026-12-07T08:00:00Z'));
    await scheduler.tick(new Date('2026-12-07T09:00:00Z'));
    expect(retention.run).toHaveBeenCalledTimes(1);
    await scheduler.tick(new Date('2026-12-08T08:00:00Z'));
    expect(retention.run).toHaveBeenCalledTimes(2);
  });

  it('läuft nach einem Fehler beim nächsten Mal erneut', async () => {
    const { scheduler, reminders } = setup();
    reminders.run.mockRejectedValueOnce(new Error('db down'));
    await scheduler.tick(new Date('2026-12-07T08:00:00Z'));
    await scheduler.tick(new Date('2026-12-07T08:10:00Z'));
    expect(reminders.run).toHaveBeenCalledTimes(2);
  });
});
