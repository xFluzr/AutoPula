"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { KeyRound, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";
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
  /** Zmiana terminu zaplanowanej rezerwacji (przed odbiorem). */
  onReschedule?: () => void;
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

function clock(d: Date) {
  return d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
}

/** Aktywna rezerwacja jako główny element ekranu: status, auto, jedna główna akcja. */
export function ActiveReservationCard({
  reservation,
  vehicle,
  onPickup,
  onShowPass,
  onReturn,
  onExtend,
  onReschedule,
  extending,
}: Props) {
  const now = useNow();
  const inProgress = reservation.status === "in_progress";
  const state = passState(reservation, now);
  const late = inProgress && new Date(reservation.effective_end) < now;
  const start = new Date(reservation.planned_start);
  const end = new Date(reservation.effective_end);

  const head = inProgress
    ? late
      ? { title: "Spóźniony zwrot", sub: `Zwrot był planowany na ${clock(end)}`, dot: "bg-rose-500" }
      : { title: "W trasie", sub: `Zwrot do ${clock(end)}`, dot: "bg-amber-500" }
    : state.kind === "valid"
      ? { title: "Auto czeka na Ciebie", sub: "Pokaż przepustkę na portierni", dot: "bg-emerald-500" }
      : state.kind === "too_early"
        ? {
            title: `Odbiór od ${clock(state.from)}`,
            sub: `${dayLabel(start, now)}, ${clock(start)}–${formatTime(reservation.effective_end)}`,
            dot: "bg-zinc-400",
          }
        : { title: "Rezerwacja wygasła", sub: "Auto nie zostało odebrane w ciągu 30 min", dot: "bg-rose-500" };

  return (
    <article className="overflow-hidden rounded-3xl bg-zinc-50 ring-1 ring-zinc-200 md:bg-white md:shadow-sm">
      <div className="space-y-4 p-4">
        <div>
          <p className="flex items-center gap-2 text-2xl font-bold tracking-tight text-zinc-900">
            <span className={cn("size-2.5 shrink-0 rounded-full", head.dot)} />
            {head.title}
          </p>
          <p className="mt-0.5 text-sm text-zinc-500">{head.sub}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-zinc-900">{vehicle.name}</p>
            <span className="mt-1 inline-block rounded-md border-2 border-zinc-900 bg-white px-1.5 py-0.5 font-mono text-sm font-bold tracking-wider text-zinc-900">
              {vehicle.plate_number}
            </span>
            <p className="mt-2 flex items-center gap-1.5 truncate text-sm text-zinc-600">
              <MapPin className="size-4 shrink-0 text-zinc-400" />
              {reservation.purpose}
            </p>
          </div>
          <div className="relative h-20 w-28 shrink-0 overflow-hidden rounded-2xl bg-zinc-100">
            <Image
              src={vehicleImageSrc(vehicle)}
              alt={vehicle.name}
              fill
              className="object-cover"
              sizes="112px"
              priority
            />
          </div>
        </div>
      </div>

      <div className="space-y-2 px-4 pb-4">
        {!inProgress && state.kind === "valid" ? (
          <>
            <Button
              size="touch"
              className="h-14 w-full rounded-2xl bg-emerald-600 text-base hover:bg-emerald-700"
              onClick={onShowPass}
            >
              <KeyRound className="size-5" />
              Pokaż portierowi
            </Button>
            <Button size="touch" variant="ghost" className="w-full rounded-2xl" onClick={onPickup}>
              Mam kluczyk — wpisz licznik
            </Button>
          </>
        ) : null}

        {!inProgress && state.kind === "too_early" ? (
          onReschedule ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" className="h-11 flex-1 rounded-xl bg-white" onClick={onReschedule}>
                Zmień termin
              </Button>
              <Link
                href="/my-trips"
                className="px-3 text-sm font-medium text-zinc-600 underline underline-offset-4"
              >
                Anuluj
              </Link>
            </div>
          ) : (
            <Link
              href="/my-trips"
              className="block text-center text-sm font-medium text-zinc-600 underline underline-offset-4"
            >
              Zmień lub anuluj
            </Link>
          )
        ) : null}

        {inProgress ? (
          <>
            <Button size="touch" className="h-14 w-full rounded-2xl text-base" onClick={onReturn}>
              Zwróć auto
            </Button>
            <div className="grid grid-cols-3 gap-2">
              {([30, 60] as const).map((m) => (
                <Button
                  key={m}
                  variant="outline"
                  className="h-11 rounded-xl bg-white text-sm"
                  disabled={extending}
                  onClick={() => onExtend(m)}
                >
                  +{m} min
                </Button>
              ))}
              <Button variant="outline" className="h-11 rounded-xl bg-white text-sm" onClick={onShowPass}>
                <KeyRound className="size-4" />
                Przepustka
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </article>
  );
}
