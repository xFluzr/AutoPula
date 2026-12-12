import { Car } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="flex size-8 items-center justify-center rounded-lg bg-zinc-900 text-white">
        <Car className="size-4" strokeWidth={2} />
      </span>
      <span className="text-base font-semibold tracking-tight text-zinc-900">
        AutoPula
      </span>
    </div>
  );
}
