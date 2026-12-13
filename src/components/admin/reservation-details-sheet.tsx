"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ReservationHistory } from "@/components/fleet/reservation-history";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cancelReservation } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { RESERVATION_STATUS } from "@/lib/status";
import type { ReservationWithMeta } from "@/types";

type Props = {
  /** Wybrana rezerwacja (z harmonogramu albo listy); null = arkusz zamknięty. */
  reservation: ReservationWithMeta | null;
  /** Zalogowany admin — jego wpisy w historii podpisujemy „Ty”. */
  viewerId: string;
  onClose: () => void;
  onChanged: () => void;
};

/** Szczegóły rezerwacji dla admina: zwolnienie auta (anulowanie z powodem) i historia zmian. */
export function ReservationDetailsSheet({ reservation, viewerId, onClose, onChanged }: Props) {
  const r = reservation;
  const isMaint = r?.type === "maintenance";
  const title = !r ? "" : isMaint ? "Serwis" : r.user?.full_name ?? "Rezerwacja";

  return (
    <ResponsiveSheet
      open={Boolean(r)}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={r ? `${r.vehicle?.name ?? ""} · ${r.purpose}` : ""}
    >
      {r ? (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-zinc-50 p-3 text-sm">
            <div>
              <dt className="text-xs text-zinc-500">Od</dt>
              <dd className="font-medium text-zinc-900">{formatDateTime(r.planned_start)}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Do</dt>
              <dd className="font-medium text-zinc-900">{formatDateTime(r.effective_end)}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Auto</dt>
              <dd className="font-medium text-zinc-900">
                {r.vehicle?.name} <span className="font-mono text-xs text-zinc-400">{r.vehicle?.plate_number}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Status</dt>
              <dd>
                <Badge variant="outline" className={RESERVATION_STATUS[r.status].className}>
                  {RESERVATION_STATUS[r.status].label}
                </Badge>
              </dd>
            </div>
          </dl>

          {r.status === "booked" || r.status === "in_progress" ? (
            // key: nowy formularz (pusty powód) dla każdej wybranej rezerwacji.
            <ReleaseForm key={r.id} reservation={r} onDone={() => { onClose(); onChanged(); }} />
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-zinc-900">Historia zmian</h3>
            <ReservationHistory reservationId={r.id} viewerId={viewerId} />
          </section>
        </div>
      ) : null}
    </ResponsiveSheet>
  );
}

function ReleaseForm({ reservation, onDone }: { reservation: ReservationWithMeta; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const isMaint = reservation.type === "maintenance";
  const inProgress = reservation.status === "in_progress";
  const action = isMaint ? "Odwołaj serwis" : inProgress ? "Przerwij wyjazd i zwolnij auto" : "Zwolnij auto";

  async function release() {
    setBusy(true);
    const result = await cancelReservation(reservation.id, reason);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(isMaint ? "Serwis odwołany — auto wolne" : "Auto zwolnione, rezerwacja anulowana");
    onDone();
  }

  return (
    <section className="space-y-3 rounded-2xl border border-rose-200 p-3">
      <div className="space-y-2">
        <Label htmlFor="release-reason">Powód (zapisuje się w historii rezerwacji)</Label>
        <Input
          id="release-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={isMaint ? "np. serwis przełożony" : "np. auto potrzebne do pilnego wyjazdu"}
        />
      </div>
      {inProgress && !isMaint ? (
        <p className="text-xs text-zinc-500">
          Wyjazd trwa: auto wróci do puli od razu, bez zapisu licznika. Jeśli auto już wróciło, lepiej
          poprosić pracownika o zwrot z odczytem licznika.
        </p>
      ) : null}
      <Button
        variant="destructive"
        size="touch"
        className="w-full"
        disabled={busy || !reason.trim()}
        onClick={() => void release()}
      >
        {busy ? "Zwalniam…" : action}
      </Button>
    </section>
  );
}
