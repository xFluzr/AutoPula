"use client";

import { Clock, Gauge, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatKm, formatRange } from "@/lib/format";
import { RESERVATION_STATUS } from "@/lib/status";
import { cn } from "@/lib/utils";
import type { ReservationWithMeta } from "@/types";

type Props = {
  list: ReservationWithMeta[];
  loading?: boolean;
  empty: string;
  onCancel?: (id: string) => void;
};

function DateBlock({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <div className="flex w-12 shrink-0 flex-col items-center rounded-xl bg-zinc-100 py-1.5 text-zinc-900">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        {d.toLocaleDateString("pl-PL", { month: "short" })}
      </span>
      <span className="text-lg font-semibold leading-tight tabular-nums">{d.getDate()}</span>
      <span className="text-[10px] text-zinc-500">
        {d.toLocaleDateString("pl-PL", { weekday: "short" })}
      </span>
    </div>
  );
}

export function TripList({ list, loading, empty, onCancel }: Props) {
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
    );
  }
  if (list.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-12 text-center text-sm text-zinc-500">
        {empty}
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {list.map((r) => {
        const status = RESERVATION_STATUS[r.status];
        const log = r.trip_log;
        return (
          <li key={r.id} className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs sm:p-4">
            <div className="flex gap-3">
              <DateBlock iso={r.planned_start} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-zinc-900">{r.vehicle?.name}</p>
                    <p className="font-mono text-xs text-zinc-500">{r.vehicle?.plate_number}</p>
                  </div>
                  <Badge variant="outline" className={cn("shrink-0", status.className)}>
                    {status.label}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-600">
                  <span className="flex items-center gap-1.5">
                    <Clock className="size-3.5 text-zinc-400" />
                    {formatRange(r.planned_start, r.effective_end)}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <MapPin className="size-3.5 shrink-0 text-zinc-400" />
                    <span className="truncate">{r.purpose}</span>
                  </span>
                  {log?.distance_km != null ? (
                    <span className="flex items-center gap-1.5 font-medium text-zinc-900">
                      <Gauge className="size-3.5 text-zinc-400" />
                      {formatKm(log.distance_km)}
                    </span>
                  ) : null}
                </div>
                {r.status === "cancelled" && r.cancel_reason ? (
                  <p className="text-xs text-zinc-500">Powód: {r.cancel_reason}</p>
                ) : null}
              </div>
            </div>
            {r.status === "booked" && onCancel ? (
              <div className="mt-3 flex justify-end border-t border-zinc-100 pt-3">
                <Button variant="ghost" className="h-10 text-rose-700 hover:bg-rose-50 hover:text-rose-800" onClick={() => onCancel(r.id)}>
                  Anuluj rezerwację
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
