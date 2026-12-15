-- Jedna osoba = jedno auto w danym czasie.
--
-- Dotąd EXCLUDE (0001) pilnował tylko auta: ta sama osoba mogła zarezerwować wszystkie trzy
-- auta na tę samą godzinę i zablokować flotę. Teraz nowy wyjazd, zmiana terminu i przedłużenie
-- są odrzucane, gdy nachodzą na inny aktywny wyjazd tej osoby. Styk (10–12 i 12–14) jest
-- dozwolony. Serwis nie podlega regule: admin może oddać do serwisu kilka aut naraz.
--
-- Trigger zamiast drugiego EXCLUDE (user_id): constraint sprawdza też istniejące dane, więc
-- jedna podwójna rezerwacja na produkcji zatrzymałaby wdrożenie. Wyścig dwóch równoczesnych
-- zapisów tej samej osoby zamyka blokada jej wiersza w profiles: drugi czeka na pierwszy.
-- Istniejące podwójne rezerwacje zostają: można je odebrać, skrócić, oddać i anulować.
--
-- Lista oczekujących: nie można czekać na auto w czasie własnego wyjazdu, bo oferta blokowałaby
-- auto innym na 10 min, a tej osobie i tak nie wolno by było go wziąć.
-- Idempotentna.

-- Aktywny wyjazd osoby nachodzący na [p_start, p_end), bez p_except. Pomija no-show, których
-- nikt jeszcze nie wygasił.
CREATE OR REPLACE FUNCTION public.user_trip_conflict(
  p_user_id uuid, p_start timestamptz, p_end timestamptz, p_except uuid DEFAULT NULL)
RETURNS public.reservations
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT * FROM public.reservations r
   WHERE r.user_id = p_user_id
     AND r.type = 'trip'
     AND (r.status = 'in_progress'
          OR (r.status = 'booked' AND r.planned_start + public.no_show_grace() >= now()))
     AND r.id IS DISTINCT FROM p_except
     AND r.planned_start < p_end AND r.effective_end > p_start
   ORDER BY r.planned_start
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.user_trip_conflict_message(c public.reservations)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT format('W tym czasie jest już rezerwacja tej osoby: %s, %s–%s. Jedna osoba może mieć jedno auto naraz.',
                v.name,
                to_char(c.planned_start AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'),
                to_char(c.effective_end AT TIME ZONE 'Europe/Warsaw', 'DD.MM HH24:MI'))
    FROM public.vehicles v WHERE v.id = c.vehicle_id;
$$;

CREATE OR REPLACE FUNCTION public.enforce_one_car_per_person()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c public.reservations%ROWTYPE;
BEGIN
  IF NEW.type <> 'trip' OR NEW.status NOT IN ('booked', 'in_progress') OR NEW.planned_end <= NEW.planned_start THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.type = 'trip' AND OLD.status IN ('booked', 'in_progress')
     AND NEW.user_id = OLD.user_id
     AND NEW.planned_start >= OLD.planned_start AND NEW.planned_end <= OLD.planned_end THEN
    RETURN NEW; -- bez nowego czasu: odbiór, skrócenie, zamiana auta przy spóźnieniu (0021)
  END IF;

  -- NO KEY UPDATE: czekają na siebie tylko zapisy tej samej osoby, nie klucze obce.
  PERFORM 1 FROM public.profiles WHERE id = NEW.user_id FOR NO KEY UPDATE;
  c := public.user_trip_conflict(NEW.user_id, NEW.planned_start, NEW.planned_end, NEW.id);
  IF c.id IS NOT NULL THEN
    RAISE EXCEPTION 'one_car: %', public.user_trip_conflict_message(c) USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_one_car ON public.reservations;
CREATE TRIGGER trg_reservations_one_car
  BEFORE INSERT OR UPDATE OF user_id, planned_start, planned_end, type, status ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_one_car_per_person();

CREATE OR REPLACE FUNCTION public.enforce_waitlist_one_car()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c public.reservations%ROWTYPE;
BEGIN
  IF NEW.status <> 'waiting' THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = NEW.user_id FOR NO KEY UPDATE;
  c := public.user_trip_conflict(NEW.user_id, NEW.wanted_start, NEW.wanted_end);
  IF c.id IS NOT NULL THEN
    RAISE EXCEPTION 'one_car: %', public.user_trip_conflict_message(c) USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_waitlist_one_car ON public.waitlist;
CREATE TRIGGER trg_waitlist_one_car
  BEFORE INSERT ON public.waitlist
  FOR EACH ROW EXECUTE FUNCTION public.enforce_waitlist_one_car();

REVOKE EXECUTE ON FUNCTION public.user_trip_conflict(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.user_trip_conflict_message(public.reservations)          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_one_car_per_person()                              FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_waitlist_one_car()                                FROM PUBLIC, anon, authenticated;
