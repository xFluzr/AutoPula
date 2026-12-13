"use client";

import { useEffect, useState } from "react";
import {
  Ban,
  CalendarClock,
  CalendarPlus,
  Clock3,
  KeyRound,
  Pencil,
  TimerOff,
  Undo2,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchReservationHistory } from "@/lib/api";
import { formatDateTime, formatKm, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReservationEvent, ReservationEventAction } from "@/types";

const ICON: Record<ReservationEventAction, typeof Ban> = {
  created: CalendarPlus,
  picked_up: KeyRound,
  returned: Undo2,
  extended: Clock3,
  rescheduled: CalendarClock,
  cancelled: Ban,
  expired: TimerOff,
  changed: Pencil,
};

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" ? v : null;
}

/** Opis wpisu po polsku na podstawie akcji i szczegółów zapisanych przez trigger. */
function describe(e: ReservationEvent): { title: string; detail: string | null } {
  const d = e.details;
  switch (e.action) {
    case "created": {
      const s = str(d.planned_start);
      const end = str(d.planned_end);
      return {
        title: d.type === "maintenance" ? "Zaplanowano serwis" : "Utworzono rezerwację",
        detail: s && end ? `${formatDateTime(s)} – ${formatDateTime(end)}` : null,
      };
    }
    case "picked_up": {
      const km = num(d.odometer_start_km);
      return { title: "Odebrano auto", detail: km != null ? `Licznik ${formatKm(km)}` : null };
    }
    case "returned": {
      const km = num(d.odometer_end_km);
      return { title: "Zwrócono auto", detail: km != null ? `Licznik ${formatKm(km)}` : null };
    }
    case "extended": {
      const to = str(d.to);
      return { title: "Przedłużono", detail: to ? `Nowy koniec ${formatTime(to)}` : null };
    }
    case "rescheduled": {
      const s = str(d.new_start);
      const end = str(d.new_end);
      return {
        title: "Zmieniono termin",
        detail: s && end ? `${formatDateTime(s)} – ${formatDateTime(end)}` : null,
      };
    }
    case "cancelled":
      return { title: "Anulowano", detail: str(d.reason) };
    case "expired":
      return { title: "Wygasła", detail: "Auto nie zostało odebrane w ciągu 30 minut" };
    case "changed":
      return { title: "Zmieniono dane rezerwacji", detail: str(d.purpose_to) };
  }
}

function actorLabel(e: ReservationEvent, viewerId: string): string {
  if (e.actor_role === "system") return "System";
  if (e.actor_id === viewerId) return "Ty";
  if (e.actor_name) return e.actor_name;
  return e.actor_role === "admin" ? "Administrator" : "Pracownik";
}

type Props = {
  reservationId: string;
  /** Zalogowany użytkownik — jego wpisy podpisujemy „Ty”. */
  viewerId: string;
};

/** Oś czasu zmian rezerwacji (tabela reservation_events). */
export function ReservationHistory({ reservationId, viewerId }: Props) {
  const [events, setEvents] = useState<ReservationEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    fetchReservationHistory(reservationId)
      .then((list) => {
        if (stale) return;
        setEvents(list);
        setError(null);
      })
      .catch((e) => !stale && setError(e instanceof Error ? e.message : "Nie udało się wczytać historii."));
    return () => {
      stale = true;
    };
  }, [reservationId]);

  if (error) return <p className="text-sm text-rose-700">{error}</p>;
  if (events === null) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (events.length === 0) {
    return (
      <p className="text-sm text-zinc-500">
        Brak wpisów — historia jest zapisywana dla zmian od wdrożenia tej funkcji.
      </p>
    );
  }

  return (
    <ol className="relative space-y-4">
      {events.map((e, i) => {
        const Icon = ICON[e.action];
        const { title, detail } = describe(e);
        const last = i === events.length - 1;
        return (
          <li key={e.id} className="relative flex gap-3">
            {!last ? (
              <span aria-hidden className="absolute left-4 top-9 -bottom-4 w-px bg-zinc-200" />
            ) : null}
            <span
              className={cn(
                "relative flex size-8 shrink-0 items-center justify-center rounded-full",
                e.action === "cancelled" || e.action === "expired"
                  ? "bg-rose-50 text-rose-700"
                  : "bg-zinc-100 text-zinc-700",
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm font-semibold text-zinc-900">{title}</p>
              {detail ? <p className="text-sm text-zinc-600">{detail}</p> : null}
              <p className="text-xs text-zinc-400">
                {formatDateTime(e.at)} · {actorLabel(e, viewerId)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
