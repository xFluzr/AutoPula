"use client";

import Image from "next/image";
import { Skeleton } from "@/components/ui/skeleton";
import { formatKm, formatTime } from "@/lib/format";
import { RESERVATION_STATUS } from "@/lib/status";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { ReservationWithMeta } from "@/types";

type Props = {
  list: ReservationWithMeta[];
  loading?: boolean;
  empty: string;
  onCancel?: (id: string) => void;
};

function when(r: ReservationWithMeta) {
  const d = new Date(r.planned_start);
  const day = d.toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${formatTime(r.planned_start)}–${formatTime(r.effective_end)}`;
}

/** Lista przejazdów jak historia kursów: cel, termin i auto; z prawej km albo status. */
export function TripList({ list, loading, empty, onCancel }: Props) {
  if (loading) {
    return (
      <div className="space-y-2 py-2">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
      </div>
    );
  }
  if (list.length === 0) {
    return empty ? (
      <p className="py-8 text-center text-sm text-zinc-500 md:rounded-2xl md:bg-white md:ring-1 md:ring-zinc-200">{empty}</p>
    ) : null;
  }
  return (
    <ul className="-mx-4 divide-y divide-zinc-100 md:mx-0 md:overflow-hidden md:rounded-2xl md:bg-white md:shadow-sm md:ring-1 md:ring-zinc-200">
      {list.map((r) => {
        const status = RESERVATION_STATUS[r.status];
        const km = r.trip_log?.distance_km;
        const done = r.status === "completed";
        return (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3.5">
            <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-zinc-100">
              {r.vehicle ? (
                <Image src={vehicleImageSrc(r.vehicle)} alt="" fill sizes="48px" className="object-cover" />
              ) : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold text-zinc-900">{r.purpose}</p>
              <p className="truncate text-sm text-zinc-500">
                {when(r)} · {r.vehicle?.name}
              </p>
              {r.status === "cancelled" && r.cancel_reason ? (
                <p className="truncate text-xs text-zinc-400">{r.cancel_reason}</p>
              ) : null}
            </div>
            <div className="shrink-0 text-right">
              {done ? (
                <p className="text-sm font-semibold tabular-nums text-zinc-900">
                  {km != null ? formatKm(km) : "—"}
                </p>
              ) : (
                <span
                  className={cn(
                    "inline-block rounded-full border px-2 py-0.5 text-xs font-medium",
                    status.className,
                  )}
                >
                  {status.label}
                </span>
              )}
              {r.status === "booked" && onCancel ? (
                <button
                  type="button"
                  onClick={() => onCancel(r.id)}
                  className="mt-1 block w-full text-right text-xs font-medium text-rose-700 hover:underline"
                >
                  Anuluj
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
