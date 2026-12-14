-- Wcześniejszy zwrot → powiadomienie dla wszystkich, że auto jest wolne.
--
-- Zwrot przed planowanym końcem już od 0002 zwalnia auto (actual_end = now() skraca
-- effective_end, a rezerwacja „completed” wypada z EXCLUDE), a lista oczekujących dostaje
-- ofertę (0013/0020). Ogłoszenie dla wszystkich (0019) szło jednak tylko przy anulowaniu:
-- Piotr oddaje Octavię o 11:00 zamiast o 15:00, auto stoi wolne 4 h, a nikt poza
-- kolejką o tym nie wie.
--
-- Teraz reservation_cancel_broadcast obsługuje też zwrot przed czasem (in_progress →
-- completed, actual_end < planned_end) i ogłasza wolny termin od teraz do planowanego końca.
-- Te same wyjątki co przy anulowaniu: bez powiadomienia, gdy zostało ≤ 15 min, auto dalej
-- nie jest wolne (np. czeka na pierwszą osobę z kolejki — ona dostała już „slot_free”),
-- a pomijani są oddający i ci, którzy w tej transakcji dostali ofertę z listy.
-- Idempotentna.

CREATE OR REPLACE FUNCTION public.reservation_cancel_broadcast()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  car      public.vehicles%ROWTYPE;
  s        timestamptz;
  same_day boolean;
  early    boolean;
  reason   text;
BEGIN
  IF OLD.type <> 'trip' THEN
    RETURN NULL;
  END IF;
  early := OLD.status = 'in_progress' AND NEW.status = 'completed'
           AND NEW.actual_end IS NOT NULL AND NEW.actual_end < OLD.planned_end;
  IF NOT early AND NOT (OLD.status = 'booked' AND NEW.status = 'cancelled') THEN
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
  IF NOT early AND EXISTS (
    SELECT 1 FROM public.reservation_events e
     WHERE e.reservation_id = OLD.id AND e.action = 'created'
       AND e.at > now() - interval '2 minutes'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO car FROM public.vehicles WHERE id = OLD.vehicle_id;
  same_day := (s AT TIME ZONE 'Europe/Warsaw')::date = (OLD.planned_end AT TIME ZONE 'Europe/Warsaw')::date;
  reason := CASE WHEN early THEN 'ktoś oddał auto wcześniej' ELSE 'ktoś anulował rezerwację' END;

  INSERT INTO public.notifications (user_id, kind, title, body, vehicle_id)
  SELECT p.id, 'vehicle_freed',
         format('Zwolniło się auto: %s', car.name),
         format('Wolne %s–%s (%s). Kto pierwszy zarezerwuje, ten jedzie.',
                to_char(s AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
                to_char(OLD.planned_end AT TIME ZONE 'Europe/Warsaw',
                        CASE WHEN same_day THEN 'HH24:MI' ELSE 'DD.MM HH24:MI' END),
                reason),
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
