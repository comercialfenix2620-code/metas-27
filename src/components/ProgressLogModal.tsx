import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, TrendingUp, X } from 'lucide-react';
import type { Activity, Goal, GoalProgressEntry, GoalStage } from '../types';
import {
  calculateGoalProgress,
  formatCurrencyBR,
  formatNumberBR,
  getLocalTodayISO,
  getRecurrenceLabel,
  getTrackingTypeLabel,
  RECURRENCE_FREQUENCY_OPTIONS,
} from '../utils/goalProgress';

export interface ProgressLogPayload {
  date: string;
  amount?: number;
  mode?: 'incremento' | 'total';
  note?: string;
  stageId?: string;
  stageTitle?: string;
  toggleStageCompleted?: boolean;
  newStageTitle?: string;
}

interface ProgressLogModalProps {
  goal: Goal;
  activities: Activity[];
  editingEntry?: GoalProgressEntry | null;
  onSubmit: (payload: ProgressLogPayload, editingEntryId?: string) => void;
  onClose: () => void;
}

export const ProgressLogModal: React.FC<ProgressLogModalProps> = ({
  goal,
  activities,
  editingEntry,
  onSubmit,
  onClose,
}) => {
  const trackingType = editingEntry?.trackingTypeSnapshot || goal.tracking?.type || 'simples';
  const currentProgress = useMemo(() => calculateGoalProgress(goal, activities), [goal, activities]);

  const [date, setDate] = useState(editingEntry?.date || getLocalTodayISO());
  const [note, setNote] = useState(editingEntry?.note || '');

  // Numeric mode: 'incremento' (default for quantidade/financeiro/recorrente) or 'total' (default for porcentagem)
  const [mode, setMode] = useState<'incremento' | 'total'>(() => {
    if (editingEntry?.mode) return editingEntry.mode;
    return trackingType === 'porcentagem' ? 'total' : 'incremento';
  });

  const [amountInput, setAmountInput] = useState<string>(() => {
    if (editingEntry && typeof editingEntry.amount === 'number') {
      return String(editingEntry.amount);
    }
    if (trackingType === 'porcentagem') {
      return String(Math.min(100, currentProgress.percent + 10));
    }
    if (trackingType === 'recorrente') {
      return '1';
    }
    return '';
  });

  // For 'etapas' tracking
  const stages: GoalStage[] = useMemo(() => goal.stages || [], [goal.stages]);
  const [selectedStageId, setSelectedStageId] = useState<string>(() => {
    if (editingEntry?.stageId) return editingEntry.stageId;
    const firstPending = stages.find((s) => !s.completed);
    return firstPending?.id || stages[0]?.id || '__new__';
  });
  const [newStageTitle, setNewStageTitle] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const parsedAmount = useMemo(() => {
    const normalized = amountInput.replace(/\s+/g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : NaN;
  }, [amountInput]);

  // Live preview of resulting progress after saving this entry
  const preview = useMemo(() => {
    if (trackingType === 'etapas') {
      const total = selectedStageId === '__new__' ? stages.length + (newStageTitle.trim() ? 1 : 0) : stages.length;
      const done =
        selectedStageId === '__new__'
          ? stages.filter((s) => s.completed).length + (newStageTitle.trim() ? 1 : 0)
          : stages.reduce((acc, s) => {
              if (s.id === selectedStageId) return acc + (s.completed ? 0 : 1);
              return acc + (s.completed ? 1 : 0);
            }, 0);
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      return { label: `${done}/${total} etapas`, percent: pct };
    }

    if (Number.isNaN(parsedAmount)) {
      return { label: currentProgress.summaryText, percent: currentProgress.percent };
    }

    // Simulate updated history cleanly for accurate preview (especially when editing an entry)
    const simulatedEntry: GoalProgressEntry = {
      id: editingEntry?.id || '__preview__',
      date,
      createdAt: editingEntry?.createdAt || new Date().toISOString(),
      amount: parsedAmount,
      mode,
      note,
      trackingTypeSnapshot: trackingType,
    };

    const nextHistory = editingEntry
      ? (goal.progressHistory || []).map((e) => (e.id === editingEntry.id ? simulatedEntry : e))
      : [...(goal.progressHistory || []), simulatedEntry];

    const simulatedGoal: Goal = {
      ...goal,
      manualCompleted: false,
      progressHistory: nextHistory,
    };
    const sim = calculateGoalProgress(simulatedGoal, activities);
    return { label: sim.summaryText, percent: sim.percent };
  }, [
    trackingType,
    stages,
    selectedStageId,
    newStageTitle,
    parsedAmount,
    editingEntry,
    date,
    mode,
    note,
    goal,
    activities,
    currentProgress,
  ]);

  const unitLabel = useMemo(() => {
    if (trackingType === 'financeiro') return goal.tracking?.currencySymbol || 'R$';
    if (trackingType === 'porcentagem') return '%';
    if (trackingType === 'recorrente') {
      return (
        goal.tracking?.unit?.trim() ||
        RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === goal.tracking?.recurrenceFrequency)
          ?.defaultUnit ||
        'registros'
      );
    }
    return goal.tracking?.unit?.trim() || 'unidades';
  }, [trackingType, goal.tracking]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trackingType === 'etapas') {
      if (editingEntry) {
        onSubmit(
          {
            date,
            note: note.trim() || undefined,
            stageId: editingEntry.stageId,
            stageTitle: editingEntry.stageTitle,
          },
          editingEntry.id
        );
        return;
      }
      if (selectedStageId === '__new__') {
        if (!newStageTitle.trim()) return;
        onSubmit({
          date,
          note: note.trim() || undefined,
          newStageTitle: newStageTitle.trim(),
        });
        return;
      }
      const chosen = stages.find((s) => s.id === selectedStageId);
      if (!chosen) return;
      onSubmit({
        date,
        note: note.trim() || undefined,
        stageId: chosen.id,
        stageTitle: chosen.title,
        toggleStageCompleted: !chosen.completed,
      });
      return;
    }

    if (Number.isNaN(parsedAmount)) return;
    if (trackingType === 'porcentagem' && mode === 'total' && (parsedAmount < 0 || parsedAmount > 100)) {
      return;
    }

    onSubmit(
      {
        date,
        amount: parsedAmount,
        mode,
        note: note.trim() || undefined,
      },
      editingEntry?.id
    );
  };

  const quickSteps = useMemo(() => {
    if (trackingType === 'porcentagem') {
      return mode === 'total' ? [25, 50, 75, 100] : [5, 10, 20, 25];
    }
    if (trackingType === 'recorrente') {
      return [1, 2, 3, 5];
    }
    if (trackingType === 'financeiro') {
      const target = goal.tracking?.targetValue || 0;
      if (target >= 10000) return [100, 250, 500, 1000];
      if (target >= 1000) return [50, 100, 250, 500];
      return [20, 50, 100, 200];
    }
    if (trackingType === 'quantidade') {
      const target = goal.tracking?.targetValue || 0;
      if (target >= 100) return [1, 5, 10, 25];
      return [1, 2, 5, 10];
    }
    return [];
  }, [trackingType, mode, goal.tracking?.targetValue]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start sm:items-center justify-center bg-[#092332]/55 backdrop-blur-sm p-2.5 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="progress-log-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-3xl bg-white/97 backdrop-blur-xl shadow-2xl border border-white/90 animate-settle overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-sky-900/8 shrink-0 bg-white/95">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#0E7490] inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              {getTrackingTypeLabel(trackingType)}
            </p>
            <h2
              id="progress-log-title"
              className="font-display text-xl sm:text-2xl font-semibold text-[#0F2D3E] leading-tight truncate"
            >
              {editingEntry ? 'Editar registro de evolução' : 'Registrar progresso'}
            </h2>
            <p className="text-xs text-[#4C7083] truncate mt-0.5">
              Meta #{String(goal.slotNumber).padStart(2, '0')} · {goal.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de progresso"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl text-[#4C7083] hover:bg-sky-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4">
          <form id="progress-log-form" onSubmit={handleSubmit} className="space-y-4">
            {/* Live Progress Preview Strip */}
            <div className="p-3.5 rounded-2xl bg-sky-50/75 border border-sky-200/70 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#4C7083]">
                  {editingEntry ? 'Resultado após edição' : 'Prévia após este registro'}
                </span>
                <span className="font-bold text-[#0E7490] tabular-nums">{preview.percent}%</span>
              </div>
              <div className="h-2 rounded-full bg-white overflow-hidden border border-sky-200/60">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#38A8C8] to-[#0E7490] transition-all duration-200"
                  style={{ width: `${preview.percent}%` }}
                />
              </div>
              <p className="text-xs font-semibold text-[#0F2D3E] tabular-nums">{preview.label}</p>
            </div>

            {/* Type-specific inputs */}
            {trackingType === 'etapas' ? (
              <div className="space-y-3">
                {editingEntry ? (
                  <div className="p-3 rounded-xl bg-sky-50/50 border border-sky-200/60 text-xs text-[#2E5266]">
                    Editando data e observações do registro da etapa{' '}
                    <strong>{editingEntry.stageTitle || 'selecionada'}</strong>.
                  </div>
                ) : (
                  <>
                    <label className="block text-xs font-semibold text-[#2E5266]">
                      Escolha a etapa realizada ou adicione uma nova
                    </label>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {stages.map((st) => {
                        const isSelected = selectedStageId === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setSelectedStageId(st.id)}
                            className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-sky-50 border-[#0E7490] text-[#0F2D3E]'
                                : 'bg-white border-sky-200/70 text-[#2E5266] hover:bg-sky-50/40'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                                  st.completed
                                    ? 'bg-teal-600 border-teal-600 text-white'
                                    : isSelected
                                    ? 'border-[#0E7490]'
                                    : 'border-sky-300'
                                }`}
                              >
                                {st.completed && <Check className="w-3 h-3 stroke-[2.5]" />}
                              </span>
                              <span
                                className={`text-xs sm:text-sm truncate ${
                                  st.completed ? 'line-through text-[#5B7F91]' : 'font-medium'
                                }`}
                              >
                                {st.title}
                              </span>
                            </span>
                            <span className="text-[11px] font-semibold text-[#0E7490] shrink-0">
                              {st.completed ? 'Reabrir' : 'Concluir'}
                            </span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSelectedStageId('__new__')}
                        className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center gap-2 text-xs font-semibold transition-colors ${
                          selectedStageId === '__new__'
                            ? 'bg-sky-50 border-[#0E7490] text-[#0E7490]'
                            : 'bg-white border-dashed border-sky-300 text-[#4C7083] hover:bg-sky-50/50'
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                        Adicionar e concluir nova etapa
                      </button>
                    </div>

                    {selectedStageId === '__new__' && (
                      <div>
                        <label
                          htmlFor="progress-new-stage"
                          className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                        >
                          Nome da nova etapa *
                        </label>
                        <input
                          id="progress-new-stage"
                          type="text"
                          required
                          maxLength={140}
                          value={newStageTitle}
                          onChange={(e) => setNewStageTitle(e.target.value)}
                          placeholder="Ex.: Concluir módulo 2"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Mode selector: Incremento vs Total */}
                <div>
                  <span className="block text-[11px] font-semibold text-[#2E5266] mb-1.5">
                    Como deseja registrar?
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-sky-50 border border-sky-200/70">
                    <button
                      type="button"
                      onClick={() => setMode('incremento')}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        mode === 'incremento'
                          ? 'bg-[#0E7490] text-white shadow-sm'
                          : 'text-[#3B6073] hover:bg-white/70'
                      }`}
                    >
                      {trackingType === 'porcentagem' ? 'Somar pontos (%)' : 'Somar ao progresso'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('total')}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        mode === 'total'
                          ? 'bg-[#0E7490] text-white shadow-sm'
                          : 'text-[#3B6073] hover:bg-white/70'
                      }`}
                    >
                      {trackingType === 'porcentagem'
                        ? 'Definir porcentagem'
                        : trackingType === 'financeiro'
                        ? 'Definir saldo atual'
                        : 'Definir total atual'}
                    </button>
                  </div>
                </div>

                {/* Amount Input */}
                <div>
                  <label
                    htmlFor="progress-amount-input"
                    className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                  >
                    {trackingType === 'financeiro'
                      ? mode === 'total'
                        ? `Valor acumulado atual (${unitLabel}) *`
                        : `Valor realizado (${unitLabel}) *`
                      : trackingType === 'porcentagem'
                      ? mode === 'total'
                        ? 'Nova porcentagem total (0 a 100%) *'
                        : 'Pontos percentuais a somar *'
                      : trackingType === 'recorrente'
                      ? `Quantidade de ${unitLabel} (${getRecurrenceLabel(
                          goal.tracking?.recurrenceFrequency,
                          goal.tracking?.customFrequencyLabel
                        )}) *`
                      : mode === 'total'
                      ? `Total acumulado (${unitLabel}) *`
                      : `Quantidade realizada (${unitLabel}) *`}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={inputRef}
                      id="progress-amount-input"
                      type="number"
                      step="any"
                      min={mode === 'total' ? 0 : undefined}
                      max={trackingType === 'porcentagem' && mode === 'total' ? 100 : undefined}
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder={
                        trackingType === 'financeiro'
                          ? 'Ex.: 250.00'
                          : trackingType === 'porcentagem'
                          ? 'Ex.: 40'
                          : 'Ex.: 1'
                      }
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-sky-200 text-base font-semibold text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                    <span className="px-3 py-2.5 rounded-xl bg-sky-50 border border-sky-200/70 text-xs font-semibold text-[#2E5266] shrink-0">
                      {unitLabel}
                    </span>
                  </div>

                  {/* Range slider for percentage mode */}
                  {trackingType === 'porcentagem' && mode === 'total' && (
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Number.isNaN(parsedAmount) ? 0 : Math.min(100, Math.max(0, parsedAmount))}
                      onChange={(e) => setAmountInput(e.target.value)}
                      aria-label="Ajustar porcentagem do progresso"
                      className="w-full mt-2.5 accent-[#0E7490]"
                    />
                  )}

                  {/* Quick value buttons */}
                  {quickSteps.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {quickSteps.map((stepVal) => (
                        <button
                          key={stepVal}
                          type="button"
                          onClick={() => setAmountInput(String(stepVal))}
                          className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-[11px] font-semibold text-[#0E7490] tabular-nums transition-colors"
                        >
                          {trackingType === 'financeiro'
                            ? `${mode === 'incremento' ? '+' : ''}${formatCurrencyBR(stepVal, unitLabel)}`
                            : trackingType === 'porcentagem'
                            ? `${mode === 'incremento' ? '+' : ''}${stepVal}%`
                            : `${mode === 'incremento' ? '+' : ''}${formatNumberBR(stepVal)} ${unitLabel}`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Date & Notes (universal across all types) */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label
                  htmlFor="progress-date-input"
                  className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                >
                  Data do registro *
                </label>
                <input
                  id="progress-date-input"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                />
              </div>

              <div className="sm:col-span-7">
                <label
                  htmlFor="progress-note-input"
                  className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                >
                  Observações (opcional)
                </label>
                <input
                  id="progress-note-input"
                  type="text"
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex.: Detalhe desta conquista ou marco"
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-sky-200 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                />
              </div>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-white/95 border-t border-sky-900/8 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-2xl bg-sky-50 text-[#2E5266] text-sm font-semibold hover:bg-sky-100 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="progress-log-form"
            className="flex-[1.6] min-h-[44px] rounded-2xl bg-[#0E7490] text-white text-sm font-semibold hover:bg-[#0B5F76] shadow-md shadow-sky-900/15 transition-colors"
          >
            {editingEntry ? 'Salvar edição' : 'Salvar progresso'}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
