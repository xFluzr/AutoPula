"use client";

import { useMemo, useState } from "react";
import {
  addDays,
  format,
  isSameDay,
  parseISO,
  setHours,
  setMinutes,
  startOfDay,
} from "date-fns";
import { pl } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Reservation, ReservationWithMeta, Vehicle } from "@/types";

const DAY_START = 8;
const DAY_END = 18;
const HOURS = Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i);

type Props = {
  reservations: ReservationWithMeta[];
  vehicles: Vehicle[];
  loading?: boolean;
  /** Kliknięcie paska (np. admin: szczegóły i zwolnienie auta). Bez tego paski są tylko podglądem. */
  onSelect?: (reservation: ReservationWithMeta) => void;
};

export function DayTimeline({ reservations, vehicles, loading, onSelect }: Props) {
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [open, setOpen] = useState(false);

  const dayReservations = useMemo(() => {
    return reservations.filter((r) => {
      if (r.status === "cancelled" || r.status === "expired") return false;
      const start = parseISO(r.planned_start);
      const end = parseISO(r.effective_end);
      const dayStart = setMinutes(setHours(day, DAY_START), 0);
      const dayEnd = setMinutes(setHours(day, DAY_END), 0);
      return start < dayEnd && end > dayStart;
    });
  }, [reservations, day]);

  const isToday = isSameDay(day, new Date());
  const isTomorrow = isSameDay(day, addDays(new Date(), 1));

  function position(r: Reservation) {
    const dayStartMs = setMinutes(setHours(day, DAY_START), 0).getTime();
    const totalMs = (DAY_END - DAY_START) * 3_600_000;
    const start = Math.max(parseISO(r.planned_start).getTime(), dayStartMs);
    const end = Math.min(
      parseISO(r.effective_end).getTime(),
      setMinutes(setHours(day, DAY_END), 0).getTime(),
    );
    const left = ((start - dayStartMs) / totalMs) * 100;
    const width = Math.max(((end - start) / totalMs) * 100, 2);
    return { left: `${left}%`, width: `${width}%` };
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={isToday ? "default" : "outline"}
          onClick={() => setDay(startOfDay(new Date()))}
        >
          Dziś
        </Button>
        <Button
          size="sm"
          variant={isTomorrow ? "default" : "outline"}
          onClick={() => setDay(startOfDay(addDays(new Date(), 1)))}
        >
          Jutro
        </Button>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="outline">
              <CalendarIcon className="size-3.5" />
              {format(day, "d MMM", { locale: pl })}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={day}
              onSelect={(d) => {
                if (d) {
                  setDay(startOfDay(d));
                  setOpen(false);
                }
              }}
            />
          </PopoverContent>
        </Popover>
      </div>

      {loading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <div className="min-w-160 p-4">
            <div className="mb-2 ml-28 grid grid-cols-10 text-center text-[0.625rem] font-medium text-zinc-400">
              {HOURS.map((h) => (
                <span key={h}>{h}:00</span>
              ))}
            </div>
            <div className="space-y-3">
              {vehicles.map((vehicle) => {
                const rows = dayReservations.filter(
                  (r) => r.vehicle_id === vehicle.id,
                );
                return (
                  <div key={vehicle.id} className="flex items-center gap-3">
                    <div className="w-28 shrink-0">
                      <p className="truncate text-sm font-medium text-zinc-800">
                        {vehicle.name.replace(/^(Škoda|Toyota|VW)\s/, "")}
                      </p>
                      <p className="font-mono text-[0.625rem] text-zinc-400">
                        {vehicle.plate_number}
                      </p>
                    </div>
                    <div className="relative h-10 flex-1 rounded-md bg-zinc-50 ring-1 ring-zinc-100">
                      {rows.map((r) => {
                        const user = r.user;
                        const pos = position(r);
                        const isMaint = r.type === "maintenance";
                        const label = isMaint ? "Serwis" : user?.full_name ?? "Rezerwacja";
                        const title = `${label} · ${r.purpose} · ${format(parseISO(r.planned_start), "HH:mm")}–${format(parseISO(r.effective_end), "HH:mm")}`;
                        const className = cn(
                          "absolute top-1 bottom-1 overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[0.625rem] font-medium leading-tight",
                          isMaint
                            ? "bg-rose-100 text-rose-900 ring-1 ring-rose-200"
                            : r.status === "in_progress"
                              ? "bg-amber-100 text-amber-950 ring-1 ring-amber-200"
                              : "bg-zinc-800 text-white",
                          onSelect &&
                            "cursor-pointer transition hover:z-10 hover:ring-2 hover:ring-zinc-900/40 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
                        );
                        const content = <span className="block truncate">{label}</span>;
                        return onSelect ? (
                          <button
                            key={r.id}
                            type="button"
                            title={title}
                            aria-label={`${title} — szczegóły i zwolnienie auta`}
                            className={className}
                            style={pos}
                            onClick={() => onSelect(r)}
                          >
                            {content}
                          </button>
                        ) : (
                          <div key={r.id} title={title} className={className} style={pos}>
                            {content}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-zinc-400">
              {onSelect
                ? "Kliknij pasek, aby zobaczyć szczegóły i zwolnić auto. Widoczne 8:00–18:00."
                : "Widoczna zajętość 8:00–18:00. Stany liczników innych osób są ukryte."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
