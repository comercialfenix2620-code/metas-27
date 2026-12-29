import React, { useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  BellRing,
  Check,
  Play,
  Square,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  NotificationChannelKey,
  NotificationSoundPreferences,
  SoundCategoryId,
} from '../types';
import {
  BUILT_IN_SOUNDS,
  DEFAULT_ALARM_SOUND_ID,
  getBuiltInSoundLabel,
  NOTIFICATION_CHANNELS,
  playSoundPreview,
  SOUND_CATEGORIES,
  stopCurrentPreview,
} from '../utils/soundEngine';
import { sendLocalNotification } from '../utils/notifications';

interface NotificationSoundsSectionProps {
  masterEnabled: boolean;
  soundPreferences: NotificationSoundPreferences;
  onChangeSoundPreferences: (next: NotificationSoundPreferences) => void;
  onShowToast: (msg: string) => void;
}

export const NotificationSoundsSection: React.FC<NotificationSoundsSectionProps> = ({
  masterEnabled,
  soundPreferences,
  onChangeSoundPreferences,
  onShowToast,
}) => {
  const [selectedChannel, setSelectedChannel] = useState<NotificationChannelKey>('metas');
  const [activeCategory, setActiveCategory] = useState<SoundCategoryId>('despertador');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const previewTimerRef = useRef<number | null>(null);

  const currentVolume = soundPreferences.volume ?? 0.85;
  const volumePercent = Math.round(currentVolume * 100);

  const currentChannelSoundId =
    soundPreferences.channelSounds[selectedChannel] ||
    soundPreferences.defaultSoundId ||
    DEFAULT_ALARM_SOUND_ID;

  const clearPreviewTimer = () => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  };

  const handleToggleSoundsEnabled = () => {
    const nextEnabled = !(soundPreferences.soundsEnabled && !soundPreferences.silentMode);
    if (!nextEnabled) {
      clearPreviewTimer();
      stopCurrentPreview();
      setPlayingId(null);
    }
    onChangeSoundPreferences({
      ...soundPreferences,
      soundsEnabled: nextEnabled,
      silentMode: !nextEnabled,
    });
    onShowToast(
      nextEnabled
        ? 'Sons de alarme ativados e salvos automaticamente.'
        : 'Sons desativados: notificações ficarão silenciosas.'
    );
  };

  const handleToggleSilentMode = () => {
    const nextSilent = !soundPreferences.silentMode;
    if (nextSilent) {
      clearPreviewTimer();
      stopCurrentPreview();
      setPlayingId(null);
    }
    onChangeSoundPreferences({
      ...soundPreferences,
      silentMode: nextSilent,
      soundsEnabled: !nextSilent,
    });
    onShowToast(
      nextSilent
        ? 'Modo silencioso ativado: notificações aparecerão sem som.'
        : 'Modo silencioso desativado: alarmes ativos.'
    );
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0.1, Math.min(1, nextVol));
    onChangeSoundPreferences({
      ...soundPreferences,
      volume: clamped,
      soundsEnabled: true,
      silentMode: false,
    });
  };

  const handlePreviewSound = async (soundId: string, overrideVolume?: number) => {
    clearPreviewTimer();
    if (playingId === soundId && overrideVolume === undefined) {
      stopCurrentPreview();
      setPlayingId(null);
      return;
    }
    if (soundId === 'silencioso') {
      stopCurrentPreview();
      setPlayingId(null);
      onShowToast('Este lembrete está configurado como silencioso.');
      return;
    }
    setPlayingId(soundId);
    const played = await playSoundPreview(soundId, overrideVolume ?? currentVolume);
    if (!played) {
      setPlayingId(null);
      onShowToast('Não foi possível reproduzir este som no navegador.');
      return;
    }
    const builtIn = BUILT_IN_SOUNDS.find((s) => s.id === soundId);
    const ms = Math.min(10000, Math.max(1300, ((builtIn?.durationSec ?? 2.5) + 0.35) * 1000));
    previewTimerRef.current = window.setTimeout(() => {
      setPlayingId((prev) => (prev === soundId ? null : prev));
      previewTimerRef.current = null;
    }, ms);
  };

  const handleSelectSoundForChannel = async (soundId: string) => {
    onChangeSoundPreferences({
      ...soundPreferences,
      soundsEnabled: soundId === 'silencioso' ? soundPreferences.soundsEnabled : true,
      silentMode: soundId === 'silencioso' ? soundPreferences.silentMode : false,
      channelSounds: {
        ...soundPreferences.channelSounds,
        [selectedChannel]: soundId,
      },
    });
    const channelMeta = NOTIFICATION_CHANNELS.find((c) => c.key === selectedChannel);
    if (soundId !== 'silencioso') {
      await handlePreviewSound(soundId);
    }
    onShowToast(
      `Som "${getBuiltInSoundLabel(soundId)}" salvo para ${channelMeta?.label.toLowerCase()}.`
    );
  };

  const handleApplyToAllChannels = (soundId: string) => {
    const updated: Record<NotificationChannelKey, string> = {
      metas: soundId,
      atividades: soundId,
      prazos: soundId,
      versiculo: soundId,
      resumoSemanal: soundId,
      outros: soundId,
    };
    onChangeSoundPreferences({
      ...soundPreferences,
      defaultSoundId: soundId,
      channelSounds: updated,
    });
    onShowToast(`"${getBuiltInSoundLabel(soundId)}" aplicado a todos os lembretes.`);
  };

  const handleTestChannelNotification = async (channelKey: NotificationChannelKey) => {
    const ch = NOTIFICATION_CHANNELS.find((c) => c.key === channelKey);
    const assignedSoundId = soundPreferences.channelSounds[channelKey] || DEFAULT_ALARM_SOUND_ID;
    const isSilent =
      soundPreferences.silentMode ||
      !soundPreferences.soundsEnabled ||
      assignedSoundId === 'silencioso';

    if (!isSilent) {
      await handlePreviewSound(assignedSoundId);
    }

    if (!masterEnabled) {
      onShowToast('Prévia reproduzida. Ative as notificações gerais abaixo para receber alertas.');
      return;
    }

    const sent = await sendLocalNotification(
      `${ch?.label || 'Lembrete'} · 27 METAS PARA 2027`,
      isSilent
        ? 'Notificação silenciosa de teste.'
        : `Alarme configurado: ${getBuiltInSoundLabel(assignedSoundId)} (${volumePercent}%).`,
      { tag: `test-${channelKey}`, silent: isSilent }
    );

    if (sent) {
      onShowToast(
        isSilent
          ? `Teste silencioso enviado para ${ch?.label}.`
          : `Alarme "${getBuiltInSoundLabel(assignedSoundId)}" disparado!`
      );
    } else if (!isSilent) {
      onShowToast(`Prévia tocada: "${getBuiltInSoundLabel(assignedSoundId)}".`);
    } else {
      onShowToast('Modo silencioso ativo para esta categoria.');
    }
  };

  const visibleBuiltInSounds = useMemo(
    () => BUILT_IN_SOUNDS.filter((s) => s.category === activeCategory),
    [activeCategory]
  );

  const activeChannelObj = NOTIFICATION_CHANNELS.find((c) => c.key === selectedChannel)!;
  const soundsActive = soundPreferences.soundsEnabled && !soundPreferences.silentMode;

  return (
    <section
      aria-label="Biblioteca de sons e alarmes do aplicativo"
      className="sky-glass rounded-3xl p-5 sm:p-6 space-y-5"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-sky-100 text-[#0E7490] flex items-center justify-center shrink-0">
            <AlarmClock className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#0F2D3E] leading-tight">
              Sons e alarmes do aplicativo
            </h2>
            <p className="text-xs text-[#4C7083] mt-0.5">
              {BUILT_IN_SOUNDS.length} sons incorporados ao aplicativo · Ouça a prévia e escolha um
              som diferente para cada lembrete
            </p>
          </div>
        </div>

        <span
          className={`self-start sm:self-auto px-3 py-1.5 rounded-xl text-xs font-semibold tabular-nums ${
            soundsActive
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
              : 'bg-slate-100 text-slate-600 border border-slate-200/80'
          }`}
        >
          {soundsActive ? `Som ativo · ${volumePercent}%` : 'Modo silencioso'}
        </span>
      </div>

      {/* Global Sound, Silent Switches & Volume Slider */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-4 p-4 rounded-2xl bg-sky-50/75 border border-sky-200/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="w-4 h-4 text-[#0E7490] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0F2D3E]">Ativar sons</p>
              <p className="text-[11px] text-[#547A8E]">Tocar alarme nos lembretes</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soundsActive}
            onClick={handleToggleSoundsEnabled}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${
              soundsActive ? 'bg-[#0E7490]' : 'bg-sky-200'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                soundsActive ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="md:col-span-3 p-4 rounded-2xl bg-sky-50/75 border border-sky-200/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <VolumeX className="w-4 h-4 text-[#4C7083] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0F2D3E]">Silencioso</p>
              <p className="text-[11px] text-[#547A8E]">Sem áudio</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soundPreferences.silentMode}
            onClick={handleToggleSilentMode}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${
              soundPreferences.silentMode ? 'bg-[#0E7490]' : 'bg-sky-200'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                soundPreferences.silentMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Volume Control Slider */}
        <div className="md:col-span-5 p-4 rounded-2xl bg-sky-50/75 border border-sky-200/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="alarm-volume-slider"
              className="text-xs font-semibold text-[#0F2D3E] inline-flex items-center gap-1.5"
            >
              {volumePercent < 40 ? (
                <Volume1 className="w-4 h-4 text-[#0E7490]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#0E7490]" />
              )}
              Volume do alarme
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#0E7490] tabular-nums">
                {volumePercent}%
              </span>
              <button
                type="button"
                onClick={() =>
                  handlePreviewSound(
                    currentChannelSoundId === 'silencioso'
                      ? DEFAULT_ALARM_SOUND_ID
                      : currentChannelSoundId,
                    currentVolume
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-white border border-sky-200 text-[11px] font-semibold text-[#0E7490] hover:bg-sky-100/60"
              >
                Ouvir
              </button>
            </div>
          </div>
          <input
            id="alarm-volume-slider"
            type="range"
            min={10}
            max={100}
            step={5}
            value={volumePercent}
            onChange={(e) => handleVolumeChange(Number(e.target.value) / 100)}
            className="w-full accent-[#0E7490] cursor-pointer"
          />
        </div>
      </div>

      {/* Step 1: Select Notification Channel */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-[#0F2D3E]">
          1. Escolha o lembrete para definir um som diferente
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {NOTIFICATION_CHANNELS.map((channel) => {
            const isSelected = selectedChannel === channel.key;
            const assignedId =
              soundPreferences.channelSounds[channel.key] || DEFAULT_ALARM_SOUND_ID;
            const assignedName = !soundsActive ? 'Silencioso' : getBuiltInSoundLabel(assignedId);

            return (
              <div
                key={channel.key}
                className={`rounded-2xl p-3.5 border transition-all flex flex-col justify-between gap-2 ${
                  isSelected
                    ? 'bg-white border-[#0E7490] ring-2 ring-[#0E7490]/15'
                    : 'bg-white/65 border-sky-200/70 hover:bg-white/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedChannel(channel.key)}
                  className="text-left w-full"
                >
                  <p className="text-sm font-semibold text-[#0F2D3E] leading-snug">
                    {channel.label}
                  </p>
                  <p className="text-[11px] text-[#547A8E] mt-0.5">{channel.description}</p>
                </button>

                <div className="pt-2 border-t border-sky-900/8 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0E7490] truncate">
                    {assignedName}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleTestChannelNotification(channel.key)}
                    aria-label={`Testar alarme de ${channel.label}`}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl bg-sky-50 text-[11px] font-semibold text-[#0E7490] hover:bg-sky-100 inline-flex items-center gap-1 shrink-0"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Testar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 2: Native Built-In Alarm Sound Library */}
      <div className="space-y-3 pt-2 border-t border-sky-900/8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#0F2D3E]">
              2. Som selecionado para:{' '}
              <span className="text-[#0E7490]">{activeChannelObj.label}</span>
            </h3>
            <p className="text-xs text-[#547A8E] mt-0.5">
              Atual:{' '}
              <strong className="text-[#0F2D3E]">
                {getBuiltInSoundLabel(currentChannelSoundId)}
              </strong>{' '}
              · Toque em Play para ouvir antes de selecionar
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectSoundForChannel('silencioso')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                currentChannelSoundId === 'silencioso'
                  ? 'bg-[#0F2D3E] text-white'
                  : 'bg-sky-50 text-[#3B6073] hover:bg-sky-100'
              }`}
            >
              <VolumeX className="w-3.5 h-3.5" />
              Silenciar este
            </button>

            <button
              type="button"
              onClick={() => handleApplyToAllChannels(currentChannelSoundId)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-50 text-[#0E7490] text-xs font-semibold hover:bg-sky-100 transition-colors"
            >
              Usar em todos
            </button>
          </div>
        </div>

        {/* Built-in Category Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SOUND_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0E7490] text-white shadow-sm'
                    : 'bg-sky-50/85 text-[#3B6073] hover:bg-sky-100'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Native Built-In Alarm Sound List */}
        <div className="divide-y divide-sky-900/8 rounded-2xl bg-white/75 border border-sky-200/70 px-3.5">
          {visibleBuiltInSounds.map((sound) => {
            const isSelected = currentChannelSoundId === sound.id;
            const isPlaying = playingId === sound.id;
            return (
              <div
                key={sound.id}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => handlePreviewSound(sound.id)}
                    aria-label={
                      isPlaying
                        ? `Parar prévia de ${sound.name}`
                        : `Ouvir prévia de ${sound.name}`
                    }
                    className={`min-h-[44px] min-w-[44px] rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                      isPlaying
                        ? 'bg-[#0E7490] text-white'
                        : 'bg-sky-50 text-[#0E7490] hover:bg-sky-100'
                    }`}
                  >
                    {isPlaying ? (
                      <Square className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0F2D3E] truncate">
                      {sound.name}
                    </p>
                    <p className="text-xs text-[#547A8E] tabular-nums">
                      {sound.description} · {sound.durationSec.toFixed(1)}s
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleSelectSoundForChannel(sound.id)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-[#0E7490] text-white'
                      : 'bg-sky-50 text-[#0F2D3E] hover:bg-sky-100'
                  }`}
                >
                  {isSelected && <Check className="w-3.5 h-3.5" />}
                  {isSelected ? 'Selecionado' : 'Escolher'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
