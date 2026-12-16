import { addDays, isWeekend } from "date-fns";

// Okno wydawania aut. Tę samą regułę wymusza trigger w bazie (strefa Europe/Warsaw),
// UI tylko ją podpowiada.
export const WORK_START_HOUR = 8;
export const WORK_END_HOUR = 18;
export const WORK_HOURS_LABEL = "pn–pt, 8:00–18:00";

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

// ---------------------------------------------------------------------------
// Wybór terminu w formularzu rezerwacji (czas lokalny przeglądarki).
// Rezerwować można o każdej porze; sam termin musi mieścić się w pn–pt 8:00–18:00.
// ---------------------------------------------------------------------------

export const SLOT_MINUTES = 30;

/** Kolejne dni robocze od dziś; dziś tylko, jeśli zostało jeszcze ≥ 30 min do 18:00. */
export function upcomingWorkdays(count: number, now = new Date()): Date[] {
  const days: Date[] = [];
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lastStart = new Date(d);
  lastStart.setHours(WORK_END_HOUR, -SLOT_MINUTES, 0, 0);
  if (isWeekend(d) || now >= lastStart) d = addDays(d, 1);
  while (days.length < count) {
    if (!isWeekend(d)) days.push(d);
    d = addDays(d, 1);
  }
  return days;
}

/** Minuty od północy → Date w danym dniu. */
export function atMinutes(day: Date, minutes: number): Date {
  const d = new Date(day);
  d.setHours(0, minutes, 0, 0);
  return d;
}

/** Godziny startu co 30 min (8:00–17:30). Dziś: od bieżącego półgodzinnego slotu. */
export function startSlots(day: Date, now = new Date()): number[] {
  const slots: number[] = [];
  for (let m = WORK_START_HOUR * 60; m < WORK_END_HOUR * 60; m += SLOT_MINUTES) {
    if (atMinutes(day, m + SLOT_MINUTES) > now) slots.push(m);
  }
  return slots;
}

/**
 * Godzina wpisana ręcznie → minuty od północy: "9", "9:15", "9.15", "915", "0915".
 * null, gdy to nie jest godzina.
 */
export function parseClock(text: string): number | null {
  const m = /^(\d{1,2})(?:[:.,\s]?(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2] ?? 0);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function minutesLabel(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** "Dziś", "Jutro" albo "śr 16.12". */
export function dayLabel(day: Date, now = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (isSameLocalDay(day, today)) return "Dziś";
  if (isSameLocalDay(day, addDays(today, 1))) return "Jutro";
  return day.toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "numeric" });
}
