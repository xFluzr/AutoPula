"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { CalendarDays, Check, MapPin } from "lucide-react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNotifications } from "@/contexts/notifications-context";
import { createReservation, fetchBusySlots, joinWaitlist, type BusySlot } from "@/lib/api";
import { COMMON_PURPOSES } from "@/lib/purposes";
import { formatTime } from "@/lib/format";
import {
  PASS_EARLY_MIN,
  WORK_END_HOUR,
  WORK_HOURS_LABEL,
  atMinutes,
  dayLabel,
  endSlots,
  isSameLocalDay,
  minutesLabel,
  startSlots,
  upcomingWorkdays,
} from "@/lib/reservation-time";
import { scrollInputIntoView } from "@/hooks/use-visual-viewport";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/types";


const DURATIONS = [
  { id: "1h", label: "1 h", minutes: 60 },
  { id: "2h", label: "2 h", minutes: 120 },
  { id: "4h", label: "4 h", minutes: 240 },
  { id: "eod", label: "Do 18:00", minutes: null },
  { id: "multi", label: "Kilka dni", minutes: null },
] as const;
type DurationId = (typeof DURATIONS)[number]["id"];

const DAY_END = WORK_END_HOUR * 60;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  vehicles: Vehicle[];
  /** Auto wybrane z karty na pulpicie (podpowiedź, nie wymóg). */
  preferredVehicleId: string | null;
  /** Cel wybrany na ekranie startowym (np. z ostatnich). */
  initialPurpose?: string;
  /** Podpowiedzi celu pod polem; domyślnie najczęstsze z arkusza. */
  purposeHints?: string[];
  onCreated: () => void;
};

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
      {children}
    </section>
  );
}

function Chip({
  active,
  disabled,
  onClick,
  children,
  className,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "h-11 shrink-0 rounded-xl border px-3.5 text-sm font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20",
        active
          ? "border-zinc-900 bg-zinc-900 text-white"
          : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50",
        disabled && "cursor-not-allowed opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}

function ReserveForm({
  userId,
  vehicles,
  preferredVehicleId,
  initialPurpose = "",
  purposeHints = COMMON_PURPOSES,
  onCreated,
  onOpenChange,
}: Omit<Props, "open">) {
  const [now] = useState(() => new Date());
  const days = useMemo(() => upcomingWorkdays(10, now), [now]);

  const [day, setDay] = useState<Date>(() => days[0]);
  const [startMin, setStartMin] = useState<number>(() => startSlots(days[0], now)[0]);
  const [duration, setDuration] = useState<DurationId>("2h");
  const [endDay, setEndDay] = useState<Date>(() => days[1] ?? days[0]);
  const [endMin, setEndMin] = useState<number>(DAY_END);
  const [purpose, setPurpose] = useState(initialPurpose);
  const [vehicleId, setVehicleId] = useState<string | null>(preferredVehicleId);
  const [busy, setBusy] = useState<BusySlot[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refresh: refreshNotifications } = useNotifications();

  const starts = useMemo(() => startSlots(day, now), [day, now]);

  // Przedział rezerwacji wynikający z wyborów.
  const range = useMemo(() => {
    const start = atMinutes(day, startMin);
    let end: Date;
    if (duration === "multi") {
      end = atMinutes(endDay, endMin);
    } else if (duration === "eod") {
      end = atMinutes(day, DAY_END);
    } else {
      const minutes = DURATIONS.find((d) => d.id === duration)?.minutes ?? 60;
      end = atMinutes(day, Math.min(startMin + minutes, DAY_END));
    }
    return { start, end };
  }, [day, startMin, duration, endDay, endMin]);

  // Zajętość wszystkich aut na najbliższe dwa tygodnie — raz przy otwarciu.
  useEffect(() => {
    let cancelled = false;
    const to = new Date(days[days.length - 1]);
    to.setDate(to.getDate() + 1);
    fetchBusySlots(now.toISOString(), to.toISOString())
      .then((slots) => !cancelled && setBusy(slots))
      .catch(() => !cancelled && setBusy([]));
    return () => {
      cancelled = true;
    };
  }, [days, now]);

  const availability = useMemo(() => {
    const s = range.start.getTime();
    const e = range.end.getTime();
    return new Map(
      vehicles.map((v) => {
        const conflict = (busy ?? []).find(
          (b) =>
            b.vehicle_id === v.id &&
            new Date(b.planned_start).getTime() < e &&
            new Date(b.effective_end).getTime() > s,
        );
        return [v.id, conflict ?? null] as const;
      }),
    );
  }, [vehicles, busy, range]);

  // Wybrane auto przestało być wolne → podpowiedz pierwsze wolne.
  const chosen =
    vehicleId && availability.get(vehicleId) === null
      ? vehicleId
      : (vehicles.find((v) => availability.get(v.id) === null)?.id ?? null);

  function pickDay(d: Date) {
    setDay(d);
    const slots = startSlots(d, now);
    if (!slots.includes(startMin)) setStartMin(slots[0]);
    if (endDay <= d) {
      const next = days.find((x) => x > d);
      if (next) setEndDay(next);
    }
    setError(null);
  }

  const multiEndDays = days.filter((d) => d > day).slice(0, 5);
  const validWindow = range.end > range.start && range.end > now;

  async function submit() {
    if (!purpose.trim()) {
      setError("Podaj cel wyjazdu — trafia do raportu dla księgowości.");
      return;
    }
    if (!chosen) {
      setError("W tym terminie nie ma wolnego auta. Zmień godziny albo zapisz się na listę oczekujących.");
      return;
    }
    if (!validWindow) {
      setError("Koniec musi być później niż początek.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await createReservation({
      vehicle_id: chosen,
      user_id: userId,
      purpose: purpose.trim(),
      planned_start: range.start.toISOString(),
      planned_end: range.end.toISOString(),
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const car = vehicles.find((v) => v.id === chosen)?.name ?? "Auto";
    const soon = range.start.getTime() - Date.now() <= PASS_EARLY_MIN * 60_000;
    toast.success(`${car} zarezerwowane`, {
      description: soon
        ? "Pokaż przepustkę na portierni i odbierz kluczyk."
        : `${dayLabel(day, now)}, ${formatTime(range.start.toISOString())}–${formatTime(range.end.toISOString())}`,
    });
    onOpenChange(false);
    onCreated();
  }

  const chosenName = vehicles.find((v) => v.id === chosen)?.name ?? null;
  // Wszystkie auta zajęte w wybranym terminie → zamiast rezerwacji lista oczekujących.
  const noCarFree = busy !== null && chosen === null && validWindow;

  async function joinList() {
    if (!purpose.trim()) {
      setError("Podaj cel wyjazdu — trafi do rezerwacji, gdy auto się zwolni.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await joinWaitlist({
      vehicle_id: null,
      start: range.start.toISOString(),
      end: range.end.toISOString(),
      purpose: purpose.trim(),
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success("Jesteś na liście oczekujących", {
      description: "Damy znać w aplikacji, gdy któreś auto się zwolni.",
    });
    onOpenChange(false);
    onCreated();
    void refreshNotifications();
  }

  const summary = `${dayLabel(day, now)} ${minutesLabel(startMin)} – ${
    duration === "multi" ? `${dayLabel(endDay, now)} ` : ""
  }${formatTime(range.end.toISOString())}`;

  return (
    <div className="space-y-6">
      <Section title="Dokąd?">
        <div className="relative">
          <MapPin className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-zinc-500" />
          <Input
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value);
              setError(null);
            }}
            onFocus={(e) => scrollInputIntoView(e.currentTarget)}
            placeholder="Cel wyjazdu, np. klient w Tarnowie"
            enterKeyHint="done"
            className="h-14 rounded-2xl border-0 bg-zinc-100 pl-10 text-base font-medium"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {purposeHints.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPurpose(p);
                setError(null);
              }}
              className={cn(
                "rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
                purpose === p
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50",
              )}
            >
              {p}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Kiedy">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {days.map((d) => (
            <Chip
              key={d.toISOString()}
              active={isSameLocalDay(d, day)}
              onClick={() => pickDay(d)}
              className="min-w-[4.75rem]"
            >
              {dayLabel(d, now)}
            </Chip>
          ))}
        </div>
        <label className="block">
          <span className="sr-only">Godzina startu</span>
          <select
            value={startMin}
            onChange={(e) => {
              setStartMin(Number(e.target.value));
              setError(null);
            }}
            className="h-12 w-full rounded-xl border border-zinc-200 bg-white px-3 text-base font-medium text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
          >
            {starts.map((m) => (
              <option key={m} value={m}>
                Start {minutesLabel(m)}
                {isSameLocalDay(day, now) && m === starts[0] ? " (teraz)" : ""}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Na jak długo">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {DURATIONS.map((d) => {
            const fits =
              d.minutes == null || startMin + d.minutes <= DAY_END || d.id === "1h";
            return (
              <Chip
                key={d.id}
                active={duration === d.id}
                disabled={!fits || (d.id === "multi" && multiEndDays.length === 0)}
                onClick={() => {
                  setDuration(d.id);
                  setError(null);
                }}
              >
                {d.label}
              </Chip>
            );
          })}
        </div>
        {duration === "multi" ? (
          <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-xs font-medium text-zinc-500">Zwrot</p>
            <div className="flex flex-wrap gap-2">
              {multiEndDays.map((d) => (
                <Chip
                  key={d.toISOString()}
                  active={isSameLocalDay(d, endDay)}
                  onClick={() => setEndDay(d)}
                >
                  {dayLabel(d, now)}
                </Chip>
              ))}
            </div>
            <select
              value={endMin}
              onChange={(e) => setEndMin(Number(e.target.value))}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
              aria-label="Godzina zwrotu"
            >
              {endSlots(null).map((m) => (
                <option key={m} value={m}>
                  Zwrot do {minutesLabel(m)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <p className="flex items-center gap-1.5 text-sm text-zinc-500">
          <CalendarDays className="size-4" />
          {summary}
        </p>
      </Section>

      <Section title="Wybierz auto">
        <ul className="space-y-2">
          {vehicles.map((v) => {
            const conflict = availability.get(v.id);
            const free = busy !== null && conflict === null;
            const selected = chosen === v.id;
            return (
              <li key={v.id}>
                <button
                  type="button"
                  disabled={!free}
                  onClick={() => setVehicleId(v.id)}
                  aria-pressed={selected}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border-2 p-2.5 text-left transition-colors",
                    selected
                      ? "border-zinc-900 bg-zinc-50"
                      : "border-transparent bg-white hover:bg-zinc-50",
                    !free && "cursor-not-allowed opacity-55",
                  )}
                >
                  <span className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                    <Image
                      src={vehicleImageSrc(v)}
                      alt=""
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-zinc-900">
                      {v.name}
                    </span>
                    <span className="block font-mono text-xs text-zinc-500">
                      {v.plate_number}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs font-medium">
                    {busy === null ? (
                      <span className="text-zinc-400">Sprawdzam…</span>
                    ) : free ? (
                      selected ? (
                        <span className="flex size-6 items-center justify-center rounded-full bg-zinc-900 text-white">
                          <Check className="size-3.5" />
                        </span>
                      ) : (
                        <span className="text-emerald-700">Wolne</span>
                      )
                    ) : conflict?.type === "maintenance" ? (
                      <span className="text-rose-700">Serwis</span>
                    ) : (
                      <span className="text-amber-700">
                        Zajęte
                        <br />
                        {formatTime(conflict?.planned_start ?? "")}–
                        {formatTime(conflict?.effective_end ?? "")}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
        >
          {error}
        </p>
      ) : null}

      <div className="sticky bottom-0 -mx-4 border-t border-zinc-100 bg-white/95 px-4 pb-1 pt-3 backdrop-blur md:static md:mx-0 md:border-0 md:p-0">
        {noCarFree ? (
          <>
            <p className="mb-2 text-center text-sm text-zinc-600">
              Wszystkie auta są zajęte w tym terminie.
            </p>
            <Button
              size="touch"
              className="h-14 w-full rounded-2xl text-base"
              disabled={submitting}
              onClick={() => void joinList()}
            >
              {submitting ? "Zapisuję…" : "Powiadom mnie, gdy auto się zwolni"}
            </Button>
          </>
        ) : (
          <Button
            size="touch"
            className="h-14 w-full rounded-2xl text-base"
            disabled={submitting || busy === null}
            onClick={() => void submit()}
          >
            {submitting
              ? "Rezerwuję…"
              : chosenName
                ? `Zarezerwuj ${chosenName}`
                : "Zarezerwuj"}
          </Button>
        )}
        <p className="mt-2 text-center text-xs text-zinc-400">
          {WORK_HOURS_LABEL} · bez odbioru wygasa po 30 min
        </p>
      </div>
    </div>
  );
}

export function ReserveSheet({ open, ...rest }: Props) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={rest.onOpenChange}
      title="Nowa rezerwacja"
      className="sm:max-w-lg md:max-h-[90dvh] md:overflow-y-auto"
    >
      {open ? (
        <ReserveForm
          key={`${rest.preferredVehicleId ?? "any"}:${rest.initialPurpose ?? ""}`}
          {...rest}
        />
      ) : null}
    </ResponsiveSheet>
  );
}
