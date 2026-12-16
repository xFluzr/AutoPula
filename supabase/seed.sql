-- Dane przykładowe: konta demo, flota, historia tygodnia 16–20.11.2026 z ANALIZA.md
-- i zaplanowany tydzień 14–18.12.2026 o tym samym układzie.
-- Idempotentne: ponowne uruchomienie niczego nie dubluje ani nie zmienia.
--
-- Konta @firma.pl są wyłącznie historyczne (rezerwacje, raporty). Nikt się na nie nie loguje:
-- nie mają hasła (encrypted_password = '') ani tożsamości Google w auth.identities.
-- Prawdziwi użytkownicy logują się przez Google; profil zakłada trigger on_auth_user_created.
-- Siebie nadajesz adminem po pierwszym logowaniu:
--   UPDATE public.profiles SET role = 'admin' WHERE email = 'ty@twojadomena.pl';

-- ---------------------------------------------------------------------------
-- 1. Konta demo (auth.users → profil przez trigger on_auth_user_created)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  -- Trigger wpuszcza tylko dozwolone domeny; firma.pl dopuszczamy na czas seeda.
  had_domain boolean := EXISTS (
    SELECT 1 FROM public.allowed_email_domains WHERE domain = 'firma.pl'
  );
BEGIN
  INSERT INTO public.allowed_email_domains (domain) VALUES ('firma.pl') ON CONFLICT DO NOTHING;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  SELECT
    '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
    u.email, '', now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    jsonb_build_object('full_name', u.full_name),
    now(), now(), '', '', '', ''
  FROM (VALUES
    ('11111111-0000-0000-0000-000000000001'::uuid, 'anna.k@firma.pl',   'Anna K.'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'piotr.m@firma.pl',  'Piotr M.'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'admin@firma.pl',    'Admin Biura'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'marek.w@firma.pl',  'Marek W.'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'tomasz.r@firma.pl', 'Tomasz R.'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'ewa.s@firma.pl',    'Ewa S.'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'kasia.l@firma.pl',  'Kasia L.')
  ) AS u(id, email, full_name)
  ON CONFLICT (id) DO NOTHING;

  IF NOT had_domain THEN
    DELETE FROM public.allowed_email_domains WHERE domain = 'firma.pl';
  END IF;
END;
$$;

UPDATE public.profiles SET role = 'admin'
 WHERE id = '11111111-0000-0000-0000-000000000003' AND role <> 'admin';

-- ---------------------------------------------------------------------------
-- 2. Flota: stan licznika sprzed tygodnia 16–20.11 (historia niżej doprowadzi go do bieżącego)
-- ---------------------------------------------------------------------------
INSERT INTO public.companies (id, name) VALUES
  ('eeeeeeee-0000-0000-0000-000000000001', 'Firma Rzeszów'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'Firma Krosno')
ON CONFLICT DO NOTHING;

-- in_fleet_since NULL: auta są we flocie „od zawsze”, inaczej raport za listopad nie miałby pojemności.
INSERT INTO public.vehicles (id, name, plate_number, current_odometer_km, is_active, company_id, in_fleet_since) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Škoda Octavia',  'RZE 1A2B', 46130, true, 'eeeeeeee-0000-0000-0000-000000000001', NULL),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Toyota Corolla', 'RZE 3C4D', 61770, true, 'eeeeeeee-0000-0000-0000-000000000001', NULL),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'VW Transporter', 'RZE 5E6F', 88670, true, 'eeeeeeee-0000-0000-0000-000000000002', NULL)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Historia: 12 wyjazdów z arkusza + faktyczne zwroty z portierni
--    Wydanie i zwrot przechodzą przez te same triggery licznika co w aplikacji.
--    Pomijana, gdy już jest albo gdy auta mają inny stan licznika (baza produkcyjna z danymi).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.reservations WHERE id = 'dddddddd-0000-0000-0000-000000000001') THEN
    RETURN;
  END IF;
  IF (SELECT array_agg(current_odometer_km ORDER BY id) FROM public.vehicles
       WHERE id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
                    'cccccccc-cccc-cccc-cccc-cccccccccccc'))
     IS DISTINCT FROM ARRAY[46130, 61770, 88670] THEN
    RAISE NOTICE 'Seed: pomijam historię 16–20.11 — liczniki aut różnią się od stanu początkowego.';
    RETURN;
  END IF;

  FOR t IN
    SELECT * FROM (VALUES
      (1,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, '2026-11-16 08:00', '2026-11-16 18:00', '2026-11-16 12:30', 'Klient w Tarnowie',   46130, 46300),
      (2,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, '2026-11-16 08:00', '2026-11-16 18:00', '2026-11-16 17:40', 'Oddział firmy',       61770, 61958),
      (3,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, '2026-11-16 09:00', '2026-11-16 13:00', '2026-11-16 13:10', 'Magazyn Krosno',      88670, 88840),
      (4,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 11:45', 'Hurtownia Rzeszów',   46300, 46326),
      (5,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 13:00', 'Klient w Tarnowie',   61958, 62128),
      (6,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 2, '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 16:50', 'Oddział firmy',       88840, 89027),
      (7,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, '2026-11-18 10:00', '2026-11-18 14:00', '2026-11-18 14:20', 'Klient w Rzeszowie',  46326, 46361),
      (8,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, '2026-11-18 08:00', '2026-11-18 12:00', '2026-11-18 11:30', 'Magazyn Krosno',      89027, 89195),
      (9,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 6, '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 10:30', 'Urząd w Rzeszowie',   46361, 46380),
      (10, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5, '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 17:55', 'Oddział firmy',       62128, 62318),
      (11, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 12:15', 'Hurtownia Rzeszów',   89195, 89223),
      (12, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 4, '2026-11-20 08:00', '2026-11-20 12:00', '2026-11-20 12:00', 'Klient w Tarnowie',   62318, 62488)
    ) AS h(n, vehicle_id, user_n, planned_start, planned_end, returned_at, purpose, km_start, km_end)
    ORDER BY n
  LOOP
    INSERT INTO public.reservations (
      id, vehicle_id, user_id, type, status, purpose,
      planned_start, planned_end, actual_start, actual_end
    ) VALUES (
      ('dddddddd-0000-0000-0000-' || lpad(t.n::text, 12, '0'))::uuid,
      t.vehicle_id::uuid,
      ('11111111-0000-0000-0000-' || lpad(t.user_n::text, 12, '0'))::uuid,
      'trip', 'completed', t.purpose,
      (t.planned_start || ' Europe/Warsaw')::timestamptz,
      (t.planned_end   || ' Europe/Warsaw')::timestamptz,
      (t.planned_start || ' Europe/Warsaw')::timestamptz,
      (t.returned_at   || ' Europe/Warsaw')::timestamptz
    );

    INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km)
    VALUES (
      ('dddddddd-0000-0000-0000-' || lpad(t.n::text, 12, '0'))::uuid,
      ('11111111-0000-0000-0000-' || lpad(t.user_n::text, 12, '0'))::uuid,
      t.vehicle_id::uuid,
      t.km_start
    );

    -- Zwrot: trigger przesuwa licznik auta na stan końcowy.
    UPDATE public.trip_logs SET odometer_end_km = t.km_end
     WHERE reservation_id = ('dddddddd-0000-0000-0000-' || lpad(t.n::text, 12, '0'))::uuid;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Tydzień 14–18.12.2026: zaplanowane rezerwacje (status 'booked') o takim samym
--    układzie jak 16–20.11 — te same osoby, auta, cele i godziny, łącznie z rezerwacjami
--    na cały dzień "na wszelki wypadek". Służą do pokazania przepustki, odbioru i
--    wygasania no-show w aplikacji. Bez liczników: wpisuje się je przy odbiorze.
--    Pomijane, gdy już są.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.reservations WHERE id = 'eeeeeeee-0000-0000-0000-000000000001') THEN
    RETURN;
  END IF;

  INSERT INTO public.reservations (id, vehicle_id, user_id, type, status, purpose, planned_start, planned_end)
  SELECT
    ('eeeeeeee-0000-0000-0000-' || lpad(p.n::text, 12, '0'))::uuid,
    p.vehicle_id::uuid,
    ('11111111-0000-0000-0000-' || lpad(p.user_n::text, 12, '0'))::uuid,
    'trip', 'booked', p.purpose,
    (p.planned_start || ' Europe/Warsaw')::timestamptz,
    (p.planned_end   || ' Europe/Warsaw')::timestamptz
  FROM (VALUES
    (1,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, '2026-12-14 08:00', '2026-12-14 18:00', 'Klient w Tarnowie'),
    (2,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, '2026-12-14 08:00', '2026-12-14 18:00', 'Oddział firmy'),
    (3,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, '2026-12-14 09:00', '2026-12-14 13:00', 'Magazyn Krosno'),
    (4,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, '2026-12-15 08:00', '2026-12-15 18:00', 'Hurtownia Rzeszów'),
    (5,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, '2026-12-15 08:00', '2026-12-15 18:00', 'Klient w Tarnowie'),
    (6,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 2, '2026-12-15 08:00', '2026-12-15 18:00', 'Oddział firmy'),
    (7,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, '2026-12-16 10:00', '2026-12-16 14:00', 'Klient w Rzeszowie'),
    (8,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, '2026-12-16 08:00', '2026-12-16 12:00', 'Magazyn Krosno'),
    (9,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 6, '2026-12-17 08:00', '2026-12-17 18:00', 'Urząd w Rzeszowie'),
    (10, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5, '2026-12-17 08:00', '2026-12-17 18:00', 'Oddział firmy'),
    (11, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, '2026-12-17 08:00', '2026-12-17 18:00', 'Hurtownia Rzeszów'),
    (12, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 4, '2026-12-18 08:00', '2026-12-18 12:00', 'Klient w Tarnowie')
  ) AS p(n, vehicle_id, user_n, planned_start, planned_end, purpose);
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Prośby z czatu 17 i 19.11 (z zadania): nikt ich nie obsłużył, bo w arkuszu
--    wszystkie auta były zajęte. Zapisane jako lista oczekujących ze statusem 'expired'
--    (termin minął bez rezerwacji). Według analizy każdą dało się obsłużyć: Octavia
--    wolna 17.11 od 11:45 i 19.11 od 10:30, Corolla 17.11 od 13:00, Transporter 19.11
--    od 12:15 — dziś aplikacja wysłałaby powiadomienie przy wcześniejszym zwrocie.
-- ---------------------------------------------------------------------------
INSERT INTO public.waitlist (id, user_id, vehicle_id, wanted_start, wanted_end, purpose, status, created_at)
SELECT ('dddddddd-0000-0000-0002-' || lpad(c.n::text, 12, '0'))::uuid,
       ('11111111-0000-0000-0000-' || lpad(c.user_n::text, 12, '0'))::uuid,
       NULL,
       (c.wanted_start || ' Europe/Warsaw')::timestamptz,
       (c.wanted_end   || ' Europe/Warsaw')::timestamptz,
       c.purpose, 'expired',
       (c.asked_at     || ' Europe/Warsaw')::timestamptz
  FROM (VALUES
    (1, 4, '2026-11-17 13:00', '2026-11-17 16:00', 'Magazyn Krosno',     '2026-11-17 09:00'),
    (2, 1, '2026-11-17 14:00', '2026-11-17 17:00', 'Klient w Rzeszowie', '2026-11-17 09:00'),
    (3, 2, '2026-11-19 11:00', '2026-11-19 17:00', 'Oddział firmy',      '2026-11-19 09:00'),
    (4, 7, '2026-11-19 13:00', '2026-11-19 15:00', 'Klient w Rzeszowie', '2026-11-19 09:00')
  ) AS c(n, user_n, wanted_start, wanted_end, purpose, asked_at)
ON CONFLICT (id) DO NOTHING;
