import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { DOMAIN_ERROR, isEmailAllowed } from "@/lib/auth-domain";
import { getSupabaseEnv, SUPABASE_ENV_MISSING } from "@/lib/supabase/env";
import { safeNextPath } from "@/lib/safe-redirect";

// Powrót z Google OAuth: wymiana kodu na sesję.
// Ciasteczka sesji zapisujemy bezpośrednio na odpowiedzi z przekierowaniem —
// inaczej przeglądarka mogłaby ich nie dostać i wróciłaby na /login.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const code = searchParams.get("code");
  const providerError = searchParams.get("error_description");

  const toLogin = (error: string) => {
    const url = new URL("/login", origin);
    url.searchParams.set("next", next);
    url.searchParams.set("error", error);
    return url;
  };

  if (providerError || !code) {
    return NextResponse.redirect(toLogin(providerError ?? "Brak kodu logowania."));
  }

  const env = getSupabaseEnv();
  if (!env) return NextResponse.redirect(toLogin(SUPABASE_ENV_MISSING));

  let response = NextResponse.redirect(new URL(next, origin));

  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return withCookies(NextResponse.redirect(toLogin(error.message)), response);
  }

  if (!isEmailAllowed(data.user.email)) {
    const failed = NextResponse.redirect(toLogin(DOMAIN_ERROR));
    response = failed;
    await supabase.auth.signOut();
    return response;
  }

  return response;
}

// Przenosi ciasteczka (np. usunięcie code verifiera) na inną odpowiedź.
function withCookies(target: NextResponse, source: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  return target;
}
