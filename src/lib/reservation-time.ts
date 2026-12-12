import { addDays, addHours, isWeekend, setHours, setMinutes } from "date-fns";

// Okno wydawania aut. Tę samą regułę wymusza trigger w bazie (strefa Europe/Warsaw),
// UI tylko ją podpowiada.
export const WORK_START_HOUR = 8;
export const WORK_END_HOUR = 18;
export const WORK_HOURS_LABEL = "pn–pt, 8:00–18:00";

/** Czy w tej chwili można rozpocząć wyjazd (dzień roboczy, 8:00–17:59). */
export function isWorkTime(date: Date): boolean {
  if (isWeekend(date)) return false;
  const hour = date.getHours();
  return hour >= WORK_START_HOUR && hour < WORK_END_HOUR;
}

function workDayEnd(date: Date): Date {
  return setMinutes(setHours(date, WORK_END_HOUR), 0);
}

function addWorkDays(date: Date, days: number): Date {
  let result = date;
  let left = days;
  while (left > 0) {
    result = addDays(result, 1);
    if (!isWeekend(result)) left -= 1;
  }
  return result;
}

export function suggestStartNow(): string {
  const now = new Date();
  now.setSeconds(0, 0);
  const m = now.getMinutes();
  if (m > 0 && m <= 30) now.setMinutes(30);
  else if (m > 30) {
    now.setHours(now.getHours() + 1);
    now.setMinutes(0);
  }
  return now.toISOString();
}

export type DurationPreset = "1h" | "2h" | "4h" | "eod" | "multiday";

const PRESET_HOURS: Partial<Record<DurationPreset, number>> = {
  "1h": 1,
  "2h": 2,
  "4h": 4,
};

/** Koniec rezerwacji dla presetu — nigdy po 18:00 i nigdy w weekend. */
export function applyDurationPreset(
  startIso: string,
  preset: DurationPreset,
): string {
  const start = new Date(startIso);
  const dayEnd = workDayEnd(start);
  if (preset === "multiday") {
    return workDayEnd(addWorkDays(start, 2)).toISOString();
  }
  const hours = PRESET_HOURS[preset];
  if (hours === undefined) return dayEnd.toISOString();
  const end = addHours(start, hours);
  return (end > dayEnd ? dayEnd : end).toISOString();
}
