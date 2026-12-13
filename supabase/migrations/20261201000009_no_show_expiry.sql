-- Rezerwacja bez odbioru wygasa 30 min po planowanym starcie (status 'expired').
-- Usuwa główną przyczynę braku aut: rezerwacje "na wszelki wypadek" blokujące slot.
-- Wygasła rezerwacja nie blokuje auta (no_overlapping_reservations obejmuje tylko
-- booked/in_progress), a 'expired' zostaje odróżnione od 'cancelled' do statystyk no-show.
--
-- Wygaszanie bez crona: expire_no_shows() uruchamia się przed każdym INSERT do
-- reservations (nowa rezerwacja może zająć zwolniony slot) i z aplikacji przy odczycie.
-- pickup_vehicle i extend_reservation same odrzucają rezerwację po terminie. Idempotentne.

ALTER TABLE public.reservations DROP CONSTRAINT IF EXISTS reservations_status_check;
ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_status_check
  CHECK (status IN ('booked', 'in_progress', 'completed', 'cancelled', 'expired'));

-- Okno odbioru: jedno źródło prawdy dla funkcji poniżej (UI: NO_SHOW_GRACE_MIN).
CREATE OR REPLACE FUNCTION public.no_show_grace()
RETURNS interval
LANGUAGE sql
IMMUTABLE
AS $$ SELECT interval '30 minutes' $$;

CREATE OR REPLACE FUNCTION public.expire_no_shows()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  UPDATE public.reservations
     SET status = 'expired'
   WHERE type = 'trip'
     AND status = 'booked'
     AND planned_start + public.no_show_grace() < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_no_shows_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.expire_no_shows();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_expire_no_shows ON public.reservations;
CREATE TRIGGER trg_reservations_expire_no_shows
  BEFORE INSERT ON public.reservations
  FOR EACH STATEMENT EXECUTE FUNCTION public.expire_no_shows_trigger();

-- Odbiór: jak w 0002, plus odrzucenie rezerwacji po oknie odbioru.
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
  IF r.status = 'expired'
     OR (r.status = 'booked' AND r.planned_start + public.no_show_grace() < now()) THEN
    RAISE EXCEPTION 'Rezerwacja wygasła — auto nie zostało odebrane w ciągu 30 minut od startu.'
      USING ERRCODE = 'check_violation';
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

-- Przedłużenie: jak w 0002, plus zakaz przedłużania rezerwacji, która już wygasła.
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
  IF r.status = 'booked' AND r.type = 'trip'
     AND r.planned_start + public.no_show_grace() < now() THEN
    RAISE EXCEPTION 'Rezerwacja wygasła — nie można jej przedłużyć.' USING ERRCODE = 'check_violation';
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

REVOKE EXECUTE ON FUNCTION public.expire_no_shows()         FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.expire_no_shows_trigger() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.expire_no_shows()         TO authenticated;
GRANT  EXECUTE ON FUNCTION public.no_show_grace()           TO authenticated;
