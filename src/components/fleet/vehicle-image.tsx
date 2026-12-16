import Image from "next/image";
import { Car } from "lucide-react";
import { vehicleImageSrc } from "@/lib/vehicle-images";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/types";

type Props = {
  vehicle: Pick<Vehicle, "id" | "photo_path">;
  sizes: string;
  className?: string;
  priority?: boolean;
};

/** Zdjęcie auta wypełniające rodzica (`relative`); auto bez zdjęcia dostaje ikonę. */
export function VehicleImage({ vehicle, sizes, className, priority }: Props) {
  const src = vehicleImageSrc(vehicle);
  if (!src) {
    return (
      <span className="absolute inset-0 flex items-center justify-center text-zinc-400">
        <Car className="size-2/5" aria-hidden />
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt="" // nazwa auta jest zawsze obok
      fill
      sizes={sizes}
      priority={priority}
      // Zdjęcia ze Storage są już zmniejszone przed wysłaniem.
      unoptimized={Boolean(vehicle.photo_path)}
      className={cn("object-cover", className)}
    />
  );
}
