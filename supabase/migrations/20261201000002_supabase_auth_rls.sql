-- AutoPula — integracja z Supabase (Auth + RLS + RPC).
-- Uruchamiać po 001_init.sql. Idempotentna: można uruchomić ponownie bez błędów.

-- ---------------------------------------------------------------------------
-- 1. Profile powiązane z kontami Supabase Auth
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_id_auth_users_fkey'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_id_auth_users_fkey
      FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END;
$$;

-- Dozwolone domeny e-mail (przypadek brzegowy #10). Pusta tabela = nikt nie założy konta.
CREATE TABLE IF NOT EXISTS public.allowed_email_domains (
  domain text PRIMARY KEY CHECK (domain = lower(domain) AND domain NOT LIKE '%@%')
);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  user_email  text := lower(NEW.email);
  user_domain text := split_part(lower(NEW.email), '@', 2);
  display     text;
BEGIN
  IF user_email IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.allowed_email_domains WHERE domain = user_domain
  ) THEN
    RAISE EXCEPTION 'Adres % nie należy do dozwolonej domeny firmowej', NEW.email
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  display := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(user_email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, user_email, display)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Row Level Security
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_logs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allowed_email_domains ENABLE ROW LEVEL SECURITY;

-- profiles: własny profil lub admin. Zmiana roli tylko przez admina.
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_admin_update ON public.profiles;
CREATE POLICY profiles_admin_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- vehicles: odczyt dla zalogowanych, zarządzanie flotą tylko admin.
DROP POLICY IF EXISTS vehicles_select ON public.vehicles;
CREATE POLICY vehicles_select ON public.vehicles
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS vehicles_admin_write ON public.vehicles;
CREATE POLICY vehicles_admin_write ON public.vehicles
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- reservations: zajętość aut widzi każdy zalogowany (potrzebne do dostępności).
DROP POLICY IF EXISTS reservations_select ON public.reservations;
CREATE POLICY reservations_select ON public.reservations
  FOR SELECT TO authenticated
  USING (true);

-- Pracownik tworzy wyłącznie własny, nowy wyjazd na aktywne auto, w przyszłości.
DROP POLICY IF EXISTS reservations_employee_insert ON public.reservations;
CREATE POLICY reservations_employee_insert ON public.reservations
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND type = 'trip'
    AND status = 'booked'
    AND actual_start IS NULL
    AND actual_end IS NULL
    AND cancelled_by IS NULL
    AND cancel_reason IS NULL
    AND planned_end > now()
    AND EXISTS (
      SELECT 1 FROM public.vehicles v WHERE v.id = vehicle_id AND v.is_active
    )
  );

DROP POLICY IF EXISTS reservations_admin_insert ON public.reservations;
CREATE POLICY reservations_admin_insert ON public.reservations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

-- Zmiany statusów idą przez funkcje RPC poniżej; bezpośredni UPDATE tylko admin.
DROP POLICY IF EXISTS reservations_admin_update ON public.reservations;
CREATE POLICY reservations_admin_update ON public.reservations
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- trip_logs: tylko własne przebiegi lub admin (przypadek brzegowy #11). Zapis tylko przez RPC.
DROP POLICY IF EXISTS trip_logs_select ON public.trip_logs;
CREATE POLICY trip_logs_select ON public.trip_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS allowed_domains_admin ON public.allowed_email_domains;
CREATE POLICY allowed_domains_admin ON public.allowed_email_domains
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 3. Operacje biznesowe (RPC). SECURITY DEFINER + jawne sprawdzenie uprawnień.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.pickup_vehicle(p_reservation_id uuid, p_odometer_start_km integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reservations%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF r.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.type <> 'trip' OR r.status <> 'booked' THEN
    RAISE EXCEPTION 'Auto można odebrać tylko z zaplanowanej rezerwacji.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km)
  VALUES (r.id, r.user_id, r.vehicle_id, p_odometer_start_km);

  UPDATE public.reservations
     SET status = 'in_progress', actual_start = now()
   WHERE id = r.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_vehicle(p_reservation_id uuid, p_odometer_end_km integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reservations%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF r.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Auto nie zostało jeszcze odebrane.' USING ERRCODE = 'check_violation';
  END IF;

  -- CHECK na trip_logs odrzuci licznik niższy niż przy wydaniu.
  UPDATE public.trip_logs
     SET odometer_end_km = p_odometer_end_km
   WHERE reservation_id = r.id;

  -- Zwrot skraca blokadę (effective_end = actual_end), slot zwalnia się od razu.
  UPDATE public.reservations
     SET status = 'completed', actual_end = now()
   WHERE id = r.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.extend_reservation(p_reservation_id uuid, p_minutes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reservations%ROWTYPE;
BEGIN
  IF p_minutes NOT IN (30, 60) THEN
    RAISE EXCEPTION 'Przedłużenie możliwe o 30 lub 60 minut.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF r.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.status NOT IN ('booked', 'in_progress') THEN
    RAISE EXCEPTION 'Można przedłużyć tylko aktywną rezerwację.' USING ERRCODE = 'check_violation';
  END IF;

  -- Kolizję z kolejną rezerwacją odrzuci no_overlapping_reservations (23P01).
  UPDATE public.reservations
     SET planned_end = planned_end + make_interval(mins => p_minutes)
   WHERE id = r.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_reservation(p_reservation_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reservations%ROWTYPE;
  admin boolean := public.is_admin();
BEGIN
  IF p_reason IS NULL OR trim(p_reason) = '' THEN
    RAISE EXCEPTION 'Podaj powód anulowania.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT admin AND r.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Pracownik anuluje tylko zaplanowany wyjazd; admin także trwający (np. awaria).
  IF r.status = 'booked' OR (admin AND r.status = 'in_progress') THEN
    UPDATE public.reservations
       SET status = 'cancelled',
           cancelled_by = auth.uid(),
           cancel_reason = trim(p_reason)
     WHERE id = r.id;
  ELSE
    RAISE EXCEPTION 'Tej rezerwacji nie można już anulować.' USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

-- Raport miesięczny: rozliczenie wg actual_end (przypadki brzegowe #5 i #12). Tylko admin.
CREATE OR REPLACE FUNCTION public.monthly_report(p_month date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  m_start   timestamptz := date_trunc('month', p_month)::timestamptz;
  m_end     timestamptz := (date_trunc('month', p_month) + interval '1 month')::timestamptz;
  workdays  integer;
  capacity  numeric;
  result    jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Raport dostępny tylko dla administratora.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT count(*) INTO workdays
    FROM generate_series(m_start, m_end - interval '1 day', interval '1 day') d
   WHERE extract(isodow FROM d) < 6;

  SELECT count(*) * workdays * 10 INTO capacity
    FROM public.vehicles WHERE is_active;

  WITH trips AS (
    SELECT r.vehicle_id,
           r.user_id,
           extract(epoch FROM (r.planned_end - r.planned_start)) / 3600 AS reserved_h,
           extract(epoch FROM (r.actual_end - r.actual_start)) / 3600   AS actual_h,
           COALESCE(t.distance_km, 0)                                    AS distance_km
      FROM public.reservations r
      LEFT JOIN public.trip_logs t ON t.reservation_id = r.id
     WHERE r.type = 'trip'
       AND r.status = 'completed'
       AND r.actual_end >= m_start
       AND r.actual_end <  m_end
  ),
  totals AS (
    SELECT COALESCE(sum(distance_km), 0) AS distance_km,
           COALESCE(sum(reserved_h), 0)  AS reserved_h,
           COALESCE(sum(actual_h), 0)    AS actual_h
      FROM trips
  )
  SELECT jsonb_build_object(
    'kpis', (
      SELECT jsonb_build_object(
        'total_distance_km', distance_km,
        'utilization_pct', CASE WHEN capacity > 0 THEN round(actual_h / capacity * 100, 1) ELSE 0 END,
        'empty_blocks_pct', CASE WHEN reserved_h > 0 THEN round(greatest(reserved_h - actual_h, 0) / reserved_h * 100, 1) ELSE 0 END
      ) FROM totals
    ),
    'by_vehicle', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'vehicle_id', v.id,
               'vehicle_name', v.name,
               'distance_km', COALESCE(s.distance_km, 0),
               'reserved_hours', round(COALESCE(s.reserved_h, 0), 1),
               'actual_hours', round(COALESCE(s.actual_h, 0), 1)
             ) ORDER BY v.name)
        FROM public.vehicles v
        LEFT JOIN (
          SELECT vehicle_id, sum(distance_km) AS distance_km,
                 sum(reserved_h) AS reserved_h, sum(actual_h) AS actual_h
            FROM trips GROUP BY vehicle_id
        ) s ON s.vehicle_id = v.id
       WHERE v.is_active OR s.vehicle_id IS NOT NULL
    ), '[]'::jsonb),
    'by_user', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'user_id', p.id,
               'full_name', p.full_name,
               'distance_km', s.distance_km,
               'reserved_hours', round(s.reserved_h, 1),
               'actual_hours', round(s.actual_h, 1)
             ) ORDER BY p.full_name)
        FROM (
          SELECT user_id, sum(distance_km) AS distance_km,
                 sum(reserved_h) AS reserved_h, sum(actual_h) AS actual_h
            FROM trips GROUP BY user_id
        ) s
        JOIN public.profiles p ON p.id = s.user_id
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

-- Funkcje RPC tylko dla zalogowanych.
REVOKE EXECUTE ON FUNCTION public.pickup_vehicle(uuid, integer)     FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.return_vehicle(uuid, integer)     FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.extend_reservation(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_reservation(uuid, text)    FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.monthly_report(date)              FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user()                 FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pickup_vehicle(uuid, integer)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.return_vehicle(uuid, integer)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.extend_reservation(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_reservation(uuid, text)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.monthly_report(date)              TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin()                        TO authenticated;
