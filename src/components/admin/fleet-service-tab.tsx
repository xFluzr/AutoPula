"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Wrench } from "lucide-react";
import { formatDateTime, formatKm } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/fleet/status-badge";
import {
  fetchBusySlots,
  fetchMaintenanceConflicts,
  fetchVehiclesWithStatus,
  setVehicleMaintenance,
  type BusySlot,
} from "@/lib/api";
import type { ReservationWithMeta, VehicleWithStatus } from "@/types";

/** Auto + najbliższy zaplanowany (jeszcze nie trwający) serwis. */
type FleetRow = VehicleWithStatus & { nextService: BusySlot | null };

const YEAR_MS = 365 * 24 * 3_600_000;

async function fetchFleetRows(): Promise<FleetRow[]> {
  const now = new Date();
  const [list, slots] = await Promise.all([
    fetchVehiclesWithStatus(),
    fetchBusySlots(now.toISOString(), new Date(now.getTime() + YEAR_MS).toISOString()),
  ]);
  return list.map((v) => ({
    ...v,
    nextService:
      v.availability === "maintenance"
        ? null
        : (slots.find(
            (s) =>
              s.vehicle_id === v.id &&
              s.type === "maintenance" &&
              new Date(s.planned_start) > now,
          ) ?? null),
  }));
}

function FleetStatus({ v }: { v: FleetRow }) {
  return (
    <div className="space-y-1">
      <StatusBadge
        status={v.availability}
        label={
          v.availability === "maintenance" && v.busy_until
            ? `W serwisie do ${formatDateTime(v.busy_until)}`
            : v.status_label
        }
      />
      {v.nextService ? (
        <p className="text-xs text-rose-700">
          Serwis od {formatDateTime(v.nextService.planned_start)}
        </p>
      ) : null}
    </div>
  );
}

type Props = {
  adminId: string;
  onChanged: () => void;
};

export function FleetServiceTab({ adminId, onChanged }: Props) {
  const [vehicles, setVehicles] = useState<FleetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FleetRow | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<ReservationWithMeta[]>([]);

  const loadVehicles = useCallback(async () => {
    try {
      setVehicles(await fetchFleetRows());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Nie udało się wczytać floty.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  const validRange = Boolean(start && end && new Date(end) > new Date(start));

  // Podgląd: które wyjazdy baza anuluje (booked) albo które blokują serwis (in_progress).
  useEffect(() => {
    if (!selected || !validRange) return;
    let stale = false;
    fetchMaintenanceConflicts(
      selected.id,
      new Date(start).toISOString(),
      new Date(end).toISOString(),
    )
      .then((rows) => !stale && setConflicts(rows))
      .catch(() => !stale && setConflicts([]));
    return () => {
      stale = true;
    };
  }, [selected, start, end, validRange]);

  const visibleConflicts = selected && validRange ? conflicts : [];
  const toCancel = visibleConflicts.filter((r) => r.status === "booked");
  const driving = visibleConflicts.find((r) => r.status === "in_progress");

  function openService(v: FleetRow) {
    // Auto już w serwisie: kolejny termin podpowiadamy od końca obecnego.
    const now =
      v.availability === "maintenance" && v.busy_until ? new Date(v.busy_until) : new Date();
    const later = new Date(now.getTime() + 8 * 3_600_000);
    setSelected(v);
    setStart(format(now, "yyyy-MM-dd'T'HH:mm"));
    setEnd(format(later, "yyyy-MM-dd'T'HH:mm"));
  }

  async function submit() {
    if (!selected) return;
    if (!start || !end || new Date(end) <= new Date(start)) {
      toast.error("Koniec serwisu musi być późniejszy niż początek.");
      return;
    }
    setBusy(true);
    const result = await setVehicleMaintenance({
      vehicle_id: selected.id,
      admin_id: adminId,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    });
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      toCancel.length > 0
        ? `${selected.name} przeniesione do serwisu · anulowano rezerwacje: ${toCancel.length}`
        : `${selected.name} przeniesione do serwisu`,
    );
    setSelected(null);
    void loadVehicles();
    onChanged();
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-500">
        Przenieś auto do serwisu na wybrany przedział. Zaplanowane wyjazdy
        w tym czasie zostaną anulowane z powodem widocznym dla pracownika.
      </p>
      {/* Telefon: karty */}
      <ul className="space-y-2 md:hidden">
        {loading ? <Skeleton className="h-20 w-full rounded-2xl" /> : null}
        {loadError ? <li className="text-sm text-rose-700">{loadError}</li> : null}
        {vehicles.map((v) => (
          <li
            key={v.id}
            className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs"
          >
            <div className="min-w-0">
              <p className="truncate font-semibold text-zinc-900">{v.name}</p>
              <p className="text-xs text-zinc-500">
                <span className="font-mono">{v.plate_number}</span> ·{" "}
                {v.current_odometer_km != null ? formatKm(v.current_odometer_km) : "—"}
              </p>
              <div className="mt-2">
                <FleetStatus v={v} />
              </div>
            </div>
            <Button variant="outline" className="h-10 shrink-0 rounded-xl" onClick={() => openService(v)}>
              <Wrench className="size-4" />
              Przenieś do serwisu
            </Button>
          </li>
        ))}
      </ul>

      {/* Desktop: tabela */}
      <div className="hidden overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Auto</TableHead>
              <TableHead>Rejestracja</TableHead>
              <TableHead>Licznik</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Akcja</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5}>
                  <Skeleton className="h-8 w-full" />
                </TableCell>
              </TableRow>
            ) : loadError ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-rose-700">
                  {loadError}
                </TableCell>
              </TableRow>
            ) : vehicles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-zinc-500">
                  Brak aut we flocie.
                </TableCell>
              </TableRow>
            ) : null}
            {vehicles.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-medium">{v.name}</TableCell>
                <TableCell className="font-mono text-xs">
                  {v.plate_number}
                </TableCell>
                <TableCell>
                  {v.current_odometer_km != null ? formatKm(v.current_odometer_km) : "—"}
                </TableCell>
                <TableCell>
                  <FleetStatus v={v} />
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" onClick={() => openService(v)}>
                    <Wrench className="size-4" />
                    Przenieś do serwisu
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ResponsiveSheet
        open={Boolean(selected)}
        onOpenChange={(o) => !o && setSelected(null)}
        title="Przenieś do serwisu"
        description={selected ? `${selected.name} · ${selected.plate_number}` : ""}
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="svc-start">Od</Label>
              <Input
                id="svc-start"
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="svc-end">Do</Label>
              <Input
                id="svc-end"
                type="datetime-local"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>
          {driving ? (
            <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
              Auto jest w trasie ({driving.user?.full_name ?? "pracownik"},{" "}
              {`${formatDateTime(driving.planned_start)} – ${formatDateTime(driving.planned_end)}`}). Serwis
              zaplanuj po zwrocie albo najpierw anuluj ten wyjazd.
            </p>
          ) : null}
          {toCancel.length > 0 ? (
            <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">
                Zostaną anulowane rezerwacje ({toCancel.length}):
              </p>
              <ul className="space-y-1">
                {toCancel.map((r) => (
                  <li key={r.id}>
                    {r.user?.full_name ?? "—"} ·{" "}
                    {`${formatDateTime(r.planned_start)} – ${formatDateTime(r.planned_end)}`} · {r.purpose}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Button
            size="touch"
            className="w-full"
            disabled={busy || Boolean(driving)}
            onClick={submit}
          >
            {toCancel.length > 0
              ? `Przenieś do serwisu i anuluj ${toCancel.length}`
              : "Przenieś do serwisu"}
          </Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
