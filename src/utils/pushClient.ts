import { AppState } from '../types';
import { DEFAULT_ALARM_SOUND_ID } from './soundEngine';

export interface ServerScheduledItem {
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
  date?: string;
  time: string;
  dayOfWeek?: number;
  dayOfMonth?: number;
  soundId?: string;
  silent?: boolean;
  enabled: boolean;
}

export interface PushEnvironmentInfo {
  isIOS: boolean;
  isStandalone: boolean;
  supportsNotification: boolean;
  supportsServiceWorker: boolean;
  supportsPushManager: boolean;
  requiresIOSHomeScreen: boolean;
}

export interface PushServerStatus {
  reachable: boolean;
  vapidConfigured: boolean;
  vapidSource?: 'env' | 'persisted-file' | 'memory-fallback' | 'missing';
  requiresProductionVapid: boolean;
  runtime?: 'netlify' | 'node';
  schedulerIntervalMinutes?: number;
  activeSubscriptions?: number;
  error?: string;
}

export function getPushEnvironmentInfo(): PushEnvironmentInfo {
  if (typeof window === 'undefined') {
    return {
      isIOS: false,
      isStandalone: false,
      supportsNotification: false,
      supportsServiceWorker: false,
      supportsPushManager: false,
      requiresIOSHomeScreen: false,
    };
  }

  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const supportsNotification = 'Notification' in window;
  const supportsServiceWorker = 'serviceWorker' in navigator;
  const supportsPushManager = 'PushManager' in window;
  // iOS Safari 16.4+ only exposes Web Push when installed to the Home Screen (standalone)
  const requiresIOSHomeScreen = isIOS && !isStandalone;

  return {
    isIOS,
    isStandalone,
    supportsNotification,
    supportsServiceWorker,
    supportsPushManager,
    requiresIOSHomeScreen,
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputBuffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(outputBuffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function subtractDaysISO(dateISO: string, days: number): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return undefined;
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export async function waitForServiceWorkerRegistration(
  timeoutMs = 8000
): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    if (reg.active) return reg;

    const readyPromise = navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<null>((resolve) =>
      window.setTimeout(() => resolve(null), timeoutMs)
    );
    const activeReg = await Promise.race([readyPromise, timeoutPromise]);
    return activeReg || reg;
  } catch {
    return null;
  }
}

export async function fetchPushServerStatus(): Promise<PushServerStatus> {
  try {
    const res = await fetch('/api/push/public-key', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as {
      publicKey?: string;
      vapidConfigured?: boolean;
      vapidSource?: PushServerStatus['vapidSource'];
      requiresProductionVapid?: boolean;
      runtime?: 'netlify' | 'node';
      schedulerIntervalMinutes?: number;
      activeSubscriptions?: number;
      error?: string;
    };
    if (!res.ok) {
      return {
        reachable: true,
        vapidConfigured: false,
        vapidSource: data.vapidSource,
        requiresProductionVapid: Boolean(data.requiresProductionVapid),
        runtime: data.runtime,
        schedulerIntervalMinutes: data.schedulerIntervalMinutes,
        error: data.error || 'Servidor push indisponível.',
      };
    }
    return {
      reachable: true,
      vapidConfigured: Boolean(data.publicKey && data.vapidConfigured !== false),
      vapidSource: data.vapidSource,
      requiresProductionVapid: Boolean(data.requiresProductionVapid),
      runtime: data.runtime,
      schedulerIntervalMinutes: data.schedulerIntervalMinutes,
      activeSubscriptions: data.activeSubscriptions,
    };
  } catch {
    return {
      reachable: false,
      vapidConfigured: false,
      requiresProductionVapid: false,
      error: 'Sem conexão com o servidor de notificações no momento.',
    };
  }
}

export function buildServerSchedules(state: AppState): ServerScheduledItem[] {
  const items: ServerScheduledItem[] = [];
  const sp = state.notifications.soundPreferences;
  const isGlobalSilent = sp.silentMode || !sp.soundsEnabled;

  // 1. Individual goal reminders (all 27 slots)
  state.goals
    .filter((g) => g.reminder.enabled && !g.completedAt)
    .forEach((goal) => {
      const soundId =
        goal.reminder.soundId ||
        sp.channelSounds.metas ||
        sp.defaultSoundId ||
        DEFAULT_ALARM_SOUND_ID;
      const recurringDate =
        goal.reminder.date && goal.reminder.date !== '2027-01-01'
          ? goal.reminder.date
          : undefined;
      items.push({
        id: `goal-${goal.id}`,
        kind: 'goal',
        title: `Meta #${String(goal.slotNumber).padStart(2, '0')}: ${goal.title}`,
        body:
          goal.reminder.customNote ||
          goal.description ||
          'Toque para abrir esta meta e registrar seu avanço em 2027.',
        goalId: goal.id,
        frequency: goal.reminder.frequency,
        date:
          goal.reminder.frequency === 'unico'
            ? goal.reminder.date || goal.deadline
            : recurringDate,
        time: goal.reminder.time || '08:30',
        dayOfWeek: goal.reminder.dayOfWeek,
        dayOfMonth: goal.reminder.dayOfMonth,
        soundId,
        silent: isGlobalSilent || soundId === 'silencioso',
        enabled: true,
      });
    });

  // 2. Daily reminder (starts immediately today unless a specific future date is chosen)
  if (state.notifications.dailyEnabled) {
    const soundId = sp.channelSounds.metas || DEFAULT_ALARM_SOUND_ID;
    const dailyStart =
      state.notifications.dailyDate && state.notifications.dailyDate !== '2027-01-01'
        ? state.notifications.dailyDate
        : undefined;
    items.push({
      id: 'routine-daily',
      kind: 'daily',
      title: 'Lembrete Diário · 27 METAS PARA 2027',
      body:
        state.notifications.dailyMessage ||
        'Reserve um momento para cuidar das suas 27 metas de 2027.',
      frequency: 'diario',
      date: dailyStart,
      time: state.notifications.dailyTime || '08:00',
      soundId,
      silent: isGlobalSilent || soundId === 'silencioso',
      enabled: true,
    });
  }

  // 3. Daily verse reminder
  if (state.notifications.verseReminderEnabled) {
    const soundId = sp.channelSounds.versiculo || DEFAULT_ALARM_SOUND_ID;
    items.push({
      id: 'routine-verse',
      kind: 'verse',
      title: 'Versículo do Dia · 27 METAS PARA 2027',
      body: 'Seu versículo bíblico de hoje já está pronto para leitura.',
      frequency: 'diario',
      time: state.notifications.verseReminderTime || '07:30',
      soundId,
      silent: isGlobalSilent || soundId === 'silencioso',
      enabled: true,
    });
  }

  // 4. Weekly review
  if (state.notifications.weeklyEnabled) {
    const soundId = sp.channelSounds.resumoSemanal || DEFAULT_ALARM_SOUND_ID;
    items.push({
      id: 'routine-weekly',
      kind: 'weekly',
      title: 'Revisão Semanal · 27 METAS PARA 2027',
      body: 'Confira o andamento da semana e ajuste seus próximos passos.',
      frequency: 'semanal',
      dayOfWeek: state.notifications.weeklyDay,
      time: state.notifications.weeklyTime || '19:00',
      soundId,
      silent: isGlobalSilent || soundId === 'silencioso',
      enabled: true,
    });
  }

  // 5. Monthly review
  if (state.notifications.monthlyEnabled) {
    const soundId = sp.channelSounds.resumoSemanal || DEFAULT_ALARM_SOUND_ID;
    items.push({
      id: 'routine-monthly',
      kind: 'monthly',
      title: 'Balanço Mensal · 27 METAS PARA 2027',
      body: 'Veja o progresso mensal das suas 27 metas.',
      frequency: 'mensal',
      dayOfMonth: state.notifications.monthlyDay,
      time: state.notifications.monthlyTime || '09:00',
      soundId,
      silent: isGlobalSilent || soundId === 'silencioso',
      enabled: true,
    });
  }

  // 6. Goal upcoming deadline alerts
  if (state.notifications.deadlineAlertsEnabled) {
    const soundId = sp.channelSounds.prazos || DEFAULT_ALARM_SOUND_ID;
    const daysBefore = Math.max(1, Math.min(30, state.notifications.deadlineDaysBefore || 3));
    const alertTime = state.notifications.deadlineAlertTime || '09:00';
    state.goals
      .filter((g) => g.deadline && !g.completedAt)
      .forEach((goal) => {
        const triggerDate = subtractDaysISO(goal.deadline, daysBefore);
        if (!triggerDate) return;
        items.push({
          id: `deadline-${goal.id}`,
          kind: 'deadline',
          title: `Prazo próximo · Meta #${String(goal.slotNumber).padStart(2, '0')}`,
          body: `Faltam ${daysBefore} ${daysBefore === 1 ? 'dia' : 'dias'} para o prazo de "${goal.title}".`,
          goalId: goal.id,
          frequency: 'unico',
          date: triggerDate,
          time: alertTime,
          soundId,
          silent: isGlobalSilent || soundId === 'silencioso',
          enabled: true,
        });
      });
  }

  // 7. Overdue pending activities alert (daily check at deadlineAlertTime when overdue activities exist)
  if (state.notifications.overdueAlertsEnabled) {
    const pendingWithDate = state.activities.filter((a) => a.status === 'pendente' && a.date);
    if (pendingWithDate.length > 0) {
      const soundId = sp.channelSounds.prazos || DEFAULT_ALARM_SOUND_ID;
      items.push({
        id: 'routine-overdue',
        kind: 'overdue',
        title: 'Atividades pendentes · 27 METAS PARA 2027',
        body: `Você tem ${pendingWithDate.length} atividade(s) pendente(s) no seu planejamento. Toque para revisar.`,
        frequency: 'diario',
        time: state.notifications.deadlineAlertTime || '09:00',
        soundId,
        silent: isGlobalSilent || soundId === 'silencioso',
        enabled: true,
      });
    }
  }

  // 8. Custom scheduled reminders (exact date & time)
  state.notifications.scheduledReminders
    .filter((r) => r.enabled && r.date && r.time)
    .forEach((r) => {
      const soundId = r.soundId || sp.channelSounds.outros || DEFAULT_ALARM_SOUND_ID;
      items.push({
        id: `custom-${r.id}`,
        kind: 'custom',
        title: `Lembrete: ${r.title}`,
        body: r.note || 'Lembrete agendado no 27 METAS PARA 2027.',
        frequency: 'unico',
        date: r.date,
        time: r.time,
        soundId,
        silent: isGlobalSilent || soundId === 'silencioso',
        enabled: true,
      });
    });

  // 9. Pending activities with reminder enabled
  state.activities
    .filter((a) => a.status === 'pendente' && a.reminderEnabled && a.date)
    .forEach((act) => {
      const soundId = sp.channelSounds.atividades || DEFAULT_ALARM_SOUND_ID;
      items.push({
        id: `activity-${act.id}`,
        kind: 'activity',
        title: `Atividade: ${act.title}`,
        body: 'Está na hora da sua atividade planejada em 2027.',
        goalId: act.goalId || undefined,
        frequency: 'unico',
        date: act.date,
        time: act.reminderTime || act.time || '09:00',
        soundId,
        silent: isGlobalSilent || soundId === 'silencioso',
        enabled: true,
      });
    });

  return items;
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return null;
  }
  try {
    const registration = await waitForServiceWorkerRegistration(4000);
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeDeviceToWebPush(state: AppState): Promise<{
  ok: boolean;
  scheduledCount?: number;
  persistentVapid?: boolean;
  vapidSource?: string;
  requiresProductionVapid?: boolean;
  error?: string;
}> {
  const env = getPushEnvironmentInfo();
  if (env.requiresIOSHomeScreen) {
    return {
      ok: false,
      error:
        'No iPhone, adicione o aplicativo à Tela de Início pelo Safari (Compartilhar → Adicionar à Tela de Início) e abra pelo ícone instalado para ativar notificações push.',
    };
  }
  if (!env.supportsNotification || !env.supportsServiceWorker || !env.supportsPushManager) {
    return {
      ok: false,
      error: 'Este navegador não oferece suporte completo à Web Push API.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      error:
        permission === 'denied'
          ? 'Permissão de notificações bloqueada. No iPhone, abra Ajustes → Notificações → 27 Metas e ative "Permitir Notificações".'
          : 'Autorização de notificações não concedida.',
    };
  }

  try {
    const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
    const keyData = (await keyRes.json().catch(() => ({}))) as {
      publicKey?: string;
      persistentVapid?: boolean;
      vapidSource?: string;
      requiresProductionVapid?: boolean;
      error?: string;
    };
    if (!keyRes.ok || !keyData.publicKey) {
      return {
        ok: false,
        requiresProductionVapid: Boolean(keyData.requiresProductionVapid),
        error: keyData.error || 'Servidor de notificações indisponível no momento.',
      };
    }

    const registration = await waitForServiceWorkerRegistration(8000);
    if (!registration) {
      return {
        ok: false,
        error: 'Service Worker não ficou ativo neste navegador. Recarregue a página e tente novamente.',
      };
    }

    let subscription = await registration.pushManager.getSubscription();
    const expectedKey = urlBase64ToUint8Array(keyData.publicKey);

    // If an old subscription uses a different VAPID key, refresh it cleanly
    if (subscription) {
      const currentKey = subscription.options?.applicationServerKey;
      if (currentKey) {
        const currentBytes = new Uint8Array(currentKey);
        const matches =
          currentBytes.length === expectedKey.length &&
          currentBytes.every((b, idx) => b === expectedKey[idx]);
        if (!matches) {
          await subscription.unsubscribe();
          subscription = null;
        }
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey,
      });
    }

    const schedules = buildServerSchedules(state);
    const subRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        masterEnabled: true,
        silentMode:
          state.notifications.soundPreferences.silentMode ||
          !state.notifications.soundPreferences.soundsEnabled,
        schedules,
      }),
    });

    if (!subRes.ok) {
      const errBody = (await subRes.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: errBody.error || 'Não foi possível registrar o dispositivo no servidor push.',
      };
    }

    const data = (await subRes.json()) as {
      scheduledCount: number;
      persistentVapid: boolean;
      vapidSource?: string;
    };
    return {
      ok: true,
      scheduledCount: data.scheduledCount,
      persistentVapid: data.persistentVapid,
      vapidSource: data.vapidSource,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      error: msg
        ? `Erro ao ativar Web Push: ${msg}`
        : 'Não foi possível ativar notificações push neste dispositivo.',
    };
  }
}

export async function syncSchedulesToPushServer(state: AppState): Promise<{
  synced: boolean;
  scheduledCount?: number;
}> {
  const subscription = await getActivePushSubscription();
  if (!subscription) return { synced: false };

  try {
    const schedules = buildServerSchedules(state);
    const res = await fetch('/api/push/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        masterEnabled: state.notifications.masterEnabled,
        silentMode:
          state.notifications.soundPreferences.silentMode ||
          !state.notifications.soundPreferences.soundsEnabled,
        schedules,
      }),
    });
    if (!res.ok) return { synced: false };
    const data = (await res.json()) as { scheduledCount?: number };
    return { synced: true, scheduledCount: data.scheduledCount };
  } catch {
    return { synced: false };
  }
}

export async function sendServerTestPush(
  state: AppState,
  sampleGoal?: { id: string; title: string; slotNumber: number },
  delaySeconds = 0
): Promise<{
  ok: boolean;
  delivered?: boolean;
  scheduled?: boolean;
  scheduledByCron?: boolean;
  delaySeconds?: number;
  error?: string;
}> {
  const subscription = await getActivePushSubscription();
  if (!subscription) {
    return {
      ok: false,
      error: 'Dispositivo ainda não conectado ao Web Push. Ative as notificações primeiro.',
    };
  }

  const sp = state.notifications.soundPreferences;
  const metasSound = sp.channelSounds.metas || sp.defaultSoundId || DEFAULT_ALARM_SOUND_ID;
  const isSilent = sp.silentMode || !sp.soundsEnabled || metasSound === 'silencioso';

  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        delaySeconds,
        silent: isSilent,
        title: sampleGoal
          ? `Meta #${String(sampleGoal.slotNumber).padStart(2, '0')}: ${sampleGoal.title}`
          : delaySeconds > 0
          ? 'Teste em Segundo Plano · 27 METAS PARA 2027'
          : 'Teste de Notificação · 27 METAS PARA 2027',
        body:
          delaySeconds > 0
            ? 'Notificação Push real recebida fora do aplicativo! Toque para voltar ao seu planner.'
            : sampleGoal
            ? 'Notificação push real entregue pelo servidor! Toque para abrir diretamente esta meta.'
            : 'Notificação push real entregue pelo servidor! Seus lembretes estão ativos.',
        goalId: sampleGoal?.id,
        soundId: metasSound,
      }),
    });

    const body = (await res.json().catch(() => ({}))) as {
      delivered?: boolean;
      scheduled?: boolean;
      scheduledByCron?: boolean;
      delaySeconds?: number;
      error?: string;
    };

    if (!res.ok) {
      return {
        ok: false,
        error: body.error || 'Falha ao disparar notificação push de teste pelo servidor.',
      };
    }
    return {
      ok: true,
      delivered: Boolean(body.delivered),
      scheduled: Boolean(body.scheduled),
      scheduledByCron: Boolean(body.scheduledByCron),
      delaySeconds: body.delaySeconds ?? delaySeconds,
    };
  } catch {
    return { ok: false, error: 'Erro de conexão com o servidor de notificações.' };
  }
}

export async function unsubscribeDeviceFromWebPush(): Promise<void> {
  const subscription = await getActivePushSubscription();
  if (!subscription) return;
  try {
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
  } catch {
    // ignore network failure on unsubscribe
  }
  try {
    await subscription.unsubscribe();
  } catch {
    // ignore browser unsubscribe error
  }
}
