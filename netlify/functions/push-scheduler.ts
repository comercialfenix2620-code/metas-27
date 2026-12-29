import type { Config } from '@netlify/functions';
import {
  createNetlifyBlobStorage,
  runScheduledPushPass,
  SCHEDULER_INTERVAL_MINUTES,
} from '../lib/pushCore.ts';

/**
 * Netlify Scheduled Function (runs every 5 minutes, Free-tier friendly: ~8,640 runs/month).
 * Evaluates a 5-minute rolling catch-up window with canonical tag deduplication stored in
 * Netlify Blobs so reminders scheduled on any minute are reliably delivered outside the app
 * without requiring an always-on server.
 */
export default async function scheduledPushHandler(): Promise<Response> {
  try {
    const storage = createNetlifyBlobStorage();
    const summary = await runScheduledPushPass(storage, {
      windowMinutes: SCHEDULER_INTERVAL_MINUTES,
    });
    console.log(
      `[27 Metas Scheduled Push] Checked ${summary.devicesChecked} device(s), sent ${summary.sentCount}, pruned ${summary.prunedCount}`
    );
    return new Response(JSON.stringify({ ok: true, ...summary }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (err) {
    console.error(
      '[27 Metas Scheduled Push] Error:',
      err instanceof Error ? err.message : err
    );
    return new Response(JSON.stringify({ ok: false }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}

export const config: Config = {
  schedule: '*/5 * * * *',
};
