import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { todayInBerlin } from '@missal/domain';
import { ENV } from '../../core/config/config.module';
import type { Env } from '../../core/config/env';
import { LoanRemindersService } from './loan-reminders.service';

const TICK_MS = 10 * 60_000;

function hourInBerlin(now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
}

/**
 * Startet den Erinnerungslauf einmal täglich ab `REMINDER_HOUR` und verschickt
 * alle zehn Minuten offene E-Mails. Ohne zusätzlichen Dienst: Der Lauf ist so
 * gebaut, dass Neustarts oder mehrere Instanzen nichts doppelt verschicken.
 */
@Injectable()
export class LoanRemindersScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('Jobs');
  private timer: NodeJS.Timeout | null = null;
  private lastRun: string | null = null;
  private busy = false;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly reminders: LoanRemindersService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.JOBS_ENABLED) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const today = todayInBerlin(now);
      if (
        this.lastRun !== today &&
        hourInBerlin(now) >= this.env.REMINDER_HOUR
      ) {
        const r = await this.reminders.run(today);
        this.lastRun = today;
        this.logger.log(
          `loan reminders ${today}: ${r.markedOverdue} overdue, ${r.dueSoon + r.overdue + r.homeroom} reminders, ${r.digests} digests in ${r.schools} schools`,
        );
      } else {
        await this.reminders.deliverAll();
      }
    } catch (error) {
      this.logger.error(`job failed: ${(error as Error).message}`);
    } finally {
      this.busy = false;
    }
  }
}
