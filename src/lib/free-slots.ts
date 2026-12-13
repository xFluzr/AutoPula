import type { BusySlot } from "@/lib/api";
import { SLOT_MINUTES, WORK_END_HOUR, WORK_START_HOUR, atMinutes, minutesLabel } from "@/lib/reservation-time";

/** Półgodzinne okienko dnia pracy z liczbą wolnych aut. */
export type DaySlot = {
  /** Minuty od północy (8:00 = 480). */
  minutes: number;
  free: number;
  past: boolean;
};

/**
 * Wolne auta w każdym półgodzinnym okienku 8:00–18:00 danego dnia.
 * `ignoreId`: przy zmianie terminu własna rezerwacja nie zajmuje auta.
 */
export function daySlots(
  day: Date,
  vehicleIds: string[],
  busy: BusySlot[],
  now: Date,
  ignoreId?: string,
): DaySlot[] {
  const slots: DaySlot[] = [];
  const relevant = busy.filter((b) => b.id !== ignoreId);
  for (let m = WORK_START_HOUR * 60; m < WORK_END_HOUR * 60; m += SLOT_MINUTES) {
    const s = atMinutes(day, m).getTime();
    const e = atMinutes(day, m + SLOT_MINUTES).getTime();
    const taken = new Set(
      relevant
        .filter((b) => new Date(b.planned_start).getTime() < e && new Date(b.effective_end).getTime() > s)
        .map((b) => b.vehicle_id),
    );
    slots.push({
      minutes: m,
      free: vehicleIds.filter((id) => !taken.has(id)).length,
      past: e <= now.getTime(),
    });
  }
  return slots;
}

/** Ciągłe przedziały z co najmniej jednym wolnym autem, np. „8:00–10:30, 13:00–18:00”. */
export function freeRanges(slots: DaySlot[]): string[] {
  const ranges: string[] = [];
  let from: number | null = null;
  for (const slot of [...slots, null]) {
    const open = slot !== null && !slot.past && slot.free > 0;
    if (open && from === null) from = slot.minutes;
    if (!open && from !== null) {
      const to = slot ? slot.minutes : WORK_END_HOUR * 60;
      ranges.push(`${minutesLabel(from)}–${minutesLabel(to)}`);
      from = null;
    }
  }
  return ranges;
}
