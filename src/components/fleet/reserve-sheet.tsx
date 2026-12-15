"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CalendarDays, ChevronRight, MapPin } from "lucide-react";
import { toast } from "sonner";
import { FreeHours } from "@/components/fleet/free-hours";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNotifications } from "@/contexts/notifications-context";
import {
  cancelReservation,
  createReservation,
  fetchBusySlots,
  joinWaitlist,
  rescheduleReservation,
  type BusySlot,
} from "@/lib/api";
import { daySlots } from "@/lib/free-slots";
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
import type { ReservationWithMeta, Vehicle } from "@/types";

type DurationOption = { id: string; label: string; minutes: number | null };

const BASE_DURATIONS: DurationOption[] = [
  { id: "1h", label: "1 h", minutes: 60 },
  { id: "2h", label: "2 h", minutes: 120 },
  { id: "4h", label: "4 h", minutes: 240 },
  { id: "eod", label: "Do 18:00", minutes: null },
  { id: "multi", label: "Kilka dni", minutes: null },
];

const DAY_END = WORK_END_HOUR * 60;

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Ile ms zostało do podanej chwili (wywoływane po zapisie, poza renderem). */
function msUntil(d: Date): number {
  return d.getTime() - Date.now();
}

/** Stan formularza: nowa rezerwacja albo — przy zmianie terminu — obecny termin rezerwacji. */
function initialState(editing: ReservationWithMeta | null | undefined, days: Date[], now: Date) {
  const fallback = {
    day: days[0],
    startMin: startSlots(days[0], now)[0],
    duration: "2h",
    endDay: days[1] ?? days[0],
    endMin: DAY_END,
    custom: null as DurationOption | null,
  };
  if (!editing) return fallback;

  const start = new Date(editing.planned_start);
  const end = new Date(editing.planned_end);
  const day = days.find((d) => isSameLocalDay(d, start)) ?? days[0];
  const slots = startSlots(day, now);
  const startMin = slots.includes(minutesOfDay(start)) ? minutesOfDay(start) : slots[0];

  if (!isSameLocalDay(start, end)) {
    return {
      ...fallback,
      day,
      startMin,
      duration: "multi",
      endDay: days.find((d) => isSameLocalDay(d, end)) ?? days.find((d) => d > day) ?? fallback.endDay,
      endMin: minutesOfDay(end),
    };
  }
  const length = minutesOfDay(end) - minutesOfDay(start);
  if (minutesOfDay(end) === DAY_END) return { ...fallback, day, startMin, duration: "eod" };
  const base = BASE_DURATIONS.find((d) => d.minutes === length);
  if (base) return { ...fallback, day, startMin, duration: base.id };
  // Długość spoza przycisków (np. 3 h) — dodatkowy przycisk „jak teraz”.
  const custom = {
    id: "orig",
    label: `${(length / 60).toLocaleString("pl-PL")} h`,
    minutes: length,
  };
  return { ...fallback, day, startMin, duration: custom.id, custom };
}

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
  /** Zmiana terminu tej rezerwacji zamiast nowej rezerwacji. */
  editing?: ReservationWithMeta | null;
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
  editing,
  onCreated,
  onOpenChange,
}: Omit<Props, "open">) {
  const [now] = useState(() => new Date());
  const days = useMemo(() => upcomingWorkdays(10, now), [now]);
  const [init] = useState(() => initialState(editing, days, now));
  const durations = useMemo(
    () => (init.custom ? [init.custom, ...BASE_DURATIONS] : BASE_DURATIONS),
    [init],
  );

  const [day, setDay] = useState<Date>(init.day);
  const [startMin, setStartMin] = useState<number>(init.startMin);
  const [duration, setDuration] = useState<string>(init.duration);
  const [endDay, setEndDay] = useState<Date>(init.endDay);
  const [endMin, setEndMin] = useState<number>(init.endMin);
  const [purpose, setPurpose] = useState(editing?.purpose ?? initialPurpose);
  const purposeRef = useRef<HTMLInputElement>(null);
  /** Auto, które właśnie rezerwujemy (dotknięcie wiersza). */
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [vehicleId] = useState<string | null>(editing?.vehicle_id ?? preferredVehicleId);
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
      const minutes = durations.find((d) => d.id === duration)?.minutes ?? 60;
      end = atMinutes(day, Math.min(startMin + minutes, DAY_END));
    }
    return { start, end };
  }, [day, startMin, duration, endDay, endMin, durations]);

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

  // Przy zmianie terminu własna rezerwacja nie zajmuje auta.
  const others = useMemo(
    () => (busy === null ? null : busy.filter((b) => b.id !== editing?.id)),
    [busy, editing],
  );
  const vehicleIds = useMemo(() => vehicles.map((v) => v.id), [vehicles]);
  const slots = useMemo(
    () => (others === null ? null : daySlots(day, vehicleIds, others, now)),
    [day, vehicleIds, others, now],
  );
  // Dni bez żadnej wolnej półgodziny — kropka na przycisku dnia.
  const fullDays = useMemo(() => {
    if (others === null) return new Set<string>();
    return new Set(
      days
        .filter((d) => daySlots(d, vehicleIds, others, now).every((s) => s.past || s.free === 0))
        .map((d) => d.toDateString()),
    );
  }, [days, vehicleIds, others, now]);

  const availability = useMemo(() => {
    const s = range.start.getTime();
    const e = range.end.getTime();
    return new Map(
      vehicles.map((v) => {
        const conflict = (others ?? []).find(
          (b) =>
            b.vehicle_id === v.id &&
            new Date(b.planned_start).getTime() < e &&
            new Date(b.effective_end).getTime() > s,
        );
        return [v.id, conflict ?? null] as const;
      }),
    );
  }, [vehicles, others, range]);

  // Jedna osoba = jedno auto naraz (regułę wymusza baza, 0027): mój inny wyjazd w tym czasie.
  const ownTrip = useMemo(
    () =>
      (others ?? []).find(
        (b) =>
          b.type === "trip" &&
          b.user_id === userId &&
          new Date(b.planned_start) < range.end &&
          new Date(b.effective_end) > range.start,
      ) ?? null,
    [others, userId, range],
  );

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

  /** Dotknięcie wolnego auta = rezerwacja (albo przeniesienie przy zmianie terminu). */
  async function submit(carId: string) {
    if (!purpose.trim()) {
      setError("Najpierw wpisz, dokąd jedziesz (u góry).");
      purposeRef.current?.focus();
      return;
    }
    if (ownTrip) return; // powód jest już na ekranie
    const chosen = availability.get(carId) === null ? carId : null;
    if (!chosen) {
      setError("W tym terminie nie ma wolnego auta. Zmień godziny albo zapisz się na listę oczekujących.");
      return;
    }
    if (!validWindow) {
      setError("Koniec musi być później niż początek.");
      return;
    }
    setSubmitting(true);
    setPendingId(chosen);
    setError(null);
    if (editing) {
      const moved = await rescheduleReservation({
        id: editing.id,
        vehicle_id: chosen,
        planned_start: range.start.toISOString(),
        planned_end: range.end.toISOString(),
      });
      setSubmitting(false);
      setPendingId(null);
      if (!moved.ok) {
        setError(moved.error);
        return;
      }
      toast.success("Termin zmieniony", {
        description: `${vehicles.find((v) => v.id === chosen)?.name ?? "Auto"} · ${dayLabel(day, now)}, ${formatTime(range.start.toISOString())}–${formatTime(range.end.toISOString())}`,
      });
      onOpenChange(false);
      onCreated();
      return;
    }
    const result = await createReservation({
      vehicle_id: chosen,
      user_id: userId,
      purpose: purpose.trim(),
      planned_start: range.start.toISOString(),
      planned_end: range.end.toISOString(),
    });
    setSubmitting(false);
    setPendingId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const car = vehicles.find((v) => v.id === chosen)?.name ?? "Auto";
    const soon = msUntil(range.start) <= PASS_EARLY_MIN * 60_000;
    // Rezerwacja jednym dotknięciem — pomyłkę cofa się z potwierdzenia.
    toast.success(`${car} zarezerwowane`, {
      description: soon
        ? "Pokaż przepustkę na portierni i odbierz kluczyk."
        : `${dayLabel(day, now)}, ${formatTime(range.start.toISOString())}–${formatTime(range.end.toISOString())}`,
      duration: 10_000,
      action: {
        label: "Cofnij",
        onClick: () => {
          void cancelReservation(result.id, "Cofnięte zaraz po rezerwacji").then((undo) => {
            if (undo.ok) toast("Rezerwacja cofnięta");
            else toast.error(undo.error);
            onCreated();
          });
        },
      },
    });
    onOpenChange(false);
    onCreated();
  }

  // Wszystkie auta zajęte w wybranym terminie → zamiast rezerwacji lista oczekujących.
  const noCarFree = busy !== null && chosen === null && validWindow && !ownTrip;
  const unchanged =
    Boolean(editing) &&
    chosen === editing?.vehicle_id &&
    range.start.getTime() === new Date(editing?.planned_start ?? 0).getTime() &&
    range.end.getTime() === new Date(editing?.planned_end ?? 0).getTime();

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
      {editing ? (
        <p className="flex items-center gap-2 rounded-2xl bg-zinc-100 px-4 py-3 text-base font-medium text-zinc-900">
          <MapPin className="size-5 text-zinc-500" />
          {editing.purpose}
        </p>
      ) : (
        <>
        <Section title="Dokąd?">
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-zinc-500" />
            <Input
              ref={purposeRef}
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

        </>
      )}

      <Section title="Kiedy">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {days.map((d) => (
            <Chip
              key={d.toISOString()}
              active={isSameLocalDay(d, day)}
              onClick={() => pickDay(d)}
              className="relative min-w-[4.75rem]"
            >
              {dayLabel(d, now)}
              {fullDays.has(d.toDateString()) ? (
                <span
                  className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-rose-500"
                  title="Brak wolnego auta"
                />
              ) : null}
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
        <FreeHours
          slots={slots}
          total={vehicles.length}
          selected={
            duration === "multi"
              ? { from: startMin, to: DAY_END }
              : { from: startMin, to: minutesOfDay(range.end) || DAY_END }
          }
          onPick={(m) => {
            if (starts.includes(m)) setStartMin(m);
            setError(null);
          }}
        />
      </Section>

      <Section title="Na jak długo">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {durations.map((d) => {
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

      <Section title={editing ? "Dotknij auto, żeby przenieść rezerwację" : "Dotknij wolne auto, żeby zarezerwować"}>
        {ownTrip ? (
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            Masz już auto w tym czasie: {vehicles.find((v) => v.id === ownTrip.vehicle_id)?.name ?? "inne auto"},{" "}
            {dayLabel(new Date(ownTrip.planned_start), now)} {formatTime(ownTrip.planned_start)}–
            {formatTime(ownTrip.effective_end)}. Wybierz inną godzinę albo zmień tamtą rezerwację.
          </p>
        ) : null}
        <ul className="space-y-2">
          {vehicles.map((v) => {
            const conflict = availability.get(v.id);
            const free = busy !== null && conflict === null;
            const bookable = free && !ownTrip;
            const current = unchanged && editing?.vehicle_id === v.id;
            const pending = pendingId === v.id;
            return (
              <li key={v.id}>
                <button
                  type="button"
                  disabled={!bookable || submitting || current}
                  onClick={() => void submit(v.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border-2 p-2.5 text-left transition-colors",
                    bookable && !current
                      ? "border-emerald-600 bg-white hover:bg-emerald-50 active:bg-emerald-100"
                      : "border-transparent bg-zinc-50",
                    !bookable && "cursor-not-allowed opacity-55",
                  )}
                >
                  <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                    <Image
                      src={vehicleImageSrc(v)}
                      alt=""
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold leading-tight text-zinc-900 sm:text-lg">
                      {v.name}
                    </span>
                    <span className="block font-mono text-xs text-zinc-500">
                      {v.plate_number}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-sm font-semibold">
                    {busy === null ? (
                      <span className="text-zinc-400">Sprawdzam…</span>
                    ) : current ? (
                      <span className="text-zinc-500">Twoje auto</span>
                    ) : bookable ? (
                      <span className="flex items-center gap-0.5 rounded-xl bg-emerald-600 py-2.5 pl-3 pr-2 text-white">
                        {pending ? "Zapisuję…" : editing ? "Przenieś" : "Zarezerwuj"}
                        <ChevronRight className="size-4" />
                      </span>
                    ) : free ? (
                      <span className="text-zinc-500">Wolne</span>
                    ) : conflict?.type === "maintenance" ? (
                      <span className="text-rose-700">Serwis</span>
                    ) : conflict?.type === "hold" ? (
                      <span className="text-amber-700">
                        Czeka na osobę
                        <br />z listy do {formatTime(conflict.held_until ?? "")}
                      </span>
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

      {noCarFree ? (
        <div className="sticky bottom-0 -mx-4 border-t border-zinc-100 bg-white/95 px-4 pb-1 pt-3 backdrop-blur md:static md:mx-0 md:border-0 md:p-0">
          <p className="mb-2 text-center text-sm text-zinc-600">
            {editing
              ? "W tym terminie nie ma wolnego auta — wybierz inną godzinę (zielone na pasku)."
              : "Wszystkie auta są zajęte w tym terminie."}
          </p>
          {!editing ? (
            <Button
              size="touch"
              className="h-14 w-full rounded-2xl text-base"
              disabled={submitting}
              onClick={() => void joinList()}
            >
              {submitting ? "Zapisuję…" : "Powiadom mnie, gdy auto się zwolni"}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div>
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
      title={rest.editing ? "Zmień termin" : "Nowa rezerwacja"}
      className="sm:max-w-lg md:max-h-[90dvh] md:overflow-y-auto"
    >
      {open ? (
        <ReserveForm
          key={`${rest.editing?.id ?? "new"}:${rest.preferredVehicleId ?? "any"}:${rest.initialPurpose ?? ""}`}
          {...rest}
        />
      ) : null}
    </ResponsiveSheet>
  );
}
