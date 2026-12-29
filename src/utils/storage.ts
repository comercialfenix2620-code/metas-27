import { Activity, AppState, Goal, NotificationChannelKey } from '../types';
import { createInitialAppState, MILESTONES } from '../data/initialData';
import { normalizeSoundId } from './soundEngine';

const STORAGE_KEY = 'metas_27_para_2027_state_v2';
const NOTIF_PREFS_KEY = 'metas_27_notif_prefs_v1';
const PREFS_DB_NAME = 'metas2027_persistent_prefs_db';
const PREFS_STORE_NAME = 'prefs';

function openPrefsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PREFS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PREFS_STORE_NAME)) {
        db.createObjectStore(PREFS_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function mirrorNotificationPrefsToIDB(notifications: AppState['notifications']): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const db = await openPrefsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PREFS_STORE_NAME, 'readwrite');
      tx.objectStore(PREFS_STORE_NAME).put({
        key: 'notifications',
        value: notifications,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Graceful fallback when IndexedDB is restricted
  }
}

export async function requestDurableStorage(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // Optional browser capability
  }
}

export async function loadNotificationPrefsFromIDB(): Promise<AppState['notifications'] | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  try {
    const db = await openPrefsDb();
    const record = await new Promise<{ value?: Partial<AppState['notifications']> } | undefined>(
      (resolve) => {
        const tx = db.transaction(PREFS_STORE_NAME, 'readonly');
        const req = tx.objectStore(PREFS_STORE_NAME).get('notifications');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      }
    );
    if (!record?.value) return null;
    const defaults = createInitialAppState();
    return sanitizeNotificationSettings(record.value, defaults.notifications);
  } catch {
    return null;
  }
}

function sanitizeNotificationSettings(
  incoming: Partial<AppState['notifications']> | undefined,
  defaults: AppState['notifications']
): AppState['notifications'] {
  const incomingSound = incoming?.soundPreferences;

  const rawChannels = {
    ...defaults.soundPreferences.channelSounds,
    ...(incomingSound?.channelSounds || {}),
  };

  const normalizedChannels = {} as Record<NotificationChannelKey, string>;
  (Object.keys(defaults.soundPreferences.channelSounds) as NotificationChannelKey[]).forEach(
    (key) => {
      normalizedChannels[key] = normalizeSoundId(rawChannels[key]);
    }
  );

  const rawVolume = incomingSound?.volume;
  const volume =
    typeof rawVolume === 'number' && !Number.isNaN(rawVolume)
      ? Math.max(0.1, Math.min(1, rawVolume))
      : defaults.soundPreferences.volume;

  const scheduledReminders = Array.isArray(incoming?.scheduledReminders)
    ? incoming.scheduledReminders.map((r) => ({
        ...r,
        soundId: normalizeSoundId(r.soundId),
      }))
    : [];

  const rawDailyDate = incoming?.dailyDate ?? defaults.dailyDate;
  const dailyDate = rawDailyDate === '2027-01-01' ? '' : rawDailyDate;

  return {
    ...defaults,
    ...(incoming || {}),
    dailyDate,
    scheduledReminders,
    soundPreferences: {
      soundsEnabled:
        typeof incomingSound?.soundsEnabled === 'boolean'
          ? incomingSound.soundsEnabled
          : defaults.soundPreferences.soundsEnabled,
      silentMode:
        typeof incomingSound?.silentMode === 'boolean'
          ? incomingSound.silentMode
          : defaults.soundPreferences.silentMode,
      volume,
      defaultSoundId: normalizeSoundId(
        incomingSound?.defaultSoundId || defaults.soundPreferences.defaultSoundId
      ),
      channelSounds: normalizedChannels,
    },
  };
}

export function loadAppState(): AppState {
  try {
    const defaults = createInitialAppState();
    const raw = localStorage.getItem(STORAGE_KEY);
    const rawNotifBackup = localStorage.getItem(NOTIF_PREFS_KEY);
    const parsedNotifBackup = rawNotifBackup
      ? (JSON.parse(rawNotifBackup) as Partial<AppState['notifications']>)
      : undefined;

    if (!raw) {
      const initial: AppState = {
        ...defaults,
        notifications: parsedNotifBackup
          ? sanitizeNotificationSettings(parsedNotifBackup, defaults.notifications)
          : defaults.notifications,
      };
      saveAppState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const notifications = sanitizeNotificationSettings(
      parsed.notifications || parsedNotifBackup,
      defaults.notifications
    );

    const goals: Goal[] = Array.isArray(parsed.goals)
      ? parsed.goals.map((g) => ({
          ...g,
          reminder: {
            ...g.reminder,
            soundId: g.reminder?.soundId ? normalizeSoundId(g.reminder.soundId) : undefined,
          },
        }))
      : defaults.goals;

    return {
      ...defaults,
      ...parsed,
      profile: { ...defaults.profile, ...(parsed.profile || {}) },
      notifications,
      goals,
      customCategories: Array.isArray(parsed.customCategories)
        ? parsed.customCategories
        : defaults.customCategories,
      activities: Array.isArray(parsed.activities) ? parsed.activities : defaults.activities,
      favoriteVerseDays: Array.isArray(parsed.favoriteVerseDays)
        ? parsed.favoriteVerseDays
        : defaults.favoriteVerseDays,
      viewedVerseDays: Array.isArray(parsed.viewedVerseDays)
        ? parsed.viewedVerseDays
        : defaults.viewedVerseDays,
      faithEntries: Array.isArray(parsed.faithEntries) ? parsed.faithEntries : defaults.faithEntries,
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : defaults.achievements,
      dismissedReminderIds: Array.isArray(parsed.dismissedReminderIds)
        ? parsed.dismissedReminderIds
        : [],
      snoozedReminders: parsed.snoozedReminders || {},
    };
  } catch {
    return createInitialAppState();
  }
}

export function saveAppState(state: AppState): void {
  // Always persist lightweight notification & sound preferences separately so quota pressure on goal photos never drops them
  try {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(state.notifications));
  } catch {
    // ignore
  }
  void mirrorNotificationPrefsToIDB(state.notifications);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Handle storage quota gracefully
  }
}

export function getGoalProgress(goal: Goal, activities: Activity[]): {
  percent: number;
  completedCount: number;
  totalCount: number;
  status: 'concluida' | 'em_andamento' | 'pendente';
} {
  const goalActivities = activities.filter((a) => a.goalId === goal.id);
  const totalCount = goalActivities.length;
  const completedCount = goalActivities.filter((a) => a.status === 'concluida').length;

  if (totalCount === 0) {
    if (goal.manualCompleted) {
      return { percent: 100, completedCount: 0, totalCount: 0, status: 'concluida' };
    }
    return { percent: 0, completedCount: 0, totalCount: 0, status: 'pendente' };
  }

  const percent = Math.round((completedCount / totalCount) * 100);
  if (percent === 100 || goal.manualCompleted) {
    return { percent: 100, completedCount, totalCount, status: 'concluida' };
  }
  if (completedCount > 0) {
    return { percent, completedCount, totalCount, status: 'em_andamento' };
  }
  return { percent: 0, completedCount, totalCount, status: 'pendente' };
}

export function getOverallMetrics(goals: Goal[], activities: Activity[]) {
  let completedGoals = 0;
  let inProgressGoals = 0;
  let pendingGoals = 0;
  let progressSum = 0;

  goals.forEach((goal) => {
    const info = getGoalProgress(goal, activities);
    progressSum += info.percent;
    if (info.status === 'concluida') completedGoals += 1;
    else if (info.status === 'em_andamento') inProgressGoals += 1;
    else pendingGoals += 1;
  });

  // Unfilled slots among the 27 count toward the 27-goal target context,
  // while overall progress percentage reflects real progress across registered goals
  // (or across 27 if user has filled all 27). Let's calculate based on active goals
  // when > 0 so Jhessica sees immediate, encouraging feedback as she completes activities!
  const overallPercent = goals.length > 0 ? Math.round(progressSum / goals.length) : 0;
  const annual27Percent = Math.round(progressSum / 27);

  return {
    totalRegistered: goals.length,
    emptySlots: Math.max(0, 27 - goals.length),
    completedGoals,
    inProgressGoals,
    pendingGoals,
    overallPercent,
    annual27Percent,
  };
}

export interface MonthlySummary {
  monthIndex: number; // 0..11
  totalActivities: number;
  completedActivities: number;
  pendingActivities: number;
  percent: number;
  goalBreakdowns: {
    goalId: string;
    slotNumber: number;
    title: string;
    category: string;
    completed: number;
    total: number;
    percent: number;
  }[];
}

export function getMonthlySummary(
  goals: Goal[],
  activities: Activity[],
  monthIndex: number // 0..11 for 2027
): MonthlySummary {
  const monthPrefix = `2027-${String(monthIndex + 1).padStart(2, '0')}`;
  const monthActivities = activities.filter((a) => a.date.startsWith(monthPrefix));
  const totalActivities = monthActivities.length;
  const completedActivities = monthActivities.filter((a) => a.status === 'concluida').length;
  const pendingActivities = totalActivities - completedActivities;
  const percent = totalActivities > 0 ? Math.round((completedActivities / totalActivities) * 100) : 0;

  const goalBreakdowns = goals
    .map((goal) => {
      const gActs = monthActivities.filter((a) => a.goalId === goal.id);
      const completed = gActs.filter((a) => a.status === 'concluida').length;
      const total = gActs.length;
      return {
        goalId: goal.id,
        slotNumber: goal.slotNumber,
        title: goal.title,
        category: goal.category,
        completed,
        total,
        percent: total > 0 ? Math.round((completed / total) * 100) : getGoalProgress(goal, activities).percent,
      };
    })
    .sort((a, b) => a.slotNumber - b.slotNumber);

  return {
    monthIndex,
    totalActivities,
    completedActivities,
    pendingActivities,
    percent,
    goalBreakdowns,
  };
}

export function syncAchievements(state: AppState): { nextState: AppState; newlyUnlocked27: boolean } {
  const { completedGoals } = getOverallMetrics(state.goals, state.activities);
  const nowISO = new Date().toISOString();
  let newlyUnlocked27 = false;

  const updatedAchievements = MILESTONES.map((m) => {
    const existing = state.achievements.find((a) => a.milestone === m.count);
    if (completedGoals >= m.count) {
      if (!existing?.unlockedAt && m.count === 27 && !state.celebrated27) {
        newlyUnlocked27 = true;
      }
      return {
        milestone: m.count,
        unlockedAt: existing?.unlockedAt || nowISO,
      };
    }
    return {
      milestone: m.count,
      unlockedAt: existing?.unlockedAt,
    };
  });

  // Also keep completedAt synced on goals
  const updatedGoals = state.goals.map((g) => {
    const p = getGoalProgress(g, state.activities);
    if (p.status === 'concluida' && !g.completedAt) {
      return { ...g, completedAt: nowISO };
    }
    if (p.status !== 'concluida' && g.completedAt) {
      return { ...g, completedAt: undefined };
    }
    return g;
  });

  return {
    nextState: {
      ...state,
      goals: updatedGoals,
      achievements: updatedAchievements,
      celebrated27: newlyUnlocked27 ? true : state.celebrated27,
    },
    newlyUnlocked27,
  };
}

export function exportBackupJSON(state: AppState): void {
  const payload = JSON.stringify(
    {
      app: '27 METAS PARA 2027',
      exportedAt: new Date().toISOString(),
      data: state,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup-27-metas-2027-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseBackupJSON(rawText: string): AppState | null {
  try {
    const parsed = JSON.parse(rawText);
    const candidate = parsed?.data ? parsed.data : parsed;
    if (!candidate || !Array.isArray(candidate.goals) || !Array.isArray(candidate.activities)) {
      return null;
    }
    const defaults = createInitialAppState();
    const notifications = sanitizeNotificationSettings(
      candidate.notifications,
      defaults.notifications
    );

    return {
      ...defaults,
      ...candidate,
      goals: candidate.goals.map((g: Goal) => ({
        ...g,
        reminder: {
          ...g.reminder,
          soundId: g.reminder?.soundId ? normalizeSoundId(g.reminder.soundId) : undefined,
        },
      })),
      customCategories: Array.isArray(candidate.customCategories)
        ? candidate.customCategories
        : [],
      profile: { ...defaults.profile, ...(candidate.profile || {}) },
      notifications,
    };
  } catch {
    return null;
  }
}

export function resizeUploadedImageToDataUrl(file: File, maxSize = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
