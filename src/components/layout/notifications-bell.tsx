"use client";

import { useState } from "react";
import { Bell, X } from "lucide-react";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNotifications } from "@/contexts/notifications-context";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Dzwonek z licznikiem nieprzeczytanych i listą powiadomień. */
export function NotificationsBell({ className }: { className?: string }) {
  const { notifications, unread, waitlist, markAllRead, remove, claim } =
    useNotifications();
  const desktop = useMediaQuery("(min-width: 768px)");
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const waiting = new Set(waitlist.map((w) => w.id));

  function change(next: boolean) {
    setOpen(next);
    if (next) void markAllRead();
  }

  const bell = (
    <button
      type="button"
      aria-label={
        unread > 0 ? `Powiadomienia: ${unread} nowe` : "Powiadomienia"
      }
      onClick={desktop ? undefined : () => change(true)}
      className={cn(
        "relative flex size-9 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20",
        className,
      )}
    >
      <Bell className="size-5" />
      {unread > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[0.625rem] font-bold leading-4 text-white">
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </button>
  );

  const list = notifications.length === 0 ? (
  <p className="py-6 text-center text-sm text-zinc-500">
    Brak powiadomień. Tu dowiesz się, gdy ktoś anuluje rezerwację albo
    zwolni się auto, na które czekasz.
  </p>
) : (
  <div className="space-y-2">
    <div className="flex justify-end">
      <Button
        variant="ghost"
        size="sm"
        className="rounded-xl text-zinc-600"
        onClick={() => void remove()}
      >
        Usuń wszystkie
      </Button>
    </div>
    {/* Własny scroll: na komputerze okno nie rośnie poza ekran, na telefonie przewija drawer. */}
    <ul className="-mx-4 max-h-[60dvh] divide-y divide-zinc-100 overflow-y-auto overscroll-contain md:max-h-[65vh]">
      {notifications.map((n) => {
        const canClaim =
          n.waitlist_id != null && waiting.has(n.waitlist_id);
        return (
          <li key={n.id} className="space-y-2 px-4 py-3.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-900">
                  {n.title}
                </p>
                <p className="text-sm text-zinc-600">{n.body}</p>
                <p className="text-xs text-zinc-400">
                  {formatDateTime(n.created_at)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Usuń powiadomienie"
                onClick={() => void remove([n.id])}
                className="-mr-2 shrink-0 rounded-full p-2 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="size-4" />
              </button>
            </div>
            {canClaim ? (
              <Button
                size="sm"
                className="rounded-xl"
                disabled={busyId === n.id}
                onClick={async () => {
                  setBusyId(n.id);
                  const ok = await claim(n.waitlist_id!);
                  setBusyId(null);
                  if (ok) setOpen(false);
                }}
              >
                Zarezerwuj
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  </div>
);

  // Komputer: lista wysuwa się przy dzwonku. Telefon: arkusz od dołu.
  if (desktop) {
    return (
      <Popover open={open} onOpenChange={change}>
        <PopoverTrigger asChild>{bell}</PopoverTrigger>
        <PopoverContent align="start" collisionPadding={16} className="w-96 gap-2 p-4">
          <h2 className="text-base font-medium">Powiadomienia</h2>
          {list}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <>
      {bell}
      <ResponsiveSheet open={open} onOpenChange={change} title="Powiadomienia">
        {list}
      </ResponsiveSheet>
    </>
  );
}
