import "server-only";
import { getDb } from "./db";
import { resumeDueRuns } from "./automations";
import { processEmailQueue } from "./email-engine";

/**
 * One background pass: resume automations whose wait is over (they may queue
 * email), then advance sequences and send queued email. Call it from a cron
 * route or Trigger.dev instead when hosting on serverless.
 */
export async function runBackgroundPass() {
  const db = await getDb();
  const resumed = await resumeDueRuns(db);
  const email = await processEmailQueue(db);
  return { resumed, ...email };
}

const g = globalThis as unknown as { __workerTimer?: ReturnType<typeof setInterval>; __workerBusy?: boolean };

export function startWorker(everyMs = 15_000) {
  if (g.__workerTimer) return;
  g.__workerTimer = setInterval(async () => {
    if (g.__workerBusy) return;
    g.__workerBusy = true;
    try {
      await runBackgroundPass();
    } catch (e) {
      console.error("[worker]", e);
    } finally {
      g.__workerBusy = false;
    }
  }, everyMs);
  console.log(`[worker] email + automations running every ${everyMs / 1000}s`);
}
