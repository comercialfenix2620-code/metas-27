import type {
  Activity,
  Goal,
  GoalProgressEntry,
  GoalRecurrenceFrequency,
  GoalStage,
  GoalStatus,
  GoalTrackingConfig,
  GoalTrackingType,
} from '../types';
import { GOAL_CATEGORIES } from '../types';

export interface TrackingTypeOption {
  id: GoalTrackingType;
  label: string;
  shortLabel: string;
  description: string;
}

export const TRACKING_TYPE_OPTIONS: TrackingTypeOption[] = [
  {
    id: 'simples',
    label: 'Conclusão simples',
    shortLabel: 'Simples',
    description: 'Marque como concluída quando realizar ou acompanhe por atividades.',
  },
  {
    id: 'quantidade',
    label: 'Progresso por quantidade',
    shortLabel: 'Quantidade',
    description: 'Defina uma meta numérica e a unidade que desejar (ex.: páginas, km, aulas).',
  },
  {
    id: 'financeiro',
    label: 'Progresso por valor financeiro',
    shortLabel: 'Valor financeiro',
    description: 'Acompanhe aportes, economias ou metas financeiras com valor acumulado.',
  },
  {
    id: 'porcentagem',
    label: 'Porcentagem manual',
    shortLabel: 'Porcentagem',
    description: 'Atualize livremente a evolução de 0% a 100% conforme avançar.',
  },
  {
    id: 'etapas',
    label: 'Etapas ou checklist',
    shortLabel: 'Etapas',
    description: 'Divida a meta em marcos intermediários e marque cada etapa vencida.',
  },
  {
    id: 'recorrente',
    label: 'Acompanhamento recorrente',
    shortLabel: 'Recorrente',
    description: 'Registre constância diária, semanal, mensal ou em frequência personalizada.',
  },
];

export const RECURRENCE_FREQUENCY_OPTIONS: {
  id: GoalRecurrenceFrequency;
  label: string;
  defaultUnit: string;
}[] = [
  { id: 'diario', label: 'Diário', defaultUnit: 'dias' },
  { id: 'semanal', label: 'Semanal', defaultUnit: 'semanas' },
  { id: 'mensal', label: 'Mensal', defaultUnit: 'meses' },
  { id: 'personalizado', label: 'Personalizado', defaultUnit: 'registros' },
];

export interface GoalStatusMeta {
  id: GoalStatus;
  label: string;
  badgeClass: string;
  dotClass: string;
}

export const GOAL_STATUS_META: Record<GoalStatus, GoalStatusMeta> = {
  nao_iniciada: {
    id: 'nao_iniciada',
    label: 'Não iniciada',
    badgeClass: 'bg-slate-100/90 text-slate-700 border border-slate-200/80',
    dotClass: 'bg-slate-400',
  },
  em_andamento: {
    id: 'em_andamento',
    label: 'Em andamento',
    badgeClass: 'bg-sky-100/90 text-[#0E7490] border border-sky-200/80',
    dotClass: 'bg-[#0E7490]',
  },
  concluida: {
    id: 'concluida',
    label: 'Concluída',
    badgeClass: 'bg-teal-50 text-teal-800 border border-teal-200/90',
    dotClass: 'bg-teal-600',
  },
  pausada: {
    id: 'pausada',
    label: 'Pausada',
    badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200/90',
    dotClass: 'bg-amber-500',
  },
  atrasada: {
    id: 'atrasada',
    label: 'Atrasada',
    badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200/90',
    dotClass: 'bg-rose-500',
  },
};

export function getTrackingTypeLabel(type?: GoalTrackingType): string {
  const found = TRACKING_TYPE_OPTIONS.find((opt) => opt.id === (type || 'simples'));
  return found ? found.label : 'Conclusão simples';
}

export function getTrackingTypeShortLabel(type?: GoalTrackingType): string {
  const found = TRACKING_TYPE_OPTIONS.find((opt) => opt.id === (type || 'simples'));
  return found ? found.shortLabel : 'Simples';
}

export function getRecurrenceLabel(
  frequency?: GoalRecurrenceFrequency,
  customLabel?: string
): string {
  if (frequency === 'personalizado' && customLabel?.trim()) {
    return customLabel.trim();
  }
  const found = RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === (frequency || 'semanal'));
  return found ? found.label : 'Semanal';
}

export function getLocalTodayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function estimateRecurrenceTarget(
  startDate: string,
  deadline: string,
  frequency: GoalRecurrenceFrequency
): number {
  const start = startDate ? new Date(`${startDate}T00:00:00`) : null;
  const end = deadline ? new Date(`${deadline}T00:00:00`) : null;
  if (
    !start ||
    !end ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    end < start
  ) {
    if (frequency === 'diario') return 365;
    if (frequency === 'semanal') return 52;
    if (frequency === 'mensal') return 12;
    return 12;
  }

  const diffDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);
  if (frequency === 'diario') return diffDays;
  if (frequency === 'semanal') return Math.max(1, Math.round(diffDays / 7));
  if (frequency === 'mensal') {
    const months =
      (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
    return Math.max(1, months);
  }
  return Math.max(1, Math.round(diffDays / 7));
}

export function formatNumberBR(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const hasFraction = Math.abs(value - Math.round(value)) > 1e-6;
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: hasFraction ? maxDecimals : 0,
  });
}

export function formatCurrencyBR(value: number, symbol = 'R$'): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const cleanSymbol = symbol.trim() || 'R$';
  return `${cleanSymbol} ${formatted}`;
}

export function formatProgressEntryValue(
  entry: GoalProgressEntry,
  goal: Goal
): string {
  const entryType = entry.trackingTypeSnapshot || goal.tracking?.type || 'simples';
  const amount = typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? entry.amount : 0;

  if (entryType === 'etapas') {
    return entry.stageTitle ? `Etapa: ${entry.stageTitle}` : 'Etapa atualizada';
  }

  if (entryType === 'financeiro') {
    const symbol = goal.tracking?.currencySymbol || 'R$';
    const formatted = formatCurrencyBR(Math.abs(amount), symbol);
    if (entry.mode === 'total') return `Saldo atualizado para ${formatted}`;
    return amount >= 0 ? `+ ${formatted}` : `- ${formatted}`;
  }

  if (entryType === 'porcentagem') {
    const formatted = `${formatNumberBR(Math.abs(amount), 1)}%`;
    if (entry.mode === 'incremento') {
      return amount >= 0 ? `+${formatted}` : `-${formatted}`;
    }
    return `Progresso em ${formatted}`;
  }

  if (entryType === 'recorrente') {
    const unit =
      goal.tracking?.unit?.trim() ||
      RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === goal.tracking?.recurrenceFrequency)
        ?.defaultUnit ||
      'registros';
    if (entry.mode === 'total') return `Total: ${formatNumberBR(amount)} ${unit}`;
    return amount >= 0
      ? `+${formatNumberBR(amount)} ${unit}`
      : `${formatNumberBR(amount)} ${unit}`;
  }

  if (entryType === 'quantidade') {
    const unit = goal.tracking?.unit?.trim() || 'un.';
    if (entry.mode === 'total') return `Total: ${formatNumberBR(amount)} ${unit}`;
    return amount >= 0
      ? `+${formatNumberBR(amount)} ${unit}`
      : `${formatNumberBR(amount)} ${unit}`;
  }

  return entry.note || 'Registro de evolução';
}

export function sortHistoryChronologically(entries: GoalProgressEntry[]): GoalProgressEntry[] {
  return [...entries].sort((a, b) => {
    const dateCmp = (a.date || '').localeCompare(b.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function getRelevantNumericEntries(
  goal: Goal,
  type: GoalTrackingType,
  upToDateISO?: string
): GoalProgressEntry[] {
  const history = Array.isArray(goal.progressHistory) ? goal.progressHistory : [];
  return sortHistoryChronologically(
    history.filter((entry) => {
      if (typeof entry.amount !== 'number' || !Number.isFinite(entry.amount)) return false;
      if (upToDateISO && entry.date && entry.date > upToDateISO) return false;
      // Preserve entries from the active tracking mode (or untyped entries)
      return !entry.trackingTypeSnapshot || entry.trackingTypeSnapshot === type;
    })
  );
}

function computeAccumulatedNumericValue(
  initialValue: number,
  entries: GoalProgressEntry[],
  defaultMode: 'incremento' | 'total'
): number {
  let current = Number.isFinite(initialValue) ? initialValue : 0;
  for (const entry of entries) {
    const val = typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? entry.amount : 0;
    const mode = entry.mode || defaultMode;
    if (mode === 'total') {
      current = val;
    } else {
      current += val;
    }
  }
  return Math.max(0, Math.round(current * 100) / 100);
}

export interface GoalProgressResult {
  trackingType: GoalTrackingType;
  isProgressive: boolean;
  percent: number;
  currentValue: number;
  targetValue: number;
  unitLabel: string;
  summaryText: string;
  completedCount: number;
  totalCount: number;
  stageCompletedCount: number;
  stageTotalCount: number;
  historyCount: number;
  status: GoalStatus;
  statusLabel: string;
  hasProgress: boolean;
}

export function calculateGoalProgress(
  goal: Goal,
  activities: Activity[],
  referenceDateISO: string = getLocalTodayISO()
): GoalProgressResult {
  const trackingType: GoalTrackingType = goal.tracking?.type || 'simples';
  const goalActivities = activities.filter((a) => a.goalId === goal.id);
  const actTotal = goalActivities.length;
  const actCompleted = goalActivities.filter((a) => a.status === 'concluida').length;

  const stages = Array.isArray(goal.stages) ? goal.stages : [];
  const stageTotal = stages.length;
  const stageCompleted = stages.filter((s) => s.completed).length;

  const history = Array.isArray(goal.progressHistory) ? goal.progressHistory : [];
  const historyCount = history.length;

  let percent = 0;
  let currentValue = 0;
  let targetValue = 0;
  let unitLabel = '';
  let summaryText = '';
  let hasProgress = false;

  if (trackingType === 'simples') {
    if (actTotal > 0) {
      percent = goal.manualCompleted ? 100 : Math.round((actCompleted / actTotal) * 100);
      currentValue = actCompleted;
      targetValue = actTotal;
      unitLabel = 'atividades';
      summaryText = `${actCompleted}/${actTotal} atividades`;
      hasProgress = actCompleted > 0 || goal.manualCompleted;
    } else {
      percent = goal.manualCompleted ? 100 : 0;
      currentValue = goal.manualCompleted ? 1 : 0;
      targetValue = 1;
      unitLabel = 'conclusão';
      summaryText = goal.manualCompleted ? 'Concluída' : 'Conclusão simples';
      hasProgress = goal.manualCompleted;
    }
  } else if (trackingType === 'quantidade') {
    const entries = getRelevantNumericEntries(goal, 'quantidade');
    const initial = Number(goal.tracking?.initialValue) || 0;
    targetValue = Math.max(0, Number(goal.tracking?.targetValue) || 0);
    unitLabel = goal.tracking?.unit?.trim() || 'un.';
    currentValue = computeAccumulatedNumericValue(initial, entries, 'incremento');

    if (goal.manualCompleted) {
      percent = 100;
    } else if (targetValue > 0) {
      percent = Math.min(100, Math.max(0, Math.round((currentValue / targetValue) * 100)));
    } else {
      percent = 0;
    }
    hasProgress = currentValue > 0 || entries.length > 0 || actCompleted > 0 || goal.manualCompleted;
    summaryText =
      targetValue > 0
        ? `${formatNumberBR(currentValue)} / ${formatNumberBR(targetValue)} ${unitLabel}`
        : `${formatNumberBR(currentValue)} ${unitLabel}`;
  } else if (trackingType === 'financeiro') {
    const entries = getRelevantNumericEntries(goal, 'financeiro');
    const initial = Number(goal.tracking?.initialValue) || 0;
    targetValue = Math.max(0, Number(goal.tracking?.targetValue) || 0);
    const symbol = goal.tracking?.currencySymbol?.trim() || 'R$';
    unitLabel = symbol;
    currentValue = computeAccumulatedNumericValue(initial, entries, 'incremento');

    if (goal.manualCompleted) {
      percent = 100;
    } else if (targetValue > 0) {
      percent = Math.min(100, Math.max(0, Math.round((currentValue / targetValue) * 100)));
    } else {
      percent = 0;
    }
    hasProgress = currentValue > 0 || entries.length > 0 || actCompleted > 0 || goal.manualCompleted;
    summaryText =
      targetValue > 0
        ? `${formatCurrencyBR(currentValue, symbol)} / ${formatCurrencyBR(targetValue, symbol)}`
        : formatCurrencyBR(currentValue, symbol);
  } else if (trackingType === 'porcentagem') {
    const entries = getRelevantNumericEntries(goal, 'porcentagem');
    const initial = Math.min(100, Math.max(0, Number(goal.tracking?.initialValue) || 0));
    const computed = Math.min(
      100,
      Math.max(0, Math.round(computeAccumulatedNumericValue(initial, entries, 'total')))
    );
    percent = goal.manualCompleted ? 100 : computed;
    currentValue = percent;
    targetValue = 100;
    unitLabel = '%';
    hasProgress = percent > 0 || entries.length > 0 || actCompleted > 0 || goal.manualCompleted;
    summaryText = `${percent}% de 100%`;
  } else if (trackingType === 'etapas') {
    if (stageTotal > 0) {
      percent = goal.manualCompleted ? 100 : Math.round((stageCompleted / stageTotal) * 100);
      currentValue = stageCompleted;
      targetValue = stageTotal;
      unitLabel = 'etapas';
      summaryText = `${stageCompleted}/${stageTotal} etapas concluídas`;
      hasProgress = stageCompleted > 0 || actCompleted > 0 || goal.manualCompleted;
    } else if (actTotal > 0) {
      percent = goal.manualCompleted ? 100 : Math.round((actCompleted / actTotal) * 100);
      currentValue = actCompleted;
      targetValue = actTotal;
      unitLabel = 'atividades';
      summaryText = `${actCompleted}/${actTotal} atividades`;
      hasProgress = actCompleted > 0 || goal.manualCompleted;
    } else {
      percent = goal.manualCompleted ? 100 : 0;
      currentValue = 0;
      targetValue = 0;
      unitLabel = 'etapas';
      summaryText = 'Adicione etapas para acompanhar';
      hasProgress = goal.manualCompleted;
    }
  } else if (trackingType === 'recorrente') {
    const entries = getRelevantNumericEntries(goal, 'recorrente');
    const freq = goal.tracking?.recurrenceFrequency || 'semanal';
    const freqMeta = RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === freq);
    unitLabel = goal.tracking?.unit?.trim() || freqMeta?.defaultUnit || 'registros';
    const configuredTarget = Number(goal.tracking?.targetValue) || 0;
    targetValue =
      configuredTarget > 0
        ? configuredTarget
        : estimateRecurrenceTarget(goal.startDate, goal.deadline, freq);
    const initial = Number(goal.tracking?.initialValue) || 0;
    currentValue = computeAccumulatedNumericValue(initial, entries, 'incremento');

    if (goal.manualCompleted) {
      percent = 100;
    } else if (targetValue > 0) {
      percent = Math.min(100, Math.max(0, Math.round((currentValue / targetValue) * 100)));
    } else {
      percent = 0;
    }
    hasProgress = currentValue > 0 || entries.length > 0 || actCompleted > 0 || goal.manualCompleted;
    const freqLabel = getRecurrenceLabel(freq, goal.tracking?.customFrequencyLabel);
    summaryText = `${formatNumberBR(currentValue)}/${formatNumberBR(targetValue)} ${unitLabel} · ${freqLabel}`;
  }

  // Universal 5-status engine:
  // 1. Concluída -> percent >= 100 or manualCompleted
  // 2. Pausada -> explicit paused flag (when not yet completed)
  // 3. Atrasada -> deadline defined & deadline < referenceDateISO (when not completed & not paused)
  // 4. Em andamento -> percent > 0 or hasProgress
  // 5. Não iniciada -> otherwise
  let status: GoalStatus;
  if (percent >= 100 || goal.manualCompleted) {
    percent = 100;
    status = 'concluida';
  } else if (goal.paused) {
    status = 'pausada';
  } else if (goal.deadline && goal.deadline.trim() !== '' && goal.deadline < referenceDateISO) {
    status = 'atrasada';
  } else if (percent > 0 || hasProgress) {
    status = 'em_andamento';
  } else {
    status = 'nao_iniciada';
  }

  return {
    trackingType,
    isProgressive: trackingType !== 'simples',
    percent,
    currentValue,
    targetValue,
    unitLabel,
    summaryText,
    completedCount: actCompleted,
    totalCount: actTotal,
    stageCompletedCount: stageCompleted,
    stageTotalCount: stageTotal,
    historyCount,
    status,
    statusLabel: GOAL_STATUS_META[status].label,
    hasProgress,
  };
}

export interface OverallGoalMetrics {
  totalRegistered: number;
  emptySlots: number;
  completedGoals: number;
  inProgressGoals: number;
  notStartedGoals: number;
  pausedGoals: number;
  overdueGoals: number;
  pendingGoals: number; // Alias for non-completed, non-in-progress goals (nao_iniciada + pausada + atrasada)
  overallPercent: number;
  annual27Percent: number;
}

export function calculateOverallMetrics(
  goals: Goal[],
  activities: Activity[],
  referenceDateISO: string = getLocalTodayISO()
): OverallGoalMetrics {
  let completedGoals = 0;
  let inProgressGoals = 0;
  let notStartedGoals = 0;
  let pausedGoals = 0;
  let overdueGoals = 0;
  let progressSum = 0;

  goals.forEach((goal) => {
    const info = calculateGoalProgress(goal, activities, referenceDateISO);
    progressSum += info.percent;
    switch (info.status) {
      case 'concluida':
        completedGoals += 1;
        break;
      case 'em_andamento':
        inProgressGoals += 1;
        break;
      case 'pausada':
        pausedGoals += 1;
        break;
      case 'atrasada':
        overdueGoals += 1;
        break;
      default:
        notStartedGoals += 1;
        break;
    }
  });

  const overallPercent = goals.length > 0 ? Math.round(progressSum / goals.length) : 0;
  const annual27Percent = Math.round(progressSum / 27);

  return {
    totalRegistered: goals.length,
    emptySlots: Math.max(0, 27 - goals.length),
    completedGoals,
    inProgressGoals,
    notStartedGoals,
    pausedGoals,
    overdueGoals,
    pendingGoals: notStartedGoals + pausedGoals + overdueGoals,
    overallPercent,
    annual27Percent,
  };
}

export interface CategoryProgressItem {
  category: string;
  shortName: string;
  percent: number;
  goalsCount: number;
  completedCount: number;
}

export function calculateCategoryProgress(
  goals: Goal[],
  activities: Activity[],
  customCategories: string[] = [],
  referenceDateISO: string = getLocalTodayISO()
): CategoryProgressItem[] {
  const allCats = Array.from(
    new Set([...GOAL_CATEGORIES, ...customCategories, ...goals.map((g) => g.category)])
  );

  return allCats
    .map((cat) => {
      const catGoals = goals.filter((g) => g.category === cat);
      if (catGoals.length === 0) return null;
      let sum = 0;
      let completedCount = 0;
      catGoals.forEach((g) => {
        const p = calculateGoalProgress(g, activities, referenceDateISO);
        sum += p.percent;
        if (p.status === 'concluida') completedCount += 1;
      });
      return {
        category: cat,
        shortName: cat.length > 13 ? cat.slice(0, 12) + '…' : cat,
        percent: Math.round(sum / catGoals.length),
        goalsCount: catGoals.length,
        completedCount,
      };
    })
    .filter((item): item is CategoryProgressItem => Boolean(item));
}

export interface MonthlySummaryResult {
  monthIndex: number; // 0..11
  totalActivities: number;
  completedActivities: number;
  pendingActivities: number;
  progressLogsCount: number;
  percent: number;
  goalBreakdowns: {
    goalId: string;
    slotNumber: number;
    title: string;
    category: string;
    completed: number;
    total: number;
    logsInMonth: number;
    percent: number;
    summaryText: string;
    status: GoalStatus;
  }[];
}

function getGoalProgressUpToDate(
  goal: Goal,
  activities: Activity[],
  upToDateISO: string
): number {
  const trackingType: GoalTrackingType = goal.tracking?.type || 'simples';
  if (trackingType === 'quantidade' || trackingType === 'financeiro' || trackingType === 'recorrente') {
    const entries = getRelevantNumericEntries(goal, trackingType, upToDateISO);
    const initial = Number(goal.tracking?.initialValue) || 0;
    const current = computeAccumulatedNumericValue(initial, entries, 'incremento');
    const freq = goal.tracking?.recurrenceFrequency || 'semanal';
    const configuredTarget = Number(goal.tracking?.targetValue) || 0;
    const target =
      trackingType === 'recorrente' && configuredTarget <= 0
        ? estimateRecurrenceTarget(goal.startDate, goal.deadline, freq)
        : configuredTarget;
    if (target <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((current / target) * 100)));
  }

  if (trackingType === 'porcentagem') {
    const entries = getRelevantNumericEntries(goal, 'porcentagem', upToDateISO);
    const initial = Math.min(100, Math.max(0, Number(goal.tracking?.initialValue) || 0));
    return Math.min(
      100,
      Math.max(0, Math.round(computeAccumulatedNumericValue(initial, entries, 'total')))
    );
  }

  if (trackingType === 'etapas') {
    const stages = Array.isArray(goal.stages) ? goal.stages : [];
    if (stages.length > 0) {
      const done = stages.filter(
        (s) => s.completed && (!s.completedAt || s.completedAt.slice(0, 10) <= upToDateISO)
      ).length;
      return Math.round((done / stages.length) * 100);
    }
  }

  return calculateGoalProgress(goal, activities).percent;
}

export function calculateMonthlySummary(
  goals: Goal[],
  activities: Activity[],
  monthIndex: number, // 0..11 for 2027
  referenceDateISO: string = getLocalTodayISO()
): MonthlySummaryResult {
  const monthStr = String(monthIndex + 1).padStart(2, '0');
  const monthPrefix = `2027-${monthStr}`;
  const endOfMonthISO = `2027-${monthStr}-31`;

  const monthActivities = activities.filter((a) => a.date.startsWith(monthPrefix));
  const totalActivities = monthActivities.length;
  const completedActivities = monthActivities.filter((a) => a.status === 'concluida').length;
  const pendingActivities = totalActivities - completedActivities;

  let progressLogsCount = 0;
  const activeGoalPercentsInMonth: number[] = [];

  const goalBreakdowns = goals
    .map((goal) => {
      const gActs = monthActivities.filter((a) => a.goalId === goal.id);
      const completed = gActs.filter((a) => a.status === 'concluida').length;
      const total = gActs.length;

      const monthEntries = (goal.progressHistory || []).filter((entry) =>
        (entry.date || '').startsWith(monthPrefix)
      );
      const monthStageCompletions = (goal.stages || []).filter(
        (s) => s.completed && s.completedAt && s.completedAt.startsWith(monthPrefix)
      );

      const logsInMonth = monthEntries.length + monthStageCompletions.length;
      progressLogsCount += logsInMonth;

      const overallGoalProgress = calculateGoalProgress(goal, activities, referenceDateISO);

      if (logsInMonth > 0) {
        activeGoalPercentsInMonth.push(getGoalProgressUpToDate(goal, activities, endOfMonthISO));
      }

      const displayPercent =
        overallGoalProgress.isProgressive
          ? overallGoalProgress.percent
          : total > 0
          ? Math.round((completed / total) * 100)
          : overallGoalProgress.percent;

      return {
        goalId: goal.id,
        slotNumber: goal.slotNumber,
        title: goal.title,
        category: goal.category,
        completed,
        total,
        logsInMonth,
        percent: displayPercent,
        summaryText: overallGoalProgress.summaryText,
        status: overallGoalProgress.status,
      };
    })
    .sort((a, b) => a.slotNumber - b.slotNumber);

  // Blend calendar activity completion with progressive goal logs for the month
  let percent = 0;
  if (totalActivities > 0 && activeGoalPercentsInMonth.length === 0) {
    percent = Math.round((completedActivities / totalActivities) * 100);
  } else if (totalActivities === 0 && activeGoalPercentsInMonth.length > 0) {
    percent = Math.round(
      activeGoalPercentsInMonth.reduce((acc, v) => acc + v, 0) / activeGoalPercentsInMonth.length
    );
  } else if (totalActivities > 0 && activeGoalPercentsInMonth.length > 0) {
    const actPct = (completedActivities / totalActivities) * 100;
    const progPct =
      activeGoalPercentsInMonth.reduce((acc, v) => acc + v, 0) / activeGoalPercentsInMonth.length;
    percent = Math.round((actPct + progPct) / 2);
  }

  return {
    monthIndex,
    totalActivities,
    completedActivities,
    pendingActivities,
    progressLogsCount,
    percent,
    goalBreakdowns,
  };
}

const VALID_TRACKING_TYPES: GoalTrackingType[] = [
  'simples',
  'quantidade',
  'financeiro',
  'porcentagem',
  'etapas',
  'recorrente',
];

const VALID_RECURRENCE: GoalRecurrenceFrequency[] = [
  'diario',
  'semanal',
  'mensal',
  'personalizado',
];

export function sanitizeGoalTracking(
  tracking?: Partial<GoalTrackingConfig>
): GoalTrackingConfig {
  const type: GoalTrackingType =
    tracking?.type && VALID_TRACKING_TYPES.includes(tracking.type) ? tracking.type : 'simples';

  const cleanNumber = (val: unknown): number | undefined => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.replace(',', '.'));
      if (Number.isFinite(parsed)) return parsed;
    }
    return undefined;
  };

  const recurrenceFrequency: GoalRecurrenceFrequency | undefined =
    tracking?.recurrenceFrequency && VALID_RECURRENCE.includes(tracking.recurrenceFrequency)
      ? tracking.recurrenceFrequency
      : type === 'recorrente'
      ? 'semanal'
      : undefined;

  return {
    type,
    targetValue: cleanNumber(tracking?.targetValue),
    initialValue: cleanNumber(tracking?.initialValue),
    unit: typeof tracking?.unit === 'string' ? tracking.unit.slice(0, 40) : undefined,
    currencySymbol:
      typeof tracking?.currencySymbol === 'string' && tracking.currencySymbol.trim()
        ? tracking.currencySymbol.trim().slice(0, 8)
        : type === 'financeiro'
        ? 'R$'
        : undefined,
    recurrenceFrequency,
    customFrequencyLabel:
      typeof tracking?.customFrequencyLabel === 'string'
        ? tracking.customFrequencyLabel.slice(0, 60)
        : undefined,
    notes: typeof tracking?.notes === 'string' ? tracking.notes.slice(0, 600) : undefined,
  };
}

export function sanitizeGoalStages(stages?: unknown): GoalStage[] {
  if (!Array.isArray(stages)) return [];
  return stages
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s, idx) => ({
      id: typeof s.id === 'string' && s.id ? s.id : `stage-${idx}-${Date.now()}`,
      title: typeof s.title === 'string' ? s.title.slice(0, 140) : `Etapa ${idx + 1}`,
      completed: Boolean(s.completed),
      completedAt: typeof s.completedAt === 'string' ? s.completedAt : undefined,
      note: typeof s.note === 'string' ? s.note.slice(0, 300) : undefined,
    }))
    .filter((s) => s.title.trim().length > 0);
}

export function sanitizeProgressHistory(history?: unknown): GoalProgressEntry[] {
  if (!Array.isArray(history)) return [];
  return history
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
    .map((e, idx) => {
      const amount =
        typeof e.amount === 'number' && Number.isFinite(e.amount) ? e.amount : undefined;
      const mode: 'incremento' | 'total' | undefined =
        e.mode === 'incremento' || e.mode === 'total' ? e.mode : undefined;
      const trackingTypeSnapshot: GoalTrackingType | undefined =
        typeof e.trackingTypeSnapshot === 'string' &&
        VALID_TRACKING_TYPES.includes(e.trackingTypeSnapshot as GoalTrackingType)
          ? (e.trackingTypeSnapshot as GoalTrackingType)
          : undefined;

      return {
        id: typeof e.id === 'string' && e.id ? e.id : `prog-${idx}-${Date.now()}`,
        date: typeof e.date === 'string' && e.date ? e.date : getLocalTodayISO(),
        createdAt: typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : new Date().toISOString(),
        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : undefined,
        amount,
        mode,
        stageId: typeof e.stageId === 'string' ? e.stageId : undefined,
        stageTitle: typeof e.stageTitle === 'string' ? e.stageTitle.slice(0, 140) : undefined,
        note: typeof e.note === 'string' ? e.note.slice(0, 500) : undefined,
        trackingTypeSnapshot,
      };
    });
}
