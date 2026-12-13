"use client";

import Image from "next/image";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRange } from "@/lib/format";
import { vehicleImageSrc } from "@/lib/vehicle-images";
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

export function ActiveReservationCard({
  reservation,
  vehicle,
  onPickup,
  onShowPass,
  onReturn,
  onExtend,
  extending,
}: Props) {
  const inProgress = reservation.status === "in_progress";

  return (
    <div className="overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-sm ring-1 ring-emerald-100">
      <div className="relative aspect-[16/9] bg-zinc-100">
        <Image
          src={vehicleImageSrc(vehicle)}
          alt={vehicle.name}
          fill
          className="object-cover"
          sizes="(max-width: 640px) 100vw, 640px"
          priority
        />
        <span className="absolute left-3 top-3 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow">
          {inProgress ? "W TRASIE" : "ZAREZERWOWANE"}
        </span>
      </div>
      <div className="space-y-4 p-4">
        <div>
          <p className="text-2xl font-bold tracking-tight text-zinc-900">
            {vehicle.name}
          </p>
          <p className="font-mono text-sm text-zinc-500">{vehicle.plate_number}</p>
          <p className="mt-2 text-base text-zinc-600">
            {formatRange(reservation.planned_start, reservation.effective_end)}
          </p>
        </div>

        <Button
          variant="outline"
          className="h-14 w-full border-emerald-300 text-lg font-bold text-emerald-700"
          onClick={onShowPass}
        >
          <KeyRound className="size-5" />
          Pokaż portierowi
        </Button>

        {!inProgress ? (
          <Button className="h-16 w-full text-xl font-bold" onClick={onPickup}>
            ODBIERZ — wpisz przebieg
          </Button>
        ) : (
          <Button
            className="h-16 w-full bg-emerald-600 text-xl font-bold hover:bg-emerald-700"
            onClick={onReturn}
          >
            ZWRÓĆ AUTO
          </Button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className="h-12 text-base"
            disabled={extending}
            onClick={() => onExtend(30)}
          >
            +30 min
          </Button>
          <Button
            variant="outline"
            className="h-12 text-base"
            disabled={extending}
            onClick={() => onExtend(60)}
          >
            +60 min
          </Button>
        </div>
      </div>
    </div>
  );
}
