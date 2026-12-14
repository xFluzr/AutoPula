-- Spóźniony zwrot: następna osoba dostaje inne auto albo jasną informację, że musi czekać.
--
-- Dotąd: Piotr ma Octavię do 12:00 i wraca o 12:40; Anna ma ją od 12:00. Rezerwacja
-- Piotra liczy się do planowanego końca (effective_end), więc o 12:00 auto „wyglądało” na
-- wolne, a Anna mogła je „odebrać”, choć stało jeszcze u klienta. Wiedział o tym tylko Piotr.
--
-- Teraz, gdy Anna naciska „Odbierz” (prepare_pickup, przed wpisaniem licznika — licznik
-- dotyczy konkretnego auta):
--   1. auto na miejscu → odbiór jak dotąd;
--   2. auto w trasie, inne wolne na cały jej termin → system sam przenosi rezerwację
--      (pracownik nie wybiera) i podaje, które auto wziąć;
--   3. żadnego wolnego → odbiór zablokowany z informacją, kto i do kiedy miał auto;
--      powiadomienie dostaje spóźniony („ktoś czeka — oddaj auto”) i admini.
-- Gdy spóźniony odda auto, czekający na nie dostaje powiadomienie „Auto wróciło”.
-- pickup_vehicle dodatkowo odrzuca odbiór auta, które jest w trasie (gdyby ktoś pominął krok 1).
-- Auto spóźnione nie jest też oferowane z listy oczekujących ani ogłaszane jako wolne przez
-- najbliższe 2 h (nie wiadomo, kiedy wróci). Idempotentna.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('slot_free', 'vehicle_freed', 'late_return', 'vehicle_back'));
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS reservation_id uuid NULL REFERENCES public.reservations(id) ON DELETE CASCADE;

-- Ile z góry nie obiecujemy auta, które jest spóźnione (nie wiemy, kiedy wróci).
CREATE OR REPLACE FUNCTION public.late_return_horizon()
RETURNS interval
LANGUAGE sql
IMMUTABLE
AS $$ SELECT interval '2 hours' $$;

-- Wyjazd tego auta, który trwa po planowanym końcu (NULL = auto nie jest spóźnione).
CREATE OR REPLACE FUNCTION public.late_trip(p_vehicle_id uuid)
RETURNS public.reservations
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT * FROM public.reservations
   WHERE vehicle_id = p_vehicle_id AND status = 'in_progress' AND planned_end <= now()
   ORDER BY planned_end
   LIMIT 1;
$$;

-- Wolne = aktywne, bez rezerwacji, bez cudzej oferty z listy (0020) i — w najbliższych
-- 2 h — nie w spóźnionej trasie.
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
     AND NOT public.vehicle_held(p_vehicle_id, p_start, p_end, NULL)
     AND NOT (
       p_start < now() + public.late_return_horizon()
       AND (public.late_trip(p_vehicle_id)).id IS NOT NULL
     );
$$;

-- Krok przed odbiorem: sprawdza, czy auto jest na miejscu; jeśli nie — przenosi albo blokuje.
-- Zwraca {status: ok | moved | blocked, ...}. Nie rzuca wyjątku przy blokadzie, żeby
-- powiadomienia dla spóźnionego i adminów zostały zapisane.
CREATE OR REPLACE FUNCTION public.prepare_pickup(p_reservation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r     public.reservations%ROWTYPE;
  late  public.reservations%ROWTYPE;
  car   public.vehicles%ROWTYPE;
  other public.vehicles%ROWTYPE;
  who   text;
  until_txt text;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono rezerwacji.' USING ERRCODE = 'no_data_found';
  END IF;
  IF r.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Brak uprawnień do tej rezerwacji.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF r.type <> 'trip' OR r.status <> 'booked' THEN
    RETURN jsonb_build_object('status', 'ok'); -- resztę reguł sprawdzi pickup_vehicle
  END IF;

  SELECT * INTO late FROM public.reservations
   WHERE vehicle_id = r.vehicle_id AND status = 'in_progress' AND id <> r.id
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ok');
  END IF;

  SELECT * INTO car FROM public.vehicles WHERE id = r.vehicle_id;

  -- Odbiór przed czasem, a poprzedni kierowca ma jeszcze czas na zwrot: to nie spóźnienie.
  IF late.planned_end > now() THEN
    RETURN jsonb_build_object(
      'status', 'wait',
      'message', format('%s jest jeszcze w trasie — zwrot planowo o %s. Spróbuj po tej godzinie.',
                        car.name, to_char(late.planned_end AT TIME ZONE 'Europe/Warsaw', 'HH24:MI')));
  END IF;

  -- Inne auto wolne na cały termin (bez spóźnionych i cudzych ofert) — wybiera system.
  SELECT v.* INTO other
    FROM public.vehicles v
   WHERE v.is_active AND v.id <> r.vehicle_id
     AND public.vehicle_is_free(v.id, r.planned_start, r.planned_end)
   ORDER BY v.name
   LIMIT 1;
  IF FOUND THEN
    UPDATE public.reservations SET vehicle_id = other.id WHERE id = r.id;
    RETURN jsonb_build_object(
      'status', 'moved',
      'from_vehicle', car.name,
      'vehicle_id', other.id,
      'vehicle_name', other.name,
      'plate_number', other.plate_number);
  END IF;

  SELECT full_name INTO who FROM public.profiles WHERE id = late.user_id;
  until_txt := to_char(late.planned_end AT TIME ZONE 'Europe/Warsaw', 'HH24:MI');

  -- Powiadomienia raz na 15 min na rezerwację (Anna może naciskać „Odbierz” kilka razy).
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications n
     WHERE n.reservation_id = r.id AND n.kind = 'late_return'
       AND n.created_at > now() - interval '15 minutes'
  ) THEN
    INSERT INTO public.notifications (user_id, kind, title, body, vehicle_id, reservation_id)
    SELECT p.id, 'late_return', t.title, t.body, car.id, r.id
      FROM public.profiles p
      CROSS JOIN LATERAL (
        SELECT
          CASE WHEN p.id = late.user_id
               THEN format('Ktoś czeka na %s — oddaj auto', car.name)
               ELSE format('Spóźniony zwrot: %s', car.name) END AS title,
          CASE WHEN p.id = late.user_id
               THEN format('Zwrot był planowany na %s, a od tej godziny auto ma kolejną rezerwację. Wróć i naciśnij „Zwróć auto”.', until_txt)
               ELSE format('%s miał(a) oddać auto o %s. Nie ma innego wolnego auta dla kolejnej rezerwacji.', who, until_txt) END AS body
      ) t
     WHERE p.id = late.user_id
        OR (p.role = 'admin' AND p.id IS DISTINCT FROM r.user_id);
  END IF;

  RETURN jsonb_build_object(
    'status', 'blocked',
    'message', format('%s jeszcze nie wróciło (%s, planowo do %s), a innego wolnego auta nie ma. Damy znać, gdy wróci — spóźniony i administrator już wiedzą.',
                      car.name, who, until_txt));
END;
$$;

-- Odbiór: jak w 0010 + nie można odebrać auta, które jest w trasie.
CREATE OR REPLACE FUNCTION public.pickup_vehicle(p_reservation_id uuid, p_odometer_start_km integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reservations%ROWTYPE;
  late public.reservations%ROWTYPE;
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
  SELECT * INTO late FROM public.reservations
   WHERE vehicle_id = r.vehicle_id AND status = 'in_progress' AND id <> r.id
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'late_return: To auto jeszcze nie wróciło z poprzedniego wyjazdu (planowo do %).',
      to_char(late.planned_end AT TIME ZONE 'Europe/Warsaw', 'HH24:MI')
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km)
  VALUES (r.id, r.user_id, r.vehicle_id, p_odometer_start_km);

  UPDATE public.reservations
     SET status = 'in_progress', actual_start = now()
   WHERE id = r.id;
END;
$$;

-- Spóźnione auto wróciło → osoba, która na nie czekała, dowiaduje się od razu.
CREATE OR REPLACE FUNCTION public.late_return_back_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  car public.vehicles%ROWTYPE;
BEGIN
  IF OLD.status <> 'in_progress' OR NEW.status = 'in_progress' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO car FROM public.vehicles WHERE id = NEW.vehicle_id;
  INSERT INTO public.notifications (user_id, kind, title, body, vehicle_id, reservation_id)
  SELECT DISTINCT ON (n.reservation_id) r.user_id, 'vehicle_back',
         format('%s wróciło — możesz odebrać', car.name),
         'Auto jest już na miejscu. Otwórz aplikację i naciśnij „Odbierz”.',
         car.id, r.id
    FROM public.notifications n
    JOIN public.reservations r ON r.id = n.reservation_id
   WHERE n.kind = 'late_return'
     AND n.vehicle_id = NEW.vehicle_id
     AND r.vehicle_id = NEW.vehicle_id
     AND r.status = 'booked'
     AND n.created_at > now() - interval '1 day';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_late_return_back ON public.reservations;
CREATE TRIGGER trg_reservations_late_return_back
  AFTER UPDATE OF status ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.late_return_back_notify();

REVOKE EXECUTE ON FUNCTION public.late_return_horizon()            FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.late_trip(uuid)                  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.vehicle_is_free(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.late_return_back_notify()        FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prepare_pickup(uuid)             FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.prepare_pickup(uuid)             TO authenticated;
GRANT  EXECUTE ON FUNCTION public.late_return_horizon()            TO authenticated;
