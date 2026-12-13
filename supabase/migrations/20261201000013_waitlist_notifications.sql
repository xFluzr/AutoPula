-- Lista oczekujących na auto + powiadomienia w aplikacji (analiza: braki aut w 3 dni
-- tygodnia → lista oczekujących zamiast zakupu kolejnego auta).
--
-- Przebieg:
-- 1. Brak wolnego auta w wybranym terminie → pracownik zapisuje się na listę (join_waitlist).
--    Wolne auto w tym terminie = odmowa: wtedy trzeba je po prostu zarezerwować.
-- 2. Auto się zwalnia (anulowanie, wygaśnięcie no-show, wcześniejszy zwrot, skrócenie)
--    → trigger sprawdza listę i każdemu, dla kogo auto jest teraz wolne w całym jego
--    terminie, zapisuje powiadomienie. Powiadamiamy wszystkich pasujących naraz: kto
--    pierwszy zarezerwuje, ten jedzie (bez blokowania auta dla jednej osoby — to wymagałoby
--    crona do zwalniania niewykorzystanych blokad).
-- 3. Pracownik rezerwuje jednym dotknięciem (claim_waitlist) albo sam w formularzu —
--    w obu przypadkach wpis na liście zamyka się automatycznie.
-- Wszystko w bazie (triggery + RPC), więc działa niezależnie od tego, kto zwolnił auto.
-- Idempotentne.

-- ---------------------------------------------------------------------------------------
-- Godziny wydawania aut jako funkcja: ta sama reguła dla rezerwacji (trigger) i listy.
-- ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trip_hours_violation(p_start timestamptz, p_end timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  s timestamp := p_start AT TIME ZONE 'Europe/Warsaw';
  e timestamp := p_end   AT TIME ZONE 'Europe/Warsaw';
BEGIN
  IF extract(isodow FROM s) > 5 OR extract(isodow FROM e) > 5 THEN
    RETURN 'Auta wydajemy tylko od poniedziałku do piątku.';
  END IF;
  IF s::time < time '08:00' OR s::time >= time '18:00'
     OR e::time <= time '08:00' OR e::time > time '18:00' THEN
    RETURN 'Rezerwacja musi zaczynać się i kończyć między 8:00 a 18:00.';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_trip_hours()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  msg text;
BEGIN
  IF NEW.type <> 'trip' THEN
    RETURN NEW;
  END IF;
  msg := public.trip_hours_violation(NEW.planned_start, NEW.planned_end);
  IF msg IS NOT NULL THEN
    RAISE EXCEPTION 'trip_hours: %', msg USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------------------
-- Tabele
-- ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id      uuid NULL REFERENCES public.vehicles(id),       -- NULL = dowolne auto
  wanted_start    timestamptz NOT NULL,
  wanted_end      timestamptz NOT NULL CHECK (wanted_end > wanted_start),
  purpose         text NOT NULL CHECK (trim(purpose) <> ''),
  status          text NOT NULL DEFAULT 'waiting'
                  CHECK (status IN ('waiting', 'booked', 'cancelled', 'expired')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  notified_at     timestamptz NULL,
  reservation_id  uuid NULL REFERENCES public.reservations(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_waitlist_waiting
  ON public.waitlist (wanted_start) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_waitlist_user ON public.waitlist (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  kind         text NOT NULL CHECK (kind IN ('slot_free')),
  title        text NOT NULL,
  body         text NOT NULL,
  waitlist_id  uuid NULL REFERENCES public.waitlist(id) ON DELETE CASCADE,
  vehicle_id   uuid NULL REFERENCES public.vehicles(id),
  read_at      timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications (user_id, created_at DESC);

-- ---------------------------------------------------------------------------------------
-- Pomocnicze
-- ---------------------------------------------------------------------------------------

-- Auto aktywne i bez aktywnej rezerwacji w przedziale [p_start, p_end).
CREATE OR REPLACE FUNCTION public.vehicle_is_free(p_vehicle_id uuid, p_start timestamptz, p_end timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.vehicles v WHERE v.id = p_vehicle_id AND v.is_active)
     AND NOT EXISTS (
       SELECT 1 FROM public.reservations r
        WHERE r.vehicle_id = p_vehicle_id
          AND r.status IN ('booked', 'in_progress')
          AND tstzrange(r.planned_start, r.effective_end, '[)') && tstzrange(p_start, p_end, '[)')
     );
$$;

-- Początek rezerwacji z listy: wybrany start, a jeśli już minął — teraz (pełna minuta).
CREATE OR REPLACE FUNCTION public.waitlist_start(p_wanted_start timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
AS $$ SELECT greatest(p_wanted_start, date_trunc('minute', now())) $$;

-- Wpisy, których termin już minął, nie czekają dalej.
CREATE OR REPLACE FUNCTION public.expire_waitlist()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.waitlist SET status = 'expired'
   WHERE status = 'waiting' AND wanted_end <= now();
$$;

-- Powiadamia czekających, dla których p_vehicle_id jest teraz wolne w całym ich terminie.
CREATE OR REPLACE FUNCTION public.notify_waitlist(p_vehicle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  w   record;
  car public.vehicles%ROWTYPE;
  n   integer := 0;
BEGIN
  PERFORM public.expire_waitlist();
  SELECT * INTO car FROM public.vehicles WHERE id = p_vehicle_id;

  FOR w IN
    SELECT * FROM public.waitlist
     WHERE status = 'waiting'
       AND (vehicle_id IS NULL OR vehicle_id = p_vehicle_id)
       -- To samo zwolnienie (np. kilka zmian w jednej transakcji) = jedno powiadomienie.
       AND (notified_at IS NULL OR notified_at < now())
     ORDER BY created_at
  LOOP
    IF public.vehicle_is_free(p_vehicle_id, public.waitlist_start(w.wanted_start), w.wanted_end) THEN
      INSERT INTO public.notifications (user_id, kind, title, body, waitlist_id, vehicle_id)
      VALUES (
        w.user_id, 'slot_free',
        format('Zwolniło się auto: %s', car.name),
        format('%s–%s · %s. Kto pierwszy zarezerwuje, ten jedzie.',
               to_char(w.wanted_start AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
               to_char(w.wanted_end   AT TIME ZONE 'Europe/Warsaw', 'HH24:MI'),
               w.purpose),
        w.id, p_vehicle_id);
      UPDATE public.waitlist SET notified_at = now() WHERE id = w.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$$;

-- ---------------------------------------------------------------------------------------
-- Triggery na reservations
-- ---------------------------------------------------------------------------------------

-- Zwolnienie auta: aktywna rezerwacja anulowana / wygasła / zakończona albo skrócona.
CREATE OR REPLACE FUNCTION public.reservation_freed_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status IN ('booked', 'in_progress')
     AND (NEW.status NOT IN ('booked', 'in_progress')
          OR NEW.effective_end < OLD.effective_end
          OR NEW.planned_start > OLD.planned_start
          OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id) THEN
    PERFORM public.notify_waitlist(OLD.vehicle_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_waitlist_notify ON public.reservations;
CREATE TRIGGER trg_reservations_waitlist_notify
  AFTER UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.reservation_freed_notify();

-- Pracownik zarezerwował auto w terminie, na który czekał → wpis zamknięty.
CREATE OR REPLACE FUNCTION public.reservation_closes_waitlist()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.type = 'trip' AND NEW.status IN ('booked', 'in_progress') THEN
    UPDATE public.waitlist
       SET status = 'booked', reservation_id = NEW.id
     WHERE user_id = NEW.user_id
       AND status = 'waiting'
       AND tstzrange(wanted_start, wanted_end, '[)')
        && tstzrange(NEW.planned_start, NEW.planned_end, '[)');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_close_waitlist ON public.reservations;
CREATE TRIGGER trg_reservations_close_waitlist
  AFTER INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.reservation_closes_waitlist();

-- ---------------------------------------------------------------------------------------
-- RPC dla aplikacji
-- ---------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.join_waitlist(
  p_vehicle_id uuid, p_start timestamptz, p_end timestamptz, p_purpose text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me  uuid := auth.uid();
  msg text;
  id  uuid;
BEGIN
  IF me IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = me) THEN
    RAISE EXCEPTION 'Zaloguj się, aby zapisać się na listę.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_purpose IS NULL OR trim(p_purpose) = '' THEN
    RAISE EXCEPTION 'waitlist: Podaj cel wyjazdu.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_end <= p_start OR p_end <= now() THEN
    RAISE EXCEPTION 'waitlist: Termin musi być w przyszłości, a koniec po początku.' USING ERRCODE = 'check_violation';
  END IF;
  msg := public.trip_hours_violation(p_start, p_end);
  IF msg IS NOT NULL THEN
    RAISE EXCEPTION 'waitlist: %', msg USING ERRCODE = 'check_violation';
  END IF;
  IF p_vehicle_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.vehicles WHERE vehicles.id = p_vehicle_id AND is_active) THEN
    RAISE EXCEPTION 'waitlist: To auto nie jest dostępne.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.vehicles v
     WHERE v.is_active
       AND (p_vehicle_id IS NULL OR v.id = p_vehicle_id)
       AND public.vehicle_is_free(v.id, public.waitlist_start(p_start), p_end)
  ) THEN
    RAISE EXCEPTION 'waitlist: W tym terminie jest wolne auto — zarezerwuj je.' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM public.expire_waitlist();
  IF EXISTS (
    SELECT 1 FROM public.waitlist w
     WHERE w.user_id = me AND w.status = 'waiting'
       AND tstzrange(w.wanted_start, w.wanted_end, '[)') && tstzrange(p_start, p_end, '[)')
  ) THEN
    RAISE EXCEPTION 'waitlist: Już czekasz na auto w tym terminie.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.waitlist (user_id, vehicle_id, wanted_start, wanted_end, purpose)
  VALUES (me, p_vehicle_id, p_start, p_end, trim(p_purpose))
  RETURNING waitlist.id INTO id;
  RETURN id;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_waitlist(p_waitlist_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  w public.waitlist%ROWTYPE;
BEGIN
  SELECT * INTO w FROM public.waitlist WHERE id = p_waitlist_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono wpisu.' USING ERRCODE = 'no_data_found';
  END IF;
  IF w.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tego wpisu.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF w.status = 'waiting' THEN
    UPDATE public.waitlist SET status = 'cancelled' WHERE id = w.id;
  END IF;
END;
$$;

-- Rezerwacja z listy jednym dotknięciem: wybrane auto albo pierwsze wolne.
CREATE OR REPLACE FUNCTION public.claim_waitlist(p_waitlist_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  w     public.waitlist%ROWTYPE;
  s     timestamptz;
  car   uuid;
  resid uuid;
BEGIN
  PERFORM public.expire_waitlist();
  SELECT * INTO w FROM public.waitlist WHERE id = p_waitlist_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono wpisu.' USING ERRCODE = 'no_data_found';
  END IF;
  IF w.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Brak uprawnień do tego wpisu.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF w.status <> 'waiting' THEN
    RAISE EXCEPTION 'waitlist: Ten wpis jest już zamknięty.' USING ERRCODE = 'check_violation';
  END IF;

  s := public.waitlist_start(w.wanted_start);
  SELECT v.id INTO car
    FROM public.vehicles v
   WHERE v.is_active
     AND (w.vehicle_id IS NULL OR v.id = w.vehicle_id)
     AND public.vehicle_is_free(v.id, s, w.wanted_end)
   ORDER BY v.name
   LIMIT 1;
  IF car IS NULL THEN
    RAISE EXCEPTION 'waitlist: Ktoś był szybszy — auto jest już zajęte. Zostajesz na liście.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Triggery pilnują godzin i nakładania (EXCLUDE), a ten sam INSERT zamyka wpis na liście.
  INSERT INTO public.reservations (vehicle_id, user_id, type, status, purpose, planned_start, planned_end)
  VALUES (car, w.user_id, 'trip', 'booked', w.purpose, s, w.wanted_end)
  RETURNING id INTO resid;
  RETURN resid;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.notifications SET read_at = now()
   WHERE user_id = auth.uid() AND read_at IS NULL;
$$;

-- ---------------------------------------------------------------------------------------
-- RLS i uprawnienia: odczyt własnych (admin: cała lista), zapis wyłącznie przez RPC.
-- ---------------------------------------------------------------------------------------
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS waitlist_select ON public.waitlist;
CREATE POLICY waitlist_select ON public.waitlist
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.waitlist, public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.waitlist, public.notifications TO authenticated;

REVOKE EXECUTE ON FUNCTION public.vehicle_is_free(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_waitlist()                               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_waitlist(uuid)                           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reservation_freed_notify()                      FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reservation_closes_waitlist()                   FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.join_waitlist(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.leave_waitlist(uuid)                                FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_waitlist(uuid)                                FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_notifications_read()                           FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.join_waitlist(uuid, timestamptz, timestamptz, text) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.leave_waitlist(uuid)                                TO authenticated;
GRANT  EXECUTE ON FUNCTION public.claim_waitlist(uuid)                                TO authenticated;
GRANT  EXECUTE ON FUNCTION public.mark_notifications_read()                           TO authenticated;
