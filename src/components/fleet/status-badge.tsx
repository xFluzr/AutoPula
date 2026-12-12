import { Badge } from "@/components/ui/badge";
import type { VehicleAvailabilityStatus } from "@/types";
import { cn } from "@/lib/utils";

const styles: Record<VehicleAvailabilityStatus, string> = {
  available: "border-emerald-200 bg-emerald-50 text-emerald-800",
  in_use: "border-amber-200 bg-amber-50 text-amber-900",
  maintenance: "border-rose-200 bg-rose-50 text-rose-800",
};

export function StatusBadge({
  status,
  label,
}: {
  status: VehicleAvailabilityStatus;
  label: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("rounded-md font-medium", styles[status])}
    >
      {label}
    </Badge>
  );
}
