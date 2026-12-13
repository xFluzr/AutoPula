import type { ReservationStatus } from "@/types";

/** Etykieta i kolory statusu rezerwacji — jedno źródło dla list, tabel i raportu. */
export const RESERVATION_STATUS: Record<
  ReservationStatus,
  { label: string; className: string }
> = {
  booked: { label: "Zaplanowana", className: "border-sky-200 bg-sky-50 text-sky-800" },
  in_progress: { label: "W trasie", className: "border-amber-200 bg-amber-50 text-amber-900" },
  completed: { label: "Zakończona", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  cancelled: { label: "Anulowana", className: "border-zinc-200 bg-zinc-100 text-zinc-600" },
  expired: { label: "Nieodebrana", className: "border-rose-200 bg-rose-50 text-rose-800" },
};
