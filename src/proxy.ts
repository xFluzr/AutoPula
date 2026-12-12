import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { DOMAIN_ERROR, isEmailAllowed } from "@/lib/auth-domain";
import { getSupabaseEnv } from "@/lib/supabase/env";

const PUBLIC_PATHS = ["/login", "/auth/"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) =>
    p.endsWith("/") ? pathname.startsWith(p) : pathname === p,
  );
}

// Odświeża sesję Supabase w cookies i przekierowuje niezalogowanych na /login.
// Autoryzację danych i tak wymusza RLS w bazie — proxy dba tylko o nawigację.
export async function proxy(request: NextRequest) {
  // Gdy redirectTo nie jest na liście "Redirect URLs" w Supabase, kod OAuth trafia
  // na Site URL (np. "/?code=..."). Przekazujemy go do callbacku, który wymieni go na sesję.
  const oauthCode = request.nextUrl.searchParams.get("code");
  if (oauthCode && !request.nextUrl.pathname.startsWith("/auth/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    url.search = "";
    url.searchParams.set("code", oauthCode);
    url.searchParams.set("next", "/");
    return NextResponse.redirect(url);
  }

  const env = getSupabaseEnv();
  // Bez konfiguracji strona logowania pokaże czytelny komunikat zamiast błędu 500.
  if (!env) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const { pathname, search } = request.nextUrl;

  // Sesja konta spoza ALLOWED_EMAIL_DOMAIN jest od razu zamykana.
  if (claims?.sub && !isEmailAllowed(claims.email)) {
    await supabase.auth.signOut();
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?error=${DOMAIN_ERROR}`;
    const redirect = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  const signedIn = Boolean(claims?.sub);

  if (!signedIn && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
