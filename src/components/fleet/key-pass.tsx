"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatRange } from "@/lib/format";
import { passState } from "@/lib/reservation-time";
import { cn } from "@/lib/utils";
import type { Reservation, Vehicle } from "@/types";

type Props = {
  reservation: Reservation;
  vehicle: Vehicle;
  fullName: string;
  onClose: () => void;
};

/**
 * Pełnoekranowa przepustka do pokazania na portierni. Żywy zegar z sekundami
 * i pulsująca kropka utrudniają pokazanie starego zrzutu ekranu.
 */
export function KeyPass({ reservation, vehicle, fullName, onClose }: Props) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Ekran nie gaśnie, dopóki przepustka jest otwarta (jeśli przeglądarka pozwala).
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => {});
    return () => void lock?.release();
  }, []);

  const state = passState(reservation, now);
  const valid = state.kind === "valid";

  const headline =
    state.kind === "valid"
      ? "WYDAJ KLUCZYK"
      : state.kind === "too_early"
        ? "ZA WCZEŚNIE"
        : "NIEWAŻNA";
  const subline =
    state.kind === "valid"
      ? reservation.status === "in_progress"
        ? "Auto odebrane — w trasie"
        : "Rezerwacja aktywna"
      : state.kind === "too_early"
        ? `Przepustka ważna od ${state.from.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })}`
        : "Rezerwacja wygasła — nie wydawaj kluczyka";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Przepustka dla portiera"
      className={cn(
        "fixed inset-0 z-50 flex flex-col gap-4 overflow-y-auto items-center justify-between px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-white",
        valid ? "bg-emerald-600" : state.kind === "too_early" ? "bg-amber-500" : "bg-rose-600",
      )}
    >
      <div className="flex w-full justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white/20 p-3"
          aria-label="Zamknij"
        >
          <X className="size-6" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-6 text-center">
        <div className="flex items-center gap-3">
          <span className="relative flex size-4">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
            <span className="relative inline-flex size-4 rounded-full bg-white" />
          </span>
          <p className="text-4xl font-black tracking-tight">{headline}</p>
        </div>
        <p className="text-lg font-medium text-white/90">{subline}</p>

        <div className="w-full max-w-sm space-y-1 rounded-3xl bg-white/15 px-6 py-5">
          <p className="text-3xl font-bold">{fullName}</p>
          <p className="text-2xl font-semibold">{vehicle.name}</p>
          <p className="font-mono text-2xl tracking-widest">{vehicle.plate_number}</p>
          <p className="pt-2 text-xl">
            {formatRange(reservation.planned_start, reservation.effective_end)}
          </p>
        </div>
      </div>

      <div className="text-center">
        <p className="font-mono text-6xl font-bold tabular-nums">
          {now.toLocaleTimeString("pl-PL")}
        </p>
        <p className="mt-1 text-base text-white/80">
          {now.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </div>
    </div>
  );
}
