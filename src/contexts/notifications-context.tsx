"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/auth-context";
import {
  claimWaitlist,
  deleteNotifications,
  expireWaitlist,
  fetchMyWaitlist,
  fetchNotifications,
  leaveWaitlist,
  markNotificationsRead,
} from "@/lib/api";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AppNotification, WaitlistEntry } from "@/types";

const POLL_MS = 30_000;

type Ctx = {
  notifications: AppNotification[];
  unread: number;
  /** Moje aktywne wpisy na liście oczekujących. */
  waitlist: WaitlistEntry[];
  /** Rośnie po każdej zmianie rezerwacji z poziomu powiadomień — strony przeładowują dane. */
  version: number;
  refresh: () => Promise<void>;
  markAllRead: () => Promise<void>;
  /** Usuwa wskazane powiadomienia, a bez argumentu — wszystkie moje. */
  remove: (ids?: string[]) => Promise<void>;
  claim: (waitlistId: string) => Promise<boolean>;
  leave: (waitlistId: string) => Promise<boolean>;
};

const NotificationsContext = createContext<Ctx | null>(null);

/**
 * Powiadomienia w aplikacji: na żywo (Supabase Realtime), a w zapasie odczyt co 30 s
 * i po powrocie do karty.
 * Nowe nieprzeczytane pokazujemy jako toast z przyciskiem „Zarezerwuj” (lista oczekujących).
 */
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [version, setVersion] = useState(0);
  const toasted = useRef(new Set<string>());
  // Toast powstaje w refresh(), a remove() jest zdefiniowane niżej — ref zrywa ten cykl.
  const removeRef = useRef<(ids?: string[]) => Promise<void>>(async () => {});

  const claim = useCallback(async (waitlistId: string) => {
    const result = await claimWaitlist(waitlistId);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    toast.success("Zarezerwowane", { description: "Szczegóły na ekranie głównym." });
    setVersion((v) => v + 1);
    return true;
  }, []);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      // Najpierw porządki: wygasła oferta przechodzi na następną osobę (bez crona).
      await expireWaitlist();
      const [list, waiting] = await Promise.all([fetchNotifications(), fetchMyWaitlist(user.id)]);
      setNotifications(list);
      setWaitlist(waiting);
      const waitingIds = new Set(waiting.map((w) => w.id));
      let fleetChanged = false;
      for (const n of list) {
        if (n.read_at || toasted.current.has(n.id)) continue;
        toasted.current.add(n.id);
        if (n.kind === "vehicle_freed" || n.kind === "vehicle_back") fleetChanged = true;
        const canClaim = n.waitlist_id != null && waitingIds.has(n.waitlist_id);
        // Zostaje na ekranie do zamknięcia: łatwo przeoczyć 15-sekundowy dymek.
        toast(n.title, {
          id: n.id,
          description: n.body,
          duration: Infinity,
          closeButton: true,
          action: canClaim
            ? { label: "Zarezerwuj", onClick: () => void claim(n.waitlist_id!) }
            : undefined,
          cancel: { label: "Usuń", onClick: () => void removeRef.current([n.id]) },
        });
      }
      // Ktoś anulował albo oddał auto wcześniej: pulpit od razu pokazuje auto jako wolne (zielony przycisk rezerwacji).
      if (fleetChanged) setVersion((v) => v + 1);
    } catch {
      // Brak powiadomień nie blokuje aplikacji; kolejna próba za 30 s.
    }
  }, [user, claim]);

  // Na żywo: nowe powiadomienie dla mnie → od razu odczyt (Realtime filtruje też przez RLS).
  useEffect(() => {
    if (!user) return;
    const supabase = getSupabaseBrowserClient();
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        () => void refresh(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, refresh]);

  // Zapas, gdy połączenie na żywo zerwie się (telefon w tle, słaby zasięg).
  useEffect(() => {
    if (!user) return;
    void refresh();
    const id = setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [user, refresh]);

  // Po rezerwacji z powiadomienia: lista oczekujących i powiadomienia od razu aktualne.
  useEffect(() => {
    if (version > 0) void refresh();
  }, [version, refresh]);

  const markAllRead = useCallback(async () => {
    if (!notifications.some((n) => !n.read_at)) return;
    await markNotificationsRead();
    const now = new Date().toISOString();
    setNotifications((list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
  }, [notifications]);

  const remove = useCallback(async (ids?: string[]) => {
    const result = await deleteNotifications(ids);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setNotifications((list) => {
      const gone = ids ?? list.map((n) => n.id);
      gone.forEach((id) => toast.dismiss(id));
      return ids ? list.filter((n) => !ids.includes(n.id)) : [];
    });
  }, []);
  useEffect(() => {
    removeRef.current = remove;
  }, [remove]);

  const leave = useCallback(
    async (waitlistId: string) => {
      const result = await leaveWaitlist(waitlistId);
      if (!result.ok) {
        toast.error(result.error);
        return false;
      }
      await refresh();
      return true;
    },
    [refresh],
  );

  const value = useMemo<Ctx>(
    () => ({
      notifications,
      unread: notifications.filter((n) => !n.read_at).length,
      waitlist,
      version,
      refresh,
      markAllRead,
      remove,
      claim,
      leave,
    }),
    [notifications, waitlist, version, refresh, markAllRead, remove, claim, leave],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): Ctx {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications poza NotificationsProvider");
  return ctx;
}
