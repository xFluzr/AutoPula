"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { NotificationsBell } from "@/components/layout/notifications-bell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";

const EMPLOYEE_LINKS = [
  { href: "/", label: "Jedź" },
  { href: "/my-trips", label: "Przejazdy" },
];

/**
 * Górny pasek: logo + konto (wylogowanie).
 * Admin: tylko na telefonie (na desktopie jest sidebar).
 * `minimal` (pracownik): zawsze; od md z nawigacją zamiast dolnego paska.
 */
export function MobileHeader({ minimal = false }: { minimal?: boolean }) {
  const { user, isAdmin, logout } = useAuth();
  const initial = user?.full_name?.slice(0, 1).toUpperCase() ?? "?";
  const pathname = usePathname();

  return (
    <header
      className={cn(
        "sticky top-0 z-30 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-md",
        minimal ? "md:border-b md:border-zinc-200/80" : "border-b border-zinc-200/80 md:hidden",
      )}
    >
      <div
        className={cn(
          "flex h-14 items-center justify-between px-4",
          minimal && "mx-auto max-w-md md:h-16 md:max-w-3xl md:px-8 lg:max-w-5xl 2xl:max-w-7xl",
        )}
      >
        <div className="flex items-center gap-8">
          <Logo />
          {minimal ? (
            <nav aria-label="Nawigacja" className="hidden items-center gap-1 md:flex">
              {EMPLOYEE_LINKS.map((l) => {
                const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "rounded-full px-4 py-2 text-sm font-medium transition-colors",
                      active ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
                    )}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <NotificationsBell />
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Konto"
              className="flex size-9 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/30"
            >
              {initial}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <div className="flex flex-col">
                  <span className="truncate">{user?.full_name}</span>
                  <span className="truncate font-normal text-zinc-500">{user?.email}</span>
                  <span className="mt-1 text-xs font-normal text-zinc-400">
                    {isAdmin ? "Administrator" : "Pracownik"}
                  </span>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void logout()}>
                <LogOut className="size-4" />
                Wyloguj
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
