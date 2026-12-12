-- Auta są dostępne w dni robocze 8:00–18:00 (założenie z treści zadania).
-- Wyjazd (type = 'trip') musi zaczynać się i kończyć w tym oknie, w czasie Europe/Warsaw.
-- Rezerwacje kilkudniowe są dozwolone. Serwis (maintenance) nie podlega regule.
-- Zwrot po 18:00 nadal jest możliwy — reguła dotyczy planu, nie faktycznego zwrotu. Idempotentne.

CREATE OR REPLACE FUNCTION public.enforce_trip_hours()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  s timestamp := NEW.planned_start AT TIME ZONE 'Europe/Warsaw';
  e timestamp := NEW.planned_end   AT TIME ZONE 'Europe/Warsaw';
BEGIN
  IF NEW.type <> 'trip' THEN
    RETURN NEW;
  END IF;

  IF extract(isodow FROM s) > 5 OR extract(isodow FROM e) > 5 THEN
    RAISE EXCEPTION 'trip_hours: Auta wydajemy tylko od poniedziałku do piątku.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF s::time < time '08:00' OR s::time >= time '18:00'
     OR e::time <= time '08:00' OR e::time > time '18:00' THEN
    RAISE EXCEPTION 'trip_hours: Rezerwacja musi zaczynać się i kończyć między 8:00 a 18:00.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_trip_hours ON public.reservations;
CREATE TRIGGER trg_reservations_trip_hours
  BEFORE INSERT OR UPDATE OF planned_start, planned_end, type ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trip_hours();
