"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, formatKm, formatRange } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Reservation, ReservationWithMeta } from "@/types";

const statusLabel: Record<Reservation["status"], string> = {
  booked: "Zaplanowana",
  in_progress: "W trasie",
  completed: "Zakończona",
  cancelled: "Anulowana",
  expired: "Wygasła (nieodebrana)",
};

type Props = {
  list: ReservationWithMeta[];
  loading?: boolean;
  empty: string;
  onCancel?: (id: string) => void;
};

export function TripList({ list, loading, empty, onCancel }: Props) {
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }
  if (list.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500">
        {empty}
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {list.map((r) => {
        const vehicle = r.vehicle;
        const log = r.trip_log;
        return (
          <li
            key={r.id}
            className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-zinc-900">{vehicle?.name}</p>
                <p className="font-mono text-xs text-zinc-500">
                  {vehicle?.plate_number}
                </p>
              </div>
              <Badge
                variant="outline"
                className={cn(
                  r.status === "in_progress" &&
                    "border-amber-200 bg-amber-50 text-amber-900",
                  r.status === "completed" &&
                    "border-emerald-200 bg-emerald-50 text-emerald-800",
                  r.status === "cancelled" &&
                    "border-rose-200 bg-rose-50 text-rose-800",
                )}
              >
                {statusLabel[r.status]}
              </Badge>
            </div>
            <p className="mt-2 text-sm text-zinc-600">{r.purpose}</p>
            <p className="mt-1 text-sm text-zinc-500">
              {formatDateTime(r.planned_start)} ·{" "}
              {formatRange(r.planned_start, r.effective_end)}
            </p>
            {log?.distance_km != null ? (
              <p className="mt-2 text-sm font-medium text-zinc-800">
                Przebieg: {formatKm(log.distance_km)} (
                {formatKm(log.odometer_start_km)} →{" "}
                {formatKm(log.odometer_end_km ?? 0)})
              </p>
            ) : null}
            {r.status === "booked" && onCancel ? (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => onCancel(r.id)}
              >
                Anuluj rezerwację
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
