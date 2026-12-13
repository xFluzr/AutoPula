import { addDays, addMonths, addYears, startOfMonth, startOfWeek, startOfYear } from "date-fns";

/** Okres raportu floty. Tydzień od poniedziałku (jak ISO i fleet_report w bazie). */
export type ReportPeriod = "week" | "month" | "year";

export const REPORT_PERIODS: { id: ReportPeriod; label: string }[] = [
  { id: "week", label: "Tydzień" },
  { id: "month", label: "Miesiąc" },
  { id: "year", label: "Rok" },
];

/** Początek okresu zawierającego `anchor` (czas lokalny). */
export function periodStart(kind: ReportPeriod, anchor: Date): Date {
  if (kind === "week") return startOfWeek(anchor, { weekStartsOn: 1 });
  if (kind === "month") return startOfMonth(anchor);
  return startOfYear(anchor);
}

/** Przesunięcie o `delta` okresów (‹ / ›). */
export function shiftPeriod(kind: ReportPeriod, anchor: Date, delta: number): Date {
  const start = periodStart(kind, anchor);
  if (kind === "week") return addDays(start, 7 * delta);
  if (kind === "month") return addMonths(start, delta);
  return addYears(start, delta);
}

/** [od, do) okresu — do filtrowania przejazdów po dacie zwrotu, jak raport w bazie. */
export function periodBounds(kind: ReportPeriod, anchor: Date): { from: Date; to: Date } {
  const from = periodStart(kind, anchor);
  return { from, to: shiftPeriod(kind, from, 1) };
}

/** Dzień w formacie yyyy-MM-dd (parametr p_day dla fleet_report). */
export function dayParam(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** „7–13 gru 2026”, „grudzień 2026”, „2026”. */
export function periodLabel(kind: ReportPeriod, anchor: Date): string {
  const { from, to } = periodBounds(kind, anchor);
  if (kind === "year") return String(from.getFullYear());
  if (kind === "month") return from.toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
  const last = addDays(to, -1);
  const sameMonth = from.getMonth() === last.getMonth();
  const left = sameMonth
    ? String(from.getDate())
    : from.toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
  return `${left}–${last.toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" })}`;
}
