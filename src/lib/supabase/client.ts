import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getSupabaseEnv, SUPABASE_ENV_MISSING } from "./env";

let client: SupabaseClient<Database> | null = null;

export function getSupabaseBrowserClient(): SupabaseClient<Database> {
  if (client) return client;
  const env = getSupabaseEnv();
  if (!env) throw new Error(SUPABASE_ENV_MISSING);
  client = createBrowserClient<Database>(env.url, env.key);
  return client;
}
