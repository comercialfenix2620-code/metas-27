import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  Calendar,
  CheckCircle2,
  Download,
  Info,
  Lock,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Share,
  ShieldCheck,
  Smartphone,
  Target,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import {
  AppState,
  GoalReminder,
  NotificationSettings,
  ReminderFrequency,
  ScheduledReminder,
  TabId,
  UserProfile,
} from '../types';
import { WEEKDAYS_SHORT_PT } from '../data/initialData';
import {
  downloadICSFile,
  formatShortDateBR,
  getBrowserNotificationPermission,
  sendLocalNotification,
} from '../utils/notifications';
import {
  fetchPushServerStatus,
  getActivePushSubscription,
  getPushEnvironmentInfo,
  PushServerStatus,
  sendServerTestPush,
  subscribeDeviceToWebPush,
  syncSchedulesToPushServer,
  unsubscribeDeviceFromWebPush,
} from '../utils/pushClient';
import { exportBackupJSON, parseBackupJSON } from '../utils/storage';
import {
  BUILT_IN_SOUNDS,
  DEFAULT_ALARM_SOUND_ID,
  getBuiltInSoundLabel,
  playSoundPreview,
} from '../utils/soundEngine';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { GoalsSubView } from './GoalsView';
import { NotificationSoundsSection } from './NotificationSoundsSection';

interface SettingsViewProps {
  state: AppState;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onUpdateNotifications: (patch: Partial<NotificationSettings>) => void;
  onUpdateGoalReminder: (goalId: string, patch: Partial<GoalReminder>) => void;
  onRestoreBackup: (restored: AppState) => void;
  onResetApp: () => void;
  onShowToast: (message: string) => void;
  onNavigateTab: (tab: TabId, opts?: { goalId?: string; goalsSubView?: GoalsSubView }) => void;
}

function getTodayLocalISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTimePlusMinutesHHMM(minutesAhead: number): string {
  const dt = new Date(Date.now() + minutesAhead * 60_000);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  state,
  onUpdateProfile,
  onUpdateNotifications,
  onUpdateGoalReminder,
  onRestoreBackup,
  onResetApp,
  onShowToast,
  onNavigateTab,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [notifPerm, setNotifPerm] = useState(() => getBrowserNotificationPermission());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushServerStatus, setPushServerStatus] = useState<PushServerStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [testingPush, setTestingPush] = useState(false);
  const [delayedCountdown, setDelayedCountdown] = useState<number>(0);

  const [nameInput, setNameInput] = useState(state.profile.name);
  const [themeInput, setThemeInput] = useState(state.profile.yearTheme);
  const [pinDraft, setPinDraft] = useState(state.profile.faithPin || '');
  const [confirmReset, setConfirmReset] = useState(false);

  // New custom scheduled reminder (defaults to today + 2 min so real push testing works immediately)
  const [newRemTitle, setNewRemTitle] = useState('');
  const [newRemDate, setNewRemDate] = useState(() => getTodayLocalISO());
  const [newRemTime, setNewRemTime] = useState(() => getTimePlusMinutesHHMM(2));
  const [newRemSound, setNewRemSound] = useState<string>(
    state.notifications.soundPreferences.channelSounds.outros || DEFAULT_ALARM_SOUND_ID
  );

  const restoreInputRef = useRef<HTMLInputElement>(null);
  const pushEnv = useMemo(() => getPushEnvironmentInfo(), []);

  const refreshPushAndPermissionStatus = async () => {
    setNotifPerm(getBrowserNotificationPermission());
    const [sub, srv] = await Promise.all([
      getActivePushSubscription(),
      fetchPushServerStatus(),
    ]);
    setPushSubscribed(Boolean(sub));
    setPushServerStatus(srv);
  };

  // Keep permission, SW Web Push subscription & server VAPID status synced
  useEffect(() => {
    void refreshPushAndPermissionStatus();
    const onFocus = () => void refreshPushAndPermissionStatus();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  // Countdown timer for the 15-second closed/locked-screen Web Push test
  useEffect(() => {
    if (delayedCountdown <= 0) return;
    const t = window.setTimeout(() => setDelayedCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [delayedCountdown]);

  const sp = state.notifications.soundPreferences;
  const currentVolume = sp.volume ?? 0.85;

  const allSoundOptions = useMemo(() => {
    const builtIn = BUILT_IN_SOUNDS.map((s) => ({
      id: s.id,
      label: s.name,
    }));
    return [...builtIn, { id: 'silencioso', label: 'Silencioso' }];
  }, []);

  const sortedGoals = useMemo(
    () => [...state.goals].sort((a, b) => a.slotNumber - b.slotNumber),
    [state.goals]
  );

  const activeGoalsReminderCount = sortedGoals.filter((g) => g.reminder.enabled).length;
  const activeScheduledCount = state.notifications.scheduledReminders.filter(
    (r) => r.enabled
  ).length;

  const permissionStatusMeta = useMemo(() => {
    if (notifPerm === 'granted') {
      return {
        label: 'Ativada',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        detail: pushSubscribed
          ? 'Permissão concedida e Web Push conectado em segundo plano.'
          : 'Permissão concedida no aparelho. Conecte o Web Push para receber com o app fechado.',
      };
    }
    if (notifPerm === 'denied') {
      return {
        label: 'Desativada',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
        detail:
          'Permissão bloqueada nas configurações do navegador ou do celular. Libere o site nos Ajustes para receber alertas.',
      };
    }
    if (notifPerm === 'unsupported') {
      return {
        label: 'Aguardando autorização',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        detail: pushEnv.requiresIOSHomeScreen
          ? 'No iPhone, adicione o app à Tela de Início pelo Safari e abra pelo ícone para ativar notificações push.'
          : 'Este navegador não suporta notificações push diretamente.',
      };
    }
    return {
      label: 'Aguardando autorização',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
      detail: 'Toque no botão abaixo para autorizar o envio de notificações neste dispositivo.',
    };
  }, [notifPerm, pushSubscribed, pushEnv.requiresIOSHomeScreen]);

  const handleActivateWebPush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await subscribeDeviceToWebPush({
        ...state,
        notifications: { ...state.notifications, masterEnabled: true },
      });
      setNotifPerm(getBrowserNotificationPermission());
      if (res.ok) {
        setPushSubscribed(true);
        onUpdateNotifications({ masterEnabled: true });
        setPushFeedback({
          type: 'success',
          text: `Web Push ativado com sucesso! ${res.scheduledCount ?? 0} lembrete(s) sincronizado(s) com o servidor para entrega em segundo plano.`,
        });
        onShowToast('Notificações Push ativadas no dispositivo!');
      } else {
        setPushFeedback({
          type: 'error',
          text: res.error || 'Não foi possível ativar notificações push.',
        });
        onShowToast(res.error || 'Não foi possível ativar notificações.');
      }
      await refreshPushAndPermissionStatus();
    } finally {
      setPushBusy(false);
    }
  };

  const handleToggleMasterNotifications = async () => {
    const nextEnabled = !state.notifications.masterEnabled;

    if (!nextEnabled) {
      onUpdateNotifications({ masterEnabled: false });
      if (pushSubscribed) {
        await unsubscribeDeviceFromWebPush();
        setPushSubscribed(false);
      }
      setPushFeedback({
        type: 'info',
        text: 'Todas as notificações e envios Push em segundo plano foram desativados.',
      });
      onShowToast('Todas as notificações foram desativadas.');
      return;
    }

    // Turning ON: request permission ONLY now, and respect denied/blocked permissions cleanly
    const currentPerm = getBrowserNotificationPermission();
    setNotifPerm(currentPerm);

    if (currentPerm === 'denied') {
      setPushFeedback({
        type: 'error',
        text: 'Permissão negada no dispositivo. Siga o passo a passo abaixo para liberar em Ajustes do iPhone ou nas permissões do navegador.',
      });
      onShowToast('Libere as notificações nos Ajustes do aparelho primeiro.');
      return;
    }

    if (pushEnv.requiresIOSHomeScreen) {
      onUpdateNotifications({ masterEnabled: true });
      setPushFeedback({
        type: 'info',
        text: 'Alertas internos ativados. Para receber notificações na tela bloqueada do iPhone (app fechado), adicione o app à Tela de Início pelo Safari e abra pelo ícone.',
      });
      onShowToast('Alertas internos ativados. Adicione à Tela de Início para Push no iPhone.');
      return;
    }

    setPushBusy(true);
    setPushFeedback(null);
    try {
      if (!pushSubscribed) {
        const res = await subscribeDeviceToWebPush({
          ...state,
          notifications: { ...state.notifications, masterEnabled: true },
        });
        const afterPerm = getBrowserNotificationPermission();
        setNotifPerm(afterPerm);
        if (res.ok) {
          setPushSubscribed(true);
          onUpdateNotifications({ masterEnabled: true });
          setPushFeedback({
            type: 'success',
            text: `Notificações ativadas e Web Push conectado (${res.scheduledCount ?? 0} lembrete(s) sincronizado(s)).`,
          });
          onShowToast('Notificações ativadas e conectadas ao servidor Push!');
          return;
        }
        if (afterPerm === 'denied' || afterPerm === 'default') {
          onUpdateNotifications({ masterEnabled: false });
          setPushFeedback({
            type: 'error',
            text:
              res.error ||
              'Você precisa autorizar as notificações para ativar os alertas do aplicativo.',
          });
          onShowToast('Autorização não concedida.');
          return;
        }
        // Permission was granted, but server Push had an error (e.g., VAPID unconfigured in prod) -> enable local alerts honestly and report Push error
        onUpdateNotifications({ masterEnabled: true });
        setPushFeedback({
          type: 'error',
          text: `${res.error || 'Falha ao conectar Web Push.'} Alertas com o app aberto continuam ativos.`,
        });
      } else {
        onUpdateNotifications({ masterEnabled: true });
        await syncSchedulesToPushServer({
          ...state,
          notifications: { ...state.notifications, masterEnabled: true },
        });
        setPushFeedback({
          type: 'success',
          text: 'Notificações reativadas e sincronizadas com o servidor Push.',
        });
        onShowToast('Notificações do aplicativo ativadas.');
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestNotification = async (delaySeconds = 0) => {
    setTestingPush(true);
    setPushFeedback(null);
    const metasSound = sp.channelSounds.metas || sp.defaultSoundId || DEFAULT_ALARM_SOUND_ID;
    const isSilent = sp.silentMode || !sp.soundsEnabled || metasSound === 'silencioso';

    try {
      if (!state.notifications.masterEnabled) {
        setPushFeedback({
          type: 'error',
          text: 'Ative o interruptor geral de notificações antes de enviar um teste.',
        });
        onShowToast('Ative as notificações gerais para testar.');
        return;
      }

      if (notifPerm === 'denied') {
        setPushFeedback({
          type: 'error',
          text: 'Permissão bloqueada no dispositivo. Libere em Ajustes → Notificações → 27 Metas e tente novamente.',
        });
        onShowToast('Permissão bloqueada nas configurações do aparelho.');
        return;
      }

      const sampleGoal = sortedGoals[0]
        ? {
            id: sortedGoals[0].id,
            title: sortedGoals[0].title,
            slotNumber: sortedGoals[0].slotNumber,
          }
        : undefined;

      // Delayed test specifically tests minimized / closed app Web Push delivery
      if (delaySeconds > 0) {
        if (!pushSubscribed) {
          setPushFeedback({
            type: 'error',
            text: pushEnv.requiresIOSHomeScreen
              ? 'No iPhone, instale o app na Tela de Início e conecte o Web Push para testar com o app minimizado ou fechado.'
              : 'Conecte o Web Push primeiro clicando em "Solicitar permissão e ativar Push" para testar com o app minimizado ou fechado.',
          });
          return;
        }
        setDelayedCountdown(delaySeconds);
        setPushFeedback({
          type: 'success',
          text: `Notificação Push agendada para daqui a ${delaySeconds} segundos! Feche o aplicativo, bloqueie a tela do iPhone ou abra outro app agora — o aviso chegará com o som padrão de notificação do aparelho.`,
        });
        onShowToast(
          `Push agendado para ${delaySeconds}s — feche o app ou bloqueie a tela agora!`
        );
        const delayedRes = await sendServerTestPush(state, sampleGoal, delaySeconds);
        if (!delayedRes.ok) {
          setDelayedCountdown(0);
          setPushFeedback({
            type: 'error',
            text: delayedRes.error || 'Não foi possível agendar o teste Push no servidor.',
          });
        } else if (delayedRes.delivered) {
          setDelayedCountdown(0);
          setPushFeedback({
            type: 'success',
            text: 'Notificação Push entregue pelo servidor! Se você bloqueou ou saiu do app, o alerta tocou com o som padrão do aparelho.',
          });
        }
        return;
      }

      // Immediate test (app open): play custom built-in sound when not silent
      if (!isSilent) {
        await playSoundPreview(metasSound, currentVolume);
      }

      if (pushSubscribed) {
        const pushRes = await sendServerTestPush(state, sampleGoal, 0);
        if (pushRes.ok) {
          setPushFeedback({
            type: 'success',
            text: sampleGoal
              ? `Notificação Push real enviada pelo servidor para a Meta #${String(sampleGoal.slotNumber).padStart(2, '0')} com o som "${getBuiltInSoundLabel(metasSound)}"!`
              : `Notificação Push real enviada pelo servidor com o som "${getBuiltInSoundLabel(metasSound)}"!`,
          });
          onShowToast('Notificação Push real entregue pelo servidor!');
          return;
        }
        setPushFeedback({
          type: 'error',
          text: pushRes.error || 'Falha no envio Push pelo servidor. Tentando aviso local...',
        });
      }

      const sentLocal = await sendLocalNotification(
        sampleGoal
          ? `Meta #${String(sampleGoal.slotNumber).padStart(2, '0')}: ${sampleGoal.title}`
          : 'Teste · 27 METAS PARA 2027',
        sampleGoal
          ? 'Toque para abrir diretamente esta meta no planner.'
          : 'Notificação do sistema entregue com sucesso!',
        { silent: true, goalId: sampleGoal?.id }
      );

      if (sentLocal) {
        setPushFeedback({
          type: 'success',
          text: `Notificação do sistema enviada com "${getBuiltInSoundLabel(metasSound)}".`,
        });
        onShowToast('Notificação de teste enviada!');
      } else {
        setPushFeedback({
          type: 'error',
          text: pushEnv.requiresIOSHomeScreen
            ? 'Som tocado no app. No iPhone, adicione o app à Tela de Início pelo Safari e abra pelo ícone para receber notificações do sistema.'
            : 'Autorize as notificações do navegador para visualizar o alerta fora do aplicativo.',
        });
        onShowToast('Autorize as notificações para receber o aviso do sistema.');
      }
    } finally {
      setTestingPush(false);
    }
  };

  const handleAddScheduledReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRemTitle.trim() || !newRemDate || !newRemTime) return;
    const created: ScheduledReminder = {
      id: `sched-${Date.now()}`,
      title: newRemTitle.trim(),
      date: newRemDate,
      time: newRemTime,
      enabled: true,
      soundId: newRemSound,
    };
    onUpdateNotifications({
      scheduledReminders: [created, ...state.notifications.scheduledReminders],
    });
    setNewRemTitle('');
    onShowToast('Lembrete agendado com data, hora e som salvos!');
  };

  const handleUpdateScheduledReminder = (id: string, patch: Partial<ScheduledReminder>) => {
    onUpdateNotifications({
      scheduledReminders: state.notifications.scheduledReminders.map((r) =>
        r.id === id ? { ...r, ...patch } : r
      ),
    });
  };

  const handleDeleteScheduledReminder = (id: string) => {
    onUpdateNotifications({
      scheduledReminders: state.notifications.scheduledReminders.filter((r) => r.id !== id),
    });
    onShowToast('Lembrete agendado excluído.');
  };

  const handleClearGoalReminder = (goalId: string, goalTitle: string) => {
    onUpdateGoalReminder(goalId, {
      enabled: false,
      customNote: undefined,
      date: undefined,
      soundId: undefined,
    });
    onShowToast(`Lembrete da meta "${goalTitle}" removido.`);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      name: nameInput.trim() || 'Jhessica',
      yearTheme: themeInput.trim(),
    });
    onShowToast('Suas informações foram atualizadas.');
  };

  const handleSavePin = () => {
    if (state.profile.faithPinEnabled) {
      onUpdateProfile({ faithPinEnabled: false, faithPin: '' });
      setPinDraft('');
      onShowToast('Bloqueio por código da área Minha Fé desativado.');
      return;
    }
    if (pinDraft.length !== 4) {
      onShowToast('Digite exatamente 4 números para ativar o bloqueio privado.');
      return;
    }
    onUpdateProfile({ faithPinEnabled: true, faithPin: pinDraft });
    onShowToast('Código de privacidade da área Minha Fé ativado.');
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJSON(text);
      if (!parsed) {
        onShowToast('Arquivo de backup inválido. Verifique se é um backup do 27 Metas.');
        return;
      }
      onRestoreBackup(parsed);
      onShowToast('Backup restaurado com sucesso!');
    } catch {
      onShowToast('Não foi possível ler este arquivo de backup.');
    } finally {
      e.target.value = '';
    }
  };

  const masterEnabled = state.notifications.masterEnabled;

  return (
    <div className="space-y-5 animate-settle">
      <header>
        <h1 className="font-display text-4xl sm:text-[42px] font-semibold text-[#0B3B52] sky-heading-light leading-tight">
          Configurações
        </h1>
        <p className="text-sm text-[#144B65] sky-heading-light mt-0.5">
          Central de Notificações e Alertas, biblioteca de sons, perfil, privacidade e backup
        </p>
      </header>

      {/* iPhone / PWA Install Section */}
      {!isInstalled && (
        <section className="sky-glass rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="w-11 h-11 rounded-2xl bg-sky-100/90 text-[#0E7490] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-[#0F2D3E]">
                Instalar na Tela de Início do iPhone
              </h2>
              <p className="text-xs text-[#4C7083] mt-0.5 leading-relaxed">
                No iPhone (Safari iOS 16.4+), adicionar o 27 METAS PARA 2027 à Tela de Início é
                obrigatório para receber notificações push na tela bloqueada e na Central de
                Notificações.
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {isInstallable ? (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) onShowToast('Aplicativo instalado com sucesso!');
                }}
                className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#0E7490] text-white text-xs font-semibold hover:bg-[#0B5F76] whitespace-nowrap"
              >
                Instalar aplicativo
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#0E7490] text-white text-xs font-semibold hover:bg-[#0B5F76] whitespace-nowrap"
              >
                {isIOS ? 'Como instalar no iPhone' : 'Instruções para iPhone'}
              </button>
            )}
          </div>
        </section>
      )}

      {showIOSGuide && (
        <div className="sky-glass rounded-3xl p-5 space-y-2.5 text-sm text-[#2C4F62] animate-settle">
          <p className="font-semibold text-[#0F2D3E] flex items-center gap-2">
            <Share className="w-4 h-4 text-[#0E7490]" />
            Passo a passo para ativar notificações Push no iPhone (Safari)
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
            <li>Abra este aplicativo no navegador Safari do seu iPhone.</li>
            <li>Toque no ícone de Compartilhar na barra inferior do Safari.</li>
            <li>Role para baixo e toque em “Adicionar à Tela de Início”.</li>
            <li>
              Confirme o nome “27 Metas” e toque em “Adicionar”. Depois abra pelo ícone na Tela de
              Início e volte em Configurações → Notificações e Alertas para autorizar o Web Push.
            </li>
          </ol>
        </div>
      )}

      {/* MAIN CENTRAL: Notificações e Alertas */}
      <section
        aria-label="Notificações e Alertas"
        className="sky-glass rounded-3xl p-5 sm:p-6 space-y-5"
      >
        {/* Header + Master Toggle */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                masterEnabled ? 'bg-sky-100 text-[#0E7490]' : 'bg-slate-100 text-slate-500'
              }`}
            >
              {masterEnabled ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
            </span>
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F2D3E] leading-tight">
                Notificações e Alertas
              </h2>
              <p className="text-xs text-[#4C7083] mt-0.5">
                Web Push em segundo plano, alertas na tela bloqueada e lembretes individuais para
                cada uma das 27 metas
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={masterEnabled}
            aria-label="Ativar ou desativar todas as notificações"
            onClick={handleToggleMasterNotifications}
            className={`w-13 h-7 rounded-full transition-colors relative shrink-0 ${
              masterEnabled ? 'bg-[#0E7490]' : 'bg-slate-300'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                masterEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Status Grid: App Status + Permission Status + Web Push Server Status */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* App Master Status */}
          <div
            className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
              masterEnabled
                ? 'bg-emerald-50/85 border-emerald-200/80 text-emerald-900'
                : 'bg-slate-100/90 border-slate-300/70 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {masterEnabled ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <BellOff className="w-5 h-5 text-slate-500 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold">
                  {masterEnabled ? 'Notificações ativadas' : 'Notificações desativadas'}
                </p>
                <p className="text-[11px] opacity-85 tabular-nums">
                  {masterEnabled
                    ? `${activeGoalsReminderCount} ${
                        activeGoalsReminderCount === 1 ? 'meta' : 'metas'
                      } · ${activeScheduledCount} agendamento(s) ativo(s)`
                    : 'Todos os lembretes do aplicativo estão pausados.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleMasterNotifications}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                masterEnabled
                  ? 'bg-white text-emerald-800 border border-emerald-200 hover:bg-emerald-100/60'
                  : 'bg-[#0E7490] text-white hover:bg-[#0B5F76]'
              }`}
            >
              {masterEnabled ? 'Desativar' : 'Ativar'}
            </button>
          </div>

          {/* Device Permission & Push Connection Status */}
          <div className="p-4 rounded-2xl bg-sky-50/85 border border-sky-200/80 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#2E5266]">
                Permissão do dispositivo
              </span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${permissionStatusMeta.badgeClass}`}
                >
                  {permissionStatusMeta.label}
                </span>
                {pushSubscribed && (
                  <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-sky-100 text-[#0E7490] inline-flex items-center gap-1">
                    <Radio className="w-3 h-3" />
                    Push ativo
                  </span>
                )}
              </div>
            </div>
            <p className="text-[11px] text-[#4C7083] leading-relaxed">
              {permissionStatusMeta.detail}
            </p>
          </div>
        </div>

        {/* Action Row: Request Permission / Activate Web Push + Immediate Test + 10s Background Test + iOS Calendar Sync */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={pushBusy}
            onClick={handleActivateWebPush}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#0E7490] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#0B5F76] transition-colors disabled:opacity-60"
          >
            <BellRing className="w-4 h-4" />
            {pushBusy
              ? 'Conectando Web Push...'
              : pushSubscribed
              ? 'Atualizar conexão Web Push'
              : 'Solicitar permissão e ativar Push'}
          </button>

          <button
            type="button"
            disabled={testingPush}
            onClick={() => handleTestNotification(0)}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-white border border-sky-200 text-[#0F2D3E] text-xs font-semibold inline-flex items-center gap-2 hover:bg-sky-50 transition-colors disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5 text-[#0E7490] fill-current" />
            {testingPush ? 'Enviando...' : 'Testar agora'}
          </button>

          <button
            type="button"
            disabled={testingPush || delayedCountdown > 0}
            onClick={() =>
              handleTestNotification(pushServerStatus?.runtime === 'netlify' ? 7 : 15)
            }
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-white border border-sky-200 text-[#0F2D3E] text-xs font-semibold inline-flex items-center gap-2 hover:bg-sky-50 transition-colors disabled:opacity-60 tabular-nums"
          >
            <Radio className="w-3.5 h-3.5 text-[#0E7490]" />
            {delayedCountdown > 0
              ? `Push em ${delayedCountdown}s (feche ou bloqueie)`
              : `Testar fora do app (${pushServerStatus?.runtime === 'netlify' ? '7s' : '15s'})`}
          </button>

          <button
            type="button"
            onClick={() => {
              downloadICSFile(state.goals, state.activities, state.notifications);
              onShowToast('Arquivo .ics gerado com seus lembretes para o Calendário do celular!');
            }}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-sky-50 text-[#2E5266] text-xs font-semibold inline-flex items-center gap-2 hover:bg-sky-100 transition-colors"
          >
            <Calendar className="w-4 h-4 text-[#0E7490]" />
            Exportar para Calendário (.ics)
          </button>
        </div>

        {/* Dedicated Blocked Permission Recovery Card (iPhone & Browser) */}
        {notifPerm === 'denied' && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-rose-50/90 border border-rose-200 text-rose-950 space-y-2 text-xs leading-relaxed"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-bold flex items-center gap-1.5 text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                Notificações bloqueadas neste aparelho
              </p>
              <button
                type="button"
                onClick={() => void refreshPushAndPermissionStatus()}
                className="px-3 py-1 rounded-xl bg-white border border-rose-200 text-rose-800 font-semibold hover:bg-rose-100/60"
              >
                Verificar permissão novamente
              </button>
            </div>
            <p>
              O navegador não pode exibir o pedido novamente enquanto o bloqueio estiver ativo. Para
              liberar:
            </p>
            <ul className="list-disc list-inside space-y-1">
              <li>
                <strong>No iPhone (app na Tela de Início):</strong> abra{' '}
                <strong>Ajustes → Notificações → 27 Metas</strong> e ative{' '}
                <strong>Permitir Notificações</strong> (Tela Bloqueada, Central de Notificações e
                Banners).
              </li>
              <li>
                <strong>No computador ou Android:</strong> toque no ícone de cadeado/ajustes ao lado
                do endereço do site → <strong>Notificações → Permitir</strong> e atualize a página.
              </li>
            </ul>
          </div>
        )}

        {/* Production VAPID Configuration Warning (only shown when production env lacks persistent keys) */}
        {pushServerStatus?.requiresProductionVapid && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <p className="font-bold">Chaves VAPID persistentes pendentes em produção</p>
              <p className="mt-0.5">
                Para enviar Web Push em produção sem chaves temporárias, configure as variáveis de
                ambiente <code>VAPID_PUBLIC_KEY</code> e <code>VAPID_PRIVATE_KEY</code> no painel de
                segredos do servidor e reinicie a publicação.
              </p>
            </div>
          </div>
        )}

        {/* Live Feedback Banner */}
        {pushFeedback && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl border text-xs leading-relaxed flex items-start gap-2.5 ${
              pushFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : pushFeedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-sky-50 border-sky-200 text-[#0F2D3E]'
            }`}
          >
            {pushFeedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            )}
            <span>{pushFeedback.text}</span>
          </div>
        )}

        {/* Transparent iOS / Safari Outside-the-App Checklist & Default Sound Note */}
        <div className="p-3.5 rounded-2xl bg-white/75 border border-sky-200/70 flex items-start gap-2.5 text-xs text-[#3B6073] leading-relaxed">
          <Info className="w-4 h-4 text-[#0E7490] shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="font-semibold text-[#0F2D3E]">
              Como receber fora do app no iPhone (app fechado, tela bloqueada ou usando outro app)
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                Salve o app na <strong>Tela de Início</strong> pelo Safari (iOS 16.4+) e abra
                sempre pelo ícone instalado.
              </li>
              <li>
                Ative as notificações acima e toque em <strong>Permitir</strong> quando o iPhone
                solicitar autorização.
              </li>
              <li>
                Toque em <strong>Testar fora do app (15s)</strong>, feche o app ou bloqueie a tela
                e aguarde o aviso chegar com o <strong>som padrão de notificação do iPhone</strong>.
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* Native Built-In Alert Sound Library */}
      <NotificationSoundsSection
        masterEnabled={masterEnabled}
        soundPreferences={sp}
        onChangeSoundPreferences={(soundPreferences) =>
          onUpdateNotifications({ soundPreferences })
        }
        onShowToast={onShowToast}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Per-Goal Reminders + Routine & Dated Schedules */}
        <section
          className={`lg:col-span-7 sky-glass rounded-3xl p-5 sm:p-6 space-y-5 transition-opacity ${
            masterEnabled ? '' : 'opacity-60'
          }`}
        >
          {/* Individual Customization for Each of the 27 Goals */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-sky-100 text-[#0E7490] flex items-center justify-center shrink-0">
                  <Target className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0F2D3E] leading-tight">
                    Lembretes por meta (27 espaços)
                  </h3>
                  <p className="text-[11px] text-[#547A8E]">
                    Ative ou desative cada meta, escolha recorrência, data, horário e som do alerta
                  </p>
                </div>
              </div>
            </div>

            {sortedGoals.length === 0 ? (
              <div className="p-4 rounded-2xl bg-sky-50/75 border border-sky-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#4C7083]">
                  Nenhuma das 27 metas foi cadastrada ainda. Cadastre suas metas para personalizar
                  lembretes individuais com data, hora, recorrência e som.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('metas', { goalsSubView: 'lista' })}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0E7490] text-white text-xs font-semibold hover:bg-[#0B5F76] whitespace-nowrap shrink-0"
                >
                  Ir para Minhas metas
                </button>
              </div>
            ) : (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {sortedGoals.map((goal) => {
                  const goalSound =
                    goal.reminder.soundId || sp.channelSounds.metas || DEFAULT_ALARM_SOUND_ID;
                  return (
                    <div
                      key={goal.id}
                      className="p-3.5 rounded-2xl bg-white/85 border border-sky-200/75 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-[#0E7490] tabular-nums">
                              Meta #{String(goal.slotNumber).padStart(2, '0')}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                                goal.reminder.enabled
                                  ? 'bg-emerald-100/80 text-emerald-800'
                                  : 'bg-slate-200/80 text-slate-600'
                              }`}
                            >
                              {goal.reminder.enabled ? 'Ativada' : 'Desativada'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onNavigateTab('metas', { goalId: goal.id })}
                            className="text-sm font-semibold text-[#0F2D3E] hover:text-[#0E7490] truncate block text-left max-w-full"
                          >
                            {goal.title}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {goal.reminder.enabled && (
                            <button
                              type="button"
                              onClick={() => handleClearGoalReminder(goal.id, goal.title)}
                              aria-label={`Excluir lembrete da meta ${goal.title}`}
                              title="Excluir lembrete desta meta"
                              className="min-h-[34px] min-w-[34px] rounded-xl text-[#7BA0B2] hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={goal.reminder.enabled}
                            aria-label={`Ativar ou desativar lembrete da meta ${goal.title}`}
                            onClick={() =>
                              onUpdateGoalReminder(goal.id, {
                                enabled: !goal.reminder.enabled,
                              })
                            }
                            className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                              goal.reminder.enabled ? 'bg-[#0E7490]' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                                goal.reminder.enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {goal.reminder.enabled && (
                        <div className="space-y-2 pt-1 border-t border-sky-900/8">
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-medium text-[#547A8E] mb-0.5">
                                Recorrência
                              </label>
                              <select
                                value={goal.reminder.frequency}
                                onChange={(e) =>
                                  onUpdateGoalReminder(goal.id, {
                                    frequency: e.target.value as ReminderFrequency,
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E]"
                              >
                                <option value="unico">Data única</option>
                                <option value="diario">Diário</option>
                                <option value="semanal">Semanal</option>
                                <option value="mensal">Mensal</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-[#547A8E] mb-0.5">
                                {goal.reminder.frequency === 'unico'
                                  ? 'Data'
                                  : 'A partir de (opcional)'}
                              </label>
                              <input
                                type="date"
                                value={
                                  goal.reminder.frequency === 'unico'
                                    ? goal.reminder.date || getTodayLocalISO()
                                    : goal.reminder.date === '2027-01-01'
                                    ? ''
                                    : goal.reminder.date || ''
                                }
                                onChange={(e) =>
                                  onUpdateGoalReminder(goal.id, { date: e.target.value })
                                }
                                className="w-full px-2 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-[#547A8E] mb-0.5">
                                Horário
                              </label>
                              <input
                                type="time"
                                value={goal.reminder.time || '08:30'}
                                onChange={(e) =>
                                  onUpdateGoalReminder(goal.id, { time: e.target.value })
                                }
                                className="w-full px-2 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E] tabular-nums"
                              />
                            </div>
                          </div>

                          {goal.reminder.frequency === 'semanal' && (
                            <div className="flex items-center gap-1">
                              {WEEKDAYS_SHORT_PT.map((wd, idx) => (
                                <button
                                  key={wd}
                                  type="button"
                                  onClick={() =>
                                    onUpdateGoalReminder(goal.id, { dayOfWeek: idx })
                                  }
                                  className={`min-h-[30px] flex-1 rounded-lg text-[10px] font-semibold transition-colors ${
                                    (goal.reminder.dayOfWeek ?? 1) === idx
                                      ? 'bg-[#0E7490] text-white'
                                      : 'bg-sky-50 text-[#4C7083] hover:bg-sky-100'
                                  }`}
                                >
                                  {wd}
                                </button>
                              ))}
                            </div>
                          )}

                          {goal.reminder.frequency === 'mensal' && (
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-[#547A8E]">Dia do mês (1–28):</span>
                              <input
                                type="number"
                                min={1}
                                max={28}
                                value={goal.reminder.dayOfMonth ?? 1}
                                onChange={(e) =>
                                  onUpdateGoalReminder(goal.id, {
                                    dayOfMonth: Math.max(
                                      1,
                                      Math.min(28, Number(e.target.value) || 1)
                                    ),
                                  })
                                }
                                className="w-20 px-2.5 py-1 rounded-lg bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E] tabular-nums"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-6 flex items-center gap-1.5">
                              <select
                                value={goalSound}
                                onChange={(e) =>
                                  onUpdateGoalReminder(goal.id, { soundId: e.target.value })
                                }
                                aria-label={`Som da meta ${goal.title}`}
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E]"
                              >
                                {allSoundOptions.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    Som: {opt.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => playSoundPreview(goalSound, currentVolume)}
                                aria-label={`Ouvir som da meta ${goal.title}`}
                                className="min-h-[32px] min-w-[32px] rounded-xl bg-sky-100 text-[#0E7490] hover:bg-sky-200/70 flex items-center justify-center shrink-0"
                              >
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              </button>
                            </div>

                            <input
                              type="text"
                              value={goal.reminder.customNote || ''}
                              onChange={(e) =>
                                onUpdateGoalReminder(goal.id, { customNote: e.target.value })
                              }
                              placeholder="Descrição do alerta (opcional)"
                              className="sm:col-span-6 px-2.5 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-[#0F2D3E]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Routine Reminders (Daily, Verse, Weekly, Monthly, Deadlines, Overdue) */}
          <div className="space-y-4 pt-4 border-t border-sky-900/10">
            <h3 className="font-display text-xl font-semibold text-[#0F2D3E]">
              Lembretes automáticos do aplicativo
            </h3>

            {/* Daily Reminder */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-semibold text-[#0F2D3E]">
                    Lembrete diário das metas
                  </label>
                  <p className="text-[11px] text-[#547A8E]">
                    {state.notifications.dailyEnabled ? 'Ativado' : 'Desativado'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.dailyEnabled}
                  onChange={(e) => onUpdateNotifications({ dailyEnabled: e.target.checked })}
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </div>
              {state.notifications.dailyEnabled && (
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-[#4C7083] mb-1">
                      A partir de (opcional)
                    </label>
                    <input
                      type="date"
                      value={
                        state.notifications.dailyDate === '2027-01-01'
                          ? ''
                          : state.notifications.dailyDate || ''
                      }
                      onChange={(e) => onUpdateNotifications({ dailyDate: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-[#4C7083] mb-1">Horário</label>
                    <input
                      type="time"
                      value={state.notifications.dailyTime}
                      onChange={(e) => onUpdateNotifications({ dailyTime: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-5">
                    <label className="block text-[11px] text-[#4C7083] mb-1">Mensagem</label>
                    <input
                      type="text"
                      value={state.notifications.dailyMessage}
                      onChange={(e) => onUpdateNotifications({ dailyMessage: e.target.value })}
                      placeholder="Mensagem diária"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Daily Verse */}
            <div className="space-y-2 pt-3 border-t border-sky-900/8">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-semibold text-[#0F2D3E]">
                    Versículo bíblico do dia
                  </label>
                  <p className="text-[11px] text-[#547A8E]">
                    {state.notifications.verseReminderEnabled ? 'Ativado' : 'Desativado'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.verseReminderEnabled}
                  onChange={(e) =>
                    onUpdateNotifications({ verseReminderEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </div>
              {state.notifications.verseReminderEnabled && (
                <div className="flex items-center gap-3">
                  <label className="text-xs text-[#4C7083]">Horário:</label>
                  <input
                    type="time"
                    value={state.notifications.verseReminderTime}
                    onChange={(e) =>
                      onUpdateNotifications({ verseReminderTime: e.target.value })
                    }
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                  />
                </div>
              )}
            </div>

            {/* Weekly Review */}
            <div className="space-y-2 pt-3 border-t border-sky-900/8">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-semibold text-[#0F2D3E]">
                    Revisão semanal das metas
                  </label>
                  <p className="text-[11px] text-[#547A8E]">
                    {state.notifications.weeklyEnabled ? 'Ativado' : 'Desativado'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.weeklyEnabled}
                  onChange={(e) => onUpdateNotifications({ weeklyEnabled: e.target.checked })}
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </div>
              {state.notifications.weeklyEnabled && (
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={state.notifications.weeklyDay}
                    onChange={(e) =>
                      onUpdateNotifications({ weeklyDay: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E]"
                  >
                    {WEEKDAYS_SHORT_PT.map((wd, idx) => (
                      <option key={wd} value={idx}>
                        Todo {wd}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={state.notifications.weeklyTime}
                    onChange={(e) => onUpdateNotifications({ weeklyTime: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                  />
                </div>
              )}
            </div>

            {/* Monthly Review */}
            <div className="space-y-2 pt-3 border-t border-sky-900/8">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-semibold text-[#0F2D3E]">
                    Balanço mensal de progresso
                  </label>
                  <p className="text-[11px] text-[#547A8E]">
                    {state.notifications.monthlyEnabled ? 'Ativado' : 'Desativado'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.monthlyEnabled}
                  onChange={(e) => onUpdateNotifications({ monthlyEnabled: e.target.checked })}
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </div>
              {state.notifications.monthlyEnabled && (
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={state.notifications.monthlyDay}
                    onChange={(e) =>
                      onUpdateNotifications({
                        monthlyDay: Math.max(1, Math.min(28, Number(e.target.value) || 1)),
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                    aria-label="Dia do mês para balanço mensal"
                  />
                  <input
                    type="time"
                    value={state.notifications.monthlyTime}
                    onChange={(e) => onUpdateNotifications({ monthlyTime: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                  />
                </div>
              )}
            </div>

            {/* Deadlines & Overdue */}
            <div className="space-y-3 pt-3 border-t border-sky-900/8">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#0F2D3E]">Avisos de prazos próximos</p>
                  <p className="text-[11px] text-[#547A8E]">
                    {state.notifications.deadlineAlertsEnabled ? 'Ativado' : 'Desativado'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.deadlineAlertsEnabled}
                  onChange={(e) =>
                    onUpdateNotifications({ deadlineAlertsEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </div>

              {state.notifications.deadlineAlertsEnabled && (
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={state.notifications.deadlineDaysBefore}
                    onChange={(e) =>
                      onUpdateNotifications({ deadlineDaysBefore: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm font-medium text-[#0F2D3E]"
                  >
                    <option value={1}>1 dia antes do prazo</option>
                    <option value={3}>3 dias antes do prazo</option>
                    <option value={7}>7 dias antes do prazo</option>
                  </select>
                  <input
                    type="time"
                    value={state.notifications.deadlineAlertTime || '09:00'}
                    onChange={(e) =>
                      onUpdateNotifications({ deadlineAlertTime: e.target.value })
                    }
                    aria-label="Horário do aviso de prazo"
                    className="px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                  />
                </div>
              )}

              <label className="flex items-center justify-between gap-2 cursor-pointer pt-1">
                <div>
                  <p className="text-sm font-semibold text-[#0F2D3E]">
                    Alertas de atividades atrasadas
                  </p>
                  <p className="text-[11px] text-[#547A8E]">
                    Destacar atividades pendentes com opção de concluir ou adiar
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={state.notifications.overdueAlertsEnabled}
                  onChange={(e) =>
                    onUpdateNotifications({ overdueAlertsEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#0E7490] rounded"
                />
              </label>
            </div>
          </div>

          {/* Custom Scheduled Notifications (Date + Time + Sound) */}
          <div className="space-y-3 pt-4 border-t border-sky-900/10">
            <div>
              <h3 className="font-display text-xl font-semibold text-[#0F2D3E]">
                Lembretes agendados com data e hora
              </h3>
              <p className="text-[11px] text-[#547A8E]">
                Crie, ative, edite ou exclua alertas pontuais com data, horário e som próprio
              </p>
            </div>

            <form
              onSubmit={handleAddScheduledReminder}
              className="p-3.5 rounded-2xl bg-sky-50/75 border border-sky-200/70 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={newRemTitle}
                  onChange={(e) => setNewRemTitle(e.target.value)}
                  placeholder="Nome do lembrete (ex.: Revisar reserva financeira)"
                  className="sm:col-span-6 px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E]"
                />
                <input
                  type="date"
                  required
                  value={newRemDate}
                  onChange={(e) => setNewRemDate(e.target.value)}
                  className="sm:col-span-3 px-2.5 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                />
                <input
                  type="time"
                  required
                  value={newRemTime}
                  onChange={(e) => setNewRemTime(e.target.value)}
                  className="sm:col-span-3 px-2.5 py-2 rounded-xl bg-white border border-sky-200 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={newRemSound}
                  onChange={(e) => setNewRemSound(e.target.value)}
                  aria-label="Som do novo lembrete agendado"
                  className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs text-[#0F2D3E]"
                >
                  {allSoundOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      Som: {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => playSoundPreview(newRemSound, currentVolume)}
                  aria-label="Ouvir prévia do som escolhido"
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-sky-200 text-xs font-semibold text-[#0E7490] hover:bg-sky-100/60 inline-flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Prévia
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0E7490] text-white text-xs font-semibold hover:bg-[#0B5F76] inline-flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  Agendar
                </button>
              </div>
            </form>

            {state.notifications.scheduledReminders.length > 0 && (
              <div className="space-y-2">
                {state.notifications.scheduledReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="p-3 rounded-2xl bg-white/85 border border-sky-200/75 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F2D3E] truncate">
                          {rem.title}
                        </p>
                        <p className="text-[11px] text-[#547A8E] tabular-nums">
                          {formatShortDateBR(rem.date)} às {rem.time} ·{' '}
                          {getBuiltInSoundLabel(rem.soundId)} ·{' '}
                          <span
                            className={
                              rem.enabled ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                            }
                          >
                            {rem.enabled ? 'Ativo' : 'Desativado'}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => playSoundPreview(rem.soundId, currentVolume)}
                          aria-label={`Ouvir som de ${rem.title}`}
                          className="min-h-[34px] min-w-[34px] rounded-xl bg-sky-50 text-[#0E7490] hover:bg-sky-100 flex items-center justify-center"
                        >
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rem.enabled}
                          onClick={() =>
                            handleUpdateScheduledReminder(rem.id, { enabled: !rem.enabled })
                          }
                          className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${
                            rem.enabled ? 'bg-[#0E7490]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                              rem.enabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteScheduledReminder(rem.id)}
                          aria-label={`Excluir lembrete ${rem.title}`}
                          className="min-h-[34px] min-w-[34px] rounded-xl text-[#7BA0B2] hover:text-rose-600 flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {rem.enabled && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-sky-900/8">
                        <input
                          type="date"
                          value={rem.date}
                          onChange={(e) =>
                            handleUpdateScheduledReminder(rem.id, { date: e.target.value })
                          }
                          aria-label={`Editar data de ${rem.title}`}
                          className="px-2 py-1 rounded-lg bg-sky-50/70 border border-sky-200/80 text-[11px] text-[#0F2D3E] tabular-nums"
                        />
                        <input
                          type="time"
                          value={rem.time}
                          onChange={(e) =>
                            handleUpdateScheduledReminder(rem.id, { time: e.target.value })
                          }
                          aria-label={`Editar horário de ${rem.title}`}
                          className="px-2 py-1 rounded-lg bg-sky-50/70 border border-sky-200/80 text-[11px] text-[#0F2D3E] tabular-nums"
                        />
                        <select
                          value={rem.soundId}
                          onChange={(e) =>
                            handleUpdateScheduledReminder(rem.id, { soundId: e.target.value })
                          }
                          aria-label={`Editar som de ${rem.title}`}
                          className="px-2 py-1 rounded-lg bg-sky-50/70 border border-sky-200/80 text-[11px] text-[#0F2D3E]"
                        >
                          {allSoundOptions.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Profile, Privacy, Goals Management, Backup */}
        <div className="lg:col-span-5 space-y-5">
          {/* Edit Personal Information */}
          <section className="sky-glass rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-2xl bg-sky-100 text-[#0E7490] flex items-center justify-center">
                <User className="w-5 h-5" />
              </span>
              <h2 className="font-display text-2xl font-semibold text-[#0F2D3E]">
                Minhas informações
              </h2>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#2E5266] mb-1">
                  Nome exibido na saudação
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#2E5266] mb-1">
                  Propósito pessoal para 2027
                </label>
                <input
                  type="text"
                  value={themeInput}
                  onChange={(e) => setThemeInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E]"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-2xl bg-[#0E7490] text-white text-xs font-semibold hover:bg-[#0B5F76] transition-colors"
              >
                Salvar informações
              </button>
            </form>
          </section>

          {/* Privacy & Faith Lock */}
          <section className="sky-glass rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-2xl bg-sky-100 text-[#0E7490] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0F2D3E] leading-tight">
                  Privacidade
                </h2>
                <p className="text-xs text-[#547A8E]">
                  Seus dados ficam armazenados apenas neste dispositivo
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-sky-50/75 border border-sky-200/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F2D3E] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#0E7490]" />
                  Código privado para “Minha Fé”
                </span>
                <span className="text-xs font-semibold text-[#0E7490]">
                  {state.profile.faithPinEnabled ? 'Ativo' : 'Desativado'}
                </span>
              </div>

              {!state.profile.faithPinEnabled && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
                  placeholder="Escolha 4 números (ex.: 2027)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums"
                />
              )}

              <button
                type="button"
                onClick={handleSavePin}
                className="w-full min-h-[40px] rounded-xl bg-white border border-sky-200 text-xs font-semibold text-[#0E7490] hover:bg-sky-50"
              >
                {state.profile.faithPinEnabled
                  ? 'Desativar código da área Minha Fé'
                  : 'Ativar código privado'}
              </button>
            </div>
          </section>

          {/* Manage Goals + Backup & Restore */}
          <section className="sky-glass rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-semibold text-[#0F2D3E]">
              Backup e Restauração
            </h2>
            <p className="text-xs text-[#4C7083] leading-relaxed">
              Salve uma cópia de segurança das suas 27 metas, atividades, calendário, alarmes e
              anotações de fé para restaurar quando quiser.
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  exportBackupJSON(state);
                  onShowToast('Arquivo de backup baixado com sucesso!');
                }}
                className="min-h-[44px] px-3 py-2 rounded-2xl bg-[#0E7490] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0B5F76]"
              >
                <Download className="w-4 h-4" />
                Fazer backup
              </button>

              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="min-h-[44px] px-3 py-2 rounded-2xl bg-sky-50 text-[#0F2D3E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-sky-100"
              >
                <Upload className="w-4 h-4 text-[#0E7490]" />
                Restaurar dados
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json"
                onChange={handleRestoreFile}
                className="hidden"
              />
            </div>

            <div className="pt-3 border-t border-sky-900/8 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('metas', { goalsSubView: 'lista' })}
                className="text-xs font-semibold text-[#0E7490] hover:underline min-h-[36px]"
              >
                Gerenciar minhas 27 metas
              </button>

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="text-xs font-medium text-rose-600 hover:underline inline-flex items-center gap-1 min-h-[36px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reiniciar planner
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1 rounded-lg bg-sky-50 text-xs text-[#2E5266]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetApp();
                      setConfirmReset(false);
                      onShowToast('Planner restaurado para o estado inicial.');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                  >
                    Confirmar
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
