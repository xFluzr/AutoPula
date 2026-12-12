"use client";

import Image from "next/image";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { VehicleWithStatus } from "@/types";

type Props = {
  vehicles: VehicleWithStatus[];
  loading?: boolean;
  onSelect: (vehicleId: string) => void;
};

function statusTone(availability: VehicleWithStatus["availability"]) {
  if (availability === "available") {
    return {
      badge: "bg-emerald-600 text-white",
      label: "WOLNE",
      ring: "ring-emerald-200",
    };
  }
  if (availability === "maintenance") {
    return {
      badge: "bg-rose-600 text-white",
      label: "SERWIS",
      ring: "ring-rose-100",
    };
  }
  return {
    badge: "bg-amber-500 text-white",
    label: "ZAJĘTE",
    ring: "ring-amber-100",
  };
}

export function VehicleCards({ vehicles, loading, onSelect }: Props) {
  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-56 animate-pulse rounded-3xl bg-zinc-200/80"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {vehicles.map((v) => {
        const free = v.availability === "available";
        const tone = statusTone(v.availability);
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => onSelect(v.id)}
            className={cn(
              "group overflow-hidden rounded-3xl border border-zinc-200 bg-white text-left shadow-sm ring-1 transition",
              tone.ring,
              free
                ? "hover:-translate-y-0.5 hover:shadow-md active:scale-[0.99]"
                : "opacity-90",
            )}
          >
            <div className="relative aspect-[16/10] bg-zinc-100">
              <Image
                src={vehicleImageSrc(v)}
                alt={v.name}
                fill
                className="object-cover"
                sizes="(max-width: 640px) 100vw, 33vw"
                priority
              />
              <span
                className={cn(
                  "absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-bold tracking-wide shadow",
                  tone.badge,
                )}
              >
                {tone.label}
              </span>
            </div>
            <div className="space-y-1 p-4">
              <p className="text-xl font-bold tracking-tight text-zinc-900">
                {v.name}
              </p>
              <p className="font-mono text-sm text-zinc-500">{v.plate_number}</p>
              <p className="pt-1 text-base font-semibold text-zinc-700">
                {free ? "Dotknij → weź auto" : v.status_label}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
