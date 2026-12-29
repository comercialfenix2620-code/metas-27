import type { Config } from '@netlify/functions';
import type { DevicePushRecord, PushDeviceStorage } from '../lib/pushCore.ts';
import {
  createNetlifyBlobStorage,
  dispatchWebPush,
  getServerVapidConfig,
  hashEndpoint,
  MAX_REQUEST_BODY_BYTES,
  MAX_SYNC_DELAY_SECONDS,
  pruneFiredTags,
  sanitizeText,
  SCHEDULER_INTERVAL_MINUTES,
  timingSafeMatch,
  validateSchedules,
  validateSubscription,
} from '../lib/pushCore.ts';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readJsonBody(
  req: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Corpo da requisição excede o limite permitido.' };
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return { ok: false, status: 400, error: 'Não foi possível ler o corpo da requisição.' };
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Corpo da requisição excede o limite permitido.' };
  }

  try {
    const parsed = JSON.parse(rawText || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Formato JSON inválido.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'JSON malformado na requisição.' };
  }
}

function normalizeActionPath(urlStr: string): string {
  const pathname = new URL(urlStr).pathname.replace(/\/+$/, '');
  const prefix = '/api/push/';
  const idx = pathname.indexOf(prefix);
  if (idx >= 0) {
    return pathname.slice(idx + prefix.length);
  }
  const fnPrefix = '/.netlify/functions/push-api/';
  const fnIdx = pathname.indexOf(fnPrefix);
  if (fnIdx >= 0) {
    return pathname.slice(fnIdx + fnPrefix.length);
  }
  return '';
}

export async function handlePushApiRequest(
  req: Request,
  storage: PushDeviceStorage
): Promise<Response> {
  const action = normalizeActionPath(req.url);

  // 1. GET /api/push/public-key — exposes ONLY the public VAPID key (never the private key)
  if (action === 'public-key') {
    if (req.method !== 'GET') {
      return jsonResponse({ error: 'Método não permitido.' }, 405);
    }
    const vapid = getServerVapidConfig();
    if (!vapid.configured || !vapid.publicKey) {
      return jsonResponse(
        {
          error:
            'Chaves VAPID não configuradas no Netlify. Defina VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT nas variáveis de ambiente do site e publique novamente.',
          vapidConfigured: false,
          persistentVapid: false,
          vapidSource: 'missing',
          requiresProductionVapid: true,
          runtime: 'netlify',
          schedulerIntervalMinutes: SCHEDULER_INTERVAL_MINUTES,
        },
        503
      );
    }

    return jsonResponse({
      publicKey: vapid.publicKey,
      vapidConfigured: true,
      persistentVapid: true,
      vapidSource: 'env',
      requiresProductionVapid: false,
      runtime: 'netlify',
      schedulerIntervalMinutes: SCHEDULER_INTERVAL_MINUTES,
      serverTimeISO: new Date().toISOString(),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status);
  }
  const body = parsedBody.data;

  // 2. POST /api/push/subscribe
  if (action === 'subscribe') {
    const vapid = getServerVapidConfig();
    if (!vapid.configured) {
      return jsonResponse(
        {
          error:
            'Chaves VAPID não configuradas no Netlify. Defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY nas variáveis de ambiente.',
          requiresProductionVapid: true,
        },
        503
      );
    }

    const subscription = validateSubscription(body.subscription);
    if (!subscription) {
      return jsonResponse(
        { error: 'Assinatura push inválida ou provedor não autorizado.' },
        400
      );
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = await storage.getDevice(id);
    if (existing && !timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      return jsonResponse(
        { error: 'Assinatura não corresponde ao dispositivo registrado.' },
        403
      );
    }

    const tzRaw = Number(body.timezoneOffsetMinutes);
    const timezoneOffsetMinutes =
      Number.isFinite(tzRaw) && tzRaw >= -840 && tzRaw <= 840 ? Math.round(tzRaw) : 180;
    const masterEnabled = body.masterEnabled !== false;
    const silentMode = Boolean(body.silentMode);
    const schedules = validateSchedules(body.schedules);

    const record: DevicePushRecord = {
      id,
      subscription,
      masterEnabled,
      silentMode,
      timezoneOffsetMinutes,
      schedules,
      updatedAt: new Date().toISOString(),
      lastPushSentAt: existing?.lastPushSentAt,
      firedTags: pruneFiredTags(existing?.firedTags, Date.now()),
      pendingTest: existing?.pendingTest ?? null,
    };

    await storage.saveDevice(record);

    return jsonResponse({
      subscribed: true,
      scheduledCount: schedules.filter((s) => s.enabled).length,
      persistentVapid: true,
      vapidSource: 'env',
      runtime: 'netlify',
    });
  }

  // 3. POST /api/push/sync
  if (action === 'sync') {
    const vapid = getServerVapidConfig();
    if (!vapid.configured) {
      return jsonResponse(
        {
          error: 'Chaves VAPID não configuradas no Netlify.',
          requiresProductionVapid: true,
        },
        503
      );
    }

    const subscription = validateSubscription(body.subscription);
    if (!subscription) {
      return jsonResponse({ error: 'Assinatura push inválida.' }, 400);
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = await storage.getDevice(id);
    if (existing && !timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      return jsonResponse(
        { error: 'Assinatura não corresponde ao dispositivo registrado.' },
        403
      );
    }

    const tzRaw = Number(body.timezoneOffsetMinutes);
    const timezoneOffsetMinutes =
      Number.isFinite(tzRaw) && tzRaw >= -840 && tzRaw <= 840 ? Math.round(tzRaw) : 180;
    const masterEnabled = body.masterEnabled !== false;
    const silentMode = Boolean(body.silentMode);
    const schedules = validateSchedules(body.schedules);

    await storage.saveDevice({
      id,
      subscription,
      masterEnabled,
      silentMode,
      timezoneOffsetMinutes,
      schedules,
      updatedAt: new Date().toISOString(),
      lastPushSentAt: existing?.lastPushSentAt,
      firedTags: pruneFiredTags(existing?.firedTags, Date.now()),
      pendingTest: existing?.pendingTest ?? null,
    });

    return jsonResponse({
      synced: true,
      scheduledCount: schedules.filter((s) => s.enabled).length,
    });
  }

  // 4. POST /api/push/test
  if (action === 'test') {
    const vapid = getServerVapidConfig();
    if (!vapid.configured) {
      return jsonResponse(
        {
          error: 'Chaves VAPID não configuradas no Netlify.',
          requiresProductionVapid: true,
        },
        503
      );
    }

    const subscription = validateSubscription(body.subscription);
    if (!subscription) {
      return jsonResponse({ error: 'Assinatura push inválida para teste.' }, 400);
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = await storage.getDevice(id);
    if (!existing) {
      return jsonResponse(
        {
          error:
            'Dispositivo ainda não registrado no servidor push. Ative as notificações primeiro.',
        },
        404
      );
    }
    if (!timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
      return jsonResponse({ error: 'Assinatura inválida para este dispositivo.' }, 403);
    }

    const delayRaw = Number(body.delaySeconds ?? 0);
    const delaySeconds = Number.isFinite(delayRaw)
      ? Math.max(0, Math.min(300, Math.round(delayRaw)))
      : 0;

    const title = sanitizeText(body.title, 120) || 'Teste · 27 METAS PARA 2027';
    const textBody =
      sanitizeText(body.body, 280) ||
      'Notificação push real entregue pelo servidor! Toque para abrir suas metas.';
    const goalId = sanitizeText(body.goalId, 80) || undefined;
    const soundId = sanitizeText(body.soundId, 60) || undefined;
    const silent = typeof body.silent === 'boolean' ? body.silent : existing.silentMode;
    const url = goalId ? `/?goal=${encodeURIComponent(goalId)}` : '/';
    const testKey = `metas2027:test:${Date.now()}`;

    const pushPayload = {
      title,
      body: textBody,
      goalId,
      url,
      tag: testKey,
      fireKey: testKey,
      soundId,
      silent,
      isTest: true,
    };

    // Longer delays (> 7s) are persisted in Netlify Blobs and delivered by the Scheduled Function
    if (delaySeconds > MAX_SYNC_DELAY_SECONDS) {
      existing.pendingTest = {
        deliverAtMs: Date.now() + delaySeconds * 1000,
        payload: pushPayload,
      };
      await storage.saveDevice(existing);
      return jsonResponse({
        scheduled: true,
        scheduledByCron: true,
        delaySeconds,
        schedulerIntervalMinutes: SCHEDULER_INTERVAL_MINUTES,
        deliveryAtISO: new Date(Date.now() + delaySeconds * 1000).toISOString(),
      });
    }

    // Short delays (1..7s) run safely inside Netlify Free Tier's 10-second function limit
    if (delaySeconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
    }

    const result = await dispatchWebPush(existing, pushPayload, storage);
    if (!result.ok) {
      return jsonResponse(
        {
          error: result.error,
          statusCode: result.statusCode,
        },
        502
      );
    }

    existing.lastPushSentAt = new Date().toISOString();
    await storage.saveDevice(existing);
    return jsonResponse({
      delivered: true,
      delayed: delaySeconds > 0,
      delaySeconds,
    });
  }

  // 5. POST /api/push/unsubscribe
  if (action === 'unsubscribe') {
    const subscription = validateSubscription(body.subscription);
    if (!subscription) {
      return jsonResponse({ error: 'Assinatura push inválida.' }, 400);
    }

    const id = hashEndpoint(subscription.endpoint);
    const existing = await storage.getDevice(id);
    if (existing) {
      if (!timingSafeMatch(existing.subscription.keys.auth, subscription.keys.auth)) {
        return jsonResponse({ error: 'Assinatura inválida.' }, 403);
      }
      await storage.deleteDevice(id);
    }

    return jsonResponse({ unsubscribed: true });
  }

  return jsonResponse({ error: 'Rota de notificação push não encontrada.' }, 404);
}

export default async function handler(req: Request): Promise<Response> {
  try {
    const storage = createNetlifyBlobStorage();
    return await handlePushApiRequest(req, storage);
  } catch (err) {
    console.error('[27 Metas Netlify Push API] Error:', err instanceof Error ? err.message : err);
    return jsonResponse(
      { error: 'Erro interno ao processar a solicitação de notificação push.' },
      500
    );
  }
}

export const config: Config = {
  path: '/api/push/*',
};
