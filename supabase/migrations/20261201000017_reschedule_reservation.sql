-- Zmiana terminu (i ewentualnie auta) zaplanowanej rezerwacji przez pracownika.
-- Dotąd pracownik mógł tylko przedłużyć trwający wyjazd albo anulować i zarezerwować
-- od nowa — tracąc auto, jeśli ktoś był szybszy. UPDATE na reservations ma tylko admin
-- (RLS), więc zmiana idzie przez funkcję z tymi samymi regułami co nowa rezerwacja:
-- - właściciel albo admin, tylko wyjazd 'booked' (trwający: przedłużenie, zwrot),
-- - nowy koniec w przyszłości, auto aktywne,
-- - brak nakładania się (EXCLUDE), godziny 8–18 (trigger) — jak przy INSERT,
-- - historia zmian zapisuje 'rescheduled' / 'changed' (trigger z 0012),
-- - zwolniony stary termin powiadamia listę oczekujących (trigger z 0013),
-- - wpis tej osoby na liście oczekujących w nowym terminie zostaje zamknięty (jak przy INSERT).
-- Idempotentne.

CREATE OR REPLACE FUNCTION public.reschedule_reservation(
  p_reservation_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_vehicle_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r       public.reservations%ROWTYPE;
  vehicle uuid;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF r.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.type <> 'trip' OR r.status <> 'booked' THEN
    RAISE EXCEPTION 'Termin można zmienić tylko w zaplanowanej rezerwacji (przed odbiorem auta).'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN
    RAISE EXCEPTION 'Koniec musi być późniejszy niż początek.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_end <= now() THEN
    RAISE EXCEPTION 'Nowy termin już minął.' USING ERRCODE = 'check_violation';
  END IF;

  vehicle := coalesce(p_vehicle_id, r.vehicle_id);
  IF NOT EXISTS (SELECT 1 FROM public.vehicles WHERE id = vehicle AND is_active) THEN
    RAISE EXCEPTION 'To auto nie jest dostępne.' USING ERRCODE = 'check_violation';
  END IF;

  IF p_start = r.planned_start AND p_end = r.planned_end AND vehicle = r.vehicle_id THEN
    RETURN;
  END IF;

  -- Kolizja → 23P01 (EXCLUDE), poza 8–18 → trigger trip_hours. Komunikaty jak przy rezerwacji.
  UPDATE public.reservations
     SET planned_start = p_start,
         planned_end   = p_end,
         vehicle_id    = vehicle
   WHERE id = r.id;

  -- Rezerwacja w nowym terminie zamyka wpisy tej osoby na liście oczekujących (jak przy INSERT).
  UPDATE public.waitlist w
     SET status = 'booked', reservation_id = r.id
   WHERE w.user_id = r.user_id
     AND w.status = 'waiting'
     AND tstzrange(w.wanted_start, w.wanted_end, '[)') && tstzrange(p_start, p_end, '[)');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reschedule_reservation(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.reschedule_reservation(uuid, timestamptz, timestamptz, uuid) TO authenticated;
