import { AppState } from '../types';
import { getCurrent2027DayOfYear } from './verses2027';

export const OFFICIAL_SKY_BG =
  '/assets/aistudio/WhatsApp_Image_2026-12-28_at_11.21.01_636ae25c.jpeg';

export const INSPIRATION_PRESETS = [
  {
    id: 'sky',
    label: 'Céu Oficial',
    url: OFFICIAL_SKY_BG,
  },
  {
    id: 'faith',
    label: 'Fé e Devocional',
    url: '/src/assets/images/goal_inspiration_faith_1798464959245.jpg',
  },
  {
    id: 'wellness',
    label: 'Saúde e Bem-estar',
    url: '/src/assets/images/goal_inspiration_wellness_1798464962144.jpg',
  },
  {
    id: 'travel',
    label: 'Horizontes e Viagens',
    url: '/src/assets/images/goal_inspiration_travel_1798464962929.jpg',
  },
];

export const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const MONTHS_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export const WEEKDAYS_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const MILESTONES = [
  { count: 1, title: 'Primeira meta concluída', subtitle: 'O primeiro passo de fé e constância em 2027.' },
  { count: 5, title: '5 metas concluídas', subtitle: 'Disciplina transformada em hábito real.' },
  { count: 10, title: '10 metas concluídas', subtitle: 'Dez propósitos vividos com dedicação.' },
  { count: 15, title: '15 metas concluídas', subtitle: 'Mais da metade da sua jornada concluída.' },
  { count: 20, title: '20 metas concluídas', subtitle: 'Firmeza admirável rumo ao céu de possibilidades.' },
  { count: 27, title: '27 metas concluídas', subtitle: 'Todas as 27 metas de 2027 realizadas com graça!' },
];

export function createInitialAppState(): AppState {
  const todayDay = getCurrent2027DayOfYear();

  return {
    version: 2,
    profile: {
      name: 'Jhessica',
      yearTheme: '',
      faithPinEnabled: false,
      faithPin: '',
    },
    goals: [],
    customCategories: [],
    activities: [],
    favoriteVerseDays: [],
    viewedVerseDays: [todayDay],
    faithEntries: [],
    notifications: {
      masterEnabled: false,
      dailyEnabled: true,
      dailyDate: '',
      dailyTime: '08:00',
      dailyMessage: 'Hora de cuidar das suas 27 metas e dar mais um passo em 2027!',
      verseReminderEnabled: true,
      verseReminderTime: '07:30',
      weeklyEnabled: true,
      weeklyDay: 0,
      weeklyTime: '19:00',
      monthlyEnabled: true,
      monthlyDay: 1,
      monthlyTime: '09:00',
      deadlineAlertsEnabled: true,
      deadlineDaysBefore: 3,
      deadlineAlertTime: '09:00',
      overdueAlertsEnabled: true,
      scheduledReminders: [],
      soundPreferences: {
        soundsEnabled: true,
        silentMode: false,
        volume: 0.85,
        defaultSoundId: 'pulso-radar',
        channelSounds: {
          metas: 'pulso-radar',
          atividades: 'despertador-digital',
          prazos: 'alarme-maximo',
          versiculo: 'chamada-foco',
          resumoSemanal: 'crescendo-despertar',
          outros: 'toque-triplo',
        },
      },
    },
    achievements: MILESTONES.map((m) => ({ milestone: m.count })),
    celebrated27: false,
    dismissedReminderIds: [],
    snoozedReminders: {},
  };
}
