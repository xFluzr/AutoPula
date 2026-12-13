"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { TripList } from "@/components/fleet/trip-list";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
    <div className="space-y-6 md:mx-auto md:max-w-3xl">
      <h1 className="pt-2 text-[1.75rem] font-bold tracking-tight text-zinc-900 md:pt-0 md:text-4xl">Przejazdy</h1>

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

      {loading || upcoming.length > 0 ? (
        <section aria-labelledby="upcoming-title" className="space-y-2">
          <h2 id="upcoming-title" className="text-sm font-semibold text-zinc-500">
            Nadchodzące
          </h2>
          <TripList
            list={upcoming}
            loading={loading}
            empty=""
            onCancel={(id) => {
              setCancelId(id);
              setReason("");
            }}
          />
        </section>
      ) : null}

      {!loading ? (
        <section aria-labelledby="past-title" className="space-y-2">
          <h2 id="past-title" className="text-sm font-semibold text-zinc-500">
            Historia
          </h2>
          <TripList list={past} empty="Nie masz jeszcze przejazdów." />
        </section>
      ) : null}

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
