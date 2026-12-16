"use client";

import { freeRanges, type DaySlot } from "@/lib/free-slots";
import { SLOT_MINUTES, minutesLabel } from "@/lib/reservation-time";
import { cn } from "@/lib/utils";

type Props = {
  slots: DaySlot[] | null;
  total: number;
  /** Wybrany przedział w minutach dnia (podświetlony na pasku). */
  selected: { from: number; to: number } | null;
  onPick: (minutes: number) => void;
};

/** Pasek 8:00–18:00: ile aut jest wolnych w każdej półgodzinie; kliknięcie ustawia start. */
export function FreeHours({ slots, total, selected, onPick }: Props) {
  if (!slots) {
    return <div className="h-16 animate-pulse rounded-xl bg-zinc-100" aria-hidden />;
  }
  const ranges = freeRanges(slots);

  return (
    <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-white p-3">
      <p className="text-sm text-zinc-700">
        {ranges.length > 0 ? (
          <>
            <span className="font-medium text-zinc-900">Wolne auto: </span>
            {ranges.join(", ")}
          </>
        ) : (
          <span className="font-medium text-rose-700">Tego dnia nie ma już wolnego auta.</span>
        )}
      </p>
      <div className="flex gap-0.5" role="group" aria-label="Wolne auta w ciągu dnia">
        {slots.map((s) => {
          // Godziny bywają co do minuty: okienko jest zaznaczone, gdy termin choć częściowo w nie wchodzi.
          const inRange =
            selected !== null && s.minutes + SLOT_MINUTES > selected.from && s.minutes < selected.to;
          const label = `${minutesLabel(s.minutes)}–${minutesLabel(s.minutes + SLOT_MINUTES)}: ${
            s.past ? "minęło" : s.free === 0 ? "wszystkie zajęte" : `wolne ${s.free} z ${total}`
          }`;
          return (
            <button
              key={s.minutes}
              type="button"
              title={label}
              aria-label={label}
              disabled={s.past || s.free === 0}
              onClick={() => onPick(s.minutes)}
              className={cn(
                "h-8 flex-1 rounded-[3px] transition-[box-shadow,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900",
                s.past
                  ? "bg-zinc-100"
                  : s.free === 0
                    ? "bg-rose-200"
                    : s.free === total
                      ? "bg-emerald-500 hover:opacity-80"
                      : "bg-emerald-200 hover:opacity-80",
                inRange && "shadow-[inset_0_-5px_0_0_rgb(24_24_27)]",
                (s.past || s.free === 0) && "cursor-not-allowed",
              )}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-[0.625rem] tabular-nums text-zinc-400" aria-hidden>
        {[8, 10, 12, 14, 16, 18].map((h) => (
          <span key={h}>{h}:00</span>
        ))}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-zinc-500">
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-emerald-500" /> wszystkie wolne
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-emerald-200" /> część wolna
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-rose-200" /> zajęte
        </span>
        <span className="flex items-center gap-1">
          <span className="h-1 w-2.5 rounded-sm bg-zinc-900" /> Twój termin
        </span>
        <span className="text-zinc-400">· dotknij, by ustawić start</span>
      </p>
    </div>
  );
}
