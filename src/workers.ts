import { Op } from 'sequelize';
import { config } from './config';
import { sequelize } from './db';
import { EmailOutbox } from './models';
import { expireDueOrders } from './orderService';

let emailFailureBudget = 0;
let emailWorkerBusy = false;
let expiryWorkerBusy = false;

export function simulateNextEmailFailures(count: number): void {
  emailFailureBudget = count;
}

async function processEmailQueue(): Promise<void> {
  if (emailWorkerBusy) return;
  emailWorkerBusy = true;
  try {
    const job = await EmailOutbox.findOne({
      where: { status: { [Op.in]: ['pending', 'retrying'] }, nextAttemptAt: { [Op.lte]: new Date() } },
      order: [['createdAt', 'ASC']],
    });
    if (!job) return;
    job.attempts += 1;
    if (emailFailureBudget > 0) {
      emailFailureBudget -= 1;
      job.lastError = 'Simulated temporary email delivery failure.';
      if (job.attempts >= config.maxEmailAttempts) {
        job.status = 'failed';
      } else {
        job.status = 'retrying';
        job.nextAttemptAt = new Date(Date.now() + Math.min(30_000, 2_000 * (2 ** (job.attempts - 1))));
      }
    } else {
      // Local simulation: reaching this point represents a delivered confirmation.
      job.status = 'delivered';
      job.lastError = null;
      job.deliveredAt = new Date();
    }
    await job.save();
  } finally {
    emailWorkerBusy = false;
  }
}

export function startBackgroundWorkers(): NodeJS.Timeout[] {
  const expiryTimer = setInterval(async () => {
    if (expiryWorkerBusy) return;
    expiryWorkerBusy = true;
    try { await expireDueOrders(); } catch (error) { console.error('Order expiry worker failed:', error); }
    finally { expiryWorkerBusy = false; }
  }, config.workerPollMs);
  const emailTimer = setInterval(async () => {
    try { await processEmailQueue(); } catch (error) { console.error('Email outbox worker failed:', error); }
  }, config.workerPollMs);
  expiryTimer.unref();
  emailTimer.unref();
  return [expiryTimer, emailTimer];
}

export async function closeWorkers(timers: NodeJS.Timeout[]): Promise<void> {
  timers.forEach(clearInterval);
  await sequelize.close();
}
