"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatKm } from "@/lib/format";

export type KeyReturn = {
  fullName: string;
  vehicleName: string;
  plateNumber: string;
  odometerKm: number;
  returnedAt: Date;
};

/**
 * Pełnoekranowe potwierdzenie zwrotu dla portiera. Pojawia się dopiero po zapisaniu
 * licznika w aplikacji, więc portier przyjmuje kluczyk tylko wtedy, gdy przebieg jest
 * wpisany. Żywy zegar utrudnia pokazanie starego zrzutu ekranu.
 */
export function KeyReturnPass({ data, onClose }: { data: KeyReturn; onClose: () => void }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => {});
    return () => void lock?.release();
  }, []);

  const at = data.returnedAt.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Zwrot kluczyków dla portiera"
      className="fixed inset-0 z-50 flex flex-col gap-4 overflow-y-auto items-center justify-between bg-sky-700 px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-white"
    >
      <div className="flex w-full justify-end">
        <button type="button" onClick={onClose} className="rounded-full bg-white/20 p-3" aria-label="Zamknij">
          <X className="size-6" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-6 text-center">
        <div className="flex items-center gap-3">
          <span className="relative flex size-4">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
            <span className="relative inline-flex size-4 rounded-full bg-white" />
          </span>
          <p className="text-4xl font-black tracking-tight">PRZYJMIJ KLUCZYK</p>
        </div>
        <p className="text-lg font-medium text-white/90">Zwrot i licznik zapisane w aplikacji o {at}</p>

        <div className="w-full max-w-sm space-y-1 rounded-3xl bg-white/15 px-6 py-5">
          <p className="text-3xl font-bold">{data.fullName}</p>
          <p className="text-2xl font-semibold">{data.vehicleName}</p>
          <p className="font-mono text-2xl tracking-widest">{data.plateNumber}</p>
          <p className="pt-2 text-xl">Licznik: {formatKm(data.odometerKm)}</p>
        </div>
      </div>

      <div className="text-center">
        <p className="font-mono text-6xl font-bold tabular-nums">{now.toLocaleTimeString("pl-PL")}</p>
        <p className="mt-1 text-base text-white/80">
          {now.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </div>
    </div>
  );
}
