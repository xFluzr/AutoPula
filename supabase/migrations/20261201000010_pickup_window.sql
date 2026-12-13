-- Odbiór auta najwcześniej 15 min przed planowanym startem (UI: PASS_EARLY_MIN).
-- Rezerwację można założyć o dowolnej porze na dowolny termin w godzinach 8–18,
-- więc bez tej reguły ktoś z rezerwacją na jutro mógłby odebrać auto dziś,
-- zanim skończy się cudza rezerwacja (blokada EXCLUDE dotyczy planowanego przedziału).
-- Idempotentne: CREATE OR REPLACE na funkcji z 0009.

CREATE OR REPLACE FUNCTION public.pickup_early()
RETURNS interval
LANGUAGE sql
IMMUTABLE
AS $$ SELECT interval '15 minutes' $$;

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
  IF now() < r.planned_start - public.pickup_early() THEN
    RAISE EXCEPTION 'Za wcześnie — auto odbierzesz najwcześniej 15 minut przed startem rezerwacji.'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km)
  VALUES (r.id, r.user_id, r.vehicle_id, p_odometer_start_km);

  UPDATE public.reservations
     SET status = 'in_progress', actual_start = now()
   WHERE id = r.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.pickup_early() TO authenticated;
