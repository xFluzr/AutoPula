"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchUsers, setUserRole } from "@/lib/api";
import { formatAllowedDomains, getAllowedEmailDomains } from "@/lib/auth-domain";
import { formatDateTime } from "@/lib/format";
import type { Profile } from "@/types";

/** Konta demo (historia rezerwacji) — baza nie pozwala nadać im roli admina. */
const isDemo = (p: Profile) => p.email.toLowerCase().startsWith("demo.");

/** Konto spoza ALLOWED_EMAIL_DOMAIN: baza blokuje mu logowanie i rolę admina (migracja 0016). */
const ALLOWED = getAllowedEmailDomains();
const outsideDomain = (p: Profile) => !ALLOWED.includes(p.email.toLowerCase().split("@")[1] ?? "");

type Pending = { user: Profile; role: Profile["role"] };

export function UsersTab({ viewerId }: { viewerId: string }) {
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      setUsers(await fetchUsers());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się wczytać użytkowników.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const names = useMemo(() => new Map(users.map((u) => [u.id, u.full_name])), [users]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? users.filter((u) => `${u.full_name} ${u.email}`.toLowerCase().includes(q))
      : users;
    // Admini na górze, konta demo na dole.
    const rank = (u: Profile) => (u.role === "admin" ? 0 : outsideDomain(u) ? 3 : isDemo(u) ? 2 : 1);
    return [...list].sort((a, b) => rank(a) - rank(b) || a.full_name.localeCompare(b.full_name, "pl"));
  }, [users, query]);
  const adminCount = users.filter((u) => u.role === "admin").length;

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    const result = await setUserRole(pending.user.id, pending.role);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      pending.role === "admin"
        ? `${pending.user.full_name} jest teraz administratorem`
        : `${pending.user.full_name} nie jest już administratorem`,
    );
    setPending(null);
    await reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Input
          placeholder="Szukaj: imię, e-mail…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 rounded-xl sm:max-w-xs"
        />
        <p className="text-xs text-zinc-500">
          {users.length} kont · administratorzy: {adminCount}. Nowi pracownicy z domeny firmy pojawiają się tu po
          pierwszym logowaniu.
        </p>
      </div>

      {loading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
          {visible.map((u) => {
            const self = u.id === viewerId;
            const demo = isDemo(u);
            const outside = outsideDomain(u);
            const admin = u.role === "admin";
            return (
              <li key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-sm font-semibold text-zinc-700">
                  {u.full_name.slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-zinc-900">
                    <span className="truncate">{u.full_name}</span>
                    {self ? <span className="text-xs font-normal text-zinc-400">(Ty)</span> : null}
                    {admin ? (
                      <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-800">
                        <ShieldCheck className="size-3" />
                        Administrator
                      </Badge>
                    ) : null}
                    {demo ? (
                      <Badge variant="outline" className="text-zinc-500">
                        demo
                      </Badge>
                    ) : null}
                    {outside ? (
                      <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">
                        poza domeną
                      </Badge>
                    ) : null}
                  </p>
                  <p className="truncate text-sm text-zinc-500">{u.email}</p>
                  {u.role_changed_at ? (
                    <p className="text-xs text-zinc-400">
                      Rola zmieniona {formatDateTime(u.role_changed_at)}
                      {u.role_changed_by ? ` przez ${names.get(u.role_changed_by) ?? "administratora"}` : ""}
                    </p>
                  ) : null}
                </div>
                {self ? (
                  <span className="text-xs text-zinc-400">Swojej roli nie zmienisz</span>
                ) : admin ? (
                  <Button variant="outline" className="h-10 rounded-xl" onClick={() => setPending({ user: u, role: "employee" })}>
                    Odbierz admina
                  </Button>
                ) : outside ? (
                  <span className="max-w-40 text-right text-xs text-zinc-400">
                    Brak dostępu (dozwolone: {formatAllowedDomains(ALLOWED)})
                  </span>
                ) : demo ? (
                  <span className="text-xs text-zinc-400">Konto demo</span>
                ) : (
                  <Button className="h-10 rounded-xl" onClick={() => setPending({ user: u, role: "admin" })}>
                    Nadaj admina
                  </Button>
                )}
              </li>
            );
          })}
          {visible.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-zinc-500">Brak użytkowników dla tego wyszukiwania.</li>
          ) : null}
        </ul>
      )}

      <ResponsiveSheet
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.role === "admin" ? "Nadać rolę administratora?" : "Odebrać rolę administratora?"}
        description={pending ? `${pending.user.full_name} · ${pending.user.email}` : ""}
      >
        {pending ? (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600">
              {pending.role === "admin"
                ? "Administrator widzi przebiegi i raporty wszystkich, anuluje cudze rezerwacje, planuje serwis i nadaje role innym."
                : "Ta osoba zostanie zwykłym pracownikiem: zobaczy tylko własne przejazdy. Historia jej działań zostaje."}
            </p>
            <Button
              size="touch"
              variant={pending.role === "admin" ? "default" : "destructive"}
              className="w-full"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {pending.role === "admin" ? "Nadaj rolę administratora" : "Odbierz rolę administratora"}
            </Button>
          </div>
        ) : null}
      </ResponsiveSheet>
    </div>
  );
}
