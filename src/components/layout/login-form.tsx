"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { DOMAIN_ERROR } from "@/lib/auth-domain";
import { DEV_ACCOUNTS, DEV_PASSWORD, isDevLoginEnabled } from "@/lib/dev-login";
import { safeNextPath } from "@/lib/safe-redirect";

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden>
      <path
        fill="currentColor"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.9 3.2 14.7 2.2 12 2.2 6.9 2.2 2.8 6.3 2.8 11.4S6.9 20.6 12 20.6c6.9 0 8.5-6.1 7.9-10.4H12z"
      />
    </svg>
  );
}

export function LoginForm() {
  const { user, loading, error, allowedDomainsLabel, loginWithGoogle, loginWithPassword } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);

  const next = safeNextPath(params.get("next"));
  const callbackError = params.get("error");

  useEffect(() => {
    if (!loading && user) router.replace(next);
  }, [loading, user, router, next]);

  async function handleGoogle() {
    setBusy(true);
    const result = await loginWithGoogle(next);
    // Przy sukcesie przeglądarka przechodzi do Google — przycisk zostaje zablokowany.
    if (!result.ok) {
      setBusy(false);
      toast.error(result.error);
    }
  }

  async function handleDevLogin(email: string) {
    setBusy(true);
    const result = await loginWithPassword(email, DEV_PASSWORD);
    if (!result.ok) {
      setBusy(false);
      toast.error(result.error);
    }
    // Sukces: onAuthStateChange ustawi użytkownika, a efekt wyżej przekieruje.
  }

  const devLogin = isDevLoginEnabled();
  const message = error ?? describeCallbackError(callbackError, allowedDomainsLabel);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_#f4f4f5_0%,_#fafafa_45%,_#fafafa_100%)]" />
      <Card className="relative z-10 w-full max-w-md border-zinc-200 shadow-sm">
        <CardHeader className="space-y-4 text-center">
          <div className="flex justify-center">
            <Logo />
          </div>
          <div className="space-y-1.5">
            <CardTitle className="text-2xl tracking-tight">
              Witaj w AutoPula
            </CardTitle>
            <CardDescription className="text-base">
              Wybierz auto, podaj cel — rezerwacja jak w aplikacji na telefon.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {message ? (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
            >
              {message}
            </p>
          ) : null}

          {/* Lokalny Supabase nie ma klienta Google OAuth — zostają konta testowe. */}
          {!devLogin ? (
            <Button
              className="h-12 w-full gap-2 text-base"
              disabled={busy || loading}
              onClick={handleGoogle}
            >
              <GoogleIcon className="size-4 opacity-80" />
              {busy ? "Przekierowuję do Google…" : "Zaloguj przez Google"}
            </Button>
          ) : null}

          {devLogin ? (
            <div className="space-y-2 rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3">
              <p className="text-xs font-semibold text-amber-900">
                Środowisko lokalne — zaloguj się jako:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {DEV_ACCOUNTS.map((a) => (
                  <Button
                    key={a.email}
                    variant="outline"
                    className="h-auto flex-col items-start gap-0 rounded-lg bg-white px-3 py-2 text-left"
                    disabled={busy || loading}
                    onClick={() => void handleDevLogin(a.email)}
                  >
                    <span className="text-sm font-semibold">{a.name}</span>
                    <span className="text-[0.6875rem] font-normal text-zinc-500">{a.role}</span>
                  </Button>
                ))}
              </div>
              <p className="text-[0.6875rem] leading-snug text-amber-800">
                Logowanie Google działa na produkcji; lokalnie nie ma klienta OAuth (README).
              </p>
            </div>
          ) : null}
        </CardContent>
        <CardFooter>
          <p className="w-full text-center text-xs leading-relaxed text-zinc-500">
            Dostęp tylko dla firmowych kont{" "}
            <span className="font-medium text-zinc-700">{allowedDomainsLabel}</span>
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}

// Supabase zwraca ogólny komunikat, gdy trigger bazy odrzuci konto spoza domeny.
function describeCallbackError(
  raw: string | null,
  allowedDomainsLabel: string,
): string | null {
  if (!raw) return null;
  // DOMAIN_ERROR: odrzucił serwer (proxy/callback); "Database error saving new user":
  // trigger w bazie nie pozwolił założyć konta. Dla użytkownika to ta sama sytuacja.
  if (raw === DOMAIN_ERROR || /database error saving new user/i.test(raw)) {
    return `To konto Google nie ma dostępu do AutoPula. Zaloguj się kontem Google z domeny ${allowedDomainsLabel}.`;
  }
  return "Logowanie nie powiodło się. Spróbuj ponownie.";
}
