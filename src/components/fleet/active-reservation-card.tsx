"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Clock, KeyRound, MapPin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRange } from "@/lib/format";
import { dayLabel, passState } from "@/lib/reservation-time";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { Reservation, Vehicle } from "@/types";

type Props = {
  reservation: Reservation;
  vehicle: Vehicle;
  onPickup: () => void;
  onShowPass: () => void;
  onReturn: () => void;
  onExtend: (minutes: 30 | 60) => void;
  extending?: boolean;
};

/** Odświeża "teraz" co 30 s, żeby karta sama przeszła z "za wcześnie" w "odbierz". */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function ActiveReservationCard({
  reservation,
  vehicle,
  onPickup,
  onShowPass,
  onReturn,
  onExtend,
  extending,
}: Props) {
  const now = useNow();
  const inProgress = reservation.status === "in_progress";
  const state = passState(reservation, now);
  const late = inProgress && new Date(reservation.effective_end) < now;

  const badge = inProgress
    ? late
      ? { label: "Spóźniony zwrot", className: "bg-rose-600 text-white" }
      : { label: "W trasie", className: "bg-amber-500 text-white" }
    : state.kind === "valid"
      ? { label: "Do odbioru", className: "bg-emerald-600 text-white" }
      : { label: "Zaplanowana", className: "bg-zinc-900 text-white" };

  const start = new Date(reservation.planned_start);

  return (
    <article className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex gap-4 p-4 sm:p-5">
        <div className="min-w-0 flex-1 space-y-2">
          <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", badge.className)}>
            {badge.label}
          </span>
          <div>
            <h2 className="truncate text-xl font-semibold tracking-tight text-zinc-900">
              {vehicle.name}
            </h2>
            <p className="font-mono text-sm text-zinc-500">{vehicle.plate_number}</p>
          </div>
          <dl className="space-y-1 text-sm text-zinc-700">
            <div className="flex items-center gap-2">
              <Clock className="size-4 shrink-0 text-zinc-400" />
              <dt className="sr-only">Termin</dt>
              <dd>
                {dayLabel(start, now)}, {formatRange(reservation.planned_start, reservation.effective_end)}
              </dd>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="size-4 shrink-0 text-zinc-400" />
              <dt className="sr-only">Cel</dt>
              <dd className="truncate">{reservation.purpose}</dd>
            </div>
          </dl>
        </div>
        <div className="relative hidden h-24 w-32 shrink-0 overflow-hidden rounded-2xl bg-zinc-100 min-[380px]:block sm:h-28 sm:w-44">
          <Image
            src={vehicleImageSrc(vehicle)}
            alt={vehicle.name}
            fill
            className="object-cover"
            sizes="176px"
            priority
          />
        </div>
      </div>

      <div className="space-y-2 border-t border-zinc-100 bg-zinc-50/60 p-4 sm:p-5">
        {state.kind === "too_early" ? (
          <p className="text-sm text-zinc-600">
            Przepustka i odbiór auta od{" "}
            <span className="font-semibold text-zinc-900">
              {state.from.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })}
            </span>
            {dayLabel(state.from, now) !== "Dziś" ? ` (${dayLabel(state.from, now).toLowerCase()})` : ""}.{" "}
            <Link href="/my-trips" className="font-medium text-zinc-900 underline underline-offset-4">
              Zmień lub anuluj
            </Link>
          </p>
        ) : null}

        {!inProgress && state.kind === "valid" ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="touch" className="bg-emerald-600 hover:bg-emerald-700" onClick={onShowPass}>
              <KeyRound className="size-5" />
              Pokaż portierowi
            </Button>
            <Button size="touch" variant="outline" onClick={onPickup}>
              Mam kluczyk — wpisz licznik
            </Button>
          </div>
        ) : null}

        {!inProgress && state.kind === "expired" ? (
          <p className="text-sm font-medium text-rose-700">
            Rezerwacja wygasła — auto nie zostało odebrane w ciągu 30 minut.
          </p>
        ) : null}

        {inProgress ? (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button size="touch" onClick={onReturn}>
                Zwróć auto
              </Button>
              <Button size="touch" variant="outline" onClick={onShowPass}>
                <KeyRound className="size-5" />
                Przepustka
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([30, 60] as const).map((m) => (
                <Button
                  key={m}
                  variant="ghost"
                  className="h-11 rounded-xl text-sm text-zinc-700"
                  disabled={extending}
                  onClick={() => onExtend(m)}
                >
                  <Plus className="size-4" />
                  Przedłuż o {m} min
                </Button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </article>
  );
}
