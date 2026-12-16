// Testowa baza: prawdziwy PostgreSQL (PGlite, WASM) + minimalny stub środowiska Supabase
// (role anon/authenticated, schemat auth, auth.uid() z JWT). Ładuje migracje i seed z supabase/.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const SUPABASE_DIR = fileURLToPath(new URL("../../supabase/", import.meta.url));

export const DOMAIN = "firma.pl";
export const CAR = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
export const CAR2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
export const ANNA = "11111111-0000-0000-0000-000000000001";
export const PIOTR = "11111111-0000-0000-0000-000000000002";
export const ADMIN = "11111111-0000-0000-0000-000000000003";

export function migrationFiles() {
  const dir = join(SUPABASE_DIR, "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => join(dir, f));
}

export async function applyMigrations(db) {
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(file, "utf8"));
  }
  await db.exec(readFileSync(join(SUPABASE_DIR, "seed.sql"), "utf8"));
}

export async function createTestDb({ tripHours = false, history = false } = {}) {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    -- Podzbiór kolumn auth.users z Supabase, których używa seed.
    CREATE TABLE auth.users (
      instance_id uuid,
      id uuid PRIMARY KEY,
      aud text,
      role text,
      email text,
      encrypted_password text,
      email_confirmed_at timestamptz,
      raw_app_meta_data jsonb,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz,
      updated_at timestamptz,
      confirmation_token text,
      recovery_token text,
      email_change_token_new text,
      email_change text,
      banned_until timestamptz
    );
    -- Sesje i refresh tokeny (GoTrue): migracja 0016 usuwa je kontom spoza domeny.
    CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL);
    CREATE TABLE auth.refresh_tokens (
      id bigserial PRIMARY KEY,
      token text,
      user_id varchar(255),
      session_id uuid REFERENCES auth.sessions (id) ON DELETE CASCADE
    );
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    -- Podzbiór Supabase Storage: bucket i polityki zdjęć aut (0028).
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (
      id text PRIMARY KEY,
      name text NOT NULL,
      public boolean,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    CREATE TABLE storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text REFERENCES storage.buckets (id),
      name text
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  `);
  // Bez domyślnych grantów: uprawnienia tabel muszą wynikać z migracji (0005).
  await applyMigrations(db);
  // Reguła godzin 8:00–18:00 zależy od zegara, a testy 3 i 4 liczą czas od "teraz".
  // Wyłączamy ją tutaj; osobny zestaw testów sprawdza ją na stałych datach.
  if (!tripHours) {
    await db.exec("ALTER TABLE public.reservations DISABLE TRIGGER trg_reservations_trip_hours");
  }
  await db.query("SELECT public.set_allowed_email_domain($1)", [DOMAIN]);
  // Konta ANNA, PIOTR i ADMIN (rola admin) tworzy seed.sql.
  // Historia 16–20.11 i prośby z czatu z seeda przeszkadzają testom liczącym wiersze — usuwamy ją, chyba że test jej potrzebuje.
  if (!history) {
    await db.exec(`
      DELETE FROM public.waitlist;
      DELETE FROM public.trip_logs;
      DELETE FROM public.reservations;
    `);
  }
  return db;
}

/** Wykonuje SQL jako zalogowany użytkownik (rola authenticated + JWT sub), zwraca ostatni wynik. */
export async function as(db, userId, sql, params = []) {
  await db.exec(`
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '${userId}', false);
    SET ROLE authenticated;
  `);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);");
  }
}

/** Zwraca kod błędu PostgreSQL rzuconego przez promise (albo null, gdy się udało). */
export async function errorCode(promise) {
  try {
    await promise;
    return null;
  } catch (e) {
    return e.code ?? e.message;
  }
}

export function hoursFromNow(h) {
  return new Date(Date.now() + h * 3_600_000).toISOString();
}
