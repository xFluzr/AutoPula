"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { fetchProfile } from "@/lib/api";
import { formatAllowedDomains, getAllowedEmailDomains } from "@/lib/auth-domain";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseEnv, SUPABASE_ENV_MISSING } from "@/lib/supabase/env";
import type { Profile } from "@/types";

type AuthContextValue = {
  user: Profile | null;
  loading: boolean;
  /** Błąd konfiguracji lub odczytu profilu — do pokazania na ekranie logowania. */
  error: string | null;
  /** Np. "@firma.pl lub @oddzial.firma.pl" — do komunikatów. */
  allowedDomainsLabel: string;
  loginWithGoogle: (next: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Tylko lokalne środowisko testowe (konta demo z hasłem, patrz supabase/local/dev.sql). */
  loginWithPassword: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  logout: () => Promise<void>;
  isAdmin: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = getSupabaseEnv() !== null;
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(configured);
  const [error, setError] = useState<string | null>(
    configured ? null : SUPABASE_ENV_MISSING,
  );
  const allowedDomainsLabel = formatAllowedDomains(getAllowedEmailDomains());

  useEffect(() => {
    if (!configured) return;
    const supabase = getSupabaseBrowserClient();
    let active = true;

    async function load(userId: string | null) {
      if (!userId) {
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }
      try {
        const profile = await fetchProfile(userId);
        if (!active) return;
        setUser(profile);
        setError(profile ? null : "Nie znaleziono profilu użytkownika.");
      } catch (e) {
        if (!active) return;
        setUser(null);
        setError(e instanceof Error ? e.message : "Nie udało się wczytać profilu.");
      } finally {
        if (active) setLoading(false);
      }
    }

    // Zdarzenie INITIAL_SESSION przychodzi od razu po subskrypcji.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      // Zapytanie poza callbackiem — wywołanie Supabase wewnątrz niego może się zakleszczyć.
      setTimeout(() => void load(session?.user.id ?? null), 0);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [configured]);

  const loginWithGoogle = useCallback(
    async (next: string) => {
      if (!configured) return { ok: false as const, error: SUPABASE_ENV_MISSING };
      const redirectTo = new URL("/auth/callback", window.location.origin);
      redirectTo.searchParams.set("next", next);
      const { error: oauthError } = await getSupabaseBrowserClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectTo.toString(),
          // Bez hd= — inaczej Google filtruje konta do jednej domeny z ENV (np. example.com).
          // Blokadę domeny wymuszają trigger w bazie + /auth/callback.
          queryParams: { prompt: "select_account" },
        },
      });
      if (oauthError) {
        return { ok: false as const, error: "Nie udało się rozpocząć logowania Google." };
      }
      return { ok: true as const };
    },
    [configured],
  );

  const loginWithPassword = useCallback(
    async (email: string, password: string) => {
      if (!configured) return { ok: false as const, error: SUPABASE_ENV_MISSING };
      const { error: authError } = await getSupabaseBrowserClient().auth.signInWithPassword({
        email,
        password,
      });
      if (authError) return { ok: false as const, error: authError.message };
      return { ok: true as const };
    },
    [configured],
  );

  const logout = useCallback(async () => {
    if (!configured) return;
    await getSupabaseBrowserClient().auth.signOut();
    setUser(null);
  }, [configured]);

  const value = useMemo(
    () => ({
      user,
      loading,
      error,
      allowedDomainsLabel,
      loginWithGoogle,
      loginWithPassword,
      logout,
      isAdmin: user?.role === "admin",
    }),
    [user, loading, error, allowedDomainsLabel, loginWithGoogle, loginWithPassword, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
