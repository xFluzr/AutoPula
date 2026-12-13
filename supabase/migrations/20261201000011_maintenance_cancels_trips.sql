-- Serwis anuluje kolidujące rezerwacje (przypadek brzegowy #6).
-- Gdy admin oznacza auto „w serwisie”, każdy zaplanowany wyjazd (booked) tego auta
-- nachodzący na przedział serwisu dostaje status 'cancelled', cancelled_by = admin
-- i powód z terminem serwisu (pracownik widzi go na liście swoich wyjazdów).
--
-- Reguła siedzi w triggerze BEFORE, więc działa dla każdej ścieżki zapisu (INSERT
-- serwisu z aplikacji, zmiana jego terminu), a EXCLUDE no_overlapping_reservations
-- sprawdza kolizje już po anulowaniu. Wyjazdu w trasie (in_progress) nie anulujemy
-- automatycznie: auto jest u pracownika, więc serwis jest odrzucany z komunikatem.
-- Kolizja z innym serwisem dalej kończy się 23P01. Idempotentne.

CREATE OR REPLACE FUNCTION public.maintenance_cancels_trips()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  slot   tstzrange;
  reason text;
  busy   public.reservations%ROWTYPE;
BEGIN
  -- Odwrócony przedział zostawiamy CHECK-owi na planned_end (czytelny błąd 23514).
  IF NEW.type <> 'maintenance' OR NEW.status NOT IN ('booked', 'in_progress')
     OR NEW.planned_end <= NEW.planned_start THEN
    RETURN NEW;
  END IF;
  slot := tstzrange(NEW.planned_start, NEW.planned_end, '[)');

  SELECT * INTO busy
    FROM public.reservations
   WHERE vehicle_id = NEW.vehicle_id
     AND id <> NEW.id
     AND type = 'trip'
     AND status = 'in_progress'
     AND tstzrange(planned_start, effective_end, '[)') && slot
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'maintenance: Auto jest w trasie do %. Serwis zaplanuj po zwrocie albo najpierw anuluj ten wyjazd.',
      to_char(busy.planned_end AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;

  reason := format(
    'Auto w serwisie %s–%s',
    to_char(NEW.planned_start AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
    to_char(NEW.planned_end   AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI')
  );

  UPDATE public.reservations
     SET status = 'cancelled',
         cancelled_by = NEW.user_id,
         cancel_reason = reason
   WHERE vehicle_id = NEW.vehicle_id
     AND id <> NEW.id
     AND type = 'trip'
     AND status = 'booked'
     AND tstzrange(planned_start, effective_end, '[)') && slot;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.maintenance_cancels_trips() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reservations_maintenance_cancels_trips ON public.reservations;
CREATE TRIGGER trg_reservations_maintenance_cancels_trips
  BEFORE INSERT OR UPDATE OF planned_start, planned_end, type, status ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.maintenance_cancels_trips();
