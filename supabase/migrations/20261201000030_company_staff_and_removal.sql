-- Pracownicy firm, usuwanie firm i aut, firma w raporcie.
--
-- * Pracownik może być przypisany do firmy (profiles.company_id); zmienia to tylko admin przez RPC,
--   bo bezpośredni UPDATE na profiles jest odebrany (0015).
-- * Usunięcie firmy nie usuwa aut ani ludzi: zostają bez firmy.
-- * Auto bez historii znika z bazy, auto z przejazdami jest wycofywane (is_active = false): raporty
--   i rozliczenia muszą zostać. Do dnia wycofania auto dalej liczy się do pojemności floty.
-- Raport grupuje według bieżącego przypisania auta do firmy. Idempotentna.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_id uuid NULL;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_company_id_fkey;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_id_fkey
  FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_company ON public.profiles (company_id);

ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_company_id_fkey;
ALTER TABLE public.vehicles ADD CONSTRAINT vehicles_company_id_fkey
  FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;

-- Pierwszy dzień, w którym auta już nie ma we flocie.
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS out_of_fleet_since date NULL;
GRANT SELECT (out_of_fleet_since) ON public.vehicles TO authenticated;

DROP POLICY IF EXISTS companies_admin_delete ON public.companies;
CREATE POLICY companies_admin_delete ON public.companies
  FOR DELETE TO authenticated
  USING (public.is_admin());
GRANT DELETE ON public.companies TO authenticated;

CREATE OR REPLACE FUNCTION public.set_user_company(p_user_id uuid, p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Firmę pracownika zmienia tylko administrator.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.profiles SET company_id = p_company_id WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono użytkownika.' USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

-- Zwraca 'deleted' (auto bez historii) albo 'retired' (wycofane, historia zostaje).
CREATE OR REPLACE FUNCTION public.remove_vehicle(p_vehicle_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Auta usuwa tylko administrator.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- FOR UPDATE wstrzymuje równoczesną nową rezerwację tego auta (klucz obcy).
  PERFORM 1 FROM public.vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono auta.' USING ERRCODE = 'no_data_found';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reservations
              WHERE vehicle_id = p_vehicle_id AND type = 'trip' AND status = 'in_progress') THEN
    RAISE EXCEPTION 'vehicle: Auto jest w trasie. Usuń je po zwrocie.' USING ERRCODE = 'check_violation';
  END IF;

  -- Najpierw wycofanie: dzięki temu anulowania niżej nie ogłaszają „Zwolniło się auto”.
  UPDATE public.vehicles
     SET is_active = false,
         out_of_fleet_since = COALESCE(out_of_fleet_since, (now() AT TIME ZONE 'Europe/Warsaw')::date)
   WHERE id = p_vehicle_id;

  -- Kto czekał na to auto, czeka na dowolne; oferta tego auta przepada.
  UPDATE public.waitlist SET vehicle_id = NULL WHERE vehicle_id = p_vehicle_id AND status = 'waiting';
  UPDATE public.waitlist SET offered_vehicle_id = NULL, offer_expires_at = NULL
   WHERE offered_vehicle_id = p_vehicle_id AND status = 'waiting';

  UPDATE public.reservations
     SET status = 'cancelled', cancelled_by = auth.uid(), cancel_reason = 'Auto wycofane z floty'
   WHERE vehicle_id = p_vehicle_id AND status = 'booked' AND effective_end > now();

  IF EXISTS (SELECT 1 FROM public.reservations  WHERE vehicle_id = p_vehicle_id)
     OR EXISTS (SELECT 1 FROM public.waitlist
                 WHERE vehicle_id = p_vehicle_id OR offered_vehicle_id = p_vehicle_id)
     OR EXISTS (SELECT 1 FROM public.notifications WHERE vehicle_id = p_vehicle_id) THEN
    RETURN 'retired';
  END IF;
  DELETE FROM public.vehicles WHERE id = p_vehicle_id;
  RETURN 'deleted';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_user_company(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.remove_vehicle(uuid)         FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_user_company(uuid, uuid) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.remove_vehicle(uuid)         TO authenticated;

-- Godziny pracy jednego auta w [p_start, p_end), gdy było we flocie: [p_since, p_until).
CREATE OR REPLACE FUNCTION public.vehicle_capacity_hours(p_since date, p_until date, p_start date, p_end date)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::integer * 10
    FROM generate_series(greatest(p_since, p_start)::timestamp,
                         (least(p_until, p_end) - 1)::timestamp, interval '1 day') d
   WHERE extract(isodow FROM d) < 6
$$;

REVOKE EXECUTE ON FUNCTION public.vehicle_capacity_hours(date, date, date, date) FROM PUBLIC, anon, authenticated;

-- Jak w 0029; zmienione: auta wycofane liczą się do dnia wycofania, przy aucie jego firma i pojemność.
CREATE OR REPLACE FUNCTION public.fleet_report(p_period text, p_day date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  d_start   date;
  d_end     date;
  t_start   timestamptz;
  t_end     timestamptz;
  workdays  integer;
  capacity  numeric;   -- cała flota
  result    jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Raport dostępny tylko dla administratora.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_period NOT IN ('week', 'month', 'year') THEN
    RAISE EXCEPTION 'Okres raportu: week, month albo year.' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  d_start := date_trunc(p_period, p_day::timestamp)::date;
  d_end   := (date_trunc(p_period, p_day::timestamp) + ('1 ' || p_period)::interval)::date;
  t_start := d_start::timestamp AT TIME ZONE 'Europe/Warsaw';
  t_end   := d_end::timestamp   AT TIME ZONE 'Europe/Warsaw';

  SELECT count(*) INTO workdays
    FROM generate_series(d_start, d_end - 1, interval '1 day') d
   WHERE extract(isodow FROM d) < 6;
  SELECT COALESCE(sum(public.vehicle_capacity_hours(in_fleet_since, out_of_fleet_since, d_start, d_end)), 0) INTO capacity
    FROM public.vehicles WHERE is_active OR out_of_fleet_since IS NOT NULL;

  WITH trips AS (
    SELECT r.vehicle_id,
           r.user_id,
           public.work_hours(r.planned_start, r.planned_end) AS reserved_h,
           public.work_hours(r.actual_start, r.actual_end)   AS actual_h,
           COALESCE(t.distance_km, 0)                                    AS distance_km
      FROM public.reservations r
      LEFT JOIN public.trip_logs t ON t.reservation_id = r.id
     WHERE r.type = 'trip'
       AND r.status = 'completed'
       AND r.actual_end >= t_start
       AND r.actual_end <  t_end
  ),
  totals AS (
    SELECT COALESCE(sum(distance_km), 0) AS distance_km,
           COALESCE(sum(reserved_h), 0)  AS reserved_h,
           COALESCE(sum(actual_h), 0)    AS actual_h,
           count(*)                      AS trips
      FROM trips
  ),
  unserved AS (
    SELECT count(*) AS n,
           COALESCE(sum(extract(epoch FROM (wanted_end - wanted_start)) / 3600), 0) AS hours
      FROM public.waitlist
     WHERE status = 'expired'
       AND reservation_id IS NULL
       AND wanted_start >= t_start
       AND wanted_start <  t_end
  )
  SELECT jsonb_build_object(
    'period', jsonb_build_object(
      'kind', p_period,
      'start', d_start,
      'end', d_end - 1,
      'workdays', workdays,
      'capacity_hours', capacity
    ),
    'kpis', (
      SELECT jsonb_build_object(
        'total_distance_km', t.distance_km,
        'trips', t.trips,
        'utilization_pct', CASE WHEN capacity > 0 THEN round(t.actual_h / capacity * 100, 1) ELSE 0 END,
        'empty_blocks_pct', CASE WHEN t.reserved_h > 0
                                 THEN round(greatest(t.reserved_h - t.actual_h, 0) / t.reserved_h * 100, 1)
                                 ELSE 0 END,
        'unserved_requests', u.n,
        'unserved_hours', round(u.hours, 1)
      ) FROM totals t, unserved u
    ),
    'by_vehicle', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'vehicle_id', v.id,
               'vehicle_name', v.name,
               'company_id', v.company_id,
               'company_name', co.name,
               'capacity_hours', c.car_cap,
               'distance_km', COALESCE(s.distance_km, 0),
               'trips', COALESCE(s.trips, 0),
               'reserved_hours', round(COALESCE(s.reserved_h, 0), 1),
               'actual_hours', round(COALESCE(s.actual_h, 0), 1),
               'utilization_pct', CASE WHEN c.car_cap > 0
                                       THEN round(COALESCE(s.actual_h, 0) / c.car_cap * 100, 1)
                                       ELSE 0 END
             ) ORDER BY v.name)
        FROM public.vehicles v
        LEFT JOIN public.companies co ON co.id = v.company_id
        CROSS JOIN LATERAL (
          SELECT public.vehicle_capacity_hours(v.in_fleet_since, v.out_of_fleet_since, d_start, d_end) AS car_cap
        ) c
        LEFT JOIN (
          SELECT vehicle_id, sum(distance_km) AS distance_km, count(*) AS trips,
                 sum(reserved_h) AS reserved_h, sum(actual_h) AS actual_h
            FROM trips GROUP BY vehicle_id
        ) s ON s.vehicle_id = v.id
       WHERE ((v.is_active OR v.out_of_fleet_since IS NOT NULL) AND c.car_cap > 0)
          OR s.vehicle_id IS NOT NULL
    ), '[]'::jsonb),
    'by_user', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'user_id', p.id,
               'full_name', p.full_name,
               'distance_km', s.distance_km,
               'trips', s.trips,
               'reserved_hours', round(s.reserved_h, 1),
               'actual_hours', round(s.actual_h, 1)
             ) ORDER BY p.full_name)
        FROM (
          SELECT user_id, sum(distance_km) AS distance_km, count(*) AS trips,
                 sum(reserved_h) AS reserved_h, sum(actual_h) AS actual_h
            FROM trips GROUP BY user_id
        ) s
        JOIN public.profiles p ON p.id = s.user_id
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

DROP FUNCTION IF EXISTS public.vehicle_capacity_hours(date, date, date);

-- Marka i dane firmy: tylko dla admina. Osobna tabela, bo nazwę firmy (companies) widzi każdy,
-- a uprawnienia kolumn nie odróżnią admina od pracownika (obaj mają rolę authenticated).
CREATE TABLE IF NOT EXISTS public.company_details (
  company_id  uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  brand       text NOT NULL DEFAULT '' CHECK (char_length(brand) <= 80),
  tax_id      text NOT NULL DEFAULT '' CONSTRAINT company_details_tax_id_check CHECK (tax_id ~ '^([0-9]{10})?$'),
  address     text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
  email       text NOT NULL DEFAULT '' CHECK (char_length(email) <= 120),
  phone       text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  notes       text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000)
);

ALTER TABLE public.company_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_details_admin ON public.company_details;
CREATE POLICY company_details_admin ON public.company_details
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.company_details FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.company_details TO authenticated;
