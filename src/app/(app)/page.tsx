"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ActiveReservationCard } from "@/components/fleet/active-reservation-card";
import { KeyPass } from "@/components/fleet/key-pass";
import { DayTimeline } from "@/components/fleet/day-timeline";
import { PickupSheet, ReturnSheet } from "@/components/fleet/pickup-return-sheets";
import { ReserveSheet } from "@/components/fleet/reserve-sheet";
import { VehicleCards } from "@/components/fleet/vehicle-cards";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import {
  expireNoShows,
  extendReservation,
  fetchActiveReservation,
  fetchReservations,
  fetchVehiclesWithStatus,
} from "@/lib/api";
import type { ReservationWithMeta, VehicleWithStatus } from "@/types";

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<VehicleWithStatus[]>([]);
  const [reservations, setReservations] = useState<ReservationWithMeta[]>([]);
  const [active, setActive] = useState<ReservationWithMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [extending, setExtending] = useState(false);

  const [reserveOpen, setReserveOpen] = useState(false);
  const [reserveVehicleId, setReserveVehicleId] = useState<string | null>(null);
  const [pickupOpen, setPickupOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [passOpen, setPassOpen] = useState(false);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      await expireNoShows();
      const [v, r, a] = await Promise.all([
        fetchVehiclesWithStatus(),
        isAdmin ? fetchReservations() : Promise.resolve([]),
        fetchActiveReservation(user.id),
      ]);
      setVehicles(v);
      setReservations(r);
      setActive(a);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Nie udało się wczytać danych.");
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin]);

  const activeVehicle = active?.vehicle ?? null;
  const startKm =
    active?.trip_log?.odometer_start_km ?? activeVehicle?.current_odometer_km ?? 0;

  useEffect(() => {
    void reload();
  }, [reload]);

  async function handleExtend(minutes: 30 | 60) {
    if (!active) return;
    setExtending(true);
    const result = await extendReservation(active.id, minutes);
    setExtending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`Przedłużono o ${minutes} min`);
    await reload();
  }

  const freeCount = vehicles.filter((v) => v.availability === "available").length;
  const selected =
    vehicles.find((v) => v.id === reserveVehicleId) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900">
          Cześć, {user?.full_name.split(" ")[0]}
        </h1>
        <p className="mt-2 text-lg text-zinc-600">
          {active
            ? "Masz auto — zwróć je, gdy skończysz."
            : `Wybierz auto. Wolne: ${loading ? "…" : freeCount} z ${vehicles.length || 3}.`}
        </p>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-base text-rose-800"
        >
          <span>{loadError}</span>
          <Button size="lg" variant="outline" onClick={() => void reload()}>
            Spróbuj ponownie
          </Button>
        </div>
      ) : null}

      {active && activeVehicle ? (
        <ActiveReservationCard
          reservation={active}
          vehicle={activeVehicle}
          extending={extending}
          onPickup={() => setPickupOpen(true)}
          onShowPass={() => setPassOpen(true)}
          onReturn={() => setReturnOpen(true)}
          onExtend={handleExtend}
        />
      ) : (
        <section className="space-y-3">
          <h2 className="text-xl font-bold text-zinc-900">Auta</h2>
          <VehicleCards
            vehicles={vehicles}
            loading={loading}
            onSelect={(id) => {
              setReserveVehicleId(id);
              setReserveOpen(true);
            }}
          />
        </section>
      )}

      {active && !loading ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-zinc-500">Inne auta</h2>
          <VehicleCards
            vehicles={vehicles}
            loading={false}
            onSelect={(id) => {
              setReserveVehicleId(id);
              setReserveOpen(true);
            }}
          />
        </section>
      ) : null}

      {isAdmin ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Harmonogram (admin)
            </h2>
            <p className="text-sm text-zinc-500">Zajętość 8:00–18:00</p>
          </div>
          <DayTimeline
            reservations={reservations}
            vehicles={vehicles}
            loading={loading}
          />
        </section>
      ) : null}

      {user ? (
        <ReserveSheet
          open={reserveOpen}
          onOpenChange={setReserveOpen}
          userId={user.id}
          vehicle={selected}
          onCreated={reload}
        />
      ) : null}

      {active && activeVehicle ? (
        <>
          <PickupSheet
            open={pickupOpen}
            onOpenChange={setPickupOpen}
            reservation={active}
            vehicle={activeVehicle}
            onDone={reload}
          />
          {passOpen && user ? (
            <KeyPass
              reservation={active}
              vehicle={activeVehicle}
              fullName={user.full_name}
              onClose={() => setPassOpen(false)}
            />
          ) : null}
          <ReturnSheet
            open={returnOpen}
            onOpenChange={setReturnOpen}
            reservation={active}
            suggestedStartKm={startKm}
            onDone={reload}
          />
        </>
      ) : null}
    </div>
  );
}
