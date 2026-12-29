import { NotificationChannelKey, SoundCategoryId } from '../types';

export interface BuiltInSound {
  id: string;
  name: string;
  description: string;
  category: SoundCategoryId;
  durationSec: number;
  fileUrl: string;
}

export const DEFAULT_ALARM_SOUND_ID = 'pulso-radar';

export const SOUND_CATEGORIES: { id: SoundCategoryId; label: string }[] = [
  { id: 'despertador', label: 'Sons de despertador' },
  { id: 'alarmes', label: 'Alarmes fortes' },
  { id: 'alertas', label: 'Toques de alerta' },
  { id: 'progressivos', label: 'Alarmes progressivos' },
];

export const NOTIFICATION_CHANNELS: {
  key: NotificationChannelKey;
  label: string;
  description: string;
}[] = [
  {
    key: 'metas',
    label: 'Lembrete de metas',
    description: 'Avisos das suas 27 metas de 2027',
  },
  {
    key: 'atividades',
    label: 'Lembrete de atividades',
    description: 'Passos e tarefas agendadas no calendário',
  },
  {
    key: 'prazos',
    label: 'Avisos de prazos',
    description: 'Alertas de datas próximas e atrasos',
  },
  {
    key: 'versiculo',
    label: 'Versículo bíblico do dia',
    description: 'Palavra diária NVI no horário escolhido',
  },
  {
    key: 'resumoSemanal',
    label: 'Revisão semanal e mensal',
    description: 'Balanço de progresso e metas da semana',
  },
  {
    key: 'outros',
    label: 'Outros lembretes e agendados',
    description: 'Lembretes com data marcada e avisos gerais',
  },
];

/**
 * Native built-in alarm & alert sound library embedded in /public/sounds/*.wav.
 * 16 original, bold, unmistakable alarm tones inspired by classic alarm clocks —
 * zero gentle/nature/water sounds and zero external upload dependencies.
 */
export const BUILT_IN_SOUNDS: BuiltInSound[] = [
  // Sons de despertador
  {
    id: 'pulso-radar',
    name: 'Pulso Radar',
    description: 'Cadência clássica e marcante estilo despertador de celular',
    category: 'despertador',
    durationSec: 2.6,
    fileUrl: '/sounds/pulso-radar.wav',
  },
  {
    id: 'despertador-digital',
    name: 'Despertador Digital',
    description: 'Bipes quádruplos agudos e inconfundíveis',
    category: 'despertador',
    durationSec: 2.5,
    fileUrl: '/sounds/despertador-digital.wav',
  },
  {
    id: 'campainha-dupla',
    name: 'Campainha Dupla',
    description: 'Toque metálico vibrante de despertador tradicional',
    category: 'despertador',
    durationSec: 2.4,
    fileUrl: '/sounds/campainha-dupla.wav',
  },
  {
    id: 'toque-despertar',
    name: 'Toque Despertar',
    description: 'Sequência percussiva forte e brilhante para acordar',
    category: 'despertador',
    durationSec: 2.5,
    fileUrl: '/sounds/toque-despertar.wav',
  },

  // Alarmes fortes
  {
    id: 'alarme-maximo',
    name: 'Alarme Máximo',
    description: 'Sirene dupla intensa de alta projeção',
    category: 'alarmes',
    durationSec: 2.5,
    fileUrl: '/sounds/alarme-maximo.wav',
  },
  {
    id: 'sinal-urgente',
    name: 'Sinal Urgente',
    description: 'Rajadas rápidas e fortes para atenção imediata',
    category: 'alarmes',
    durationSec: 2.4,
    fileUrl: '/sounds/sinal-urgente.wav',
  },
  {
    id: 'impacto-sonoro',
    name: 'Impacto Sonoro',
    description: 'Acorde eletrônico vigoroso e repetitivo',
    category: 'alarmes',
    durationSec: 2.5,
    fileUrl: '/sounds/impacto-sonoro.wav',
  },
  {
    id: 'buzina-alerta',
    name: 'Alerta Intenso',
    description: 'Pulso grave e agudo combinado de alto alcance',
    category: 'alarmes',
    durationSec: 2.4,
    fileUrl: '/sounds/buzina-alerta.wav',
  },

  // Toques de alerta
  {
    id: 'toque-triplo',
    name: 'Toque Triplo',
    description: 'Três notas agudas e nítidas de aviso imediato',
    category: 'alertas',
    durationSec: 1.7,
    fileUrl: '/sounds/toque-triplo.wav',
  },
  {
    id: 'sinal-digital',
    name: 'Sinal Digital',
    description: 'Duplo pulso eletrônico claro e direto',
    category: 'alertas',
    durationSec: 1.5,
    fileUrl: '/sounds/sinal-digital.wav',
  },
  {
    id: 'chamada-foco',
    name: 'Chamada de Foco',
    description: 'Sequência ascendente forte para ação imediata',
    category: 'alertas',
    durationSec: 1.9,
    fileUrl: '/sounds/chamada-foco.wav',
  },
  {
    id: 'nota-aguda',
    name: 'Alerta Cristalino',
    description: 'Toque percussivo brilhante de alta clareza',
    category: 'alertas',
    durationSec: 1.6,
    fileUrl: '/sounds/nota-aguda.wav',
  },

  // Alarmes progressivos
  {
    id: 'crescendo-despertar',
    name: 'Crescendo Despertar',
    description: 'Começa firme e aumenta o volume a cada pulso',
    category: 'progressivos',
    durationSec: 3.1,
    fileUrl: '/sounds/crescendo-despertar.wav',
  },
  {
    id: 'aceleracao-alerta',
    name: 'Aceleração de Alerta',
    description: 'Pulsos que aceleram o ritmo e ganham força',
    category: 'progressivos',
    durationSec: 3.1,
    fileUrl: '/sounds/aceleracao-alerta.wav',
  },
  {
    id: 'escalada-sonora',
    name: 'Escalada Sonora',
    description: 'Notas ascendentes progressivas com final marcante',
    category: 'progressivos',
    durationSec: 3.1,
    fileUrl: '/sounds/escalada-sonora.wav',
  },
  {
    id: 'pulso-crescente',
    name: 'Pulso Crescente',
    description: 'Despertador progressivo com batida cada vez mais firme',
    category: 'progressivos',
    durationSec: 3.0,
    fileUrl: '/sounds/pulso-crescente.wav',
  },
];

const LEGACY_SOUND_MAP: Record<string, string> = {
  'brisa-celeste': 'pulso-radar',
  'gota-de-orvalho': 'sinal-digital',
  'luz-da-manha': 'crescendo-despertar',
  'sino-de-cristal': 'campainha-dupla',
  'sinos-suaves': 'campainha-dupla',
  'sino-do-amanhecer': 'escalada-sonora',
  'canto-do-amanhecer': 'despertador-digital',
  'passaros-no-ceu': 'toque-triplo',
  'riacho-sereno': 'crescendo-despertar',
  'harpa-de-paz': 'chamada-foco',
  'piano-sereno': 'escalada-sonora',
  'melodia-de-esperanca': 'toque-despertar',
  'toque-objetivo': 'sinal-digital',
  'alerta-luminoso': 'toque-triplo',
  'foco-e-constancia': 'chamada-foco',
};

export function normalizeSoundId(soundId: string | undefined): string {
  if (!soundId) return DEFAULT_ALARM_SOUND_ID;
  if (soundId === 'silencioso') return 'silencioso';
  if (BUILT_IN_SOUNDS.some((s) => s.id === soundId)) return soundId;
  if (LEGACY_SOUND_MAP[soundId]) return LEGACY_SOUND_MAP[soundId];
  return DEFAULT_ALARM_SOUND_ID;
}

export function getBuiltInSoundLabel(soundId: string): string {
  if (soundId === 'silencioso') return 'Silencioso';
  const builtIn = BUILT_IN_SOUNDS.find((s) => s.id === soundId);
  if (builtIn) return builtIn.name;
  return 'Pulso Radar';
}

let activeHtmlAudio: HTMLAudioElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeFallbackGain: GainNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function stopCurrentPreview(): void {
  if (activeHtmlAudio) {
    activeHtmlAudio.pause();
    activeHtmlAudio.currentTime = 0;
    activeHtmlAudio = null;
  }
  if (activeFallbackGain) {
    try {
      activeFallbackGain.gain.cancelScheduledValues(0);
      activeFallbackGain.gain.value = 0;
      activeFallbackGain.disconnect();
    } catch {
      // ignore disconnect errors
    }
    activeFallbackGain = null;
  }
}

function playWebAudioFallback(volume: number): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;
  const master = ctx.createGain();
  master.gain.setValueAtTime(volume, ctx.currentTime);
  master.connect(ctx.destination);
  activeFallbackGain = master;

  [0, 0.2, 0.4, 0.72, 0.92].forEach((offset, idx) => {
    const t = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(idx % 2 === 0 ? 1174.66 : 1567.98, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + 0.18);
  });
  return true;
}

export async function playSoundPreview(soundId: string, volume = 0.85): Promise<boolean> {
  stopCurrentPreview();
  if (!soundId || soundId === 'silencioso') return false;

  const normalized = normalizeSoundId(soundId);
  const sound = BUILT_IN_SOUNDS.find((s) => s.id === normalized) || BUILT_IN_SOUNDS[0];
  const clampedVolume = Math.max(0.1, Math.min(1, volume));

  try {
    const audio = new Audio(sound.fileUrl);
    audio.volume = clampedVolume;
    audio.preload = 'auto';
    activeHtmlAudio = audio;
    audio.onended = () => {
      if (activeHtmlAudio === audio) {
        activeHtmlAudio = null;
      }
    };
    await audio.play();
    return true;
  } catch {
    return playWebAudioFallback(clampedVolume);
  }
}
