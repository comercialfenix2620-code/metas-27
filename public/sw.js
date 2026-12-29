/* Unified Service Worker for 27 METAS PARA 2027: PWA Offline Cache + Real Web Push + Deduplication */
const SW_VERSION = 'metas2027-sw-v4';
const STATIC_CACHE = `${SW_VERSION}-static`;
const BG_DB_NAME = 'metas2027_bg_reminders_db';
const BG_STORE_NAME = 'reminders';
const DELIVERED_STORE_NAME = 'delivered_tags';

const CORE_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/favicon-32x32.png',
  '/assets/aistudio/WhatsApp_Image_2026-12-28_at_11.21.01_636ae25c.jpeg',
  '/sounds/pulso-radar.wav',
  '/sounds/despertador-digital.wav',
  '/sounds/campainha-dupla.wav',
  '/sounds/toque-despertar.wav',
  '/sounds/alarme-maximo.wav',
  '/sounds/sinal-urgente.wav',
  '/sounds/impacto-sonoro.wav',
  '/sounds/buzina-alerta.wav',
  '/sounds/toque-triplo.wav',
  '/sounds/sinal-digital.wav',
  '/sounds/chamada-foco.wav',
  '/sounds/nota-aguda.wav',
  '/sounds/crescendo-despertar.wav',
  '/sounds/aceleracao-alerta.wav',
  '/sounds/escalada-sonora.wav',
  '/sounds/pulso-crescente.wav',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API calls or the Service Worker script itself
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  // Embedded alarm sounds & static media: Cache First for instant offline playback
  if (
    url.pathname.startsWith('/sounds/') ||
    url.pathname.startsWith('/assets/') ||
    /\.(?:png|jpg|jpeg|svg|ico|woff2?|wav)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  // Navigation / app shell: Network First with offline cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/') || Response.error())
    );
  }
});

/* IndexedDB helpers for background reminders + anti-duplication log */
function openBgDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BG_DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BG_STORE_NAME)) {
        db.createObjectStore(BG_STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DELIVERED_STORE_NAME)) {
        db.createObjectStore(DELIVERED_STORE_NAME, { keyPath: 'tag' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function wasTagDeliveredRecently(tag) {
  if (!tag) return false;
  try {
    const db = await openBgDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(DELIVERED_STORE_NAME, 'readonly');
      const req = tx.objectStore(DELIVERED_STORE_NAME).get(tag);
      req.onsuccess = () => {
        const rec = req.result;
        if (!rec || typeof rec.ts !== 'number') {
          resolve(false);
          return;
        }
        // Treat same canonical tag delivered within 12 hours as duplicate
        resolve(Date.now() - rec.ts < 12 * 60 * 60 * 1000);
      };
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

async function recordDeliveredTag(tag) {
  if (!tag) return;
  try {
    const db = await openBgDb();
    await new Promise((resolve) => {
      const tx = db.transaction(DELIVERED_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DELIVERED_STORE_NAME);
      store.put({ tag, ts: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

async function readAllBgReminders() {
  try {
    const db = await openBgDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(BG_STORE_NAME, 'readonly');
      const req = tx.objectStore(BG_STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function markBgReminderFired(reminder) {
  try {
    const db = await openBgDb();
    await new Promise((resolve) => {
      const tx = db.transaction(BG_STORE_NAME, 'readwrite');
      tx.objectStore(BG_STORE_NAME).put({ ...reminder, fired: true });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

async function checkAndDeliverBackgroundReminders() {
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return;
  }
  const items = await readAllBgReminders();
  const now = Date.now();
  const windowMs = 12 * 60 * 60 * 1000;

  for (const item of items) {
    if (!item || item.fired) continue;
    if (typeof item.timestamp !== 'number') continue;
    if (item.timestamp <= now && now - item.timestamp <= windowMs) {
      const tag = item.tag || item.id;
      if (await wasTagDeliveredRecently(tag)) {
        await markBgReminderFired(item);
        continue;
      }
      const targetUrl = item.goalId ? `/?goal=${encodeURIComponent(item.goalId)}` : '/';
      await self.registration.showNotification(item.title || '27 METAS PARA 2027', {
        body: item.body || 'Você tem um lembrete agendado.',
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        renotify: false,
        requireInteraction: true,
        silent: Boolean(item.silent),
        vibrate: item.silent ? undefined : [250, 120, 250, 120, 400],
        lang: 'pt-BR',
        data: { url: targetUrl, goalId: item.goalId || null, soundId: item.soundId || null },
      });
      await recordDeliveredTag(tag);
      await markBgReminderFired(item);
    }
  }
}

/* 1. Real Web Push API receiver — works with app open, minimized, or closed */
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {
        title: '27 METAS PARA 2027',
        body: 'Você tem um lembrete importante nas suas metas.',
        url: '/',
        goalId: null,
        tag: `metas2027:push:${Date.now()}`,
        fireKey: null,
        soundId: null,
        silent: false,
        isTest: false,
      };

      if (event.data) {
        try {
          const parsed = event.data.json();
          payload = { ...payload, ...parsed };
        } catch {
          const text = event.data.text();
          if (text) payload.body = text;
        }
      }

      const canonicalTag = payload.tag || payload.fireKey || `metas2027:push:${Date.now()}`;
      const isDuplicate = !payload.isTest && (await wasTagDeliveredRecently(canonicalTag));

      const targetUrl = payload.goalId
        ? `/?goal=${encodeURIComponent(String(payload.goalId))}`
        : typeof payload.url === 'string' && payload.url.startsWith('/')
        ? payload.url
        : '/';

      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const focusedClients = clients.filter(
        (c) => c.visibilityState === 'visible' && c.focused === true
      );

      // Record delivery immediately so foreground timer cannot duplicate it
      await recordDeliveredTag(canonicalTag);

      // Notify actively focused windows so foreground scheduler marks this event fired and updates UI
      if (focusedClients.length > 0 && !isDuplicate) {
        focusedClients.forEach((client) => {
          client.postMessage({
            type: 'PUSH_RECEIVED',
            title: payload.title,
            body: payload.body,
            goalId: payload.goalId || null,
            soundId: payload.soundId || null,
            silent: Boolean(payload.silent),
            fireKey: payload.fireKey || canonicalTag,
            tag: canonicalTag,
            isTest: Boolean(payload.isTest),
          });
        });
      }

      // Always display OS notification with the native default iOS/system sound (unless user explicitly enabled silent mode).
      // Never suppress OS sound via visibilityState because iOS Safari can still report 'visible' right after locking the screen.
      const shouldBeSilent = Boolean(payload.silent) || isDuplicate;

      await self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: canonicalTag,
        renotify: true,
        requireInteraction: true,
        silent: shouldBeSilent,
        vibrate: shouldBeSilent ? undefined : [250, 120, 250, 120, 400],
        lang: 'pt-BR',
        data: {
          url: targetUrl,
          goalId: payload.goalId || null,
          soundId: payload.soundId || null,
        },
      });
    })()
  );
});

/* 2. Tapping a notification opens directly on the corresponding goal */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const goalId = data.goalId || null;
  const rawUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  const targetUrl = goalId ? `/?goal=${encodeURIComponent(String(goalId))}` : rawUrl;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if (goalId) {
            client.postMessage({ type: 'OPEN_GOAL', goalId });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'metas-2027-reminders') {
    event.waitUntil(checkAndDeliverBackgroundReminders());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'metas-2027-reminders-sync') {
    event.waitUntil(checkAndDeliverBackgroundReminders());
  }
});

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.type === 'CHECK_DUE_REMINDERS') {
    event.waitUntil(checkAndDeliverBackgroundReminders());
  } else if (event.data.type === 'MARK_TAG_DELIVERED' && typeof event.data.tag === 'string') {
    event.waitUntil(recordDeliveredTag(event.data.tag));
  } else if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
