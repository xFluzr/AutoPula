"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ReservationHistory } from "@/components/fleet/reservation-history";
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
import { formatDateTime, formatRange } from "@/lib/format";
import { RESERVATION_STATUS } from "@/lib/status";
import { cn } from "@/lib/utils";
import { cancelReservation } from "@/lib/api";
import type { ReservationWithMeta } from "@/types";

type Props = {
  reservations: ReservationWithMeta[];
  /** Zalogowany admin — jego wpisy w historii podpisujemy „Ty”. */
  viewerId: string;
  onChanged: () => void;
};

export function ReservationsTab({ reservations, viewerId, onChanged }: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [historyOf, setHistoryOf] = useState<ReservationWithMeta | null>(null);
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
          className="h-11 rounded-xl sm:max-w-xs"
        />
        <Select value={status} onValueChange={(v) => v && setStatus(v)}>
          <SelectTrigger className="h-11 w-full rounded-xl sm:w-48">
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

      <p className="text-xs text-zinc-500">{filtered.length} rezerwacji</p>

      {/* Telefon: karty */}
      <ul className="space-y-2 md:hidden">
        {filtered.length === 0 ? (
          <li className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-10 text-center text-sm text-zinc-500">
            Brak rezerwacji dla wybranych filtrów.
          </li>
        ) : (
          filtered.map((r) => {
            const st = RESERVATION_STATUS[r.status];
            const canCancel = r.status === "booked" || r.status === "in_progress";
            return (
              <li key={r.id} className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-zinc-900">
                      {r.type === "maintenance" ? "Serwis" : r.user?.full_name}
                    </p>
                    <p className="truncate text-sm text-zinc-600">
                      {r.vehicle?.name} · {r.purpose}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {formatDateTime(r.planned_start)} · {formatRange(r.planned_start, r.effective_end)}
                    </p>
                  </div>
                  <Badge variant="outline" className={cn("shrink-0", st.className)}>
                    {st.label}
                  </Badge>
                </div>
                <div className="mt-2 flex justify-end gap-1">
                  <Button variant="ghost" className="h-10" onClick={() => setHistoryOf(r)}>
                    Historia
                  </Button>
                  {canCancel ? (
                    <Button
                      variant="ghost"
                      className="h-10 text-rose-700 hover:bg-rose-50"
                      onClick={() => {
                        setCancelId(r.id);
                        setReason("");
                      }}
                    >
                      Anuluj
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })
        )}
      </ul>

      {/* Desktop: tabela */}
      <div className="hidden overflow-x-auto rounded-2xl border border-zinc-200 bg-white shadow-xs md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Auto</TableHead>
              <TableHead>Osoba</TableHead>
              <TableHead>Cel</TableHead>
              <TableHead>Termin</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Akcja</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-zinc-500">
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
                    <TableCell>{r.type === "maintenance" ? "Serwis" : user?.full_name}</TableCell>
                    <TableCell className="max-w-48 truncate text-sm text-zinc-600">{r.purpose}</TableCell>
                    <TableCell className="text-sm text-zinc-600">
                      {formatDateTime(r.planned_start)}
                      <br />
                      <span className="text-xs text-zinc-400">
                        → {formatDateTime(r.effective_end)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={RESERVATION_STATUS[r.status].className}>
                        {RESERVATION_STATUS[r.status].label}
                      </Badge>
                    </TableCell>
                    <TableCell className="space-x-1 text-right whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => setHistoryOf(r)}>
                        Historia
                      </Button>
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
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <ResponsiveSheet
        open={Boolean(historyOf)}
        onOpenChange={(o) => !o && setHistoryOf(null)}
        title="Historia zmian"
        description={
          historyOf
            ? `${historyOf.type === "maintenance" ? "Serwis" : historyOf.user?.full_name ?? ""} · ${historyOf.vehicle?.name ?? ""} · ${formatDateTime(historyOf.planned_start)}`
            : ""
        }
      >
        {historyOf ? <ReservationHistory reservationId={historyOf.id} viewerId={viewerId} /> : null}
      </ResponsiveSheet>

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
            size="touch"
            className="w-full"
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
