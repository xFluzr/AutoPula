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

// Przepustka dla portiera: od 15 min przed startem; rezerwacja bez odbioru
// wygasa 30 min po starcie.
export const PASS_EARLY_MIN = 15;
export const NO_SHOW_GRACE_MIN = 30;

export type PassState =
  | { kind: "too_early"; from: Date }
  | { kind: "valid" }
  | { kind: "expired" };

export function passState(
  r: { status: string; planned_start: string; effective_end: string },
  now: Date,
): PassState {
  const start = new Date(r.planned_start).getTime();
  const end = new Date(r.effective_end).getTime();
  const t = now.getTime();
  if (r.status === "in_progress") return t <= end ? { kind: "valid" } : { kind: "expired" };
  if (r.status !== "booked") return { kind: "expired" };
  const from = start - PASS_EARLY_MIN * 60_000;
  if (t < from) return { kind: "too_early", from: new Date(from) };
  if (t > start + NO_SHOW_GRACE_MIN * 60_000 || t > end) return { kind: "expired" };
  return { kind: "valid" };
}
