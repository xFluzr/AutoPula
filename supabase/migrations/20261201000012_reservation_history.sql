-- Historia zmian rezerwacji: kto, kiedy i co zmienił.
-- Wpisy tworzy wyłącznie trigger na reservations (SECURITY DEFINER), więc obejmuje każdą
-- ścieżkę zapisu: RPC (odbiór, zwrot, przedłużenie, anulowanie), serwis anulujący wyjazdy,
-- wygasanie no-show i bezpośredni UPDATE admina. Klient nie może wpisów dodawać ani zmieniać.
--
-- Autor: auth.uid() i jego rola w chwili zmiany. Zmiany automatyczne (wygasanie no-show)
-- oznaczamy jako 'system' — inaczej autorem byłby przypadkowy użytkownik, którego zapytanie
-- uruchomiło expire_no_shows(). Historia zaczyna się od tej migracji (bez wstecznego
-- uzupełniania: tabela reservations nie ma daty utworzenia). Idempotentne.

CREATE TABLE IF NOT EXISTS public.reservation_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id  uuid NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  at              timestamptz NOT NULL DEFAULT now(),
  actor_id        uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role      text NOT NULL CHECK (actor_role IN ('employee', 'admin', 'system')),
  action          text NOT NULL CHECK (action IN (
                    'created', 'picked_up', 'returned', 'extended', 'rescheduled',
                    'cancelled', 'expired', 'changed')),
  details         jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_reservation_events_reservation
  ON public.reservation_events (reservation_id, at);

-- Zmiany wykonywane przez system (np. expire_no_shows) ustawiają tę flagę na czas swojego UPDATE.
CREATE OR REPLACE FUNCTION public.log_reservation_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  is_system boolean := coalesce(current_setting('autopula.system_actor', true), '') = 'on';
  actor     uuid := CASE WHEN is_system THEN NULL ELSE auth.uid() END;
  role      text;
  act       text;
  info      jsonb := '{}';
  km        integer;
BEGIN
  IF is_system OR actor IS NULL THEN
    role := 'system';
  ELSE
    SELECT p.role INTO role FROM public.profiles p WHERE p.id = actor;
    role := coalesce(role, 'system');
  END IF;

  IF TG_OP = 'INSERT' THEN
    act := 'created';
    info := jsonb_build_object(
      'planned_start', NEW.planned_start, 'planned_end', NEW.planned_end,
      'purpose', NEW.purpose, 'type', NEW.type);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    CASE NEW.status
      WHEN 'in_progress' THEN
        act := 'picked_up';
        SELECT odometer_start_km INTO km FROM public.trip_logs WHERE reservation_id = NEW.id;
        info := jsonb_build_object('odometer_start_km', km);
      WHEN 'completed' THEN
        act := 'returned';
        SELECT odometer_end_km INTO km FROM public.trip_logs WHERE reservation_id = NEW.id;
        info := jsonb_build_object('odometer_end_km', km, 'actual_end', NEW.actual_end);
      WHEN 'cancelled' THEN
        act := 'cancelled';
        info := jsonb_build_object('reason', NEW.cancel_reason);
      WHEN 'expired' THEN
        act := 'expired';
      ELSE
        act := 'changed';
        info := jsonb_build_object('status_from', OLD.status, 'status_to', NEW.status);
    END CASE;
  ELSIF NEW.planned_start = OLD.planned_start AND NEW.planned_end > OLD.planned_end THEN
    act := 'extended';
    info := jsonb_build_object('from', OLD.planned_end, 'to', NEW.planned_end);
  ELSIF NEW.planned_start IS DISTINCT FROM OLD.planned_start
     OR NEW.planned_end IS DISTINCT FROM OLD.planned_end THEN
    act := 'rescheduled';
    info := jsonb_build_object(
      'old_start', OLD.planned_start, 'old_end', OLD.planned_end,
      'new_start', NEW.planned_start, 'new_end', NEW.planned_end);
  ELSIF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
     OR NEW.purpose IS DISTINCT FROM OLD.purpose THEN
    act := 'changed';
    info := jsonb_strip_nulls(jsonb_build_object(
      'vehicle_from', CASE WHEN NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN OLD.vehicle_id END,
      'vehicle_to',   CASE WHEN NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN NEW.vehicle_id END,
      'purpose_from', CASE WHEN NEW.purpose IS DISTINCT FROM OLD.purpose THEN OLD.purpose END,
      'purpose_to',   CASE WHEN NEW.purpose IS DISTINCT FROM OLD.purpose THEN NEW.purpose END));
  ELSE
    RETURN NULL; -- np. zmiana samego actual_start bez zmiany statusu: nic istotnego dla historii
  END IF;

  INSERT INTO public.reservation_events (reservation_id, actor_id, actor_role, action, details)
  VALUES (NEW.id, actor, role, act, info);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_history ON public.reservations;
CREATE TRIGGER trg_reservations_history
  AFTER INSERT OR UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.log_reservation_event();

-- Wygasanie no-show: jak w 0009, ale oznaczone jako zmiana systemowa w historii.
CREATE OR REPLACE FUNCTION public.expire_no_shows()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  PERFORM set_config('autopula.system_actor', 'on', true);
  UPDATE public.reservations
     SET status = 'expired'
   WHERE type = 'trip'
     AND status = 'booked'
     AND planned_start + public.no_show_grace() < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  -- Wyłączamy od razu: expire_no_shows() działa też w triggerze przed INSERT-em użytkownika,
  -- a jego rezerwacja ma mieć w historii jego jako autora.
  PERFORM set_config('autopula.system_actor', 'off', true);
  RETURN n;
END;
$$;

ALTER TABLE public.reservation_events ENABLE ROW LEVEL SECURITY;

-- Historię rezerwacji widzi jej właściciel i admin.
DROP POLICY IF EXISTS reservation_events_select ON public.reservation_events;
CREATE POLICY reservation_events_select ON public.reservation_events
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.reservations r
       WHERE r.id = reservation_id AND r.user_id = auth.uid()
    )
  );

REVOKE ALL ON public.reservation_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reservation_events TO authenticated;
REVOKE EXECUTE ON FUNCTION public.log_reservation_event() FROM PUBLIC, anon, authenticated;
