"use client";

import Image from "next/image";
import { ChevronRight } from "lucide-react";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { VehicleWithStatus } from "@/types";

type Props = {
  vehicles: VehicleWithStatus[];
  loading?: boolean;
  onSelect: (vehicleId: string) => void;
};

const TONE: Record<VehicleWithStatus["availability"], { dot: string; text: string; label: string }> = {
  available: { dot: "bg-emerald-500", text: "text-emerald-700", label: "Wolne" },
  in_use: { dot: "bg-amber-500", text: "text-amber-700", label: "Zajęte" },
  maintenance: { dot: "bg-rose-500", text: "text-rose-700", label: "Serwis" },
};

/**
 * Flota "teraz". Telefon: zwarte wiersze (miniatura + status), od sm: karty ze zdjęciem.
 * Dotknięcie otwiera rezerwację z podpowiedzianym autem (także zajętym — na inny termin).
 */
export function VehicleCards({ vehicles, loading, onSelect }: Props) {
  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-zinc-200/70 sm:h-56" />
        ))}
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {vehicles.map((v) => {
        const tone = TONE[v.availability];
        return (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => onSelect(v.id)}
              className="group flex w-full items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-2.5 text-left shadow-xs transition hover:border-zinc-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20 sm:flex-col sm:items-stretch sm:gap-0 sm:overflow-hidden sm:p-0"
            >
              <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-100 sm:aspect-[16/10] sm:h-auto sm:w-full sm:rounded-none">
                <Image
                  src={vehicleImageSrc(v)}
                  alt={v.name}
                  fill
                  className="object-cover transition duration-300 group-hover:scale-[1.02]"
                  sizes="(max-width: 640px) 80px, 33vw"
                />
              </span>
              <span className="min-w-0 flex-1 sm:p-4">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-base font-semibold text-zinc-900">{v.name}</span>
                  <span className={cn("hidden items-center gap-1.5 text-xs font-medium sm:flex", tone.text)}>
                    <span className={cn("size-2 rounded-full", tone.dot)} />
                    {tone.label}
                  </span>
                </span>
                <span className="block font-mono text-xs text-zinc-500">{v.plate_number}</span>
                <span className={cn("mt-1 flex items-center gap-1.5 text-sm", tone.text)}>
                  <span className={cn("size-2 rounded-full sm:hidden", tone.dot)} />
                  {v.status_label}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-zinc-300 sm:hidden" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
