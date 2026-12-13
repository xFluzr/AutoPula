-- TYLKO LOKALNIE (make local-up / local-reset). Nigdy nie uruchamiaj na produkcji.
-- Nie jest w config.jsonc ani w seed.sql, więc `supabase db push --include-seed` go nie wyśle.
--
-- 1. Konta demo @firma.pl dostają hasło "test1234" (logowanie przyciskami na /login).
--    Na produkcji te konta celowo nie mają hasła ani tożsamości Google — nikt się na nie nie loguje.
-- 2. Schemat dev ze scenariuszami: SELECT dev.scenario('odbior', 'anna.k@firma.pl');

\set ON_ERROR_STOP on

SELECT public.set_allowed_email_domain('firma.pl');

UPDATE auth.users
   SET encrypted_password = extensions.crypt('test1234', extensions.gen_salt('bf')),
       email_confirmed_at = coalesce(email_confirmed_at, now())
 WHERE email LIKE '%@firma.pl';

-- Tożsamość "email" jest potrzebna, żeby GoTrue przyjął logowanie hasłem.
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
  FROM auth.users u
 WHERE u.email LIKE '%@firma.pl'
ON CONFLICT (provider_id, provider) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Scenariusze testowe. Ustawiają "teraz" niezależnie od dnia tygodnia
-- (na czas wstawienia wyłączają regułę 8–18), więc działają też w weekend i wieczorem.
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS dev;

CREATE OR REPLACE FUNCTION dev.user_id(p_email text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE uid uuid;
BEGIN
  SELECT id INTO uid FROM public.profiles WHERE email = p_email;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Nie ma użytkownika %', p_email;
  END IF;
  RETURN uid;
END;
$$;

-- Pierwsze auto wolne w przedziale [s, e).
CREATE OR REPLACE FUNCTION dev.free_vehicle(s timestamptz, e timestamptz) RETURNS uuid
LANGUAGE sql AS $$
  SELECT v.id FROM public.vehicles v
   WHERE v.is_active
     AND NOT EXISTS (
       SELECT 1 FROM public.reservations r
        WHERE r.vehicle_id = v.id
          AND r.status IN ('booked', 'in_progress')
          AND tstzrange(r.planned_start, r.effective_end, '[)') && tstzrange(s, e, '[)'))
   ORDER BY v.name
   LIMIT 1
$$;

-- Wstawia rezerwację (opcjonalnie od razu odebraną) z pominięciem reguły 8–18.
CREATE OR REPLACE FUNCTION dev.book(
  p_user uuid, p_start timestamptz, p_end timestamptz, p_purpose text,
  p_picked_up boolean DEFAULT false, p_vehicle uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  vid uuid := coalesce(p_vehicle, dev.free_vehicle(p_start, greatest(p_end, now())));
  rid uuid;
BEGIN
  IF vid IS NULL THEN
    RAISE EXCEPTION 'Brak wolnego auta w tym czasie. Wyczyść dane: make local-reset';
  END IF;
  ALTER TABLE public.reservations DISABLE TRIGGER trg_reservations_trip_hours;
  INSERT INTO public.reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
  VALUES (vid, p_user, p_purpose, p_start, p_end)
  RETURNING id INTO rid;
  IF p_picked_up THEN
    INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km)
    SELECT rid, p_user, vid, current_odometer_km FROM public.vehicles WHERE id = vid;
    UPDATE public.reservations SET status = 'in_progress', actual_start = p_start WHERE id = rid;
  END IF;
  ALTER TABLE public.reservations ENABLE TRIGGER trg_reservations_trip_hours;
  RETURN rid;
END;
$$;

CREATE OR REPLACE FUNCTION dev.scenario(p_name text, p_email text DEFAULT 'anna.k@firma.pl')
RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  me uuid := dev.user_id(p_email);
  t timestamptz := date_trunc('minute', now());
  rid uuid;
  vid uuid;
  next_day date;
  slot timestamptz;
BEGIN
  CASE p_name
  WHEN 'odbior' THEN
    PERFORM dev.book(me, t, t + interval '2 hours', 'Klient w Tarnowie');
    RETURN 'Rezerwacja od teraz na 2 h → karta "Do odbioru": przepustka, potem licznik.';

  WHEN 'w-trasie' THEN
    PERFORM dev.book(me, t - interval '1 hour', t + interval '1 hour', 'Oddział firmy', true);
    RETURN 'Auto odebrane godzinę temu → karta "W trasie": zwrot z licznikiem, przedłużenie.';

  WHEN 'spoznienie' THEN
    rid := dev.book(me, t - interval '2 hours', t - interval '20 minutes', 'Magazyn Krosno', true);
    SELECT vehicle_id INTO vid FROM public.reservations WHERE id = rid;
    PERFORM dev.book(dev.user_id('piotr.m@firma.pl'), t - interval '10 minutes', t + interval '2 hours',
                     'Oddział firmy', false, vid);
    RETURN 'Zwrot spóźniony o 20 min, a Piotr M. czeka na to auto → "Spóźniony zwrot", przedłużenie odrzucone.';

  WHEN 'noshow' THEN
    PERFORM dev.book(me, t - interval '35 minutes', t + interval '1 hour', 'Hurtownia Rzeszów');
    RETURN 'Rezerwacja sprzed 35 min bez odbioru → po odświeżeniu "Nieodebrana", auto wraca do puli.';

  WHEN 'zajete' THEN
    PERFORM dev.book(dev.user_id('piotr.m@firma.pl'), t - interval '30 minutes', t + interval '3 hours', 'Oddział firmy', true);
    PERFORM dev.book(dev.user_id('marek.w@firma.pl'), t - interval '30 minutes', t + interval '2 hours', 'Magazyn Krosno', true);
    PERFORM dev.book(dev.user_id('ewa.s@firma.pl'), t - interval '30 minutes', t + interval '4 hours', 'Klient w Tarnowie', true);
    RETURN 'Wszystkie wolne auta zajęte przez innych → w rezerwacji widać "Zajęte HH:MM–HH:MM".';

  WHEN 'jutro' THEN
    -- Pierwsze wolne 2 h od najbliższego dnia roboczego (seed ma zajęty tydzień 14–18.12).
    next_day := (now() AT TIME ZONE 'Europe/Warsaw')::date;
    FOR i IN 1..14 LOOP
      next_day := next_day + 1;
      CONTINUE WHEN extract(isodow FROM next_day) > 5;
      FOR h IN 8..16 LOOP
        slot := (next_day + make_time(h, 0, 0)) AT TIME ZONE 'Europe/Warsaw';
        IF dev.free_vehicle(slot, slot + interval '2 hours') IS NOT NULL THEN
          PERFORM dev.book(me, slot, slot + interval '2 hours', 'Urząd w Rzeszowie');
          RETURN format('Rezerwacja %s %s:00–%s:00 → "Zaplanowana", odbiór zablokowany do 15 min przed startem.',
                        to_char(next_day, 'DD.MM'), h, h + 2);
        END IF;
      END LOOP;
    END LOOP;
    RAISE EXCEPTION 'Brak wolnego auta w najbliższych 2 tygodniach. Wyczyść dane: make local-reset';

  ELSE
    RAISE EXCEPTION 'Nieznany scenariusz %. Dostępne: odbior, w-trasie, spoznienie, noshow, zajete, jutro', p_name;
  END CASE;
END;
$$;
