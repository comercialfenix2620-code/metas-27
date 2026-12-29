import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import * as webpush from 'web-push';

export interface PushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface ScheduledPushItem {
  id: string;
  kind:
    | 'goal'
    | 'daily'
    | 'verse'
    | 'weekly'
    | 'monthly'
    | 'custom'
    | 'activity'
    | 'deadline'
    | 'overdue';
  title: string;
  body: string;
  goalId?: string;
  frequency: 'unico' | 'diario' | 'semanal' | 'mensal';
  date?: string; // YYYY-MM-DD
  time: string; // HH:mm
  dayOfWeek?: number; // 0..6
  dayOfMonth?: number; // 1..28
  soundId?: string;
  silent?: boolean;
  enabled: boolean;
}

export interface PushDispatchPayload {
  title: string;
  body: string;
  goalId?: string;
  url: string;
  tag: string;
  fireKey: string;
  soundId?: string;
  silent: boolean;
  isTest?: boolean;
}

export interface PendingDelayedTest {
  deliverAtMs: number;
  payload: PushDispatchPayload;
}

export interface DevicePushRecord {
  id: string;
  subscription: PushSubscriptionPayload;
  masterEnabled: boolean;
  silentMode: boolean;
  timezoneOffsetMinutes: number; // JS getTimezoneOffset() value (e.g. 180 for UTC-3)
  schedules: ScheduledPushItem[];
  updatedAt: string;
  lastPushSentAt?: string;
  firedTags?: Record<string, number>; // canonicalTag -> UTC timestamp ms
  pendingTest?: PendingDelayedTest | null;
}

export interface VapidConfigStatus {
  configured: boolean;
  publicKey: string | null;
  subject: string;
  source: 'env' | 'missing';
  requiresProductionVapid: boolean;
}

export interface PushDeviceStorage {
  getDevice(id: string): Promise<DevicePushRecord | null>;
  saveDevice(record: DevicePushRecord): Promise<void>;
  deleteDevice(id: string): Promise<void>;
  listDevices(): Promise<DevicePushRecord[]>;
}

export const SCHEDULER_INTERVAL_MINUTES = 5;
export const MAX_SYNC_DELAY_SECONDS = 7; // Stays safely under Netlify Free Tier 10s synchronous timeout
export const MAX_REQUEST_BODY_BYTES = 256 * 1024;
const BLOB_STORE_NAME = 'metas2027-push';
const DEVICE_KEY_PREFIX = 'device:';

// Allowed official Web Push vendor hostnames to prevent unauthorized outbound targets
const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.opera.com',
  '.push.samsungosp.com',
];

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'web.push.apple.com',
  'updates.push.services.mozilla.com',
]);

function isValidBase64UrlKey(value: string, minLen: number): boolean {
  return value.length >= minLen && /^[A-Za-z0-9_-]+$/.test(value);
}

function readServerEnv(name: string): string {
  const fromProcess = typeof process !== 'undefined' ? process.env?.[name] : undefined;
  if (typeof fromProcess === 'string' && fromProcess.trim()) {
    return fromProcess.trim();
  }
  const netlifyGlobal = (globalThis as unknown as {
    Netlify?: { env?: { get?: (key: string) => string | undefined } };
  }).Netlify;
  const fromNetlify = netlifyGlobal?.env?.get?.(name);
  return typeof fromNetlify === 'string' ? fromNetlify.trim() : '';
}

/**
 * Loads VAPID credentials exclusively from server-side environment variables.
 * Never returns or logs the private key, and never generates temporary keys on serverless cold starts.
 */
export function getServerVapidConfig(): VapidConfigStatus {
  const rawSubject = readServerEnv('VAPID_SUBJECT') || 'mailto:contato@27metas2027.app';
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:contato@27metas2027.app';

  const envPublic = readServerEnv('VAPID_PUBLIC_KEY');
  const envPrivate = readServerEnv('VAPID_PRIVATE_KEY');

  if (isValidBase64UrlKey(envPublic, 40) && isValidBase64UrlKey(envPrivate, 24)) {
    webpush.setVapidDetails(subject, envPublic, envPrivate);
    return {
      configured: true,
      publicKey: envPublic,
      subject,
      source: 'env',
      requiresProductionVapid: false,
    };
  }

  return {
    configured: false,
    publicKey: null,
    subject,
    source: 'missing',
    requiresProductionVapid: true,
  };
}

export function isValidPushEndpoint(rawEndpoint: unknown): rawEndpoint is string {
  if (typeof rawEndpoint !== 'string' || rawEndpoint.length < 16 || rawEndpoint.length > 1024) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    return false;
  }
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) return true;
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function validateSubscription(input: unknown): PushSubscriptionPayload | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  if (!isValidPushEndpoint(obj.endpoint)) return null;
  if (!obj.keys || typeof obj.keys !== 'object') return null;
  const keys = obj.keys as Record<string, unknown>;
  if (
    typeof keys.p256dh !== 'string' ||
    keys.p256dh.length < 16 ||
    keys.p256dh.length > 256 ||
    typeof keys.auth !== 'string' ||
    keys.auth.length < 8 ||
    keys.auth.length > 128
  ) {
    return null;
  }
  return {
    endpoint: obj.endpoint,
    expirationTime: typeof obj.expirationTime === 'number' ? obj.expirationTime : null,
    keys: {
      p256dh: keys.p256dh,
      auth: keys.auth,
    },
  };
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function validateSchedules(input: unknown): ScheduledPushItem[] {
  if (!Array.isArray(input)) return [];
  const validKinds = new Set([
    'goal',
    'daily',
    'verse',
    'weekly',
    'monthly',
    'custom',
    'activity',
    'deadline',
    'overdue',
  ]);
  const validFreqs = new Set(['unico', 'diario', 'semanal', 'mensal']);
  const out: ScheduledPushItem[] = [];

  for (const raw of input.slice(0, 150)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = sanitizeText(item.id, 90);
    const title = sanitizeText(item.title, 120);
    const body = sanitizeText(item.body, 280);
    const time = sanitizeText(item.time, 5);
    if (!id || !title || !/^\d{2}:\d{2}$/.test(time)) continue;

    const kind = validKinds.has(String(item.kind))
      ? (item.kind as ScheduledPushItem['kind'])
      : 'custom';
    const frequency = validFreqs.has(String(item.frequency))
      ? (item.frequency as ScheduledPushItem['frequency'])
      : 'unico';
    const dateRaw = sanitizeText(item.date, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : undefined;
    const goalId = sanitizeText(item.goalId, 80) || undefined;
    const soundId = sanitizeText(item.soundId, 60) || undefined;

    out.push({
      id,
      kind,
      title,
      body: body || 'Lembrete do seu planner 27 METAS PARA 2027.',
      goalId,
      frequency,
      date,
      time,
      dayOfWeek:
        typeof item.dayOfWeek === 'number' && item.dayOfWeek >= 0 && item.dayOfWeek <= 6
          ? Math.floor(item.dayOfWeek)
          : undefined,
      dayOfMonth:
        typeof item.dayOfMonth === 'number' && item.dayOfMonth >= 1 && item.dayOfMonth <= 28
          ? Math.floor(item.dayOfMonth)
          : undefined,
      soundId,
      silent: Boolean(item.silent),
      enabled: Boolean(item.enabled),
    });
  }
  return out;
}

export function hashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

export function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getDeviceLocalParts(nowUtc: Date, tzOffsetMinutes: number) {
  // JS getTimezoneOffset() is (UTC - Local) in minutes, so Local = UTC - offset
  const shifted = new Date(nowUtc.getTime() - tzOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hours = String(shifted.getUTCHours()).padStart(2, '0');
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0');
  return {
    dateISO: `${year}-${month}-${day}`,
    hhmm: `${hours}:${minutes}`,
    dayOfWeek: shifted.getUTCDay(),
    dayOfMonth: shifted.getUTCDate(),
  };
}

export function pruneFiredTags(
  firedTags: Record<string, number> | undefined,
  nowMs: number
): Record<string, number> {
  if (!firedTags || typeof firedTags !== 'object') return {};
  const cutoff = nowMs - 48 * 60 * 60 * 1000;
  const cleaned: Record<string, number> = {};
  for (const [tag, ts] of Object.entries(firedTags)) {
    if (typeof ts === 'number' && ts >= cutoff) {
      cleaned[tag] = ts;
    }
  }
  return cleaned;
}

/**
 * Persistent storage backed by Netlify Blobs (included on the Netlify Free plan).
 * Uses one key per device (`device:<sha256>`) to avoid write contention.
 */
export function createNetlifyBlobStorage(): PushDeviceStorage {
  const store = getStore(BLOB_STORE_NAME);

  return {
    async getDevice(id: string): Promise<DevicePushRecord | null> {
      try {
        const data = (await store.get(`${DEVICE_KEY_PREFIX}${id}`, {
          type: 'json',
        })) as DevicePushRecord | null;
        if (!data || !data.id || !validateSubscription(data.subscription)) {
          return null;
        }
        return data;
      } catch {
        return null;
      }
    },

    async saveDevice(record: DevicePushRecord): Promise<void> {
      await store.setJSON(`${DEVICE_KEY_PREFIX}${record.id}`, record);
    },

    async deleteDevice(id: string): Promise<void> {
      await store.delete(`${DEVICE_KEY_PREFIX}${id}`);
    },

    async listDevices(): Promise<DevicePushRecord[]> {
      const devices: DevicePushRecord[] = [];

      for await (const page of store.list({
        prefix: DEVICE_KEY_PREFIX,
        paginate: true,
      })) {
        const loaded = await Promise.all(
          page.blobs.map(async (entry) => {
            try {
              const rec = (await store.get(entry.key, {
                type: 'json',
              })) as DevicePushRecord | null;
              return rec && rec.id && validateSubscription(rec.subscription) ? rec : null;
            } catch {
              return null;
            }
          })
        );
        for (const rec of loaded) {
          if (rec) devices.push(rec);
        }
      }

      return devices;
    },
  };
}

export async function dispatchWebPush(
  record: DevicePushRecord,
  payload: PushDispatchPayload,
  storage: PushDeviceStorage
): Promise<{ ok: boolean; statusCode?: number; pruned?: boolean; error?: string }> {
  const vapid = getServerVapidConfig();
  if (!vapid.configured) {
    return {
      ok: false,
      statusCode: 503,
      error:
        'Chaves VAPID não configuradas no Netlify. Defina VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT nas variáveis de ambiente.',
    };
  }

  try {
    await webpush.sendNotification(record.subscription, JSON.stringify(payload), {
      TTL: 86400,
      urgency: 'high',
    });
    return { ok: true };
  } catch (err: unknown) {
    const pushErr = err as { statusCode?: number; message?: string };
    const statusCode = pushErr?.statusCode;
    // Automatically prune expired or revoked subscriptions
    if (statusCode === 404 || statusCode === 410) {
      await storage.deleteDevice(record.id);
      return {
        ok: false,
        statusCode,
        pruned: true,
        error: 'Assinatura expirada ou revogada pelo dispositivo. Reative as notificações.',
      };
    }
    return {
      ok: false,
      statusCode,
      error: pushErr?.message || 'Falha ao enviar notificação push ao serviço do navegador.',
    };
  }
}

/**
 * Runs one scheduled pass across all persisted devices.
 * Checks a rolling catch-up window (default 5 minutes) to match the Netlify Scheduled Function
 * cadence (`*\/5 * * * *`) without missing reminders scheduled on non-5-minute boundaries,
 * while deduplicating strictly via canonical tags stored on each device record.
 */
export async function runScheduledPushPass(
  storage: PushDeviceStorage,
  options?: { now?: Date; windowMinutes?: number }
): Promise<{ devicesChecked: number; sentCount: number; prunedCount: number }> {
  const vapid = getServerVapidConfig();
  if (!vapid.configured) {
    return { devicesChecked: 0, sentCount: 0, prunedCount: 0 };
  }

  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  const windowMinutes = Math.max(1, Math.min(15, options?.windowMinutes ?? SCHEDULER_INTERVAL_MINUTES));

  const devices = await storage.listDevices();
  let sentCount = 0;
  let prunedCount = 0;

  for (const record of devices) {
    if (!record.masterEnabled) continue;

    let modified = false;
    let pruned = false;
    const firedTags = pruneFiredTags(record.firedTags, nowMs);

    // 1. Deliver any persisted delayed test push whose target time has arrived
    if (record.pendingTest && record.pendingTest.deliverAtMs <= nowMs) {
      const testPayload = record.pendingTest.payload;
      record.pendingTest = null;
      modified = true;

      const res = await dispatchWebPush(record, testPayload, storage);
      if (res.pruned) {
        pruned = true;
        prunedCount++;
      } else if (res.ok) {
        sentCount++;
        record.lastPushSentAt = new Date().toISOString();
      }
    }

    if (pruned) continue;

    // 2. Check all enabled schedules across the rolling window [now - (window-1)m .. now]
    if (record.schedules.length > 0) {
      for (let offsetMin = windowMinutes - 1; offsetMin >= 0; offsetMin--) {
        if (pruned) break;
        const sampleUtc = new Date(nowMs - offsetMin * 60_000);
        const local = getDeviceLocalParts(sampleUtc, record.timezoneOffsetMinutes);

        for (const item of record.schedules) {
          if (!item.enabled || item.time !== local.hhmm) continue;

          // Treat legacy placeholder start date '2027-01-01' on recurring reminders as active immediately
          const effectiveStartDate =
            item.date === '2027-01-01' && local.dateISO < '2027-01-01' ? undefined : item.date;

          let matchesDate = false;
          if (item.frequency === 'diario') {
            matchesDate = !effectiveStartDate || local.dateISO >= effectiveStartDate;
          } else if (item.frequency === 'semanal') {
            matchesDate =
              (item.dayOfWeek ?? 1) === local.dayOfWeek &&
              (!effectiveStartDate || local.dateISO >= effectiveStartDate);
          } else if (item.frequency === 'mensal') {
            matchesDate =
              (item.dayOfMonth ?? 1) === local.dayOfMonth &&
              (!effectiveStartDate || local.dateISO >= effectiveStartDate);
          } else {
            matchesDate = item.date === local.dateISO;
          }

          if (!matchesDate) continue;

          const canonicalTag = `metas2027:${item.id}:${local.dateISO}:${local.hhmm}`;
          if (firedTags[canonicalTag]) continue;

          // Mark fired before dispatching so a transient retry never double-notifies
          firedTags[canonicalTag] = nowMs;
          modified = true;

          const url = item.goalId ? `/?goal=${encodeURIComponent(item.goalId)}` : '/';
          const res = await dispatchWebPush(
            record,
            {
              title: item.title,
              body: item.body,
              goalId: item.goalId,
              url,
              tag: canonicalTag,
              fireKey: canonicalTag,
              soundId: item.soundId,
              silent: record.silentMode || Boolean(item.silent),
            },
            storage
          );

          if (res.pruned) {
            pruned = true;
            prunedCount++;
            break;
          }
          if (res.ok) {
            sentCount++;
            record.lastPushSentAt = new Date().toISOString();
          }
        }
      }
    }

    if (!pruned && modified) {
      record.firedTags = firedTags;
      await storage.saveDevice(record);
    }
  }

  return {
    devicesChecked: devices.length,
    sentCount,
    prunedCount,
  };
}
