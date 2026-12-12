export type SupabaseEnv = { url: string; key: string };

// Literalne odwołania do process.env.NEXT_PUBLIC_* — Next wstawia je w bundle klienta.
export function getSupabaseEnv(): SupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  // ANON_KEY ustawia automatycznie integracja Supabase ↔ Vercel.
  const key = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export const SUPABASE_ENV_MISSING =
  "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.";
