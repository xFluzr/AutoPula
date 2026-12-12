"use client";

import { Car, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/fleet/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { VehicleWithStatus } from "@/types";

type Props = {
  vehicles: VehicleWithStatus[];
  loading?: boolean;
  onReserve: (vehicleId: string) => void;
};

export function VehicleAvailability({ vehicles, loading, onReserve }: Props) {
  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[88px] w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {vehicles.map((v) => {
        const canReserve = v.availability === "available";
        return (
          <button
            key={v.id}
            type="button"
            disabled={!canReserve}
            onClick={() => onReserve(v.id)}
            className={cn(
              "flex w-full items-center gap-4 rounded-2xl border bg-white p-4 text-left shadow-sm transition active:scale-[0.99]",
              canReserve
                ? "border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50"
                : "cursor-not-allowed border-zinc-100 opacity-60",
            )}
          >
            <span
              className={cn(
                "flex size-12 shrink-0 items-center justify-center rounded-xl",
                canReserve
                  ? "bg-emerald-50 text-emerald-700"
                  : v.availability === "maintenance"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-amber-50 text-amber-800",
              )}
            >
              <Car className="size-6" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1 space-y-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-zinc-900">
                  {v.name}
                </span>
                <StatusBadge status={v.availability} label={v.status_label} />
              </span>
              <span className="block font-mono text-xs text-zinc-500">
                {v.plate_number}
              </span>
              {canReserve ? (
                <span className="block text-sm font-medium text-emerald-700">
                  Dotknij, żeby zarezerwować
                </span>
              ) : (
                <span className="block text-sm text-zinc-500">
                  Niedostępne teraz
                </span>
              )}
            </span>
            {canReserve ? (
              <ChevronRight className="size-5 shrink-0 text-zinc-400" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
