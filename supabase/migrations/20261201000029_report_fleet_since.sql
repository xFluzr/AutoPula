-- Raport: auto liczy się do pojemności floty dopiero od dnia dodania (vehicles.in_fleet_since).
--
-- Dotąd pojemność to wszystkie aktywne auta × dni robocze okresu. Odkąd admin dodaje auta w
-- aplikacji (0028), nowe auto zaniżałoby wykorzystanie we wszystkich minionych okresach:
-- tydzień z analizy spadłby z 42,9% do 32,2%, choć auta wtedy nie było.
-- Auta sprzed 0028 mają NULL, więc ich raporty się nie zmieniają. Idempotentna.

-- Godziny pracy (pn–pt, 10 h dziennie) jednego auta w [p_start, p_end), od dnia wejścia do floty.
CREATE OR REPLACE FUNCTION public.vehicle_capacity_hours(p_since date, p_start date, p_end date)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::integer * 10
    FROM generate_series(greatest(p_since, p_start)::timestamp, (p_end - 1)::timestamp, interval '1 day') d
   WHERE extract(isodow FROM d) < 6
$$;

REVOKE EXECUTE ON FUNCTION public.vehicle_capacity_hours(date, date, date) FROM PUBLIC, anon, authenticated;

-- Jak w 0025; zmienione tylko car_cap i capacity.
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
  SELECT COALESCE(sum(public.vehicle_capacity_hours(in_fleet_since, d_start, d_end)), 0) INTO capacity
    FROM public.vehicles WHERE is_active;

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
               'distance_km', COALESCE(s.distance_km, 0),
               'trips', COALESCE(s.trips, 0),
               'reserved_hours', round(COALESCE(s.reserved_h, 0), 1),
               'actual_hours', round(COALESCE(s.actual_h, 0), 1),
               'utilization_pct', CASE WHEN c.car_cap > 0
                                       THEN round(COALESCE(s.actual_h, 0) / c.car_cap * 100, 1)
                                       ELSE 0 END
             ) ORDER BY v.name)
        FROM public.vehicles v
        CROSS JOIN LATERAL (
          SELECT public.vehicle_capacity_hours(v.in_fleet_since, d_start, d_end) AS car_cap
        ) c
        LEFT JOIN (
          SELECT vehicle_id, sum(distance_km) AS distance_km, count(*) AS trips,
                 sum(reserved_h) AS reserved_h, sum(actual_h) AS actual_h
            FROM trips GROUP BY vehicle_id
        ) s ON s.vehicle_id = v.id
       WHERE (v.is_active AND (v.in_fleet_since IS NULL OR v.in_fleet_since < d_end))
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
