"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startTripNow } from "@/lib/api";
import { formatKm } from "@/lib/format";
import {
  applyDurationPreset,
  isWorkTime,
  WORK_HOURS_LABEL,
  type DurationPreset,
} from "@/lib/reservation-time";
import { scrollInputIntoView } from "@/hooks/use-visual-viewport";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { VehicleWithStatus } from "@/types";

const PRESETS: { id: DurationPreset; label: string; hint: string }[] = [
  { id: "1h", label: "1 godzina", hint: "Krótki wyjazd" },
  { id: "2h", label: "2 godziny", hint: "Standard" },
  { id: "4h", label: "4 godziny", hint: "Dłuższy" },
  { id: "eod", label: "Do 18:00", hint: "Do końca dnia" },
];

type Step = "start" | "odometer" | "duration";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  vehicle: VehicleWithStatus | null;
  onCreated: () => void;
};

function SimpleReserveFlow({
  userId,
  vehicle,
  onCreated,
  onOpenChange,
}: {
  userId: string;
  vehicle: VehicleWithStatus;
  onCreated: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const free = vehicle.availability === "available";
  // Auta wydajemy tylko w godzinach pracy — baza i tak odrzuci rezerwację poza nimi.
  const [canStart] = useState(() => isWorkTime(new Date()));
  const knownKm = vehicle.current_odometer_km;
  const [step, setStep] = useState<Step>(free ? "start" : "start");
  const [odometer, setOdometer] = useState(
    knownKm != null ? String(knownKm) : "",
  );
  const [preset, setPreset] = useState<DurationPreset>("2h");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const summary = useMemo(() => {
    // Od zaraz (bez zaokrąglania w przyszłość) — pracownik bierze auto teraz.
    const startDate = new Date();
    startDate.setSeconds(0, 0);
    const start = startDate.toISOString();
    const end = applyDurationPreset(start, preset);
    return {
      start,
      end,
      endLabel: new Date(end).toLocaleTimeString("pl-PL", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  }, [preset]);

  function goOdometer() {
    if (!free || !canStart) return;
    setError(null);
    setStep("odometer");
  }

  function goDuration() {
    const value = Number(odometer);
    if (odometer.trim() === "" || !Number.isInteger(value) || value < 0) {
      setError("Wpisz przebieg z licznika (same cyfry).");
      return;
    }
    if (knownKm != null && value !== knownKm) {
      setError(
        `Musi się zgadzać z ostatnim: ${formatKm(knownKm)}. Popraw liczbę.`,
      );
      return;
    }
    setError(null);
    setStep("duration");
  }

  async function confirm() {
    const value = Number(odometer);
    setSubmitting(true);
    setError(null);
    const result = await startTripNow({
      vehicle_id: vehicle.id,
      user_id: userId,
      purpose: "Wyjazd",
      planned_start: summary.start,
      planned_end: summary.end,
      odometer_km: value,
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      toast.error(result.error);
      return;
    }
    toast.success("Auto Twoje — jedź ostrożnie");
    onOpenChange(false);
    onCreated();
  }

  return (
    <div className="space-y-5">
      {step === "start" ? (
        <div className="overflow-hidden rounded-2xl border border-zinc-200">
          <div className="relative aspect-[16/9] bg-zinc-100">
            <Image
              src={vehicleImageSrc(vehicle)}
              alt={vehicle.name}
              fill
              className="object-cover"
              sizes="400px"
            />
          </div>
          <div className="bg-zinc-50 px-4 py-3">
            <p className="text-lg font-bold text-zinc-900">{vehicle.name}</p>
            <p className="font-mono text-sm text-zinc-500">{vehicle.plate_number}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
          <p className="font-bold text-zinc-900">{vehicle.name}</p>
          <p className="font-mono text-xs text-zinc-500">{vehicle.plate_number}</p>
        </div>
      )}

      {!free ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-center">
          <p className="text-lg font-bold text-amber-900">Auto niedostępne</p>
          <p className="mt-1 text-base text-amber-800">{vehicle.status_label}</p>
          <Button
            className="mt-4 h-12 w-full text-base"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Wróć do listy
          </Button>
        </div>
      ) : null}

      {free && step === "start" && !canStart ? (
        <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-4 text-center">
          <p className="text-lg font-bold text-zinc-900">Poza godzinami wydawania aut</p>
          <p className="mt-1 text-base text-zinc-600">
            Auto możesz wziąć {WORK_HOURS_LABEL}.
          </p>
        </div>
      ) : null}

      {free && step === "start" && canStart ? (
        <Button
          className="h-16 w-full text-xl font-bold"
          onClick={goOdometer}
        >
          REZERWUJ
        </Button>
      ) : null}

      {free && step === "odometer" ? (
        <div className="space-y-4">
          <div>
            <p className="text-lg font-bold text-zinc-900">1. Przebieg</p>
            <p className="mt-1 text-base text-zinc-600">
              Spójrz na licznik w aucie i wpisz dokładnie tę liczbę.
            </p>
          </div>
          {knownKm != null ? (
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-center">
              <p className="text-sm text-zinc-500">Ostatni znany przebieg</p>
              <p className="text-3xl font-bold tabular-nums text-zinc-900">
                {formatKm(knownKm)}
              </p>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="simple-odo" className="text-base">
              Twój odczyt (km)
            </Label>
            <Input
              id="simple-odo"
              inputMode="numeric"
              enterKeyHint="done"
              value={odometer}
              onChange={(e) => {
                setOdometer(e.target.value.replace(/[^\d]/g, ""));
                setError(null);
              }}
              onFocus={(e) => scrollInputIntoView(e.currentTarget)}
              className="h-16 text-center text-3xl font-bold tabular-nums"
              autoFocus
            />
          </div>
          {error ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-base text-rose-800">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-14 text-base"
              onClick={() => setStep("start")}
            >
              Wstecz
            </Button>
            <Button
              type="button"
              className="h-14 text-base font-bold"
              onClick={goDuration}
            >
              Dalej
            </Button>
          </div>
        </div>
      ) : null}

      {free && step === "duration" ? (
        <div className="space-y-4">
          <div>
            <p className="text-lg font-bold text-zinc-900">2. Na ile?</p>
            <p className="mt-1 text-base text-zinc-600">
              Wybierz, jak długo potrzebujesz auta.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={cn(
                  "rounded-2xl border px-3 py-4 text-left transition",
                  preset === p.id
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-900",
                )}
              >
                <span className="block text-lg font-bold">{p.label}</span>
                <span
                  className={cn(
                    "mt-0.5 block text-sm",
                    preset === p.id ? "text-zinc-300" : "text-zinc-500",
                  )}
                >
                  {p.hint}
                </span>
              </button>
            ))}
          </div>
          <p className="text-center text-base text-zinc-600">
            Koniec ok. <span className="font-bold">{summary.endLabel}</span>
          </p>
          {error ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-base text-rose-800">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-14 text-base"
              onClick={() => setStep("odometer")}
              disabled={submitting}
            >
              Wstecz
            </Button>
            <Button
              type="button"
              className="h-14 text-base font-bold"
              onClick={() => void confirm()}
              disabled={submitting}
            >
              {submitting ? "Zapisuję…" : "Biorę auto"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReserveSheet({
  open,
  onOpenChange,
  userId,
  vehicle,
  onCreated,
}: Props) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Weź auto"
      description="Trzy kroki: rezerwuj → przebieg → na ile."
      className="sm:max-w-md"
    >
      {open && vehicle ? (
        <SimpleReserveFlow
          key={vehicle.id}
          userId={userId}
          vehicle={vehicle}
          onCreated={onCreated}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </ResponsiveSheet>
  );
}
