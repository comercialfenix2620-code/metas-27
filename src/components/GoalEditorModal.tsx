import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Calendar, Image as ImageIcon, Play, Target, Trash2, Upload, X } from 'lucide-react';
import {
  Goal,
  GOAL_CATEGORIES,
  GoalCategory,
  NotificationSoundPreferences,
  PriorityLevel,
  ReminderFrequency,
} from '../types';
import { INSPIRATION_PRESETS, WEEKDAYS_SHORT_PT } from '../data/initialData';
import { resizeUploadedImageToDataUrl } from '../utils/storage';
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
  const [deadline, setDeadline] = useState(existingGoal?.deadline || '2027-12-31');
  const [priority, setPriority] = useState<PriorityLevel>(existingGoal?.priority || 'Média');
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const finalCategory = isCustomCategory
      ? customCategoryInput.trim() || 'Pessoal'
      : category.trim() || 'Pessoal';
    onSave(
      {
        slotNumber: existingGoal?.slotNumber ?? slotNumber,
        title: title.trim(),
        description: description.trim(),
        category: finalCategory,
        startDate,
        deadline,
        priority,
        inspirationImage,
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
        manualCompleted: existingGoal?.manualCompleted ?? false,
        completedAt: existingGoal?.completedAt,
      },
      existingGoal?.id
    );
  };

  const isCustomPhoto =
    Boolean(inspirationImage) && !INSPIRATION_PRESETS.some((p) => p.url === inspirationImage);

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

            {/* 2. Prazo + 3. Foto de inspiração (compact responsive grid) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Prazo */}
              <div className="p-3.5 rounded-2xl bg-sky-50/55 border border-sky-200/60 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E7490]">
                  <Calendar className="w-3.5 h-3.5" />
                  Prazo em 2027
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
                      min="2027-01-01"
                      max="2027-12-31"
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
                      min="2027-01-01"
                      max="2027-12-31"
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
