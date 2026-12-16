import { Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/types";

/** Do której firmy przypisane jest auto — widoczne dla każdego. */
export function VehicleCompany({ vehicle, className }: { vehicle: Pick<Vehicle, "company">; className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1 text-xs text-zinc-600", className)}>
      <Building2 className="size-3.5 shrink-0 text-zinc-400" aria-hidden />
      <span className="truncate">{vehicle.company?.name ?? "Bez przypisanej firmy"}</span>
    </span>
  );
}
