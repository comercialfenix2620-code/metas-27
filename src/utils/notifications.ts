import { ActiveReminderAlert, Activity, AppState, Goal, NotificationSettings } from '../types';

const BG_DB_NAME = 'metas2027_bg_reminders_db';
const BG_STORE_NAME = 'reminders';
const DELIVERED_STORE_NAME = 'delivered_tags';
const FIRED_LOG_KEY = 'metas_27_fired_reminders_log_v1';

interface BgReminderRecord {
  id: string;
  tag: string;
  title: string;
  body: string;
  goalId?: string;
  soundId?: string;
  timestamp: number;
  silent: boolean;
  fired: boolean;
}

export interface DueReminderPayload {
  fireKey: string;
  title: string;
  body: string;
  goalId?: string;
  soundId: string;
  tag: string;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function sendLocalNotification(
  title: string,
  body: string,
  options?: { tag?: string; silent?: boolean; requireInteraction?: boolean; goalId?: string }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const tag = options?.tag || 'metas-2027';
  const silent = Boolean(options?.silent);
  const requireInteraction = options?.requireInteraction ?? true;
  const targetUrl = options?.goalId ? `/?goal=${encodeURIComponent(options.goalId)}` : '/';

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      if (registration && 'showNotification' in registration) {
        const swOptions: NotificationOptions & {
          vibrate?: number[];
          renotify?: boolean;
        } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          lang: 'pt-BR',
          silent,
          requireInteraction,
          renotify: true,
          data: { url: targetUrl, goalId: options?.goalId || null },
        };
        if (!silent) {
          swOptions.vibrate = [250, 120, 250, 120, 400];
        }
        await registration.showNotification(title, swOptions);
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
      silent,
      requireInteraction,
    });
    return true;
  } catch {
    return false;
  }
}

function toLocalISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toLocalHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function parseDateTimeToTimestamp(dateISO: string, timeHHMM: string): number | null {
  if (!dateISO || !timeHHMM) return null;
  const [y, m, d] = dateISO.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function openBgReminderDb(): Promise<IDBDatabase> {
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

export function notifyServiceWorkerTagDelivered(tag: string): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !tag) return;
  navigator.serviceWorker.ready
    .then((reg) => {
      reg.active?.postMessage({ type: 'MARK_TAG_DELIVERED', tag });
    })
    .catch(() => {
      // ignore if SW not active
    });
}

function buildUpcomingBgRecords(state: AppState): BgReminderRecord[] {
  if (!state.notifications.masterEnabled) return [];
  const records: BgReminderRecord[] = [];
  const now = new Date();
  const todayISO = toLocalISODate(now);
  const silent =
    state.notifications.soundPreferences.silentMode ||
    !state.notifications.soundPreferences.soundsEnabled;

  // 1. Custom scheduled reminders with exact date + time
  state.notifications.scheduledReminders
    .filter((r) => r.enabled && r.date && r.time)
    .forEach((r) => {
      const ts = parseDateTimeToTimestamp(r.date, r.time);
      if (ts && ts >= now.getTime() - 60_000) {
        const canonicalTag = `metas2027:custom-${r.id}:${r.date}:${r.time}`;
        records.push({
          id: `bg-custom-${r.id}-${r.date}-${r.time}`,
          tag: canonicalTag,
          title: `Lembrete · ${r.title}`,
          body: r.note || 'Lembrete agendado no 27 METAS PARA 2027.',
          timestamp: ts,
          silent: silent || r.soundId === 'silencioso',
          fired: false,
        });
      }
    });

  // 2. Individual goal reminders
  state.goals
    .filter((g) => g.reminder.enabled && !g.completedAt)
    .forEach((goal) => {
      const time = goal.reminder.time || '08:30';
      const recurringStartDate =
        goal.reminder.date && goal.reminder.date !== '2027-01-01' ? goal.reminder.date : '';
      const targetDate =
        goal.reminder.frequency === 'unico'
          ? goal.reminder.date || goal.deadline
          : recurringStartDate && recurringStartDate > todayISO
          ? recurringStartDate
          : todayISO;
      const ts = parseDateTimeToTimestamp(targetDate, time);
      if (ts && ts >= now.getTime() - 60_000) {
        const chosenSound =
          goal.reminder.soundId || state.notifications.soundPreferences.channelSounds.metas;
        const canonicalTag = `metas2027:goal-${goal.id}:${targetDate}:${time}`;
        records.push({
          id: `bg-goal-${goal.id}-${targetDate}-${time}`,
          tag: canonicalTag,
          title: `Meta #${String(goal.slotNumber).padStart(2, '0')}: ${goal.title}`,
          body: goal.reminder.customNote || 'Hora de avançar na sua meta de 2027!',
          goalId: goal.id,
          soundId: chosenSound,
          timestamp: ts,
          silent: silent || chosenSound === 'silencioso',
          fired: false,
        });
      }
    });

  // 3. Pending activities with reminders enabled
  state.activities
    .filter((a) => a.status === 'pendente' && a.reminderEnabled && a.date)
    .forEach((act) => {
      const time = act.reminderTime || act.time || '09:00';
      const ts = parseDateTimeToTimestamp(act.date, time);
      if (ts && ts >= now.getTime() - 60_000) {
        const canonicalTag = `metas2027:activity-${act.id}:${act.date}:${time}`;
        records.push({
          id: `bg-act-${act.id}-${act.date}-${time}`,
          tag: canonicalTag,
          title: `Atividade: ${act.title}`,
          body: 'Lembrete de atividade programada no seu planner 2027.',
          timestamp: ts,
          silent:
            silent ||
            state.notifications.soundPreferences.channelSounds.atividades === 'silencioso',
          fired: false,
        });
      }
    });

  // 4. Next occurrence of daily & verse reminders (today or tomorrow)
  const addDailyRecord = (
    key: string,
    title: string,
    body: string,
    time: string,
    soundId: string,
    startDate?: string
  ) => {
    const effectiveStart = startDate && startDate !== '2027-01-01' ? startDate : '';
    let targetDate = effectiveStart && effectiveStart > todayISO ? effectiveStart : todayISO;
    let ts = parseDateTimeToTimestamp(targetDate, time);
    if (ts && ts < now.getTime() - 60_000 && targetDate === todayISO) {
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      targetDate = toLocalISODate(tomorrow);
      ts = parseDateTimeToTimestamp(targetDate, time);
    }
    if (ts) {
      const canonicalTag = `metas2027:routine-${key}:${targetDate}:${time}`;
      records.push({
        id: `bg-${key}-${ts}`,
        tag: canonicalTag,
        title,
        body,
        timestamp: ts,
        silent: silent || soundId === 'silencioso',
        fired: false,
      });
    }
  };

  if (state.notifications.dailyEnabled) {
    addDailyRecord(
      'daily',
      'Lembrete Diário · 27 METAS PARA 2027',
      state.notifications.dailyMessage || 'Reserve um momento para suas metas de 2027.',
      state.notifications.dailyTime,
      state.notifications.soundPreferences.channelSounds.metas,
      state.notifications.dailyDate
    );
  }

  if (state.notifications.verseReminderEnabled) {
    addDailyRecord(
      'verse',
      'Versículo do Dia · 27 METAS PARA 2027',
      'Sua palavra diária já está pronta no planner.',
      state.notifications.verseReminderTime,
      state.notifications.soundPreferences.channelSounds.versiculo
    );
  }

  return records;
}

/**
 * Syncs all upcoming reminders into IndexedDB for the Service Worker so
 * periodic background sync (and Notification Triggers where supported) can
 * deliver notifications even while the app is closed.
 */
export async function syncRemindersToBackgroundSW(state: AppState): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const records = buildUpcomingBgRecords(state);
    const db = await openBgReminderDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BG_STORE_NAME);
      store.clear();
      records.forEach((rec) => store.put(rec));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });

    if ('serviceWorker' in navigator && state.notifications.masterEnabled) {
      const reg = await navigator.serviceWorker.ready;
      // Register Periodic Background Sync when available (Android Chrome / Desktop PWA)
      const periodicSync = (reg as ServiceWorkerRegistration & {
        periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
      }).periodicSync;
      if (periodicSync) {
        try {
          await periodicSync.register('metas-2027-reminders', {
            minInterval: 15 * 60 * 1000,
          });
        } catch {
          // Permission or browser policy may decline periodicSync gracefully
        }
      }
    }
  } catch {
    // Graceful degradation on restricted environments
  }
}

function getFiredLog(): Record<string, number> {
  try {
    const raw = localStorage.getItem(FIRED_LOG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    // Prune entries older than 48h
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    const next: Record<string, number> = {};
    Object.entries(parsed).forEach(([k, v]) => {
      if (typeof v === 'number' && v >= cutoff) next[k] = v;
    });
    return next;
  } catch {
    return {};
  }
}

export function markReminderFired(fireKey: string): void {
  try {
    const log = getFiredLog();
    log[fireKey] = Date.now();
    localStorage.setItem(FIRED_LOG_KEY, JSON.stringify(log));
  } catch {
    // ignore
  }
}

/**
 * Evaluates reminders due at the current local minute (date + HH:mm) so
 * active alarms play the user's chosen sound at the chosen volume and fire OS notifications.
 */
export function collectDueRemindersNow(state: AppState, now = new Date()): DueReminderPayload[] {
  if (!state.notifications.masterEnabled) return [];

  const todayISO = toLocalISODate(now);
  const currentHHMM = toLocalHHMM(now);
  const currentDow = now.getDay();
  const currentDom = now.getDate();
  const firedLog = getFiredLog();
  const due: DueReminderPayload[] = [];
  const { channelSounds, defaultSoundId } = state.notifications.soundPreferences;

  const pushIfNew = (item: DueReminderPayload) => {
    if (firedLog[item.fireKey]) return;
    due.push(item);
  };

  // 1. Daily reminder
  const effectiveDailyDate =
    state.notifications.dailyDate && state.notifications.dailyDate !== '2027-01-01'
      ? state.notifications.dailyDate
      : '';
  if (
    state.notifications.dailyEnabled &&
    state.notifications.dailyTime === currentHHMM &&
    (!effectiveDailyDate || todayISO >= effectiveDailyDate)
  ) {
    const canonical = `metas2027:routine-daily:${todayISO}:${currentHHMM}`;
    pushIfNew({
      fireKey: canonical,
      title: 'Lembrete Diário · 27 METAS PARA 2027',
      body: state.notifications.dailyMessage || 'Hora de acompanhar suas 27 metas!',
      soundId: channelSounds.metas || defaultSoundId,
      tag: canonical,
    });
  }

  // 2. Daily Bible verse reminder
  if (
    state.notifications.verseReminderEnabled &&
    state.notifications.verseReminderTime === currentHHMM
  ) {
    const canonical = `metas2027:routine-verse:${todayISO}:${currentHHMM}`;
    pushIfNew({
      fireKey: canonical,
      title: 'Versículo do Dia · 27 METAS PARA 2027',
      body: 'Abra o planner para ler o versículo preparado para hoje.',
      soundId: channelSounds.versiculo || defaultSoundId,
      tag: canonical,
    });
  }

  // 3. Weekly review
  if (
    state.notifications.weeklyEnabled &&
    state.notifications.weeklyDay === currentDow &&
    state.notifications.weeklyTime === currentHHMM
  ) {
    const canonical = `metas2027:routine-weekly:${todayISO}:${currentHHMM}`;
    pushIfNew({
      fireKey: canonical,
      title: 'Revisão Semanal · 27 METAS PARA 2027',
      body: 'Reserve alguns minutos para revisar o progresso das suas metas esta semana.',
      soundId: channelSounds.resumoSemanal || defaultSoundId,
      tag: canonical,
    });
  }

  // 4. Monthly review
  if (
    state.notifications.monthlyEnabled &&
    state.notifications.monthlyDay === currentDom &&
    state.notifications.monthlyTime === currentHHMM
  ) {
    const canonical = `metas2027:routine-monthly:${todayISO}:${currentHHMM}`;
    pushIfNew({
      fireKey: canonical,
      title: 'Balanço Mensal · 27 METAS PARA 2027',
      body: 'Veja o quanto você evoluiu neste mês e planeje o próximo passo.',
      soundId: channelSounds.resumoSemanal || defaultSoundId,
      tag: canonical,
    });
  }

  // 5. Individual per-goal reminders
  state.goals
    .filter((g) => g.reminder.enabled && !g.completedAt && g.reminder.time === currentHHMM)
    .forEach((goal) => {
      const rem = goal.reminder;
      const effectiveGoalStart = rem.date && rem.date !== '2027-01-01' ? rem.date : '';
      let matchesDate = false;
      if (rem.frequency === 'diario') {
        matchesDate = !effectiveGoalStart || todayISO >= effectiveGoalStart;
      } else if (rem.frequency === 'semanal') {
        matchesDate =
          (rem.dayOfWeek ?? 1) === currentDow &&
          (!effectiveGoalStart || todayISO >= effectiveGoalStart);
      } else if (rem.frequency === 'mensal') {
        matchesDate =
          (rem.dayOfMonth ?? 1) === currentDom &&
          (!effectiveGoalStart || todayISO >= effectiveGoalStart);
      } else if (rem.frequency === 'unico') {
        matchesDate = (rem.date || goal.deadline) === todayISO;
      }
      if (matchesDate) {
        const canonical = `metas2027:goal-${goal.id}:${todayISO}:${currentHHMM}`;
        pushIfNew({
          fireKey: canonical,
          title: `Meta #${String(goal.slotNumber).padStart(2, '0')}: ${goal.title}`,
          body: rem.customNote || 'Hora de avançar na sua meta de 2027!',
          goalId: goal.id,
          soundId: rem.soundId || channelSounds.metas || defaultSoundId,
          tag: canonical,
        });
      }
    });

  // 6. Goal upcoming deadline alerts
  if (
    state.notifications.deadlineAlertsEnabled &&
    (state.notifications.deadlineAlertTime || '09:00') === currentHHMM
  ) {
    const daysBefore = Math.max(1, Math.min(30, state.notifications.deadlineDaysBefore || 3));
    state.goals
      .filter((g) => g.deadline && !g.completedAt)
      .forEach((goal) => {
        const [y, m, d] = goal.deadline.split('-').map(Number);
        if (!y || !m || !d) return;
        const triggerDt = new Date(y, m - 1, d - daysBefore);
        if (toLocalISODate(triggerDt) === todayISO) {
          const canonical = `metas2027:deadline-${goal.id}:${todayISO}:${currentHHMM}`;
          pushIfNew({
            fireKey: canonical,
            title: `Prazo próximo · Meta #${String(goal.slotNumber).padStart(2, '0')}`,
            body: `Faltam ${daysBefore} ${daysBefore === 1 ? 'dia' : 'dias'} para o prazo de "${goal.title}".`,
            goalId: goal.id,
            soundId: channelSounds.prazos || defaultSoundId,
            tag: canonical,
          });
        }
      });
  }

  // 7. Overdue activities daily alert
  if (
    state.notifications.overdueAlertsEnabled &&
    (state.notifications.deadlineAlertTime || '09:00') === currentHHMM
  ) {
    const overdueCount = state.activities.filter(
      (a) => a.status === 'pendente' && a.date && a.date < todayISO
    ).length;
    if (overdueCount > 0) {
      const canonical = `metas2027:routine-overdue:${todayISO}:${currentHHMM}`;
      pushIfNew({
        fireKey: canonical,
        title: 'Atividades pendentes · 27 METAS PARA 2027',
        body: `Você tem ${overdueCount} atividade(s) atrasada(s) para revisar.`,
        soundId: channelSounds.prazos || defaultSoundId,
        tag: canonical,
      });
    }
  }

  // 8. Custom scheduled reminders (exact date + time)
  state.notifications.scheduledReminders
    .filter((r) => r.enabled && r.date === todayISO && r.time === currentHHMM)
    .forEach((r) => {
      const canonical = `metas2027:custom-${r.id}:${todayISO}:${currentHHMM}`;
      pushIfNew({
        fireKey: canonical,
        title: `Lembrete: ${r.title}`,
        body: r.note || 'Horário programado no 27 METAS PARA 2027.',
        soundId: r.soundId || channelSounds.outros || defaultSoundId,
        tag: canonical,
      });
    });

  // 9. Scheduled activities matching today & time
  state.activities
    .filter((a) => a.status === 'pendente' && a.reminderEnabled && a.date === todayISO)
    .forEach((act) => {
      const targetTime = act.reminderTime || act.time;
      if (targetTime === currentHHMM) {
        const canonical = `metas2027:activity-${act.id}:${todayISO}:${currentHHMM}`;
        pushIfNew({
          fireKey: canonical,
          title: `Atividade: ${act.title}`,
          body: 'Está na hora da sua atividade agendada.',
          goalId: act.goalId || undefined,
          soundId: channelSounds.atividades || defaultSoundId,
          tag: canonical,
        });
      }
    });

  return due;
}

/**
 * Generates an iCalendar (.ics) file with native VALARM triggers for all enabled
 * goals, custom date/time reminders, routine alarms, and activities so iOS/Android
 * ring natively even when the app is completely closed.
 */
export function buildICSExport(
  goals: Goal[],
  activities: Activity[],
  notifications?: NotificationSettings
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//27 Metas para 2027//Planner Pessoal//PT-BR',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:27 Metas para 2027',
    'X-WR-TIMEZONE:America/Sao_Paulo',
  ];

  const sanitize = (str: string) =>
    str.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const formatDateCompact = (dateStr: string) => dateStr.replace(/-/g, '');
  const formatTimeCompact = (timeStr: string) => timeStr.replace(':', '') + '00';
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const icsDays = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  // Individual goal reminders & deadlines
  goals.forEach((goal) => {
    if (goal.reminder.enabled) {
      const dt = formatDateCompact(goal.reminder.date || goal.startDate || '2027-01-01');
      const tm = formatTimeCompact(goal.reminder.time || '08:30');
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:goal-rem-${goal.id}@27metas2027.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART:${dt}T${tm}`);
      lines.push('DURATION:PT15M');
      if (goal.reminder.frequency === 'diario') {
        lines.push('RRULE:FREQ=DAILY;UNTIL=20271231T235959');
      } else if (goal.reminder.frequency === 'semanal') {
        const byDay = icsDays[goal.reminder.dayOfWeek ?? 1] || 'MO';
        lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=20271231T235959`);
      } else if (goal.reminder.frequency === 'mensal') {
        const dom = goal.reminder.dayOfMonth ?? 1;
        lines.push(`RRULE:FREQ=MONTHLY;BYMONTHDAY=${dom};UNTIL=20271231T235959`);
      }
      lines.push(`SUMMARY:${sanitize(`Meta #${goal.slotNumber}: ${goal.title}`)}`);
      lines.push(
        `DESCRIPTION:${sanitize(
          goal.reminder.customNote || goal.description || 'Lembrete da meta no 27 METAS PARA 2027.'
        )}`
      );
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${sanitize(`Alarme da Meta #${goal.slotNumber}: ${goal.title}`)}`);
      lines.push('TRIGGER:PT0M');
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    if (goal.deadline && (!notifications || notifications.deadlineAlertsEnabled)) {
      const dt = formatDateCompact(goal.deadline);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:goal-deadline-${goal.id}@27metas2027.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART;VALUE=DATE:${dt}`);
      lines.push(`SUMMARY:${sanitize(`Prazo final da Meta #${goal.slotNumber}: ${goal.title}`)}`);
      lines.push(
        `DESCRIPTION:${sanitize(
          `${goal.description || 'Meta cadastrada no planner 27 Metas para 2027.'}\nCategoria: ${goal.category} | Prioridade: ${goal.priority}`
        )}`
      );
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${sanitize(`Prazo próximo: ${goal.title}`)}`);
      lines.push(`TRIGGER:-P${notifications?.deadlineDaysBefore ?? 1}D`);
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }
  });

  // Routine & custom scheduled reminders
  if (notifications && notifications.masterEnabled) {
    if (notifications.dailyEnabled) {
      const dt = formatDateCompact(notifications.dailyDate || '2027-01-01');
      const tm = formatTimeCompact(notifications.dailyTime || '08:00');
      lines.push('BEGIN:VEVENT');
      lines.push('UID:routine-daily@27metas2027.app');
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART:${dt}T${tm}`);
      lines.push('DURATION:PT15M');
      lines.push('RRULE:FREQ=DAILY;UNTIL=20271231T235959');
      lines.push('SUMMARY:Lembrete Diário · 27 METAS PARA 2027');
      lines.push(`DESCRIPTION:${sanitize(notifications.dailyMessage || 'Acompanhe suas metas.')}`);
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:Hora de cuidar das suas 27 metas!');
      lines.push('TRIGGER:PT0M');
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    if (notifications.verseReminderEnabled) {
      const tm = formatTimeCompact(notifications.verseReminderTime || '07:30');
      lines.push('BEGIN:VEVENT');
      lines.push('UID:routine-verse@27metas2027.app');
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART:20270101T${tm}`);
      lines.push('DURATION:PT10M');
      lines.push('RRULE:FREQ=DAILY;UNTIL=20271231T235959');
      lines.push('SUMMARY:Versículo do Dia · 27 METAS PARA 2027');
      lines.push('DESCRIPTION:Leia o versículo bíblico do dia no planner 27 METAS PARA 2027.');
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:Versículo do dia disponível!');
      lines.push('TRIGGER:PT0M');
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    if (notifications.weeklyEnabled) {
      const tm = formatTimeCompact(notifications.weeklyTime || '19:00');
      const byDay = icsDays[notifications.weeklyDay] || 'SU';
      lines.push('BEGIN:VEVENT');
      lines.push('UID:routine-weekly@27metas2027.app');
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART:20270103T${tm}`);
      lines.push('DURATION:PT20M');
      lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=20271231T235959`);
      lines.push('SUMMARY:Revisão Semanal · 27 METAS PARA 2027');
      lines.push('DESCRIPTION:Revise o andamento semanal das suas 27 metas.');
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:Hora da revisão semanal das suas metas!');
      lines.push('TRIGGER:PT0M');
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    notifications.scheduledReminders
      .filter((r) => r.enabled && r.date && r.time)
      .forEach((r) => {
        const dt = formatDateCompact(r.date);
        const tm = formatTimeCompact(r.time);
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:custom-rem-${r.id}@27metas2027.app`);
        lines.push(`DTSTAMP:${nowStamp}`);
        lines.push(`DTSTART:${dt}T${tm}`);
        lines.push('DURATION:PT15M');
        lines.push(`SUMMARY:${sanitize(`Lembrete: ${r.title}`)}`);
        lines.push(`DESCRIPTION:${sanitize(r.note || 'Lembrete personalizado do 27 METAS PARA 2027.')}`);
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${sanitize(r.title)}`);
        lines.push('TRIGGER:PT0M');
        lines.push('END:VALARM');
        lines.push('END:VEVENT');
      });
  }

  activities
    .filter((a) => a.status === 'pendente')
    .forEach((act) => {
      const parentGoal = goals.find((g) => g.id === act.goalId);
      const dt = formatDateCompact(act.date);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:activity-${act.id}@27metas2027.app`);
      lines.push(`DTSTAMP:${nowStamp}`);
      if (act.time) {
        const tm = formatTimeCompact(act.time);
        lines.push(`DTSTART:${dt}T${tm}`);
        lines.push('DURATION:PT30M');
      } else {
        lines.push(`DTSTART;VALUE=DATE:${dt}`);
      }
      lines.push(`SUMMARY:${sanitize(act.title)}`);
      lines.push(
        `DESCRIPTION:${sanitize(
          parentGoal ? `Atividade vinculada à meta: ${parentGoal.title}` : 'Atividade do Calendário 2027'
        )}`
      );
      if (act.reminderEnabled) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${sanitize(`Hora da atividade: ${act.title}`)}`);
        lines.push(act.time ? 'TRIGGER:-PT15M' : 'TRIGGER:PT0M');
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadICSFile(
  goals: Goal[],
  activities: Activity[],
  notifications?: NotificationSettings
): void {
  const ics = buildICSExport(goals, activities, notifications);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = '27-metas-para-2027-lembretes.ics';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Evaluates due activities, overdue activities, upcoming goal deadlines, and custom scheduled reminders.
 */
export function computeActiveReminders(
  state: AppState,
  referenceDateISO: string // YYYY-MM-DD in 2027 or today
): ActiveReminderAlert[] {
  if (!state.notifications.masterEnabled) return [];

  const alerts: ActiveReminderAlert[] = [];
  const now = new Date();
  const todayRealISO = toLocalISODate(now);
  const refTime = new Date(referenceDateISO + 'T12:00:00').getTime();

  const isSnoozed = (key: string) => {
    const until = state.snoozedReminders[key];
    if (!until) return false;
    return new Date(until).getTime() > now.getTime();
  };

  // 0. Custom scheduled reminders due today (either real today or 2027 ref date)
  state.notifications.scheduledReminders
    .filter((r) => r.enabled && (r.date === todayRealISO || r.date === referenceDateISO))
    .forEach((r) => {
      const key = `scheduled-${r.id}`;
      if (state.dismissedReminderIds.includes(key) || isSnoozed(key)) return;
      alerts.push({
        id: key,
        kind: 'routine',
        title: r.title,
        subtitle: r.note || `Lembrete agendado · ${formatShortDateBR(r.date)} às ${r.time}`,
        timeLabel: r.time,
      });
    });

  // 1. Overdue activities
  if (state.notifications.overdueAlertsEnabled) {
    state.activities
      .filter((a) => a.status === 'pendente' && a.date < referenceDateISO)
      .slice(0, 4)
      .forEach((act) => {
        const key = `overdue-${act.id}`;
        if (state.dismissedReminderIds.includes(key) || isSnoozed(key)) return;
        const goal = state.goals.find((g) => g.id === act.goalId);
        alerts.push({
          id: key,
          kind: 'overdue',
          title: `Atividade atrasada: ${act.title}`,
          subtitle: goal
            ? `Meta #${goal.slotNumber} · ${goal.title} · prevista para ${formatShortDateBR(act.date)}`
            : `Prevista para ${formatShortDateBR(act.date)}`,
          timeLabel: act.time,
          activityId: act.id,
          goalId: act.goalId || undefined,
        });
      });
  }

  // 2. Activities scheduled for referenceDateISO with reminder enabled
  state.activities
    .filter((a) => a.status === 'pendente' && a.date === referenceDateISO && a.reminderEnabled)
    .forEach((act) => {
      const key = `act-${act.id}`;
      if (state.dismissedReminderIds.includes(key) || isSnoozed(key)) return;
      const goal = state.goals.find((g) => g.id === act.goalId);
      alerts.push({
        id: key,
        kind: 'activity',
        title: act.title,
        subtitle: goal ? `Lembrete · Meta #${goal.slotNumber} (${goal.title})` : 'Lembrete de atividade',
        timeLabel: act.reminderTime || act.time || state.notifications.dailyTime,
        activityId: act.id,
        goalId: act.goalId || undefined,
      });
    });

  // 3. Upcoming goal deadlines
  if (state.notifications.deadlineAlertsEnabled) {
    const windowMs = state.notifications.deadlineDaysBefore * 24 * 60 * 60 * 1000;
    state.goals.forEach((goal) => {
      if (!goal.deadline || goal.completedAt || !goal.reminder.enabled) return;
      const deadlineTime = new Date(goal.deadline + 'T12:00:00').getTime();
      const diff = deadlineTime - refTime;
      if (diff >= 0 && diff <= windowMs) {
        const key = `deadline-${goal.id}-${goal.deadline}`;
        if (state.dismissedReminderIds.includes(key) || isSnoozed(key)) return;
        const daysLeft = Math.round(diff / (24 * 60 * 60 * 1000));
        alerts.push({
          id: key,
          kind: 'deadline',
          title: `Prazo próximo: ${goal.title}`,
          subtitle:
            daysLeft === 0
              ? `Vence hoje (${formatShortDateBR(goal.deadline)})`
              : `Faltam ${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'} (${formatShortDateBR(goal.deadline)})`,
          goalId: goal.id,
        });
      }
    });
  }

  return alerts;
}

export function formatShortDateBR(isoDate: string): string {
  if (!isoDate || !isoDate.includes('-')) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}
