"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { TripList } from "@/components/fleet/trip-list";
import { PageHeader } from "@/components/layout/page-header";
import { formatKm } from "@/lib/format";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/auth-context";
import { cancelReservation, expireNoShows, fetchMyReservations } from "@/lib/api";
import type { ReservationWithMeta } from "@/types";

export default function MyTripsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ReservationWithMeta[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  const reload = useCallback(async () => {
    if (!user) return;
    startTransition(() => setLoading(true));
    try {
      await expireNoShows();
      const list = await fetchMyReservations(user.id);
      startTransition(() => {
        setItems(list);
        setLoadError(null);
        setLoading(false);
      });
    } catch (e) {
      startTransition(() => {
        setLoadError(e instanceof Error ? e.message : "Nie udało się wczytać przejazdów.");
        setLoading(false);
      });
    }
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const upcoming = useMemo(
    () =>
      // Lista przychodzi od najnowszych; nadchodzące pokazujemy od najbliższej.
      items
        .filter((r) => r.status === "booked" || r.status === "in_progress")
        .reverse(),
    [items],
  );
  const past = useMemo(
    () =>
      items.filter(
        (r) =>
          r.status === "completed" ||
          r.status === "cancelled" ||
          r.status === "expired",
      ),
    [items],
  );

  // Podsumowanie bieżącego miesiąca: te same dane, które dostaje księgowość.
  const month = useMemo(() => {
    const now = new Date();
    const done = items.filter((r) => {
      if (r.status !== "completed" || !r.actual_end) return false;
      const d = new Date(r.actual_end);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    return {
      label: now.toLocaleDateString("pl-PL", { month: "long" }),
      km: done.reduce((acc, r) => acc + (r.trip_log?.distance_km ?? 0), 0),
      trips: done.length,
      cars: new Set(done.map((r) => r.vehicle?.name).filter(Boolean)).size,
    };
  }, [items]);

  async function confirmCancel() {
    if (!user || !cancelId) return;
    setBusy(true);
    const result = await cancelReservation(cancelId, reason);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Rezerwacja anulowana");
    setCancelId(null);
    setReason("");
    await reload();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Moje przejazdy"
        description="Nadchodzące rezerwacje i historia Twoich wyjazdów."
      />

      <section
        aria-label="Podsumowanie miesiąca"
        className="grid grid-cols-3 divide-x divide-zinc-100 rounded-2xl border border-zinc-200 bg-white shadow-xs"
      >
        {[
          { label: `Km · ${month.label}`, value: loading ? "…" : formatKm(month.km) },
          { label: "Wyjazdy", value: loading ? "…" : String(month.trips) },
          { label: "Auta", value: loading ? "…" : String(month.cars) },
        ].map((k) => (
          <div key={k.label} className="px-3 py-3.5 sm:px-5">
            <p className="truncate text-xs font-medium text-zinc-500">{k.label}</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-zinc-900 sm:text-2xl">{k.value}</p>
          </div>
        ))}
      </section>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void reload()}>
            Spróbuj ponownie
          </Button>
        </div>
      ) : null}

      <Tabs defaultValue="upcoming">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="upcoming" className="flex-1 sm:flex-none">
            Nadchodzące ({upcoming.length})
          </TabsTrigger>
          <TabsTrigger value="past" className="flex-1 sm:flex-none">
            Historia
          </TabsTrigger>
        </TabsList>
        <TabsContent value="upcoming" className="mt-4">
          <TripList
            list={upcoming}
            loading={loading}
            empty="Brak nadchodzących rezerwacji."
            onCancel={(id) => {
              setCancelId(id);
              setReason("");
            }}
          />
        </TabsContent>
        <TabsContent value="past" className="mt-4">
          <TripList
            list={past}
            loading={loading}
            empty="Brak historii przejazdów."
          />
        </TabsContent>
      </Tabs>

      <ResponsiveSheet
        open={Boolean(cancelId)}
        onOpenChange={(o) => !o && setCancelId(null)}
        title="Anuluj rezerwację"
        description="Podaj krótki powód — zostanie zapisany w historii."
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">Powód</Label>
            <Input
              id="cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="np. wyjazd odwołany"
              className="h-12 rounded-xl text-base"
            />
          </div>
          <Button
            variant="destructive"
            size="touch"
            className="w-full"
            disabled={busy || !reason.trim()}
            onClick={confirmCancel}
          >
            Potwierdź anulowanie
          </Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
