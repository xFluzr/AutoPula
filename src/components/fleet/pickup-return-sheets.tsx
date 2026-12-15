"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { scrollInputIntoView } from "@/hooks/use-visual-viewport";
import { formatKm } from "@/lib/format";
import { pickupVehicle, returnVehicle } from "@/lib/api";
import type { Reservation, Vehicle } from "@/types";

type PickupProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation: Reservation;
  vehicle: Vehicle;
  onDone: () => void;
};

function PickupForm({
  reservation,
  vehicle,
  onOpenChange,
  onDone,
}: Omit<PickupProps, "open">) {
  const knownKm = vehicle.current_odometer_km;
  const [odometer, setOdometer] = useState(
    knownKm != null ? String(knownKm) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** Przebieg wyższy niż ostatni, o który już zapytaliśmy — drugie naciśnięcie go zapisuje. */
  const [confirmedKm, setConfirmedKm] = useState<number | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(odometer);
    if (odometer.trim() === "" || !Number.isInteger(value) || value < 0) {
      setError("Wpisz przebieg z licznika (same cyfry).");
      return;
    }
    if (knownKm != null && value < knownKm) {
      setError(`Nie może być mniej niż ostatnio (${formatKm(knownKm)}).`);
      return;
    }
    // Więcej niż ostatnio jest możliwe (ktoś nie zapisał jazdy), ale częściej to literówka.
    if (knownKm != null && value > knownKm && confirmedKm !== value) {
      setConfirmedKm(value);
      return;
    }
    setLoading(true);
    const result = await pickupVehicle(reservation.id, value);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      toast.error(result.error);
      return;
    }
    toast.success("Auto odebrane", { description: "Szerokiej drogi!" });
    onOpenChange(false);
    onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {knownKm != null ? (
        <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-center">
          <p className="text-sm text-zinc-500">Ostatni przebieg</p>
          <p className="text-3xl font-semibold tabular-nums text-zinc-900">
            {formatKm(knownKm)}
          </p>
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="odo-start" className="text-base">
          Przebieg z licznika (km)
        </Label>
        <Input
          id="odo-start"
          inputMode="numeric"
          enterKeyHint="done"
          value={odometer}
          onChange={(e) => {
            setOdometer(e.target.value.replace(/[^\d]/g, ""));
            setError(null);
            setConfirmedKm(null);
          }}
          onFocus={(e) => scrollInputIntoView(e.currentTarget)}
          className="h-16 rounded-xl text-center text-3xl font-semibold tabular-nums"
          aria-invalid={Boolean(error)}
        />
        {error ? (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-base text-rose-700">
            {error}
          </p>
        ) : null}
        {knownKm != null && confirmedKm != null ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-base text-amber-900">
            To o {formatKm(confirmedKm - knownKm)} więcej niż ostatnio. Sprawdź licznik i potwierdź.
          </p>
        ) : null}
      </div>
      <Button type="submit" size="touch" className="w-full" disabled={loading}>
        {loading ? "Zapisuję…" : confirmedKm != null ? "Licznik się zgadza — odbierz" : "Potwierdź odbiór"}
      </Button>
    </form>
  );
}

export function PickupSheet({
  open,
  onOpenChange,
  reservation,
  vehicle,
  onDone,
}: PickupProps) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Odbierz auto"
      description="Wpisz przebieg dokładnie jak na liczniku."
    >
      {open ? (
        <PickupForm
          key={reservation.id}
          reservation={reservation}
          vehicle={vehicle}
          onOpenChange={onOpenChange}
          onDone={onDone}
        />
      ) : null}
    </ResponsiveSheet>
  );
}

type ReturnProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation: Reservation;
  suggestedStartKm: number;
  /** Wywołane po zapisaniu zwrotu z wpisanym licznikiem. */
  onDone: (odometerKm: number) => void;
};

function ReturnForm({
  reservation,
  suggestedStartKm,
  onOpenChange,
  onDone,
}: Omit<ReturnProps, "open">) {
  const [odometer, setOdometer] = useState(String(suggestedStartKm));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(odometer);
    if (odometer.trim() === "" || !Number.isInteger(value) || value < 0) {
      setError("Wpisz przebieg z licznika (same cyfry).");
      return;
    }
    if (value < suggestedStartKm) {
      setError(`Nie może być mniej niż na starcie (${formatKm(suggestedStartKm)}).`);
      return;
    }
    setLoading(true);
    const result = await returnVehicle(reservation.id, value);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      toast.error(result.error);
      return;
    }
    toast.success("Auto zwrócone", { description: "Pokaż ekran portierowi i oddaj kluczyk." });
    onOpenChange(false);
    onDone(value);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-center text-base text-emerald-900">
        Start: <span className="font-bold">{formatKm(suggestedStartKm)}</span>
        <br />
        Wpisz przebieg przy zwrocie.
      </div>
      <div className="space-y-2">
        <Label htmlFor="odo-end" className="text-base">
          Przebieg przy zwrocie (km)
        </Label>
        <Input
          id="odo-end"
          inputMode="numeric"
          enterKeyHint="done"
          value={odometer}
          onChange={(e) => {
            setOdometer(e.target.value.replace(/[^\d]/g, ""));
            setError(null);
          }}
          onFocus={(e) => scrollInputIntoView(e.currentTarget)}
          className="h-16 rounded-xl text-center text-3xl font-semibold tabular-nums"
          aria-invalid={Boolean(error)}
        />
        {error ? (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-base text-rose-700">
            {error}
          </p>
        ) : null}
      </div>
      <Button
        type="submit"
        size="touch"
        className="w-full"
        disabled={loading}
      >
        {loading ? "Zapisuję…" : "Potwierdź zwrot"}
      </Button>
    </form>
  );
}

export function ReturnSheet({
  open,
  onOpenChange,
  reservation,
  suggestedStartKm,
  onDone,
}: ReturnProps) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Zwrot kluczyków"
      description="Wpisz licznik — dopiero potem portier zobaczy potwierdzenie zwrotu."
    >
      {open ? (
        <ReturnForm
          key={`${reservation.id}-${suggestedStartKm}`}
          reservation={reservation}
          suggestedStartKm={suggestedStartKm}
          onOpenChange={onOpenChange}
          onDone={onDone}
        />
      ) : null}
    </ResponsiveSheet>
  );
}
