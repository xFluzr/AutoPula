"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { TripList } from "@/components/fleet/trip-list";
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
      items.filter(
        (r) => r.status === "booked" || r.status === "in_progress",
      ),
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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Moje przejazdy</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Nadchodzące i zakończone rezerwacje oraz Twoje przebiegi.
        </p>
      </div>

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
        <TabsList>
          <TabsTrigger value="upcoming">Nadchodzące</TabsTrigger>
          <TabsTrigger value="past">Zakończone</TabsTrigger>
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
            />
          </div>
          <Button
            variant="destructive"
            className="h-11 w-full"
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
