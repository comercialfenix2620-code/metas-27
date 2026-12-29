import { DailyVerse } from '../types';
import { VERSES_PART_1 } from './versesPart1';
import { VERSES_PART_2 } from './versesPart2';

export const BIBLE_COPYRIGHT_NOTICE =
  'Versículos inspirados na Nova Versão Internacional (NVI) para sua meditação diária ao longo de 2027.';

const RAW_VERSES: [string, string, string][] = [...VERSES_PART_1, ...VERSES_PART_2];

function dayOfYearToDate2027(dayOfYear: number): string {
  const d = new Date(Date.UTC(2027, 0, dayOfYear));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export const VERSES_2027: DailyVerse[] = Array.from({ length: 365 }, (_, index) => {
  const dayOfYear = index + 1;
  const [reference, text, reflection] = RAW_VERSES[index % RAW_VERSES.length];
  return {
    dayOfYear,
    date2027: dayOfYearToDate2027(dayOfYear),
    reference,
    text,
    translation: 'NVI',
    reflection,
  };
});

/**
 * Returns the day of year (1..365) mapped to 2027.
 */
export function getCurrent2027DayOfYear(date: Date = new Date()): number {
  const month = date.getMonth();
  const day = date.getDate();
  const diffDays =
    Math.floor(
      (Date.UTC(2027, month, month === 1 && day === 29 ? 28 : day) - Date.UTC(2027, 0, 1)) /
        864e5
    ) + 1;
  return Math.max(1, Math.min(365, diffDays));
}

export function getVerseByDayOfYear(dayOfYear: number): DailyVerse {
  return VERSES_2027[Math.max(1, Math.min(365, dayOfYear)) - 1];
}

export function getVerseByDate2027(isoDate: string): DailyVerse {
  const found = VERSES_2027.find((v) => v.date2027 === isoDate);
  if (found) return found;
  return VERSES_2027[0];
}

export function getToday2027ISO(date: Date = new Date()): string {
  return dayOfYearToDate2027(getCurrent2027DayOfYear(date));
}
