import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Calendar,
  Check,
  Image as ImageIcon,
  PauseCircle,
  Play,
  Plus,
  SlidersHorizontal,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Goal,
  GOAL_CATEGORIES,
  GoalCategory,
  GoalRecurrenceFrequency,
  GoalStage,
  GoalTrackingType,
  NotificationSoundPreferences,
  PriorityLevel,
  ReminderFrequency,
} from '../types';
import { INSPIRATION_PRESETS, WEEKDAYS_SHORT_PT } from '../data/initialData';
import { resizeUploadedImageToDataUrl } from '../utils/storage';
import {
  estimateRecurrenceTarget,
  RECURRENCE_FREQUENCY_OPTIONS,
  TRACKING_TYPE_OPTIONS,
} from '../utils/goalProgress';
import {
  BUILT_IN_SOUNDS,
  DEFAULT_ALARM_SOUND_ID,
  playSoundPreview,
} from '../utils/soundEngine';

interface GoalEditorModalProps {
  slotNumber: number;
  existingGoal?: Goal | null;
  customCategories: string[];
  soundPreferences?: NotificationSoundPreferences;
  onSave: (goalData: Omit<Goal, 'id' | 'createdAt'>, existingId?: string) => void;
  onDelete?: (goalId: string) => void;
  onClose: () => void;
}

export const GoalEditorModal: React.FC<GoalEditorModalProps> = ({
  slotNumber,
  existingGoal,
  customCategories,
  soundPreferences,
  onSave,
  onDelete,
  onClose,
}) => {
  const availableCategories = Array.from(
    new Set([
      ...GOAL_CATEGORIES,
      ...customCategories,
      ...(existingGoal?.category ? [existingGoal.category] : []),
    ])
  );
  const [title, setTitle] = useState(existingGoal?.title || '');
  const [description, setDescription] = useState(existingGoal?.description || '');
  const [category, setCategory] = useState<GoalCategory>(
    existingGoal?.category || availableCategories[0] || 'Espiritualidade'
  );
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [startDate, setStartDate] = useState(existingGoal?.startDate || '2027-01-01');
  const [deadline, setDeadline] = useState(
    existingGoal ? existingGoal.deadline : '2027-12-31'
  );
  const [priority, setPriority] = useState<PriorityLevel>(existingGoal?.priority || 'Média');
  const [paused, setPaused] = useState<boolean>(Boolean(existingGoal?.paused));

  // Universal progressive tracking state (works identically for EVERY category)
  const initialTrackingType: GoalTrackingType = existingGoal?.tracking?.type || 'simples';
  const [trackingType, setTrackingType] = useState<GoalTrackingType>(initialTrackingType);
  const [targetValueInput, setTargetValueInput] = useState<string>(
    existingGoal?.tracking?.targetValue !== undefined
      ? String(existingGoal.tracking.targetValue)
      : ''
  );
  const [initialValueInput, setInitialValueInput] = useState<string>(
    existingGoal?.tracking?.initialValue !== undefined && existingGoal.tracking.initialValue !== 0
      ? String(existingGoal.tracking.initialValue)
      : ''
  );
  const [customUnit, setCustomUnit] = useState<string>(existingGoal?.tracking?.unit || '');
  const [currencySymbol, setCurrencySymbol] = useState<string>(
    existingGoal?.tracking?.currencySymbol || 'R$'
  );
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<GoalRecurrenceFrequency>(
    existingGoal?.tracking?.recurrenceFrequency || 'semanal'
  );
  const [customFrequencyLabel, setCustomFrequencyLabel] = useState<string>(
    existingGoal?.tracking?.customFrequencyLabel || ''
  );
  const [trackingNotes, setTrackingNotes] = useState<string>(existingGoal?.tracking?.notes || '');
  const [stages, setStages] = useState<GoalStage[]>(() => existingGoal?.stages || []);
  const [newStageInput, setNewStageInput] = useState('');

  const [inspirationImage, setInspirationImage] = useState(
    existingGoal?.inspirationImage || INSPIRATION_PRESETS[0].url
  );
  const [reminderEnabled, setReminderEnabled] = useState(
    existingGoal?.reminder.enabled ?? true
  );
  const [reminderFrequency, setReminderFrequency] = useState<ReminderFrequency>(
    existingGoal?.reminder.frequency || 'semanal'
  );
  const [reminderDate, setReminderDate] = useState(() => {
    const raw = existingGoal?.reminder.date || '';
    const freq = existingGoal?.reminder.frequency || 'semanal';
    if (freq !== 'unico' && raw === '2027-01-01') return '';
    return raw;
  });
  const [reminderTime, setReminderTime] = useState(existingGoal?.reminder.time || '08:30');
  const [reminderDayOfWeek, setReminderDayOfWeek] = useState(
    existingGoal?.reminder.dayOfWeek ?? 1
  );
  const [reminderDayOfMonth, setReminderDayOfMonth] = useState(
    existingGoal?.reminder.dayOfMonth ?? 1
  );
  const [reminderSoundId, setReminderSoundId] = useState(
    existingGoal?.reminder.soundId ||
      soundPreferences?.channelSounds.metas ||
      DEFAULT_ALARM_SOUND_ID
  );
  const [reminderNote, setReminderNote] = useState(existingGoal?.reminder.customNote || '');
  const [uploadError, setUploadError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Lock background page scroll, reset modal scroll to top, and allow Escape to close
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      const dataUrl = await resizeUploadedImageToDataUrl(file, 720);
      setInspirationImage(dataUrl);
    } catch {
      setUploadError('Não foi possível carregar esta imagem. Tente outro arquivo.');
    }
  };

  const handleAddStage = () => {
    const trimmed = newStageInput.trim();
    if (!trimmed) return;
    setStages((prev) => [
      ...prev,
      {
        id: `stage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmed,
        completed: false,
      },
    ]);
    setNewStageInput('');
  };

  const handleToggleStageInModal = (stageId: string) => {
    setStages((prev) =>
      prev.map((s) =>
        s.id === stageId
          ? {
              ...s,
              completed: !s.completed,
              completedAt: !s.completed ? new Date().toISOString() : undefined,
            }
          : s
      )
    );
  };

  const handleRemoveStage = (stageId: string) => {
    setStages((prev) => prev.filter((s) => s.id !== stageId));
  };

  const parseOptionalNumber = (raw: string): number | undefined => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const finalCategory = isCustomCategory
      ? customCategoryInput.trim() || 'Pessoal'
      : category.trim() || 'Pessoal';

    const parsedTarget = parseOptionalNumber(targetValueInput);
    const parsedInitial = parseOptionalNumber(initialValueInput);

    // Preserve any pending stage text the user typed without pressing "+"
    const finalStages = newStageInput.trim()
      ? [
          ...stages,
          {
            id: `stage-${Date.now()}-last`,
            title: newStageInput.trim(),
            completed: false,
          },
        ]
      : stages;

    const recurrenceDefaultUnit =
      RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === recurrenceFrequency)?.defaultUnit ||
      'registros';

    const finalTargetValue =
      trackingType === 'recorrente'
        ? parsedTarget ?? estimateRecurrenceTarget(startDate, deadline, recurrenceFrequency)
        : parsedTarget;

    onSave(
      {
        slotNumber: existingGoal?.slotNumber ?? slotNumber,
        title: title.trim(),
        description: description.trim(),
        category: finalCategory,
        startDate,
        deadline,
        priority,
        paused,
        inspirationImage,
        tracking: {
          type: trackingType,
          targetValue:
            trackingType === 'quantidade' ||
            trackingType === 'financeiro' ||
            trackingType === 'recorrente'
              ? finalTargetValue
              : undefined,
          initialValue:
            trackingType === 'porcentagem'
              ? parsedInitial !== undefined
                ? Math.min(100, Math.max(0, parsedInitial))
                : undefined
              : trackingType === 'quantidade' ||
                trackingType === 'financeiro' ||
                trackingType === 'recorrente'
              ? parsedInitial
              : undefined,
          unit:
            trackingType === 'quantidade'
              ? customUnit.trim() || undefined
              : trackingType === 'recorrente'
              ? customUnit.trim() || recurrenceDefaultUnit
              : customUnit.trim() || undefined,
          currencySymbol:
            trackingType === 'financeiro' ? currencySymbol.trim() || 'R$' : undefined,
          recurrenceFrequency: trackingType === 'recorrente' ? recurrenceFrequency : undefined,
          customFrequencyLabel:
            trackingType === 'recorrente' && recurrenceFrequency === 'personalizado'
              ? customFrequencyLabel.trim() || undefined
              : undefined,
          notes: trackingNotes.trim() || undefined,
        },
        // Always preserve stages & progressHistory even when converting between tracking types!
        stages: finalStages,
        progressHistory: existingGoal?.progressHistory || [],
        reminder: {
          enabled: reminderEnabled,
          frequency: reminderFrequency,
          date: reminderDate || undefined,
          time: reminderTime,
          dayOfWeek: reminderFrequency === 'semanal' ? reminderDayOfWeek : undefined,
          dayOfMonth: reminderFrequency === 'mensal' ? reminderDayOfMonth : undefined,
          soundId: reminderSoundId,
          customNote: reminderNote.trim() || undefined,
        },
        // If converting from completed 'simples' to a progressive type, keep manualCompleted false so progressive calculation takes over cleanly (unless still 'simples')
        manualCompleted:
          existingGoal && initialTrackingType !== trackingType && trackingType !== 'simples'
            ? false
            : existingGoal?.manualCompleted ?? false,
        completedAt: existingGoal?.completedAt,
      },
      existingGoal?.id
    );
  };

  const isCustomPhoto =
    Boolean(inspirationImage) && !INSPIRATION_PRESETS.some((p) => p.url === inspirationImage);
  const isConvertingType = Boolean(existingGoal && initialTrackingType !== trackingType);

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center bg-[#092332]/50 backdrop-blur-sm p-2 sm:p-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="goal-editor-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] flex flex-col rounded-3xl bg-white/96 backdrop-blur-xl shadow-2xl border border-white/90 animate-settle overflow-hidden">
        {/* Compact Sticky Top Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-3.5 border-b border-sky-900/8 shrink-0 bg-white/90">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#0E7490] tabular-nums">
              Espaço {String(existingGoal?.slotNumber ?? slotNumber).padStart(2, '0')} de 27
            </p>
            <h2
              id="goal-editor-title"
              className="font-display text-xl sm:text-2xl font-semibold text-[#0F2D3E] leading-tight truncate"
            >
              {existingGoal ? 'Editar meta' : 'Nova meta para 2027'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de cadastro"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl text-[#4C7083] hover:bg-sky-50 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Compact Form Body — all sections (Objetivo, Prazo, Foto, Lembretes) immediately accessible */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5 sm:py-4"
        >
          <form id="goal-editor-form" onSubmit={handleSubmit} className="space-y-3.5">
            {/* 1. Objetivo */}
            <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E7490]">
                <Target className="w-3.5 h-3.5" />
                Objetivo da meta
              </div>

              <div>
                <label
                  htmlFor="goal-title-input"
                  className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                >
                  Título da meta *
                </label>
                <input
                  id="goal-title-input"
                  type="text"
                  required
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Ler a Bíblia inteira em 2027"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-desc-input"
                  className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                >
                  Descrição e propósito
                </label>
                <textarea
                  id="goal-desc-input"
                  rows={2}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descreva os detalhes e o propósito desta meta (opcional)"
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30 resize-none"
                />
              </div>

              {/* Category & Priority side-by-side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="goal-category-input"
                      className="text-[11px] font-semibold text-[#2E5266]"
                    >
                      Categoria
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomCategory((prev) => !prev)}
                      className="text-[11px] font-semibold text-[#0E7490] hover:underline"
                    >
                      {isCustomCategory ? 'Escolher da lista' : '+ Personalizar'}
                    </button>
                  </div>
                  {isCustomCategory ? (
                    <input
                      id="goal-category-input"
                      type="text"
                      maxLength={40}
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      placeholder="Digite o nome da categoria"
                      required
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  ) : (
                    <select
                      id="goal-category-input"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    >
                      {availableCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-[#2E5266] mb-1">
                    Prioridade
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-white rounded-xl border border-sky-200/80">
                    {(['Baixa', 'Média', 'Alta'] as PriorityLevel[]).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setPriority(level)}
                        className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors ${
                          priority === level
                            ? 'bg-[#0E7490] text-white shadow-sm'
                            : 'text-[#3B6073] hover:bg-sky-50'
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Acompanhamento de progresso (universal para todas as categorias) */}
            <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E7490]">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Tipo de acompanhamento
                </div>
                <span className="text-[11px] text-[#547A8E]">Livre para qualquer categoria</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {TRACKING_TYPE_OPTIONS.map((opt) => {
                  const active = trackingType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTrackingType(opt.id)}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl text-left border transition-colors ${
                        active
                          ? 'bg-[#0E7490] text-white border-[#0E7490] shadow-sm'
                          : 'bg-white text-[#2E5266] border-sky-200/80 hover:bg-sky-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold leading-tight">
                        {opt.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-[#4C7083] leading-relaxed">
                {TRACKING_TYPE_OPTIONS.find((o) => o.id === trackingType)?.description}
              </p>

              {isConvertingType && (
                <div className="px-3 py-2 rounded-xl bg-teal-50/90 border border-teal-200/80 text-[11px] text-teal-800">
                  Conversão segura: suas informações, prazos, atividades e registros anteriores serão
                  preservados.
                </div>
              )}

              {/* Quantidade */}
              {trackingType === 'quantidade' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-0.5">
                  <div>
                    <label
                      htmlFor="goal-target-qty"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Quantidade desejada *
                    </label>
                    <input
                      id="goal-target-qty"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={targetValueInput}
                      onChange={(e) => setTargetValueInput(e.target.value)}
                      placeholder="Ex.: 12, 100, 365"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-unit-input"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Unidade personalizada *
                    </label>
                    <input
                      id="goal-unit-input"
                      type="text"
                      maxLength={40}
                      required
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value)}
                      placeholder="Ex.: páginas, km, aulas, livros"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-initial-qty"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Valor inicial (opcional)
                    </label>
                    <input
                      id="goal-initial-qty"
                      type="number"
                      step="any"
                      min="0"
                      value={initialValueInput}
                      onChange={(e) => setInitialValueInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                </div>
              )}

              {/* Valor financeiro */}
              {trackingType === 'financeiro' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-0.5">
                  <div>
                    <label
                      htmlFor="goal-target-money"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Valor desejado *
                    </label>
                    <input
                      id="goal-target-money"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={targetValueInput}
                      onChange={(e) => setTargetValueInput(e.target.value)}
                      placeholder="Ex.: 10000"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-currency-symbol"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Moeda / Símbolo
                    </label>
                    <input
                      id="goal-currency-symbol"
                      type="text"
                      maxLength={8}
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      placeholder="R$"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-initial-money"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Valor já acumulado
                    </label>
                    <input
                      id="goal-initial-money"
                      type="number"
                      step="any"
                      min="0"
                      value={initialValueInput}
                      onChange={(e) => setInitialValueInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                </div>
              )}

              {/* Porcentagem manual */}
              {trackingType === 'porcentagem' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                  <div>
                    <label
                      htmlFor="goal-initial-pct"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Porcentagem inicial (0 a 100%)
                    </label>
                    <input
                      id="goal-initial-pct"
                      type="number"
                      min={0}
                      max={100}
                      value={initialValueInput}
                      onChange={(e) => setInitialValueInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div className="flex items-end">
                    <p className="text-[11px] text-[#4C7083] pb-2">
                      Depois, use o botão “Registrar progresso” para atualizar a porcentagem e
                      salvar cada marco no histórico.
                    </p>
                  </div>
                </div>
              )}

              {/* Etapas / Checklist */}
              {trackingType === 'etapas' && (
                <div className="space-y-2 pt-0.5">
                  <label
                    htmlFor="goal-new-stage-input"
                    className="block text-[11px] font-semibold text-[#2E5266]"
                  >
                    Etapas intermediárias ({stages.length})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="goal-new-stage-input"
                      type="text"
                      maxLength={140}
                      value={newStageInput}
                      onChange={(e) => setNewStageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddStage();
                        }
                      }}
                      placeholder="Digite uma etapa e toque em +"
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                    <button
                      type="button"
                      onClick={handleAddStage}
                      aria-label="Adicionar etapa"
                      className="min-h-[38px] px-3 rounded-xl bg-[#0E7490] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#0B5F76] shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar
                    </button>
                  </div>
                  {stages.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {stages.map((st, idx) => (
                        <div
                          key={st.id}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white border border-sky-200/70"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleStageInModal(st.id)}
                            className="flex items-center gap-2 text-left flex-1 min-w-0"
                          >
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                                st.completed
                                  ? 'bg-[#0E7490] border-[#0E7490] text-white'
                                  : 'border-sky-300 bg-white'
                              }`}
                            >
                              {st.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span
                              className={`text-xs truncate ${
                                st.completed ? 'line-through text-[#6E8F9F]' : 'text-[#0F2D3E]'
                              }`}
                            >
                              {idx + 1}. {st.title}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveStage(st.id)}
                            aria-label={`Remover etapa ${st.title}`}
                            className="p-1 text-[#7BA0B2] hover:text-rose-600 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Recorrente */}
              {trackingType === 'recorrente' && (
                <div className="space-y-2.5 pt-0.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {RECURRENCE_FREQUENCY_OPTIONS.map((freq) => (
                      <button
                        key={freq.id}
                        type="button"
                        onClick={() => {
                          setRecurrenceFrequency(freq.id);
                          if (!customUnit.trim()) setCustomUnit(freq.defaultUnit);
                        }}
                        className={`min-h-[34px] rounded-xl text-xs font-semibold border transition-colors ${
                          recurrenceFrequency === freq.id
                            ? 'bg-[#0E7490] text-white border-[#0E7490]'
                            : 'bg-white text-[#3B6073] border-sky-200/80 hover:bg-sky-50'
                        }`}
                      >
                        {freq.label}
                      </button>
                    ))}
                  </div>

                  {recurrenceFrequency === 'personalizado' && (
                    <div>
                      <label
                        htmlFor="goal-custom-freq"
                        className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                      >
                        Descrição da frequência personalizada
                      </label>
                      <input
                        id="goal-custom-freq"
                        type="text"
                        maxLength={60}
                        value={customFrequencyLabel}
                        onChange={(e) => setCustomFrequencyLabel(e.target.value)}
                        placeholder="Ex.: 3x por semana, A cada 2 dias, Quinzenal"
                        className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label
                          htmlFor="goal-recurrence-target"
                          className="text-[11px] font-semibold text-[#2E5266]"
                        >
                          Total desejado
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setTargetValueInput(
                              String(
                                estimateRecurrenceTarget(startDate, deadline, recurrenceFrequency)
                              )
                            )
                          }
                          className="text-[10px] font-semibold text-[#0E7490] hover:underline"
                        >
                          Calcular pelo prazo
                        </button>
                      </div>
                      <input
                        id="goal-recurrence-target"
                        type="number"
                        step="1"
                        min="1"
                        value={targetValueInput}
                        onChange={(e) => setTargetValueInput(e.target.value)}
                        placeholder={String(
                          estimateRecurrenceTarget(startDate, deadline, recurrenceFrequency)
                        )}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="goal-recurrence-unit"
                        className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                      >
                        Unidade dos registros
                      </label>
                      <input
                        id="goal-recurrence-unit"
                        type="text"
                        maxLength={40}
                        value={customUnit}
                        onChange={(e) => setCustomUnit(e.target.value)}
                        placeholder={
                          RECURRENCE_FREQUENCY_OPTIONS.find((f) => f.id === recurrenceFrequency)
                            ?.defaultUnit || 'registros'
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Observações do acompanhamento */}
              <div>
                <label
                  htmlFor="goal-tracking-notes"
                  className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                >
                  Observações do acompanhamento (opcional)
                </label>
                <input
                  id="goal-tracking-notes"
                  type="text"
                  maxLength={600}
                  value={trackingNotes}
                  onChange={(e) => setTrackingNotes(e.target.value)}
                  placeholder="Ex.: Critério de avanço, ritmo ideal ou anotações pessoais"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E] focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                />
              </div>

              {existingGoal && (
                <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2E5266]">
                    <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                    Pausar esta meta temporariamente
                  </span>
                  <input
                    type="checkbox"
                    checked={paused}
                    onChange={(e) => setPaused(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#0E7490]"
                  />
                </label>
              )}
            </div>

            {/* 3. Prazo + 4. Foto de inspiração (compact responsive grid) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Prazo */}
              <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E7490]">
                    <Calendar className="w-3.5 h-3.5" />
                    Prazo inicial e final
                  </div>
                  {deadline && (
                    <button
                      type="button"
                      onClick={() => setDeadline('')}
                      className="text-[11px] font-medium text-[#547A8E] hover:text-[#0E7490]"
                    >
                      Sem prazo
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="goal-start-date"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Início
                    </label>
                    <input
                      id="goal-start-date"
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-deadline-date"
                      className="block text-[11px] font-semibold text-[#2E5266] mb-1"
                    >
                      Prazo final
                    </label>
                    <input
                      id="goal-deadline-date"
                      type="date"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E7490]/30"
                    />
                  </div>
                </div>
              </div>

              {/* Foto de inspiração */}
              <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0E7490] flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    Foto de inspiração
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[11px] font-semibold text-[#0E7490] hover:underline flex items-center gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    Enviar foto
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </div>

                {uploadError && <p className="text-[11px] text-rose-600">{uploadError}</p>}

                <div className="grid grid-cols-4 gap-1.5">
                  {INSPIRATION_PRESETS.map((preset) => {
                    const selected = inspirationImage === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setInspirationImage(preset.url)}
                        className={`relative h-12 sm:h-13 rounded-xl overflow-hidden border-2 transition-all ${
                          selected
                            ? 'border-[#0E7490] ring-2 ring-[#0E7490]/25'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>

                {isCustomPhoto && (
                  <div className="flex items-center gap-2.5 pt-1">
                    <img
                      src={inspirationImage}
                      alt="Foto personalizada da meta"
                      referrerPolicy="no-referrer"
                      className="w-11 h-8 rounded-lg object-cover border border-[#0E7490]/40"
                    />
                    <span className="text-[11px] text-[#2E5266] font-medium">
                      Foto pessoal selecionada
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 4. Lembrete personalizado */}
            <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="w-3.5 h-3.5 text-[#0E7490]" />
                  <span className="text-xs font-semibold text-[#0E7490]">
                    Notificação desta meta
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                      reminderEnabled
                        ? 'bg-emerald-100/80 text-emerald-800'
                        : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {reminderEnabled ? 'Ativada' : 'Desativada'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={reminderEnabled}
                  aria-label="Ativar ou desativar notificação desta meta"
                  onClick={() => setReminderEnabled((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                    reminderEnabled ? 'bg-[#0E7490]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      reminderEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {reminderEnabled && (
                <div className="space-y-2.5 pt-0.5">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label
                        htmlFor="goal-reminder-freq"
                        className="block text-[11px] font-medium text-[#4C7083] mb-1"
                      >
                        Frequência
                      </label>
                      <select
                        id="goal-reminder-freq"
                        value={reminderFrequency}
                        onChange={(e) =>
                          setReminderFrequency(e.target.value as ReminderFrequency)
                        }
                        className="w-full px-2.5 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E]"
                      >
                        <option value="diario">Diário</option>
                        <option value="semanal">Semanal</option>
                        <option value="mensal">Mensal</option>
                        <option value="unico">Data única</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="goal-reminder-date"
                        className="block text-[11px] font-medium text-[#4C7083] mb-1"
                      >
                        {reminderFrequency === 'unico' ? 'Data' : 'A partir de (opcional)'}
                      </label>
                      <input
                        id="goal-reminder-date"
                        type="date"
                        value={reminderDate}
                        onChange={(e) => setReminderDate(e.target.value)}
                        className="w-full px-2 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="goal-reminder-time"
                        className="block text-[11px] font-medium text-[#4C7083] mb-1"
                      >
                        Horário
                      </label>
                      <input
                        id="goal-reminder-time"
                        type="time"
                        value={reminderTime}
                        onChange={(e) => setReminderTime(e.target.value)}
                        className="w-full px-2 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E] tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Sound selector + preview + reminder message */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-6">
                      <label
                        htmlFor="goal-reminder-sound"
                        className="block text-[11px] font-medium text-[#4C7083] mb-1"
                      >
                        Som do alarme
                      </label>
                      <div className="flex items-center gap-1.5">
                        <select
                          id="goal-reminder-sound"
                          value={reminderSoundId}
                          onChange={(e) => setReminderSoundId(e.target.value)}
                          className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E]"
                        >
                          {BUILT_IN_SOUNDS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                          <option value="silencioso">Silencioso</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            playSoundPreview(reminderSoundId, soundPreferences?.volume ?? 0.85)
                          }
                          aria-label="Ouvir prévia do som da meta"
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-white border border-sky-200/90 text-[#0E7490] hover:bg-sky-100/70 flex items-center justify-center shrink-0"
                        >
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-6">
                      <label
                        htmlFor="goal-reminder-note"
                        className="block text-[11px] font-medium text-[#4C7083] mb-1"
                      >
                        Mensagem do lembrete
                      </label>
                      <input
                        id="goal-reminder-note"
                        type="text"
                        value={reminderNote}
                        onChange={(e) => setReminderNote(e.target.value)}
                        placeholder="Ex.: Um passo de fé hoje..."
                        className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200/90 text-xs sm:text-sm text-[#0F2D3E]"
                      />
                    </div>
                  </div>

                  {reminderFrequency === 'semanal' && (
                    <div className="flex items-center gap-1 justify-between">
                      {WEEKDAYS_SHORT_PT.map((wd, idx) => (
                        <button
                          key={wd}
                          type="button"
                          onClick={() => setReminderDayOfWeek(idx)}
                          className={`min-h-[34px] flex-1 rounded-xl text-[11px] font-semibold transition-colors ${
                            reminderDayOfWeek === idx
                              ? 'bg-[#0E7490] text-white'
                              : 'bg-white text-[#4C7083] hover:bg-sky-100/70'
                          }`}
                        >
                          {wd}
                        </button>
                      ))}
                    </div>
                  )}

                  {reminderFrequency === 'mensal' && (
                    <div className="flex items-center gap-3">
                      <label
                        htmlFor="goal-reminder-day-month"
                        className="text-[11px] font-medium text-[#4C7083] whitespace-nowrap"
                      >
                        Dia do mês (1 a 28):
                      </label>
                      <input
                        id="goal-reminder-day-month"
                        type="number"
                        min={1}
                        max={28}
                        value={reminderDayOfMonth}
                        onChange={(e) =>
                          setReminderDayOfMonth(
                            Math.max(1, Math.min(28, Number(e.target.value) || 1))
                          )
                        }
                        className="w-24 px-3 py-1.5 rounded-xl bg-white border border-sky-200/90 text-sm text-[#0F2D3E] tabular-nums"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Delete option if editing */}
            {existingGoal && onDelete && (
              <div className="pt-1">
                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1.5 min-h-[36px]"
                  >
                    <Trash2 className="w-4 h-4" />
                    Excluir esta meta e liberar o espaço #
                    {String(existingGoal.slotNumber).padStart(2, '0')}
                  </button>
                ) : (
                  <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-rose-800">
                      Confirmar exclusão desta meta?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 py-1.5 rounded-xl bg-white text-xs font-medium text-slate-700"
                      >
                        Não
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(existingGoal.id)}
                        className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                      >
                        Sim, excluir
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        {/* Fixed Footer Buttons — always visible without scrolling */}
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
            form="goal-editor-form"
            className="flex-[1.6] min-h-[44px] rounded-2xl bg-[#0E7490] text-white text-sm font-semibold hover:bg-[#0B5F76] shadow-md shadow-sky-900/15 transition-colors"
          >
            {existingGoal ? 'Salvar alterações' : 'Cadastrar meta'}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
