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
import { formatKm } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchVehicles, setVehicleMaintenance } from "@/lib/api";
import type { Vehicle } from "@/types";

type Props = {
  adminId: string;
  onChanged: () => void;
};

export function FleetServiceTab({ adminId, onChanged }: Props) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Vehicle | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);

  const loadVehicles = useCallback(async () => {
    try {
      setVehicles(await fetchVehicles());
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

  function openService(v: Vehicle) {
    const now = new Date();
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
    toast.success(`${selected.name} oznaczone jako w serwisie`);
    setSelected(null);
    void loadVehicles();
    onChanged();
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-500">
        Oznacz auto jako „W serwisie” na wybrany przedział. Kolidujące wyjazdy
        blokuje reguła w bazie.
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
            </div>
            <Button variant="outline" className="h-10 rounded-xl" onClick={() => openService(v)}>
              <Wrench className="size-4" />
              Serwis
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
              <TableHead className="text-right">Akcja</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={4}>
                  <Skeleton className="h-8 w-full" />
                </TableCell>
              </TableRow>
            ) : loadError ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-rose-700">
                  {loadError}
                </TableCell>
              </TableRow>
            ) : vehicles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-zinc-500">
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
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" onClick={() => openService(v)}>
                    W serwisie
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
        title="Oznacz serwis"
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
          <Button size="touch" className="w-full" disabled={busy} onClick={submit}>
            Zapisz serwis
          </Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
