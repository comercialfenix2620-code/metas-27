import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import * as webpush from 'web-push';

interface PushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface ScheduledPushItem {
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

interface DevicePushRecord {
  id: string;
  subscription: PushSubscriptionPayload;
  masterEnabled: boolean;
  silentMode: boolean;
  timezoneOffsetMinutes: number; // JS getTimezoneOffset() value (e.g. 180 for UTC-3)
  schedules: ScheduledPushItem[];
  updatedAt: string;
  lastPushSentAt?: string;
}

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

type VapidSource = 'env' | 'persisted-file' | 'memory-fallback';

const IS_PROD = process.env.NODE_ENV === 'production';
// Dev preview proxy always forwards to port 3000; production respects Cloud Run PORT or defaults to 3000
const PORT = IS_PROD ? Number(process.env.PORT) || 3000 : 3000;

// Allowed official Web Push vendor hostnames to block unauthorized outbound targets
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

// Constant confined storage paths for runtime persistence
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'push-schedules.json');
const DEV_VAPID_FILE = path.resolve(DATA_DIR, 'vapid-keys.json');

function isValidBase64UrlKey(value: string, minLen: number): boolean {
  return value.length >= minLen && /^[A-Za-z0-9_-]+$/.test(value);
}

export function loadOrInitializeVapid(): {
  keys: VapidKeyPair;
  subject: string;
  source: VapidSource;
  configured: boolean;
  requiresProductionVapid: boolean;
} {
  const rawSubject = (process.env.VAPID_SUBJECT || 'mailto:contato@27metas2027.app').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:contato@27metas2027.app';
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();

  // 1. Always prefer explicit environment secrets (persists across container redeployments)
  if (isValidBase64UrlKey(envPublic, 40) && isValidBase64UrlKey(envPrivate, 24)) {
    webpush.setVapidDetails(subject, envPublic, envPrivate);
    return {
      keys: { publicKey: envPublic, privateKey: envPrivate },
      subject,
      source: 'env',
      configured: true,
      requiresProductionVapid: false,
    };
  }

  // 2. Load persistent key file from disk (0600, gitignored) so Web Push works out of the box and survives restarts
  try {
    if (fs.existsSync(DEV_VAPID_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DEV_VAPID_FILE, 'utf8')) as Partial<VapidKeyPair>;
      if (
        typeof parsed.publicKey === 'string' &&
        typeof parsed.privateKey === 'string' &&
        isValidBase64UrlKey(parsed.publicKey, 40) &&
        isValidBase64UrlKey(parsed.privateKey, 24)
      ) {
        webpush.setVapidDetails(subject, parsed.publicKey, parsed.privateKey);
        return {
          keys: { publicKey: parsed.publicKey, privateKey: parsed.privateKey },
          subject,
          source: 'persisted-file',
          configured: true,
          requiresProductionVapid: false,
        };
      }
    }
  } catch {
    // Regenerate below if file is unreadable
  }

  // 3. Generate once and persist securely on disk (0600)
  const generated = webpush.generateVAPIDKeys();
  let persisted = false;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DEV_VAPID_FILE, JSON.stringify(generated, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    persisted = true;
  } catch {
    persisted = false;
  }
  webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
  if (IS_PROD) {
    console.warn(
      '[27 Metas Server] VAPID ativo via arquivo local. Para manter as mesmas chaves após novos deploys, configure VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY em Secrets.'
    );
  }
  return {
    keys: generated,
    subject,
    source: persisted ? 'persisted-file' : 'memory-fallback',
    configured: true,
    requiresProductionVapid: false,
  };
}

const vapidState = loadOrInitializeVapid();

function isValidPushEndpoint(rawEndpoint: unknown): rawEndpoint is string {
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

function validateSubscription(input: unknown): PushSubscriptionPayload | null {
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

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function validateSchedules(input: unknown): ScheduledPushItem[] {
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

function hashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const deviceStore = new Map<string, DevicePushRecord>();
const firedPushLog = new Map<string, number>();
const pendingDelayedTimers = new Map<string, ReturnType<typeof setTimeout>>();

function loadDeviceStore(): void {
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DevicePushRecord[];
    if (!Array.isArray(parsed)) return;
    for (const rec of parsed) {
      if (rec && rec.id && validateSubscription(rec.subscription)) {
        deviceStore.set(rec.id, rec);
      }
    }
  } catch {
    // Start with empty store if file is unreadable
  }
}

function persistDeviceStore(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const list = Array.from(deviceStore.values());
    fs.writeFileSync(STORE_FILE, JSON.stringify(list, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only environments; in-memory store still operates
  }
}

loadDeviceStore();

function getDeviceLocalParts(nowUtc: Date, tzOffsetMinutes: number) {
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
    dayOfWeek: shifted.getUTCHours() >= 0 ? shifted.getUTCDay() : 0,
    dayOfMonth: shifted.getUTCDate(),
  };
}

async function dispatchWebPush(
  record: DevicePushRecord,
  payload: {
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
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  if (!vapidState.configured) {
    return {
      ok: false,
      statusCode: 503,
      error: 'Chaves VAPID persistentes não configuradas no ambiente de produção.',
    };
  }
  try {
    await webpush.sendNotification(record.subscription, JSON.stringify(payload), {
      TTL: 86400,
      urgency: 'high',
    });
    record.lastPushSentAt = new Date().toISOString();
    persistDeviceStore();
    return { ok: true };
  } catch (err: unknown) {
    const pushErr = err as { statusCode?: number; message?: string };
    const statusCode = pushErr?.statusCode;
    // Clean up expired or revoked browser subscriptions automatically
    if (statusCode === 404 || statusCode === 410) {
      deviceStore.delete(record.id);
      persistDeviceStore();
    }
    return {
      ok: false,
      statusCode,
      error: pushErr?.message || 'Falha ao enviar push ao serviço do navegador.',
    };
  }
}

export async function runServerPushScheduler(): Promise<void> {
  if (!vapidState.configured) return;
  const now = new Date();
  const pruneCutoff = now.getTime() - 48 * 60 * 60 * 1000;
  for (const [k, ts] of firedPushLog.entries()) {
    if (ts < pruneCutoff) firedPushLog.delete(k);
  }

  for (const record of Array.from(deviceStore.values())) {
    if (!record.masterEnabled || !record.schedules.length) continue;

    const local = getDeviceLocalParts(now, record.timezoneOffsetMinutes);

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

      // Canonical tag & fireKey shared with SW and foreground scheduler to eliminate duplicates
      const canonicalTag = `metas2027:${item.id}:${local.dateISO}:${local.hhmm}`;
      const deviceFireKey = `${record.id}:${canonicalTag}`;
      if (firedPushLog.has(deviceFireKey)) continue;
      firedPushLog.set(deviceFireKey, now.getTime());

      const url = item.goalId ? `/?goal=${encodeURIComponent(item.goalId)}` : '/';
      await dispatchWebPush(record, {
        title: item.title,
        body: item.body,
        goalId: item.goalId,
        url,
        tag: canonicalTag,
        fireKey: canonicalTag,
        soundId: item.soundId,
        silent: record.silentMode || Boolean(item.silent),
      });
    }
  }
}

// Run backend push scheduler every 10 seconds so scheduled notifications fire promptly even when app is closed or locked
const schedulerInterval = setInterval(() => {
  void runServerPushScheduler();
}, 10_000);
schedulerInterval.unref?.();

export async function createApp(options?: { withVite?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // Ensure Service Worker is never cached stale by browsers or CDNs
  app.use((req: Request, res: Response, next) => {
    if (req.path === '/sw.js') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
    }
    next();
  });

  // 1. Public VAPID key & push server readiness
  app.get('/api/push/public-key', (_req: Request, res: Response) => {
    if (!vapidState.configured || !vapidState.keys) {
      res.status(503).json({
        error:
          'Chaves VAPID persistentes não configuradas em produção. Defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY nas variáveis de ambiente.',
        vapidConfigured: false,
        requiresProductionVapid: vapidState.requiresProductionVapid,
        vapidSource: vapidState.source,
      });
      return;
    }

    res.json({
      publicKey: vapidState.keys.publicKey,
      vapidConfigured: true,
      persistentVapid: vapidState.source === 'env' || vapidState.source === 'persisted-file',
      vapidSource: vapidState.source,
      requiresProductionVapid: false,
      activeSubscriptions: deviceStore.size,
      serverTimeISO: new Date().toISOString(),
    });
  });

  // 2. Register or refresh a Web Push subscription + schedules
  app.post('/api/push/subscribe', (req: Request, res: Response) => {
    if (!vapidState.configured) {
      res.status(503).json({
        error:
          'Chaves VAPID persistentes não configuradas em produção. Defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.',
        requiresProductionVapid: true,
      });
      return;
    }

    const subscription = validateSubscription(req.body?.subscription);
    if (!subscription) {
      res.status(400).json({
        error: 'Assinatura push inválida ou endpoint não autorizado.',
      });
      return;
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = deviceStore.get(id);
    if (existing && !timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      res.status(403).json({ error: 'Assinatura não corresponde ao dispositivo registrado.' });
      return;
    }

    const tzRaw = Number(req.body?.timezoneOffsetMinutes);
    const timezoneOffsetMinutes =
      Number.isFinite(tzRaw) && tzRaw >= -840 && tzRaw <= 840 ? Math.round(tzRaw) : 180;
    const masterEnabled = req.body?.masterEnabled !== false;
    const silentMode = Boolean(req.body?.silentMode);
    const schedules = validateSchedules(req.body?.schedules);

    const record: DevicePushRecord = {
      id,
      subscription,
      masterEnabled,
      silentMode,
      timezoneOffsetMinutes,
      schedules,
      updatedAt: new Date().toISOString(),
      lastPushSentAt: existing?.lastPushSentAt,
    };

    deviceStore.set(id, record);
    persistDeviceStore();

    res.json({
      subscribed: true,
      scheduledCount: schedules.filter((s) => s.enabled).length,
      persistentVapid: true,
      vapidSource: vapidState.source,
    });
  });

  // 3. Sync updated schedules & preferences for an existing subscribed device
  app.post('/api/push/sync', (req: Request, res: Response) => {
    if (!vapidState.configured) {
      res.status(503).json({
        error: 'Chaves VAPID persistentes não configuradas em produção.',
        requiresProductionVapid: true,
      });
      return;
    }

    const subscription = validateSubscription(req.body?.subscription);
    if (!subscription) {
      res.status(400).json({ error: 'Assinatura push inválida.' });
      return;
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = deviceStore.get(id);
    if (existing && !timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      res.status(403).json({ error: 'Assinatura não corresponde ao dispositivo registrado.' });
      return;
    }

    const tzRaw = Number(req.body?.timezoneOffsetMinutes);
    const timezoneOffsetMinutes =
      Number.isFinite(tzRaw) && tzRaw >= -840 && tzRaw <= 840 ? Math.round(tzRaw) : 180;
    const masterEnabled = req.body?.masterEnabled !== false;
    const silentMode = Boolean(req.body?.silentMode);
    const schedules = validateSchedules(req.body?.schedules);

    deviceStore.set(id, {
      id,
      subscription,
      masterEnabled,
      silentMode,
      timezoneOffsetMinutes,
      schedules,
      updatedAt: new Date().toISOString(),
      lastPushSentAt: existing?.lastPushSentAt,
    });
    persistDeviceStore();

    res.json({
      synced: true,
      scheduledCount: schedules.filter((s) => s.enabled).length,
    });
  });

  // 4. Send a real immediate or delayed (up to 60s) Web Push test notification from the server
  app.post('/api/push/test', async (req: Request, res: Response) => {
    if (!vapidState.configured) {
      res.status(503).json({
        error: 'Chaves VAPID persistentes não configuradas em produção.',
        requiresProductionVapid: true,
      });
      return;
    }

    const subscription = validateSubscription(req.body?.subscription);
    if (!subscription) {
      res.status(400).json({ error: 'Assinatura push inválida para teste.' });
      return;
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = deviceStore.get(id);
    if (!existing) {
      res.status(404).json({
        error: 'Dispositivo ainda não registrado no servidor push. Ative as notificações primeiro.',
      });
      return;
    }
    if (!timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      res.status(403).json({ error: 'Assinatura inválida para este dispositivo.' });
      return;
    }

    const delayRaw = Number(req.body?.delaySeconds ?? 0);
    const delaySeconds = Number.isFinite(delayRaw)
      ? Math.max(0, Math.min(300, Math.round(delayRaw)))
      : 0;

    const title = sanitizeText(req.body?.title, 120) || 'Teste · 27 METAS PARA 2027';
    const body =
      sanitizeText(req.body?.body, 280) ||
      'Notificação push real entregue pelo servidor! Toque para abrir suas metas.';
    const goalId = sanitizeText(req.body?.goalId, 80) || undefined;
    const soundId = sanitizeText(req.body?.soundId, 60) || undefined;
    const silent =
      typeof req.body?.silent === 'boolean' ? req.body.silent : existing.silentMode;
    const url = goalId ? `/?goal=${encodeURIComponent(goalId)}` : '/';
    const testKey = `metas2027:test:${Date.now()}`;

    const pushPayload = {
      title,
      body,
      goalId,
      url,
      tag: testKey,
      fireKey: testKey,
      soundId,
      silent,
      isTest: true,
    };

    // Delayed push lets the user minimize or close the app before delivery
    if (delaySeconds > 0) {
      const prevTimer = pendingDelayedTimers.get(id);
      if (prevTimer) clearTimeout(prevTimer);

      const timer = setTimeout(() => {
        pendingDelayedTimers.delete(id);
        const latest = deviceStore.get(id);
        if (!latest || !latest.masterEnabled) return;
        void dispatchWebPush(latest, pushPayload);
      }, delaySeconds * 1000);
      timer.unref?.();
      pendingDelayedTimers.set(id, timer);

      res.json({
        scheduled: true,
        delaySeconds,
        deliveryAtISO: new Date(Date.now() + delaySeconds * 1000).toISOString(),
      });
      return;
    }

    const result = await dispatchWebPush(existing, pushPayload);
    if (!result.ok) {
      res.status(502).json({
        error: result.error,
        statusCode: result.statusCode,
      });
      return;
    }

    res.json({ delivered: true });
  });

  // 5. Unsubscribe a device from Web Push
  app.post('/api/push/unsubscribe', (req: Request, res: Response) => {
    const subscription = validateSubscription(req.body?.subscription);
    if (!subscription) {
      res.status(400).json({ error: 'Assinatura push inválida.' });
      return;
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = deviceStore.get(id);
    if (existing) {
      if (!timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
        res.status(403).json({ error: 'Assinatura inválida.' });
        return;
      }
      const prevTimer = pendingDelayedTimers.get(id);
      if (prevTimer) {
        clearTimeout(prevTimer);
        pendingDelayedTimers.delete(id);
      }
      deviceStore.delete(id);
      persistDeviceStore();
    }

    res.json({ unsubscribed: true });
  });

  const enableVite = options?.withVite ?? !IS_PROD;
  let viteClose: (() => Promise<void>) | undefined;

  if (enableVite) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    viteClose = () => vite.close();
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.sendFile(path.resolve(distDir, 'index.html'));
        return;
      }
      next();
    });
  }

  return { app, viteClose };
}

async function startServer() {
  const { app } = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[27 Metas Server] Running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'}) · VAPID source: ${vapidState.source}`
    );
  });
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  startServer().catch((err) => {
    console.error('[27 Metas Server] Fatal startup error:', err);
    process.exit(1);
  });
}
