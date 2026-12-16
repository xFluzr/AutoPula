"use client";

import { ChevronRight } from "lucide-react";
import { VehicleCompany } from "@/components/fleet/vehicle-company";
import { VehicleImage } from "@/components/fleet/vehicle-image";
import { cn } from "@/lib/utils";
import type { VehicleWithStatus } from "@/types";

type Props = {
  vehicles: VehicleWithStatus[];
  loading?: boolean;
  onSelect: (vehicleId: string) => void;
};

const TONE: Record<VehicleWithStatus["availability"], { dot: string; text: string }> = {
  available: { dot: "bg-emerald-500", text: "text-emerald-700" },
  in_use: { dot: "bg-amber-500", text: "text-amber-700" },
  maintenance: { dot: "bg-rose-500", text: "text-rose-700" },
};

/** Tyle kolumn, ile się mieści — flota może mieć dowolną liczbę aut, a ekran dowolną szerokość. */
const GRID = "grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]";

/**
 * Flota "teraz". Telefon: zwarte wiersze (miniatura + status), od sm: karty ze zdjęciem.
 * Dotknięcie otwiera rezerwację z podpowiedzianym autem (także zajętym — na inny termin).
 */
export function VehicleCards({ vehicles, loading, onSelect }: Props) {
  if (loading) {
    return (
      <div className={GRID}>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-zinc-200/70 sm:h-56" />
        ))}
      </div>
    );
  }

  return (
    <ul className={GRID}>
      {vehicles.map((v) => {
        const tone = TONE[v.availability];
        return (
          <li key={v.id} className="sm:max-w-xl">
            <button
              type="button"
              onClick={() => onSelect(v.id)}
              className="group flex w-full items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-2.5 text-left shadow-xs transition hover:border-zinc-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20 sm:flex-col sm:items-stretch sm:gap-0 sm:overflow-hidden sm:p-0"
            >
              <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-100 sm:aspect-[16/10] sm:h-auto sm:w-full sm:rounded-none">
                <VehicleImage
                  vehicle={v}
                  className="transition duration-300 group-hover:scale-[1.02]"
                  sizes="(max-width: 640px) 80px, 33vw"
                />
              </span>
              <span className="min-w-0 flex-1 sm:p-4">
                <span className="block truncate text-base font-semibold text-zinc-900">{v.name}</span>
                <span className="block font-mono text-xs text-zinc-500">{v.plate_number}</span>
                <VehicleCompany vehicle={v} className="mt-1" />
                <span className={cn("mt-1 flex items-center gap-1.5 text-sm", tone.text)}>
                  <span className={cn("size-2 shrink-0 rounded-full", tone.dot)} />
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
