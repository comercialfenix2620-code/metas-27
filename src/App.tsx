import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookHeart,
  Calendar as CalendarIcon,
  Home,
  Settings,
  Target,
  WifiOff,
} from 'lucide-react';
import {
  ActiveReminderAlert,
  Activity,
  AppState,
  DailyVerse,
  FaithEntry,
  Goal,
  GOAL_CATEGORIES,
  GoalProgressEntry,
  GoalReminder,
  NotificationSettings,
  TabId,
  UserProfile,
} from './types';
import { getLocalTodayISO } from './utils/goalProgress';
import type { ProgressLogPayload } from './components/ProgressLogModal';
import {
  createInitialAppState,
  OFFICIAL_SKY_BG,
} from './data/initialData';
import {
  getCurrent2027DayOfYear,
  getToday2027ISO,
  getVerseByDayOfYear,
} from './data/verses2027';
import {
  loadAppState,
  loadNotificationPrefsFromIDB,
  requestDurableStorage,
  saveAppState,
  syncAchievements,
} from './utils/storage';
import {
  collectDueRemindersNow,
  computeActiveReminders,
  markReminderFired,
  notifyServiceWorkerTagDelivered,
  sendLocalNotification,
  syncRemindersToBackgroundSW,
} from './utils/notifications';
import { getActivePushSubscription, syncSchedulesToPushServer } from './utils/pushClient';
import { playSoundPreview } from './utils/soundEngine';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { HomeView } from './components/HomeView';
import { GoalsSubView, GoalsView } from './components/GoalsView';
import { Calendar2027 } from './components/Calendar2027';
import { FaithView } from './components/FaithView';
import { SettingsView } from './components/SettingsView';
import { CelebrationModal } from './components/CelebrationModal';

const NAV_TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] =
  [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'metas', label: 'Minhas metas', icon: Target },
    { id: 'calendario', label: 'Calendário', icon: CalendarIcon },
    { id: 'fe', label: 'Minha fé', icon: BookHeart },
    { id: 'configuracoes', label: 'Configurações', icon: Settings },
  ];

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeTab, setActiveTab] = useState<TabId>('inicio');
  const [selectedMonth, setSelectedMonth] = useState<number>(0); // Janeiro 2027
  const [goalsSubView, setGoalsSubView] = useState<GoalsSubView>('lista');
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [goalUndoMap, setGoalUndoMap] = useState<
    Record<string, { label: string; previousGoal: Goal }>
  >({});

  const isOnline = useOnlineStatus();

  const todayDayOfYear = useMemo(() => getCurrent2027DayOfYear(), []);
  const todayVerse = useMemo(() => getVerseByDayOfYear(todayDayOfYear), [todayDayOfYear]);
  const referenceDate2027 = useMemo(() => getToday2027ISO(), []);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Helper to update state, sync achievements & persist automatically
  const commitState = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const updated = updater(prev);
      const { nextState, newlyUnlocked27 } = syncAchievements(updated);
      saveAppState(nextState);
      if (newlyUnlocked27) {
        window.setTimeout(() => setShowCelebration(true), 250);
      }
      return nextState;
    });
  }, []);

  const activeReminders = useMemo(
    () => computeActiveReminders(state, referenceDate2027),
    [state, referenceDate2027]
  );

  // Deep-link to a specific goal when opened from a system/push notification (?goal=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const goalParam = params.get('goal');
    if (goalParam) {
      setActiveTab('metas');
      setGoalsSubView('lista');
      setSelectedGoalId(goalParam);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Request durable storage on boot & hydrate notification prefs from IndexedDB if localStorage was wiped
  useEffect(() => {
    void requestDurableStorage();
    if (!localStorage.getItem('metas_27_notif_prefs_v1')) {
      void loadNotificationPrefsFromIDB().then((restored) => {
        if (restored) {
          commitState((prev) => ({ ...prev, notifications: restored }));
        }
      });
    }
  }, [commitState]);

  // Listen for Service Worker messages when tapping a notification or receiving a live push
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as
        | {
            type?: string;
            goalId?: string | null;
            soundId?: string | null;
            title?: string;
            silent?: boolean;
            fireKey?: string;
            tag?: string;
            isTest?: boolean;
          }
        | undefined;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'OPEN_GOAL' && msg.goalId) {
        setActiveTab('metas');
        setGoalsSubView('lista');
        setSelectedGoalId(msg.goalId);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (msg.type === 'PUSH_RECEIVED') {
        // Record canonical fireKey immediately so foreground timer never duplicates this push
        if (msg.fireKey) markReminderFired(msg.fireKey);
        if (msg.tag && msg.tag !== msg.fireKey) markReminderFired(msg.tag);

        if (msg.title) {
          showToast(msg.title);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [state.notifications.soundPreferences, showToast]);

  // Keep Service Worker background store AND Express Web Push server synced
  useEffect(() => {
    void syncRemindersToBackgroundSW(state);
    void syncSchedulesToPushServer(state);
  }, [state.goals, state.activities, state.notifications]);

  // Real-time foreground scheduler with strict deduplication against Server Web Push
  useEffect(() => {
    if (!state.notifications.masterEnabled) return;

    const runCheck = async () => {
      const now = new Date();
      const due = collectDueRemindersNow(state, now);
      if (due.length === 0) return;

      // If Web Push is actively subscribed and online, give Server Push first 25s of the minute so it fires once without duplicates
      if (navigator.onLine && now.getSeconds() < 25) {
        const sub = await getActivePushSubscription();
        if (sub) return;
      }

      const sp = state.notifications.soundPreferences;
      const volume = sp.volume ?? 0.85;

      due.forEach((item) => {
        markReminderFired(item.fireKey);
        notifyServiceWorkerTagDelivered(item.tag);

        const isSilent =
          sp.silentMode || !sp.soundsEnabled || item.soundId === 'silencioso';
        const isVisible = document.visibilityState === 'visible';

        if (isVisible && !isSilent) {
          void playSoundPreview(item.soundId, volume);
        }

        // If visible and playing custom audio, keep OS banner silent to avoid double audio; if minimized, let OS chime
        void sendLocalNotification(item.title, item.body, {
          tag: item.tag,
          silent: isSilent || isVisible,
          requireInteraction: true,
          goalId: item.goalId,
        });
        showToast(`${item.title}`);
      });
    };

    void runCheck();
    const timer = window.setInterval(() => void runCheck(), 15_000);
    return () => window.clearInterval(timer);
  }, [state, showToast]);

  // Handlers
  const handleNavigateTab = useCallback(
    (tab: TabId, opts?: { goalId?: string; goalsSubView?: GoalsSubView }) => {
      setActiveTab(tab);
      if (opts?.goalsSubView) setGoalsSubView(opts.goalsSubView);
      if (opts?.goalId) {
        setSelectedGoalId(opts.goalId);
        setGoalsSubView('lista');
      } else if (tab !== 'metas') {
        setSelectedGoalId(null);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleSaveGoal = useCallback(
    (goalData: Omit<Goal, 'id' | 'createdAt'>, existingId?: string) => {
      commitState((prev) => {
        const nextCustomCategories =
          !GOAL_CATEGORIES.includes(goalData.category) &&
          !prev.customCategories.includes(goalData.category)
            ? [...prev.customCategories, goalData.category]
            : prev.customCategories;

        if (existingId) {
          return {
            ...prev,
            customCategories: nextCustomCategories,
            goals: prev.goals.map((g) => (g.id === existingId ? { ...g, ...goalData } : g)),
          };
        }
        const newGoal: Goal = {
          ...goalData,
          id: `goal-${Date.now()}`,
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          customCategories: nextCustomCategories,
          goals: [...prev.goals, newGoal],
        };
      });
      showToast(existingId ? 'Meta atualizada com sucesso.' : 'Nova meta cadastrada para 2027!');
    },
    [commitState, showToast]
  );

  const handleDeleteGoal = useCallback(
    (goalId: string) => {
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.filter((g) => g.id !== goalId),
        activities: prev.activities.filter((a) => a.goalId !== goalId),
      }));
      showToast('Meta excluída e espaço liberado.');
    },
    [commitState, showToast]
  );

  const handleReorderGoalSlot = useCallback(
    (goalId: string, direction: 'up' | 'down') => {
      commitState((prev) => {
        const target = prev.goals.find((g) => g.id === goalId);
        if (!target) return prev;
        const desiredSlot = direction === 'up' ? target.slotNumber - 1 : target.slotNumber + 1;
        if (desiredSlot < 1 || desiredSlot > 27) return prev;

        const occupant = prev.goals.find((g) => g.slotNumber === desiredSlot);
        return {
          ...prev,
          goals: prev.goals.map((g) => {
            if (g.id === target.id) return { ...g, slotNumber: desiredSlot };
            if (occupant && g.id === occupant.id) return { ...g, slotNumber: target.slotNumber };
            return g;
          }),
        };
      });
    },
    [commitState]
  );

  const handleToggleManualGoalComplete = useCallback(
    (goalId: string) => {
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goalId ? { ...g, manualCompleted: !g.manualCompleted, paused: false } : g
        ),
      }));
    },
    [commitState]
  );

  const saveUndoSnapshot = useCallback((goal: Goal, label: string) => {
    const cloned: Goal = JSON.parse(JSON.stringify(goal));
    setGoalUndoMap((prev) => ({
      ...prev,
      [goal.id]: { label, previousGoal: cloned },
    }));
  }, []);

  const handleLogGoalProgress = useCallback(
    (goalId: string, payload: ProgressLogPayload, editingEntryId?: string) => {
      const targetBefore = state.goals.find((g) => g.id === goalId);
      if (targetBefore) {
        saveUndoSnapshot(
          targetBefore,
          editingEntryId ? 'Edição de registro' : 'Registro de progresso'
        );
      }

      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const trackingType = g.tracking?.type || 'simples';
          const existingHistory = Array.isArray(g.progressHistory) ? g.progressHistory : [];
          const existingStages = Array.isArray(g.stages) ? g.stages : [];
          const nowISO = new Date().toISOString();

          if (editingEntryId) {
            return {
              ...g,
              manualCompleted: false,
              progressHistory: existingHistory.map((entry) =>
                entry.id === editingEntryId
                  ? {
                      ...entry,
                      date: payload.date,
                      amount: payload.amount !== undefined ? payload.amount : entry.amount,
                      mode: payload.mode !== undefined ? payload.mode : entry.mode,
                      note: payload.note,
                      updatedAt: nowISO,
                    }
                  : entry
              ),
            };
          }

          if (trackingType === 'etapas') {
            let nextStages = existingStages;
            let stageId = payload.stageId;
            let stageTitle = payload.stageTitle;

            if (payload.newStageTitle) {
              const newId = `stage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              stageId = newId;
              stageTitle = payload.newStageTitle;
              nextStages = [
                ...existingStages,
                {
                  id: newId,
                  title: payload.newStageTitle,
                  completed: true,
                  completedAt: `${payload.date}T12:00:00.000Z`,
                  note: payload.note,
                },
              ];
            } else if (payload.stageId) {
              const targetCompleted = payload.toggleStageCompleted ?? true;
              nextStages = existingStages.map((s) =>
                s.id === payload.stageId
                  ? {
                      ...s,
                      completed: targetCompleted,
                      completedAt: targetCompleted ? `${payload.date}T12:00:00.000Z` : undefined,
                      note: payload.note || s.note,
                    }
                  : s
              );
            }

            const newEntry: GoalProgressEntry = {
              id: `prog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              date: payload.date,
              createdAt: nowISO,
              stageId,
              stageTitle,
              note: payload.note,
              trackingTypeSnapshot: 'etapas',
            };

            return {
              ...g,
              manualCompleted: false,
              paused: false,
              stages: nextStages,
              progressHistory: [...existingHistory, newEntry],
            };
          }

          const newEntry: GoalProgressEntry = {
            id: `prog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: payload.date,
            createdAt: nowISO,
            amount: payload.amount,
            mode: payload.mode,
            note: payload.note,
            trackingTypeSnapshot: trackingType,
          };

          return {
            ...g,
            manualCompleted: false,
            paused: false,
            progressHistory: [...existingHistory, newEntry],
          };
        }),
      }));

      showToast(
        editingEntryId ? 'Registro atualizado no histórico.' : 'Progresso registrado com sucesso!'
      );
    },
    [state.goals, saveUndoSnapshot, commitState, showToast]
  );

  const handleDeleteGoalProgressEntry = useCallback(
    (goalId: string, entryId: string) => {
      const targetBefore = state.goals.find((g) => g.id === goalId);
      if (targetBefore) {
        saveUndoSnapshot(targetBefore, 'Exclusão de registro');
      }

      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          return {
            ...g,
            manualCompleted: false,
            progressHistory: (g.progressHistory || []).filter((e) => e.id !== entryId),
          };
        }),
      }));
      showToast('Registro excluído. Você pode desfazer esta ação.');
    },
    [state.goals, saveUndoSnapshot, commitState, showToast]
  );

  const handleToggleGoalStage = useCallback(
    (goalId: string, stageId: string) => {
      const targetBefore = state.goals.find((g) => g.id === goalId);
      if (targetBefore) {
        saveUndoSnapshot(targetBefore, 'Atualização de etapa');
      }

      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const stages = g.stages || [];
          const stage = stages.find((s) => s.id === stageId);
          if (!stage) return g;
          const nextCompleted = !stage.completed;
          const nowISO = new Date().toISOString();
          const nextStages = stages.map((s) =>
            s.id === stageId
              ? {
                  ...s,
                  completed: nextCompleted,
                  completedAt: nextCompleted ? nowISO : undefined,
                }
              : s
          );
          const nextHistory = nextCompleted
            ? [
                ...(g.progressHistory || []),
                {
                  id: `prog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  date: getLocalTodayISO(),
                  createdAt: nowISO,
                  stageId: stage.id,
                  stageTitle: stage.title,
                  note: 'Etapa marcada como concluída',
                  trackingTypeSnapshot: 'etapas' as const,
                },
              ]
            : g.progressHistory || [];

          return {
            ...g,
            manualCompleted: false,
            paused: nextCompleted ? false : g.paused,
            stages: nextStages,
            progressHistory: nextHistory,
          };
        }),
      }));
    },
    [state.goals, saveUndoSnapshot, commitState]
  );

  const handleAddGoalStage = useCallback(
    (goalId: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const targetBefore = state.goals.find((g) => g.id === goalId);
      if (targetBefore) {
        saveUndoSnapshot(targetBefore, 'Nova etapa');
      }
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          return {
            ...g,
            stages: [
              ...(g.stages || []),
              {
                id: `stage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                title: clean,
                completed: false,
              },
            ],
          };
        }),
      }));
      showToast('Etapa adicionada à meta.');
    },
    [state.goals, saveUndoSnapshot, commitState, showToast]
  );

  const handleDeleteGoalStage = useCallback(
    (goalId: string, stageId: string) => {
      const targetBefore = state.goals.find((g) => g.id === goalId);
      if (targetBefore) {
        saveUndoSnapshot(targetBefore, 'Remoção de etapa');
      }
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          return {
            ...g,
            stages: (g.stages || []).filter((s) => s.id !== stageId),
          };
        }),
      }));
      showToast('Etapa removida. Você pode desfazer.');
    },
    [state.goals, saveUndoSnapshot, commitState, showToast]
  );

  const handleToggleGoalPaused = useCallback(
    (goalId: string) => {
      const target = state.goals.find((g) => g.id === goalId);
      const nextPaused = !target?.paused;
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => (g.id === goalId ? { ...g, paused: !g.paused } : g)),
      }));
      showToast(nextPaused ? 'Meta pausada.' : 'Meta retomada.');
    },
    [state.goals, commitState, showToast]
  );

  const handleUndoGoalAction = useCallback(
    (goalId: string) => {
      const snapshot = goalUndoMap[goalId];
      if (!snapshot) return;
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => (g.id === goalId ? snapshot.previousGoal : g)),
      }));
      setGoalUndoMap((prev) => {
        const next = { ...prev };
        delete next[goalId];
        return next;
      });
      showToast('Última alteração desfeita.');
    },
    [goalUndoMap, commitState, showToast]
  );

  const handleAddActivity = useCallback(
    (activity: Omit<Activity, 'id' | 'createdAt' | 'completionHistory'>) => {
      commitState((prev) => {
        const newAct: Activity = {
          ...activity,
          id: `act-${Date.now()}`,
          completionHistory: [],
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          activities: [...prev.activities, newAct],
        };
      });
      showToast('Atividade adicionada ao seu planejamento de 2027.');
    },
    [commitState, showToast]
  );

  const handleToggleActivity = useCallback(
    (activityId: string) => {
      commitState((prev) => ({
        ...prev,
        activities: prev.activities.map((a) => {
          if (a.id !== activityId) return a;
          const nextStatus = a.status === 'concluida' ? 'pendente' : 'concluida';
          return {
            ...a,
            status: nextStatus,
            completionHistory:
              nextStatus === 'concluida'
                ? [...a.completionHistory, { completedAt: new Date().toISOString() }]
                : a.completionHistory,
          };
        }),
      }));
    },
    [commitState]
  );

  const handleDeleteActivity = useCallback(
    (activityId: string) => {
      commitState((prev) => ({
        ...prev,
        activities: prev.activities.filter((a) => a.id !== activityId),
      }));
      showToast('Atividade removida.');
    },
    [commitState, showToast]
  );

  const handleSnoozeReminder = useCallback(
    (alertId: string, minutes: number) => {
      const until = new Date(Date.now() + minutes * 60 * 1000).toISOString();
      commitState((prev) => ({
        ...prev,
        snoozedReminders: {
          ...prev.snoozedReminders,
          [alertId]: until,
        },
      }));
      showToast('Lembrete adiado por 1 hora.');
    },
    [commitState, showToast]
  );

  const handleCompleteFromReminder = useCallback(
    (alert: ActiveReminderAlert) => {
      if (alert.activityId) {
        handleToggleActivity(alert.activityId);
        showToast('Atividade concluída pelo lembrete!');
      }
    },
    [handleToggleActivity, showToast]
  );

  const handleToggleFavoriteVerse = useCallback(
    (dayOfYear: number) => {
      commitState((prev) => {
        const exists = prev.favoriteVerseDays.includes(dayOfYear);
        return {
          ...prev,
          favoriteVerseDays: exists
            ? prev.favoriteVerseDays.filter((d) => d !== dayOfYear)
            : [...prev.favoriteVerseDays, dayOfYear],
        };
      });
    },
    [commitState]
  );

  const handleRecordVerseViewed = useCallback(
    (dayOfYear: number) => {
      commitState((prev) => {
        const without = prev.viewedVerseDays.filter((d) => d !== dayOfYear);
        return {
          ...prev,
          viewedVerseDays: [...without, dayOfYear].slice(-40),
        };
      });
    },
    [commitState]
  );

  const handleShareVerse = useCallback(
    async (verse: DailyVerse) => {
      const shareText = `“${verse.text}”\n— ${verse.reference} (${verse.translation})\n\n27 METAS PARA 2027 🩵`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: `Versículo do dia · ${verse.reference}`,
            text: shareText,
          });
          return;
        }
        await navigator.clipboard.writeText(shareText);
        showToast('Versículo copiado para compartilhar!');
      } catch {
        showToast('Versículo pronto para compartilhar.');
      }
    },
    [showToast]
  );

  const handleAddFaithEntry = useCallback(
    (entry: Omit<FaithEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      commitState((prev) => ({
        ...prev,
        faithEntries: [
          {
            ...entry,
            id: `faith-${Date.now()}`,
            createdAt: now,
            updatedAt: now,
          },
          ...prev.faithEntries,
        ],
      }));
      showToast('Anotação salva com privacidade em Minha Fé.');
    },
    [commitState, showToast]
  );

  const handleUpdateFaithEntry = useCallback(
    (entryId: string, patch: Partial<FaithEntry>) => {
      commitState((prev) => ({
        ...prev,
        faithEntries: prev.faithEntries.map((e) =>
          e.id === entryId ? { ...e, ...patch, updatedAt: new Date().toISOString() } : e
        ),
      }));
    },
    [commitState]
  );

  const handleDeleteFaithEntry = useCallback(
    (entryId: string) => {
      commitState((prev) => ({
        ...prev,
        faithEntries: prev.faithEntries.filter((e) => e.id !== entryId),
      }));
      showToast('Anotação removida.');
    },
    [commitState, showToast]
  );

  const handleUpdateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      commitState((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch },
      }));
    },
    [commitState]
  );

  const handleUpdateNotifications = useCallback(
    (patch: Partial<NotificationSettings>) => {
      commitState((prev) => ({
        ...prev,
        notifications: { ...prev.notifications, ...patch },
      }));
    },
    [commitState]
  );

  const handleUpdateGoalReminder = useCallback(
    (goalId: string, patch: Partial<GoalReminder>) => {
      commitState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goalId ? { ...g, reminder: { ...g.reminder, ...patch } } : g
        ),
      }));
    },
    [commitState]
  );

  const handleRestoreBackup = useCallback(
    (restored: AppState) => {
      commitState(() => restored);
    },
    [commitState]
  );

  const handleResetApp = useCallback(() => {
    commitState(() => createInitialAppState());
  }, [commitState]);

  return (
    <div className="relative min-h-dvh w-full text-[#0F2D3E]">
      {/* Official Exclusive Background Photograph — preserved identically with zero filters or color modifications */}
      <div className="fixed inset-0 -z-20 overflow-hidden bg-[#8ACCE0]" aria-hidden="true">
        <img
          src={OFFICIAL_SKY_BG}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center"
        />
      </div>

      {/* Main Responsive Content Container (mobile-first ergonomic, full spacious desktop presence) */}
      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-safe pt-5 sm:pt-8 pb-28 sm:pb-32">
        {activeTab === 'inicio' && (
          <HomeView
            state={state}
            todayVerse={todayVerse}
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
            activeReminders={activeReminders}
            onToggleFavoriteVerse={handleToggleFavoriteVerse}
            onShareVerse={handleShareVerse}
            onToggleActivity={handleToggleActivity}
            onAddActivity={handleAddActivity}
            onDeleteActivity={handleDeleteActivity}
            onSnoozeReminder={handleSnoozeReminder}
            onCompleteFromReminder={handleCompleteFromReminder}
            onNavigateTab={handleNavigateTab}
          />
        )}

        {activeTab === 'metas' && (
          <GoalsView
            state={state}
            subView={goalsSubView}
            onChangeSubView={setGoalsSubView}
            selectedGoalId={selectedGoalId}
            onSelectGoalId={setSelectedGoalId}
            onSaveGoal={handleSaveGoal}
            onDeleteGoal={handleDeleteGoal}
            onReorderGoalSlot={handleReorderGoalSlot}
            onToggleManualGoalComplete={handleToggleManualGoalComplete}
            onLogGoalProgress={handleLogGoalProgress}
            onDeleteGoalProgressEntry={handleDeleteGoalProgressEntry}
            onToggleGoalStage={handleToggleGoalStage}
            onAddGoalStage={handleAddGoalStage}
            onDeleteGoalStage={handleDeleteGoalStage}
            onToggleGoalPaused={handleToggleGoalPaused}
            goalUndoMap={goalUndoMap}
            onUndoGoalAction={handleUndoGoalAction}
            onAddActivity={handleAddActivity}
            onToggleActivity={handleToggleActivity}
            onDeleteActivity={handleDeleteActivity}
            onReplayCelebration={() => setShowCelebration(true)}
          />
        )}

        {activeTab === 'calendario' && (
          <div className="space-y-5 animate-settle">
            <header>
              <h1 className="font-display text-4xl sm:text-[42px] font-semibold text-[#0B3B52] sky-heading-light leading-tight">
                Calendário 2027
              </h1>
              <p className="text-sm text-[#144B65] sky-heading-light mt-0.5">
                Organize suas atividades, prazos e lembretes de janeiro a dezembro
              </p>
            </header>

            <Calendar2027
              goals={state.goals}
              activities={state.activities}
              selectedMonth={selectedMonth}
              onChangeMonth={setSelectedMonth}
              onToggleActivity={handleToggleActivity}
              onAddActivity={handleAddActivity}
              onDeleteActivity={handleDeleteActivity}
              onSelectGoal={(goalId) => handleNavigateTab('metas', { goalId })}
            />
          </div>
        )}

        {activeTab === 'fe' && (
          <FaithView
            state={state}
            onAddEntry={handleAddFaithEntry}
            onUpdateEntry={handleUpdateFaithEntry}
            onDeleteEntry={handleDeleteFaithEntry}
            onToggleFavoriteVerse={handleToggleFavoriteVerse}
            onRecordVerseViewed={handleRecordVerseViewed}
            onShareVerse={handleShareVerse}
          />
        )}

        {activeTab === 'configuracoes' && (
          <SettingsView
            state={state}
            onUpdateProfile={handleUpdateProfile}
            onUpdateNotifications={handleUpdateNotifications}
            onUpdateGoalReminder={handleUpdateGoalReminder}
            onRestoreBackup={handleRestoreBackup}
            onResetApp={handleResetApp}
            onShowToast={showToast}
            onNavigateTab={handleNavigateTab}
          />
        )}
      </main>

      {/* Offline Banner (only shown when offline) */}
      {!isOnline && (
        <div
          role="status"
          className="fixed top-4 right-4 z-50 px-3.5 py-2 rounded-2xl bg-[#0F2D3E]/90 text-white text-xs font-medium inline-flex items-center gap-2 shadow-lg backdrop-blur-md"
        >
          <WifiOff className="w-3.5 h-3.5" />
          Modo offline ativo · Dados salvos localmente
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#0F2D3E]/92 text-white text-xs font-medium shadow-xl backdrop-blur-md whitespace-nowrap max-w-[92vw] truncate animate-settle"
        >
          {toast}
        </div>
      )}

      {/* Fixed 5-Tab Bottom Navigation Bar (iPhone thumb zone & spacious floating bar on desktop) */}
      <nav
        aria-label="Navegação principal"
        className="fixed bottom-0 left-0 right-0 z-40 sky-nav-glass pb-safe lg:bottom-4 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-[680px] lg:rounded-3xl lg:border lg:border-white/90 lg:pb-0"
      >
        <div className="grid grid-cols-5 items-center h-16 max-w-6xl mx-auto px-1 sm:px-2">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavigateTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-2xl transition-colors ${
                  isActive ? 'text-[#0E7490]' : 'text-[#557B8E] hover:text-[#1D4B61]'
                }`}
              >
                <Icon className={`w-[21px] h-[21px] ${isActive ? 'stroke-[2.2]' : 'stroke-[1.75]'}`} />
                <span
                  className={`text-[10px] sm:text-[11px] leading-none whitespace-nowrap tracking-tight ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Special Celebration Modal when all 27 goals are completed */}
      {showCelebration && (
        <CelebrationModal
          userName={state.profile.name}
          onClose={() => setShowCelebration(false)}
        />
      )}
    </div>
  );
}
