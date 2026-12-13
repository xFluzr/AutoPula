-- Lista oczekujących jako kolejka: zwolnione auto czeka 10 min na pierwszą osobę.
--
-- Dotąd (0013) zwolnienie auta powiadamiało wszystkich czekających naraz i auto brał
-- ten, kto pierwszy kliknął. Przy dwóch osobach czekających na ten sam termin wygrywał
-- szybszy telefon, a nie ten, kto zapisał się wcześniej.
--
-- Teraz:
-- 1. Auto się zwalnia → dostaje je PIERWSZA osoba w kolejce (queued_at), dla której jest
--    wolne w całym jej terminie: wpis dostaje ofertę (offered_vehicle_id + offer_expires_at
--    = teraz + 10 min) i powiadomienie „Auto czeka na Ciebie do HH:MI”.
-- 2. Przez 10 min nikt inny nie zarezerwuje tego auta w tym terminie (trigger na
--    reservations) — ani z listy, ani z formularza. Ten, dla kogo jest blokada, rezerwuje
--    jednym dotknięciem albo sam w formularzu.
-- 3. Nie skorzysta w 10 min (albo zrezygnuje) → oferta przechodzi na następną osobę,
--    a on trafia na koniec kolejki (queued_at = teraz) i dalej czeka.
-- Bez crona: wygasłe oferty przekazuje expire_waitlist(), które wołają RPC listy
-- i aplikacja przy każdym odświeżeniu powiadomień (co 30 s, także na żywo). Blokada
-- sama w sobie przestaje działać punktualnie (porównanie z now()), więc spóźnione
-- przekazanie opóźnia tylko powiadomienie następnej osoby, nie zwolnienie auta.
-- Idempotentna.

ALTER TABLE public.waitlist ADD COLUMN IF NOT EXISTS queued_at          timestamptz;
ALTER TABLE public.waitlist ADD COLUMN IF NOT EXISTS offered_vehicle_id uuid NULL REFERENCES public.vehicles(id);
ALTER TABLE public.waitlist ADD COLUMN IF NOT EXISTS offer_expires_at   timestamptz NULL;
UPDATE public.waitlist SET queued_at = created_at WHERE queued_at IS NULL;
ALTER TABLE public.waitlist ALTER COLUMN queued_at SET DEFAULT now();
ALTER TABLE public.waitlist ALTER COLUMN queued_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_waitlist_offer
  ON public.waitlist (offered_vehicle_id, offer_expires_at) WHERE status = 'waiting';

-- Czas na skorzystanie z oferty (jedno miejsce, czytelne w testach).
CREATE OR REPLACE FUNCTION public.waitlist_hold()
RETURNS interval
LANGUAGE sql
IMMUTABLE
AS $$ SELECT interval '10 minutes' $$;

-- Auto zablokowane w [p_start, p_end) ofertą dla kogoś innego niż p_except_user.
CREATE OR REPLACE FUNCTION public.vehicle_held(
  p_vehicle_id uuid, p_start timestamptz, p_end timestamptz, p_except_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.waitlist w
     WHERE w.status = 'waiting'
       AND w.offered_vehicle_id = p_vehicle_id
       AND w.offer_expires_at > now()
       AND w.user_id IS DISTINCT FROM p_except_user
       AND tstzrange(w.wanted_start, w.wanted_end, '[)') && tstzrange(p_start, p_end, '[)')
  );
$$;

-- Wolne = aktywne, bez rezerwacji i bez cudzej oferty w tym przedziale.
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
     )
     AND NOT public.vehicle_held(p_vehicle_id, p_start, p_end, NULL);
$$;

-- Daje auto kolejnym osobom z kolejki (bez sprzątania — robi to expire_waitlist).
CREATE OR REPLACE FUNCTION public.offer_waitlist(p_vehicle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  w   record;
  car public.vehicles%ROWTYPE;
  n   integer := 0;
  until_at timestamptz := now() + public.waitlist_hold();
BEGIN
  SELECT * INTO car FROM public.vehicles WHERE id = p_vehicle_id;

  FOR w IN
    SELECT * FROM public.waitlist
     WHERE status = 'waiting'
       AND (vehicle_id IS NULL OR vehicle_id = p_vehicle_id)
       AND (offer_expires_at IS NULL OR offer_expires_at <= now())  -- jedna oferta naraz
     ORDER BY queued_at, created_at
  LOOP
    -- vehicle_is_free widzi oferty dane wyżej w tej pętli: na ten sam termin
    -- dostaje auto tylko pierwsza osoba, na rozłączne terminy — każda.
    IF public.vehicle_is_free(p_vehicle_id, public.waitlist_start(w.wanted_start), w.wanted_end) THEN
      UPDATE public.waitlist
         SET offered_vehicle_id = p_vehicle_id, offer_expires_at = until_at, notified_at = now()
       WHERE id = w.id;
      INSERT INTO public.notifications (user_id, kind, title, body, waitlist_id, vehicle_id)
      VALUES (
        w.user_id, 'slot_free',
        format('Auto czeka na Ciebie do %s: %s',
               to_char(until_at AT TIME ZONE 'Europe/Warsaw', 'HH24:MI'), car.name),
        format('%s–%s · %s. Zarezerwuj w ciągu 10 min — potem auto przejdzie do następnej osoby z listy.',
               to_char(w.wanted_start AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
               to_char(w.wanted_end   AT TIME ZONE 'Europe/Warsaw', 'HH24:MI'),
               w.purpose),
        w.id, p_vehicle_id);
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$$;

-- Sprzątanie: minione wpisy wygasają, niewykorzystane oferty przechodzą dalej.
-- Typ zwracany zostaje void jak w 0013: migracje odtwarzane od zera muszą przejść ponownie.
CREATE OR REPLACE FUNCTION public.expire_waitlist()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cars uuid[];
  v    uuid;
BEGIN
  UPDATE public.waitlist SET status = 'expired'
   WHERE status = 'waiting' AND wanted_end <= now();

  SELECT array_agg(DISTINCT offered_vehicle_id) INTO cars
    FROM public.waitlist
   WHERE status = 'waiting' AND offer_expires_at <= now();
  IF cars IS NULL THEN
    RETURN;
  END IF;

  -- Nie skorzystał w czasie → na koniec kolejki, dalej czeka.
  UPDATE public.waitlist
     SET offered_vehicle_id = NULL, offer_expires_at = NULL, queued_at = now()
   WHERE status = 'waiting' AND offer_expires_at <= now();

  FOREACH v IN ARRAY cars LOOP
    PERFORM public.offer_waitlist(v);
  END LOOP;
END;
$$;

-- Auto się zwolniło (trigger z 0013): sprzątanie + oferta dla kolejnych w kolejce.
CREATE OR REPLACE FUNCTION public.notify_waitlist(p_vehicle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.expire_waitlist();
  RETURN public.offer_waitlist(p_vehicle_id);
END;
$$;

-- Cudza oferta blokuje rezerwację auta w tym terminie (także zmianę terminu na niego).
CREATE OR REPLACE FUNCTION public.enforce_waitlist_hold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  until_at timestamptz;
BEGIN
  IF NEW.type <> 'trip' OR NEW.status <> 'booked' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.vehicle_id = OLD.vehicle_id AND NEW.planned_start = OLD.planned_start
     AND NEW.planned_end <= OLD.planned_end AND OLD.status = NEW.status THEN
    RETURN NEW; -- bez nowego czasu na aucie (np. anulowanie, skrócenie)
  END IF;
  SELECT max(w.offer_expires_at) INTO until_at
    FROM public.waitlist w
   WHERE w.status = 'waiting'
     AND w.offered_vehicle_id = NEW.vehicle_id
     AND w.offer_expires_at > now()
     AND w.user_id IS DISTINCT FROM NEW.user_id
     AND tstzrange(w.wanted_start, w.wanted_end, '[)') && tstzrange(NEW.planned_start, NEW.planned_end, '[)');
  IF until_at IS NOT NULL THEN
    RAISE EXCEPTION 'waitlist_hold: To auto czeka do % na osobę z listy oczekujących. Wybierz inne auto albo spróbuj po tej godzinie.',
      to_char(until_at AT TIME ZONE 'Europe/Warsaw', 'HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_waitlist_hold ON public.reservations;
CREATE TRIGGER trg_reservations_waitlist_hold
  BEFORE INSERT OR UPDATE OF vehicle_id, planned_start, planned_end, status ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_waitlist_hold();

-- Rezerwacja zamyka własny wpis; jeśli miał ofertę na inne auto — przechodzi ona dalej.
CREATE OR REPLACE FUNCTION public.reservation_closes_waitlist()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v uuid;
BEGIN
  IF NEW.type = 'trip' AND NEW.status IN ('booked', 'in_progress') THEN
    FOR v IN
      WITH closed AS (
        UPDATE public.waitlist
           SET status = 'booked', reservation_id = NEW.id
         WHERE user_id = NEW.user_id
           AND status = 'waiting'
           AND tstzrange(wanted_start, wanted_end, '[)')
            && tstzrange(NEW.planned_start, NEW.planned_end, '[)')
        RETURNING offered_vehicle_id, offer_expires_at
      )
      SELECT DISTINCT offered_vehicle_id FROM closed
       WHERE offered_vehicle_id IS NOT NULL AND offer_expires_at > now()
    LOOP
      PERFORM public.offer_waitlist(v);
    END LOOP;
  END IF;
  RETURN NULL;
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
    -- Rezygnacja z oferty: auto od razu dla następnej osoby.
    IF w.offered_vehicle_id IS NOT NULL AND w.offer_expires_at > now() THEN
      PERFORM public.offer_waitlist(w.offered_vehicle_id);
    END IF;
  END IF;
END;
$$;

-- Rezerwacja z listy jednym dotknięciem: auto z oferty, a bez oferty pierwsze wolne.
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
  IF w.offered_vehicle_id IS NOT NULL AND w.offer_expires_at > now() THEN
    car := w.offered_vehicle_id; -- blokada jest dla mnie; resztę sprawdzi EXCLUDE
  ELSE
    SELECT v.id INTO car
      FROM public.vehicles v
     WHERE v.is_active
       AND (w.vehicle_id IS NULL OR v.id = w.vehicle_id)
       AND public.vehicle_is_free(v.id, s, w.wanted_end)
     ORDER BY v.name
     LIMIT 1;
  END IF;
  IF car IS NULL THEN
    RAISE EXCEPTION 'waitlist: Auto przeszło do kolejnej osoby z listy albo jest już zajęte. Zostajesz na liście — damy znać przy następnym zwolnieniu.'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.reservations (vehicle_id, user_id, type, status, purpose, planned_start, planned_end)
  VALUES (car, w.user_id, 'trip', 'booked', w.purpose, s, w.wanted_end)
  RETURNING id INTO resid;
  RETURN resid;
END;
$$;

-- Uprawnienia. expire_waitlist woła aplikacja przy odświeżaniu powiadomień (jak expire_no_shows):
-- tylko porządkuje według zegara, niczego nie zmienia na życzenie użytkownika.
REVOKE EXECUTE ON FUNCTION public.waitlist_hold()                                      FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.vehicle_held(uuid, timestamptz, timestamptz, uuid)  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.vehicle_is_free(uuid, timestamptz, timestamptz)     FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.offer_waitlist(uuid)                                FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_waitlist(uuid)                               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_waitlist_hold()                             FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reservation_closes_waitlist()                       FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_waitlist()                                   FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.expire_waitlist()                                   TO authenticated;
GRANT  EXECUTE ON FUNCTION public.waitlist_hold()                                     TO authenticated;
