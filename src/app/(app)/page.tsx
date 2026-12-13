"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { ActiveReservationCard } from "@/components/fleet/active-reservation-card";
import { DayTimeline } from "@/components/fleet/day-timeline";
import { KeyPass } from "@/components/fleet/key-pass";
import { PickupSheet, ReturnSheet } from "@/components/fleet/pickup-return-sheets";
import { ReserveSheet } from "@/components/fleet/reserve-sheet";
import { VehicleCards } from "@/components/fleet/vehicle-cards";
import { PageHeader } from "@/components/layout/page-header";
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
  const [preferredVehicleId, setPreferredVehicleId] = useState<string | null>(null);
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

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeVehicle = active?.vehicle ?? null;
  const startKm =
    active?.trip_log?.odometer_start_km ?? activeVehicle?.current_odometer_km ?? 0;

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

  function openReserve(vehicleId: string | null) {
    setPreferredVehicleId(vehicleId);
    setReserveOpen(true);
  }

  const freeCount = vehicles.filter((v) => v.availability === "available").length;
  const today = new Date().toLocaleDateString("pl-PL", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Cześć, ${user?.full_name.split(" ")[0] ?? ""}`}
        description={today.charAt(0).toUpperCase() + today.slice(1)}
        action={
          <Button size="touch" className="hidden md:inline-flex" onClick={() => openReserve(null)}>
            <CalendarPlus className="size-5" />
            Nowa rezerwacja
          </Button>
        }
      />

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{loadError}</span>
          <Button variant="outline" onClick={() => void reload()}>
            Spróbuj ponownie
          </Button>
        </div>
      ) : null}

      {active && activeVehicle ? (
        <section aria-labelledby="active-title" className="space-y-3">
          <h2 id="active-title" className="text-sm font-semibold text-zinc-500">
            Twoja rezerwacja
          </h2>
          <ActiveReservationCard
            reservation={active}
            vehicle={activeVehicle}
            extending={extending}
            onPickup={() => setPickupOpen(true)}
            onShowPass={() => setPassOpen(true)}
            onReturn={() => setReturnOpen(true)}
            onExtend={handleExtend}
          />
        </section>
      ) : null}

      <Button size="touch" className="h-14 w-full text-base md:hidden" onClick={() => openReserve(null)}>
        <CalendarPlus className="size-5" />
        Zarezerwuj auto
      </Button>

      <section aria-labelledby="fleet-title" className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 id="fleet-title" className="text-sm font-semibold text-zinc-500">
            Flota teraz
          </h2>
          {!loading ? (
            <p className="text-sm text-zinc-500">
              Wolne: <span className="font-semibold text-zinc-900">{freeCount}</span> z {vehicles.length}
            </p>
          ) : null}
        </div>
        <VehicleCards vehicles={vehicles} loading={loading} onSelect={openReserve} />
      </section>

      {isAdmin ? (
        <section aria-labelledby="timeline-title" className="space-y-3">
          <div>
            <h2 id="timeline-title" className="text-sm font-semibold text-zinc-500">
              Harmonogram floty
            </h2>
            <p className="text-xs text-zinc-400">Widoczny dla administratora · 8:00–18:00</p>
          </div>
          <DayTimeline reservations={reservations} vehicles={vehicles} loading={loading} />
        </section>
      ) : null}

      {user ? (
        <ReserveSheet
          open={reserveOpen}
          onOpenChange={setReserveOpen}
          userId={user.id}
          vehicles={vehicles}
          preferredVehicleId={preferredVehicleId}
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
