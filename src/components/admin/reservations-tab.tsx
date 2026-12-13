"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cancelReservation } from "@/lib/api";
import type { ReservationWithMeta } from "@/types";

type Props = {
  reservations: ReservationWithMeta[];
  onChanged: () => void;
};

export function ReservationsTab({ reservations, onChanged }: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    return reservations.filter((r) => {
      if (status !== "all" && r.status !== status) return false;
      const { vehicle, user } = r;
      const hay = `${vehicle?.name} ${vehicle?.plate_number} ${user?.full_name} ${r.purpose}`.toLowerCase();
      return hay.includes(query.toLowerCase());
    });
  }, [reservations, query, status]);

  async function confirmCancel() {
    if (!cancelId) return;
    setBusy(true);
    const result = await cancelReservation(cancelId, reason);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Rezerwacja anulowana przez admina");
    setCancelId(null);
    setReason("");
    onChanged();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder="Filtruj: osoba, auto, cel…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="sm:max-w-xs"
        />
        <Select value={status} onValueChange={(v) => v && setStatus(v)}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Wszystkie</SelectItem>
            <SelectItem value="booked">Zaplanowane</SelectItem>
            <SelectItem value="in_progress">W trasie</SelectItem>
            <SelectItem value="completed">Zakończone</SelectItem>
            <SelectItem value="cancelled">Anulowane</SelectItem>
            <SelectItem value="expired">Wygasłe</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Auto</TableHead>
              <TableHead>Osoba</TableHead>
              <TableHead>Termin</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Akcja</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-zinc-500">
                  Brak rezerwacji dla wybranych filtrów.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((r) => {
                const { vehicle, user } = r;
                const canCancel =
                  r.status === "booked" || r.status === "in_progress";
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium">{vehicle?.name}</div>
                      <div className="font-mono text-[10px] text-zinc-400">
                        {vehicle?.plate_number}
                      </div>
                    </TableCell>
                    <TableCell>{user?.full_name}</TableCell>
                    <TableCell className="text-sm text-zinc-600">
                      {formatDateTime(r.planned_start)}
                      <br />
                      <span className="text-xs text-zinc-400">
                        → {formatDateTime(r.effective_end)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{r.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {canCancel ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setCancelId(r.id);
                            setReason("");
                          }}
                        >
                          Anuluj
                        </Button>
                      ) : (
                        <span className="text-xs text-zinc-400">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <ResponsiveSheet
        open={Boolean(cancelId)}
        onOpenChange={(o) => !o && setCancelId(null)}
        title="Anuluj cudzą rezerwację"
        description="Powód jest wymagany i trafia do historii."
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-cancel-reason">Powód anulowania</Label>
            <Input
              id="admin-cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="np. auto w serwisie awaryjnym"
            />
          </div>
          <Button
            variant="destructive"
            className="h-11 w-full"
            disabled={busy || !reason.trim()}
            onClick={confirmCancel}
          >
            Anuluj rezerwację
          </Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
