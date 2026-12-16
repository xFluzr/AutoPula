"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CalendarPlus, ChevronRight, Clock, Search } from "lucide-react";
import { toast } from "sonner";
import { ReservationDetailsSheet } from "@/components/admin/reservation-details-sheet";
import { ActiveReservationCard } from "@/components/fleet/active-reservation-card";
import { DayTimeline } from "@/components/fleet/day-timeline";
import { KeyPass } from "@/components/fleet/key-pass";
import { KeyReturnPass, type KeyReturn } from "@/components/fleet/key-return-pass";
import { PickupSheet, ReturnSheet } from "@/components/fleet/pickup-return-sheets";
import { ReserveSheet } from "@/components/fleet/reserve-sheet";
import { VehicleCards } from "@/components/fleet/vehicle-cards";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { useNotifications } from "@/contexts/notifications-context";
import { formatTime } from "@/lib/format";
import { dayLabel } from "@/lib/reservation-time";
import {
  expireNoShows,
  extendReservation,
  fetchActiveReservation,
  fetchMyReservations,
  fetchReservations,
  fetchVehiclesWithStatus,
  preparePickup,
} from "@/lib/api";
import { recentPurposes } from "@/lib/purposes";
import type { ReservationWithMeta, VehicleWithStatus } from "@/types";

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const { waitlist, version, leave, claim } = useNotifications();
  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<VehicleWithStatus[]>([]);
  const [reservations, setReservations] = useState<ReservationWithMeta[]>([]);
  const [active, setActive] = useState<ReservationWithMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [extending, setExtending] = useState(false);

  const [reserveOpen, setReserveOpen] = useState(false);
  const [preferredVehicleId, setPreferredVehicleId] = useState<string | null>(null);
  const [initialPurpose, setInitialPurpose] = useState("");
  const [pickupOpen, setPickupOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const [keyReturn, setKeyReturn] = useState<KeyReturn | null>(null);
  const [selected, setSelected] = useState<ReservationWithMeta | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      await expireNoShows();
      const [v, r, a] = await Promise.all([
        fetchVehiclesWithStatus(),
        // Admin: harmonogram całej floty. Pracownik: własne rezerwacje (ostatnie cele).
        isAdmin ? fetchReservations() : fetchMyReservations(user.id),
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

  // version: rezerwacja z powiadomienia (lista oczekujących) — przeładuj kartę i flotę.
  useEffect(() => {
    void reload();
  }, [reload, version]);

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

  // Przed licznikiem: czy auto jest na miejscu (spóźniony zwrot → inne auto albo czekanie).
  async function handlePickup() {
    if (!active) return;
    const check = await preparePickup(active.id);
    if (check.status === "ok") {
      setPickupOpen(true);
      return;
    }
    if (check.status === "moved") {
      toast(`${check.from_vehicle} jeszcze nie wróciło — weź ${check.vehicle_name}`, {
        description: `Rejestracja ${check.plate_number}. Rezerwacja przeniesiona automatycznie.`,
        duration: Infinity,
        closeButton: true,
      });
      await reload();
      setPickupOpen(true);
      return;
    }
    toast.error(check.message, { duration: Infinity, closeButton: true });
  }

  function openReserve(vehicleId: string | null, purpose = "") {
    setPreferredVehicleId(vehicleId);
    setInitialPurpose(purpose);
    setReserveOpen(true);
  }

  const freeCount = vehicles.filter((v) => v.availability === "available").length;
  const today = new Date().toLocaleDateString("pl-PL", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const recent = recentPurposes(reservations.map((r) => r.purpose));

  const sheets = (
    <>
      {user ? (
        <ReserveSheet
          open={reserveOpen}
          onOpenChange={setReserveOpen}
          userId={user.id}
          vehicles={vehicles}
          preferredVehicleId={preferredVehicleId}
          initialPurpose={initialPurpose}
          purposeHints={isAdmin ? undefined : recent}
          onCreated={reload}
        />
      ) : null}

      {user && active ? (
        <ReserveSheet
          open={rescheduling}
          onOpenChange={setRescheduling}
          userId={user.id}
          vehicles={vehicles}
          preferredVehicleId={null}
          editing={active}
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
            onDone={(odometerKm) => {
              // Ekran dla portiera dopiero po zapisaniu licznika (rezerwacja zaraz zniknie z karty).
              setKeyReturn({
                fullName: user?.full_name ?? "",
                vehicleName: activeVehicle.name,
                plateNumber: activeVehicle.plate_number,
                odometerKm,
                returnedAt: new Date(),
              });
              void reload();
            }}
          />
        </>
      ) : null}
      {keyReturn ? <KeyReturnPass data={keyReturn} onClose={() => setKeyReturn(null)} /> : null}
    </>
  );

  if (!isAdmin) {
    return (
      <div className="space-y-6 pt-2 md:pt-0 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8 lg:space-y-0">
        <div className="space-y-6">
          {loadError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <span>{loadError}</span>
              <Button variant="outline" onClick={() => void reload()}>
                Spróbuj ponownie
              </Button>
            </div>
          ) : null}

          {active && activeVehicle ? (
            <ActiveReservationCard
              reservation={active}
              vehicle={activeVehicle}
              extending={extending}
              onPickup={() => void handlePickup()}
              onShowPass={() => setPassOpen(true)}
              onReturn={() => setReturnOpen(true)}
              onExtend={handleExtend}
              onReschedule={() => setRescheduling(true)}
            />
          ) : null}

          <section className="space-y-3">
            <h1
              className={
                active
                  ? "text-lg font-semibold text-zinc-900 md:text-xl"
                  : "text-[1.75rem] font-bold leading-tight tracking-tight text-zinc-900 md:text-4xl"
              }
            >
              {active ? "Kolejny wyjazd?" : "Dokąd jedziesz?"}
            </h1>
            <button
              type="button"
              onClick={() => openReserve(null)}
              className="flex h-14 w-full items-center gap-3 rounded-2xl bg-zinc-100 px-4 text-left text-base font-medium text-zinc-500 transition hover:bg-zinc-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20 md:h-16 md:bg-white md:shadow-sm md:ring-1 md:ring-zinc-200 md:hover:bg-white md:hover:ring-zinc-300"
            >
              <Search className="size-5 text-zinc-900" />
              Cel wyjazdu
            </button>
            {!loading ? (
              <p className="flex items-center gap-2 text-sm text-zinc-500">
                <span
                  className={
                    freeCount > 0 ? "size-2 rounded-full bg-emerald-500" : "size-2 rounded-full bg-amber-500"
                  }
                />
                {freeCount > 0
                  ? `Teraz wolne: ${freeCount} z ${vehicles.length} aut`
                  : "Teraz wszystkie auta zajęte — wybierz inną godzinę"}
              </p>
            ) : null}
          </section>

          {waitlist.length > 0 ? (
            <section aria-labelledby="waitlist-title" className="space-y-2">
              <h2 id="waitlist-title" className="flex items-center gap-2 text-sm font-semibold text-zinc-500">
                <BellRing className="size-4" />
                Czekasz na auto
              </h2>
              <ul className="space-y-2">
                {waitlist.map((w) => {
                  // Oferta z kolejki: auto czeka na mnie 10 min (wygasłą sprząta odświeżanie co 30 s).
                  const offered = w.offered_vehicle_id && w.offer_expires_at ? w : null;
                  const carName = offered ? vehicles.find((v) => v.id === offered.offered_vehicle_id)?.name : null;
                  return (
                    <li
                      key={w.id}
                      className={
                        "flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 ring-1 " +
                        (offered ? "bg-emerald-50 ring-emerald-300" : "bg-amber-50 ring-amber-200")
                      }
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-zinc-900">{w.purpose}</p>
                        <p className="text-sm text-zinc-600">
                          {dayLabel(new Date(w.wanted_start))}, {formatTime(w.wanted_start)}–{formatTime(w.wanted_end)}
                        </p>
                        {offered ? (
                          <p className="text-xs font-semibold text-emerald-800">
                            {carName ?? "Auto"} czeka na Ciebie do {formatTime(offered.offer_expires_at!)}
                          </p>
                        ) : (
                          <p className="text-xs text-amber-800">
                            Jesteś w kolejce — gdy auto się zwolni, dostaniesz je na 10 min przed innymi.
                          </p>
                        )}
                      </div>
                      {offered ? (
                        <Button className="h-10 shrink-0 rounded-xl" onClick={() => void claim(w.id)}>
                          Zarezerwuj
                        </Button>
                      ) : null}
                      <Button variant="ghost" className="h-10 shrink-0 rounded-xl" onClick={() => void leave(w.id)}>
                        Zrezygnuj
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="cars-title" className="space-y-3">
            <h2 id="cars-title" className="text-sm font-semibold text-zinc-500">
              Auta i firmy
            </h2>
            <VehicleCards vehicles={vehicles} loading={loading} onSelect={openReserve} />
          </section>
        </div>

        {/* Telefon: ostatnie cele tylko bez aktywnej rezerwacji (jeden cel ekranu). Od lg: zawsze, w bocznej karcie. */}
        <section
          aria-labelledby="recent-title"
          className={
            (active ? "hidden lg:block " : "") +
            "md:overflow-hidden md:rounded-2xl md:bg-white md:shadow-sm md:ring-1 md:ring-zinc-200"
          }
        >
          <h2 id="recent-title" className="sr-only md:not-sr-only md:block md:px-4 md:pb-1 md:pt-4 md:text-sm md:font-semibold md:text-zinc-500">
            Ostatnie cele
          </h2>
          <ul className="-mx-4 divide-y divide-zinc-100 md:mx-0">
            {recent.map((p) => (
              <li key={p}>
                <button
                  type="button"
                  onClick={() => openReserve(null, p)}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-zinc-50"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100">
                    <Clock className="size-4.5 text-zinc-600" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-base font-medium text-zinc-900">{p}</span>
                  <ChevronRight className="size-5 shrink-0 text-zinc-300" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {sheets}
      </div>
    );
  }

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
            onPickup={() => void handlePickup()}
            onShowPass={() => setPassOpen(true)}
            onReturn={() => setReturnOpen(true)}
            onExtend={handleExtend}
            onReschedule={() => setRescheduling(true)}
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
          <DayTimeline
            reservations={reservations}
            vehicles={vehicles}
            loading={loading}
            onSelect={setSelected}
          />
        </section>
      ) : null}

      {isAdmin && user ? (
        <ReservationDetailsSheet
          reservation={selected}
          viewerId={user.id}
          onClose={() => setSelected(null)}
          onChanged={reload}
        />
      ) : null}

      {sheets}
    </div>
  );
}
