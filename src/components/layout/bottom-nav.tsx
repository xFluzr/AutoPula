"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, Shield } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";

/** Dolna nawigacja. Admin: tylko na telefonie. `minimal` (pracownik): zawsze, w kolumnie telefonu. */
export function BottomNav({ minimal = false }: { minimal?: boolean }) {
  const pathname = usePathname();
  const { isAdmin } = useAuth();

  const items = [
    { href: "/", label: minimal ? "Jedź" : "Start", icon: Home },
    { href: "/my-trips", label: minimal ? "Przejazdy" : "Moje przejazdy", icon: ClipboardList },
    ...(isAdmin ? [{ href: "/admin", label: "Administracja", icon: Shield }] : []),
  ];

  return (
    <nav
      aria-label="Nawigacja"
      className={cn(
        "fixed bottom-0 z-40 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md",
        minimal
          ? "left-1/2 w-full max-w-md -translate-x-1/2 md:border-x"
          : "inset-x-0 md:hidden",
      )}
    >
      <ul className="mx-auto flex h-16 max-w-lg items-stretch">
        {items.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  active ? "text-zinc-900" : "text-zinc-500",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-14 items-center justify-center rounded-full transition-colors",
                    active && "bg-zinc-900 text-white",
                  )}
                >
                  <Icon className="size-[18px]" strokeWidth={active ? 2.25 : 1.75} />
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
