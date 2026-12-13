-- Anulowana rezerwacja → powiadomienie dla wszystkich (nie tylko listy oczekujących).
--
-- Dotąd o zwolnionym aucie dowiadywał się tylko ten, kto wcześniej zapisał się na listę
-- oczekujących. Kto akurat nie szukał auta, nie wiedział, że termin się zwolnił — a w dni
-- braków aut (pn/śr/czw) właśnie ten termin bywa komuś potrzebny. Teraz anulowanie
-- zaplanowanego wyjazdu (przez pracownika, admina albo wygaśnięcie no-show) zapisuje
-- powiadomienie każdemu poza:
--   * właścicielem rezerwacji i osobą, która anulowała (oni wiedzą),
--   * osobami z listy oczekujących, które w tej samej transakcji dostały już „slot_free”.
-- Bez powiadomienia, gdy:
--   * termin już minął albo auto dalej jest zajęte (np. anulowanie przez serwis — 0011),
--   * rezerwację cofnięto chwilę po utworzeniu („Cofnij” w potwierdzeniu, < 2 min).
-- Trigger jest odroczony (CONSTRAINT TRIGGER ... INITIALLY DEFERRED): sprawdza wolne auto
-- dopiero przy zatwierdzeniu, gdy serwis z 0011 jest już zapisany.
-- Idempotentna.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('slot_free', 'vehicle_freed'));

CREATE OR REPLACE FUNCTION public.reservation_cancel_broadcast()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  car   public.vehicles%ROWTYPE;
  s     timestamptz;
  same_day boolean;
BEGIN
  IF OLD.type <> 'trip' OR OLD.status <> 'booked' OR NEW.status <> 'cancelled' THEN
    RETURN NULL;
  END IF;

  s := greatest(OLD.planned_start, date_trunc('minute', now()));
  IF OLD.planned_end <= s + interval '15 minutes' THEN
    RETURN NULL; -- termin minął albo zostało za mało czasu, by z niego skorzystać
  END IF;
  IF NOT public.vehicle_is_free(OLD.vehicle_id, s, OLD.planned_end) THEN
    RETURN NULL;
  END IF;
  -- „Cofnij” zaraz po rezerwacji: nikt inny nie zdążył stracić tego terminu.
  IF EXISTS (
    SELECT 1 FROM public.reservation_events e
     WHERE e.reservation_id = OLD.id AND e.action = 'created'
       AND e.at > now() - interval '2 minutes'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO car FROM public.vehicles WHERE id = OLD.vehicle_id;
  same_day := (s AT TIME ZONE 'Europe/Warsaw')::date = (OLD.planned_end AT TIME ZONE 'Europe/Warsaw')::date;

  INSERT INTO public.notifications (user_id, kind, title, body, vehicle_id)
  SELECT p.id, 'vehicle_freed',
         format('Zwolniło się auto: %s', car.name),
         format('Wolne %s–%s (ktoś anulował rezerwację). Kto pierwszy zarezerwuje, ten jedzie.',
                to_char(s AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
                to_char(OLD.planned_end AT TIME ZONE 'Europe/Warsaw',
                        CASE WHEN same_day THEN 'HH24:MI' ELSE 'DD.MM HH24:MI' END)),
         OLD.vehicle_id
    FROM public.profiles p
   WHERE p.id IS DISTINCT FROM OLD.user_id
     AND p.id IS DISTINCT FROM NEW.cancelled_by
     AND p.id IS DISTINCT FROM auth.uid()
     AND NOT EXISTS (
       SELECT 1 FROM public.notifications n
        WHERE n.user_id = p.id AND n.vehicle_id = OLD.vehicle_id
          AND n.kind = 'slot_free' AND n.created_at = now()
     );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reservation_cancel_broadcast() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reservations_cancel_broadcast ON public.reservations;
CREATE CONSTRAINT TRIGGER trg_reservations_cancel_broadcast
  AFTER UPDATE ON public.reservations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.reservation_cancel_broadcast();
