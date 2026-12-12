import { format, parseISO, isValid } from "date-fns";
import { pl } from "date-fns/locale";

export function formatKm(km: number): string {
  return `${km.toLocaleString("pl-PL")} km`;
}

export function formatTime(iso: string): string {
  const d = parseISO(iso);
  if (!isValid(d)) return "—";
  return format(d, "HH:mm", { locale: pl });
}

export function formatDateTime(iso: string): string {
  const d = parseISO(iso);
  if (!isValid(d)) return "—";
  return format(d, "d MMM, HH:mm", { locale: pl });
}

export function formatDate(iso: string): string {
  const d = parseISO(iso);
  if (!isValid(d)) return "—";
  return format(d, "d MMMM yyyy", { locale: pl });
}

export function formatRange(startIso: string, endIso: string): string {
  return `${formatTime(startIso)}–${formatTime(endIso)}`;
}

export function hoursBetween(startIso: string, endIso: string): number {
  const start = parseISO(startIso).getTime();
  const end = parseISO(endIso).getTime();
  return Math.max(0, (end - start) / 3_600_000);
}
