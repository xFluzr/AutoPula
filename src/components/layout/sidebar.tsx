"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, LayoutDashboard, LogOut, Shield } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { NotificationsBell } from "@/components/layout/notifications-bell";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "Start", icon: LayoutDashboard },
  { href: "/my-trips", label: "Moje przejazdy", icon: ClipboardList },
  { href: "/admin", label: "Administracja", icon: Shield, adminOnly: true },
];

export function Sidebar() {
  const pathname = usePathname();
  const { user, isAdmin, logout } = useAuth();

  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
      <div className="px-5 py-5">
        <div className="flex items-center justify-between">
          <Logo />
          <NotificationsBell />
        </div>
        <p className="mt-1.5 text-xs text-zinc-500">Flota służbowa</p>
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-3">
        {links
          .filter((l) => !l.adminOnly || isAdmin)
          .map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900",
                )}
              >
                <Icon className="size-4 shrink-0" />
                {link.label}
              </Link>
            );
          })}
      </nav>
      <div className="px-3 pb-4">
        <Separator className="mb-3" />
        <div className="mb-2 flex items-center gap-2.5 rounded-lg px-3 py-2">
          <span className="flex size-8 items-center justify-center rounded-full bg-emerald-50 text-xs font-semibold text-emerald-700">
            {user?.full_name?.slice(0, 1) ?? "?"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-900">
              {user?.full_name}
            </p>
            <p className="truncate text-xs text-zinc-500">{user?.email}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          className="w-full justify-start gap-2 text-zinc-600"
          onClick={() => void logout()}
        >
          <LogOut className="size-4" />
          Wyloguj
        </Button>
      </div>
    </aside>
  );
}
