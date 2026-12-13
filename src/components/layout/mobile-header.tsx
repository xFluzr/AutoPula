"use client";

import { LogOut } from "lucide-react";
import { Logo } from "@/components/layout/logo";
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

/**
 * Górny pasek: logo + konto (wylogowanie).
 * Admin: tylko na telefonie (na desktopie jest sidebar). `minimal` (pracownik): zawsze, bez ramki.
 */
export function MobileHeader({ minimal = false }: { minimal?: boolean }) {
  const { user, isAdmin, logout } = useAuth();
  const initial = user?.full_name?.slice(0, 1).toUpperCase() ?? "?";

  return (
    <header
      className={cn(
        "sticky top-0 z-30 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-md",
        !minimal && "border-b border-zinc-200/80 md:hidden",
      )}
    >
      <div className="flex h-14 items-center justify-between px-4">
        <Logo />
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
    </header>
  );
}
