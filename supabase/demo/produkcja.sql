-- Dane demo dla produkcji — uruchamiane ręcznie w Supabase → SQL Editor (całość naraz).
-- Nie jest migracją (supabase db push go nie wgrywa) i nie zastępuje seed.sql:
-- lokalnie i w testach konta demo zostają na firma.pl.
--
-- Co robi:
-- 1. Usuwa konta demo @firma.pl z seeda razem z ich rezerwacjami i przejazdami.
-- 2. Zakłada konta demo na domenie firmy (jakubjaszcz.pl) z prefiksem "demo.".
--    Konta demo z wcześniejszej wersji skryptu (cepixel.com, jobiren.com) przenosi na nią,
--    razem z ich historią.
--    Prefiks jest celowy: Supabase łączy konta po adresie e-mail, więc demo na adresie
--    prawdziwej osoby oddałoby jej to konto przy logowaniu przez Google. Z tego samego
--    powodu żadne konto demo nie jest adminem. Konta nie mają hasła ani tożsamości Google.
-- 3. Listopad 16–20.11.2026: 12 wyjazdów z arkusza z zadania (ANALIZA.md), z licznikami,
--    oraz 4 nieobsłużone prośby z czatu (17 i 19.11) jako wygasłe wpisy listy oczekujących.
-- 4. Grudzień, dwa tygodnie do testowania wszystkich funkcji:
--    7–11.12 (przeszły): zakończone wyjazdy, spóźniony zwrot, wyjazd kilkudniowy,
--      anulowanie z powodem, no-show (wygasła), serwis — raport za grudzień ma dane.
--    14–18.12 (nadchodzący): zaplanowane rezerwacje z lukami; 15.12 wszystkie auta zajęte
--      cały dzień (brak wolnego auta, lista oczekujących), wyjazd kilkudniowy, serwis.
--      Żeby ten tydzień „żył” (odbiory, zwroty, spóźnienie, no-show), uruchom potem
--      supabase/demo/tydzien.sql.
--    Serwis zapisuje się na pierwsze prawdziwe konto admina; bez admina jest pomijany.
--    Rezerwacja demo, która nachodzi na istniejącą aktywną rezerwację, jest pomijana —
--    prawdziwych rezerwacji skrypt nie zmienia ani nie anuluje.
-- 5. Liczniki aut podnosi do stanu po przejazdach demo (nigdy nie obniża).
--
-- Idempotentny: drugie uruchomienie niczego nie dubluje.

BEGIN;

-- 1. Usunięcie kont demo @firma.pl -----------------------------------------------------
CREATE TEMP TABLE old_demo ON COMMIT DROP AS
  SELECT id FROM public.profiles WHERE email LIKE '%@firma.pl';

DELETE FROM public.trip_logs
 WHERE user_id IN (SELECT id FROM old_demo)
    OR reservation_id IN (SELECT id FROM public.reservations WHERE user_id IN (SELECT id FROM old_demo));
UPDATE public.reservations SET cancelled_by = NULL WHERE cancelled_by IN (SELECT id FROM old_demo);
DELETE FROM public.reservations WHERE user_id IN (SELECT id FROM old_demo);
DELETE FROM auth.users WHERE id IN (SELECT id FROM old_demo); -- profil usuwa się kaskadowo
DELETE FROM public.allowed_email_domains WHERE domain = 'firma.pl';

-- 2. Nowe konta demo ------------------------------------------------------------------
CREATE TEMP TABLE demo_users (n int, id uuid, email text, full_name text) ON COMMIT DROP;
INSERT INTO demo_users VALUES
  (1, '22222222-0000-0000-0000-000000000001', 'demo.anna@jakubjaszcz.pl',   'Anna K.'),
  (2, '22222222-0000-0000-0000-000000000002', 'demo.piotr@jakubjaszcz.pl',  'Piotr M.'),
  (4, '22222222-0000-0000-0000-000000000004', 'demo.marek@jakubjaszcz.pl',  'Marek W.'),
  (5, '22222222-0000-0000-0000-000000000005', 'demo.tomasz@jakubjaszcz.pl', 'Tomasz R.'),
  (6, '22222222-0000-0000-0000-000000000006', 'demo.ewa@jakubjaszcz.pl',    'Ewa S.'),
  (7, '22222222-0000-0000-0000-000000000007', 'demo.kasia@jakubjaszcz.pl',  'Kasia L.');

-- Trigger on_auth_user_created wpuszcza tylko dozwolone domeny: na czas skryptu dopuszczamy
-- domenę kont demo, a jeśli była dodana tylko na chwilę, usuwamy ją na końcu bloku.
CREATE TEMP TABLE had_domains ON COMMIT DROP AS SELECT domain FROM public.allowed_email_domains;
INSERT INTO public.allowed_email_domains (domain) VALUES ('jakubjaszcz.pl')
ON CONFLICT DO NOTHING;

-- Konta demo z poprzedniej wersji skryptu (te same id, inna domena): nowy adres, historia zostaje.
UPDATE auth.users u SET email = d.email, updated_at = now()
  FROM demo_users d
 WHERE u.id = d.id AND u.email <> d.email;
UPDATE public.profiles p SET email = d.email
  FROM demo_users d
 WHERE p.id = d.id AND p.email <> d.email;

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
SELECT '00000000-0000-0000-0000-000000000000', d.id, 'authenticated', 'authenticated',
       d.email, '', now(),
       '{"provider": "google", "providers": ["google"]}'::jsonb,
       jsonb_build_object('full_name', d.full_name),
       now(), now(), '', '', '', ''
  FROM demo_users d
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles p
   SET full_name = d.full_name, role = 'employee'
  FROM demo_users d
 WHERE p.id = d.id;

DELETE FROM public.allowed_email_domains
 WHERE domain NOT IN (SELECT domain FROM had_domains);

-- 3–4. Rezerwacje demo ------------------------------------------------------------------
-- Serwis wpisuje admin: pierwsze prawdziwe konto z rolą admin (bez niego serwis pomijamy).
CREATE TEMP TABLE demo_admin ON COMMIT DROP AS
  SELECT id FROM public.profiles
   WHERE role = 'admin' AND email NOT LIKE 'demo.%'
   ORDER BY created_at
   LIMIT 1;

-- user_n = 0 oznacza admina (serwis). Godziny w czasie Europe/Warsaw.
-- km_start/km_end tylko dla zakończonych wyjazdów.
CREATE TEMP TABLE demo_res ON COMMIT DROP AS
SELECT ('dddddddd-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid AS id, *
  FROM (VALUES
    -- Listopad 16–20.11 — arkusz z zadania
    (1,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'trip', 'completed', '2026-11-16 08:00', '2026-11-16 18:00', '2026-11-16 12:30', 'Klient w Tarnowie',   46130, 46300, NULL),
    (2,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, 'trip', 'completed', '2026-11-16 08:00', '2026-11-16 18:00', '2026-11-16 17:40', 'Oddział firmy',       61770, 61958, NULL),
    (3,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, 'trip', 'completed', '2026-11-16 09:00', '2026-11-16 13:00', '2026-11-16 13:10', 'Magazyn Krosno',      88670, 88840, NULL),
    (4,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 'trip', 'completed', '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 11:45', 'Hurtownia Rzeszów',   46300, 46326, NULL),
    (5,  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, 'trip', 'completed', '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 13:00', 'Klient w Tarnowie',   61958, 62128, NULL),
    (6,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 2, 'trip', 'completed', '2026-11-17 08:00', '2026-11-17 18:00', '2026-11-17 16:50', 'Oddział firmy',       88840, 89027, NULL),
    (7,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'trip', 'completed', '2026-11-18 10:00', '2026-11-18 14:00', '2026-11-18 14:20', 'Klient w Rzeszowie',  46326, 46361, NULL),
    (8,  'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, 'trip', 'completed', '2026-11-18 08:00', '2026-11-18 12:00', '2026-11-18 11:30', 'Magazyn Krosno',      89027, 89195, NULL),
    (9,  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 6, 'trip', 'completed', '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 10:30', 'Urząd w Rzeszowie',   46361, 46380, NULL),
    (10, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5, 'trip', 'completed', '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 17:55', 'Oddział firmy',       62128, 62318, NULL),
    (11, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, 'trip', 'completed', '2026-11-19 08:00', '2026-11-19 18:00', '2026-11-19 12:15', 'Hurtownia Rzeszów',   89195, 89223, NULL),
    (12, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 4, 'trip', 'completed', '2026-11-20 08:00', '2026-11-20 12:00', '2026-11-20 12:00', 'Klient w Tarnowie',   62318, 62488, NULL),

    -- Grudzień 7–11.12 — przeszły tydzień
    (101, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'trip', 'completed', '2026-12-07 08:00', '2026-12-07 12:00', '2026-12-07 11:50', 'Klient w Tarnowie',  46380, 46550, NULL),
    (102, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, 'trip', 'completed', '2026-12-07 08:00', '2026-12-07 18:00', '2026-12-07 16:30', 'Oddział firmy',      62488, 62676, NULL),
    (103, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, 'trip', 'completed', '2026-12-07 09:00', '2026-12-07 13:00', '2026-12-07 13:40', 'Magazyn Krosno',     89223, 89391, NULL), -- spóźniony zwrot
    (104, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 'trip', 'completed', '2026-12-08 08:00', '2026-12-08 10:00', '2026-12-08 09:45', 'Hurtownia Rzeszów',  46550, 46576, NULL),
    (105, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, 'trip', 'completed', '2026-12-08 10:00', '2026-12-08 14:00', '2026-12-08 13:30', 'Klient w Rzeszowie', 62676, 62711, NULL),
    (106, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 7, 'trip', 'completed', '2026-12-09 08:00', '2026-12-09 18:00', '2026-12-09 17:20', 'Urząd w Rzeszowie',  46576, 46602, NULL),
    (107, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 2, 'trip', 'completed', '2026-12-09 08:00', '2026-12-09 12:00', '2026-12-09 11:40', 'Oddział firmy',      89391, 89578, NULL),
    (108, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 1, 'trip', 'completed', '2026-12-10 08:00', '2026-12-11 18:00', '2026-12-11 16:00', 'Klient w Krakowie',  62711, 63020, NULL), -- kilkudniowy
    (109, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 4, 'trip', 'completed', '2026-12-11 08:00', '2026-12-11 12:00', '2026-12-11 12:30', 'Klient w Tarnowie',  46602, 46772, NULL),
    (110, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 6, 'trip', 'cancelled', '2026-12-10 08:00', '2026-12-10 12:00', NULL, 'Hurtownia Rzeszów', NULL, NULL, 'Spotkanie przeniesione na online'),
    (111, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 'trip', 'expired',   '2026-12-10 08:00', '2026-12-10 18:00', NULL, 'Oddział firmy',     NULL, NULL, NULL), -- no-show "na wszelki wypadek"
    (112, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 0, 'maintenance', 'booked', '2026-12-11 08:00', '2026-12-11 18:00', NULL, 'Serwis',      NULL, NULL, NULL),

    -- Grudzień 14–18.12 — nadchodzący tydzień
    (201, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'trip', 'booked', '2026-12-14 08:00', '2026-12-14 12:00', NULL, 'Klient w Tarnowie',  NULL, NULL, NULL),
    (202, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, 'trip', 'booked', '2026-12-14 08:00', '2026-12-14 18:00', NULL, 'Oddział firmy',      NULL, NULL, NULL),
    (203, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, 'trip', 'booked', '2026-12-14 09:00', '2026-12-14 13:00', NULL, 'Magazyn Krosno',     NULL, NULL, NULL),
    (204, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 'trip', 'booked', '2026-12-15 08:00', '2026-12-15 18:00', NULL, 'Hurtownia Rzeszów',  NULL, NULL, NULL), -- 15.12: wszystkie auta
    (205, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, 'trip', 'booked', '2026-12-15 08:00', '2026-12-15 18:00', NULL, 'Klient w Tarnowie',  NULL, NULL, NULL), --   zajęte cały dzień
    (206, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 7, 'trip', 'booked', '2026-12-15 08:00', '2026-12-15 18:00', NULL, 'Oddział firmy',      NULL, NULL, NULL),
    (207, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'trip', 'booked', '2026-12-16 10:00', '2026-12-16 14:00', NULL, 'Klient w Rzeszowie', NULL, NULL, NULL),
    (208, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, 'trip', 'booked', '2026-12-16 08:00', '2026-12-17 18:00', NULL, 'Klient w Krakowie',  NULL, NULL, NULL), -- kilkudniowy
    (209, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 0, 'maintenance', 'booked', '2026-12-17 08:00', '2026-12-17 18:00', NULL, 'Serwis',     NULL, NULL, NULL),
    (210, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 6, 'trip', 'booked', '2026-12-17 08:00', '2026-12-17 12:00', NULL, 'Urząd w Rzeszowie',  NULL, NULL, NULL),
    (211, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 4, 'trip', 'booked', '2026-12-18 08:00', '2026-12-18 12:00', NULL, 'Magazyn Krosno',     NULL, NULL, NULL),
    (212, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 7, 'trip', 'booked', '2026-12-18 12:00', '2026-12-18 16:00', NULL, 'Hurtownia Rzeszów',  NULL, NULL, NULL),
    (213, 'cccccccc-cccc-cccc-cccc-cccccccccccc', 5, 'trip', 'booked', '2026-12-16 12:00', '2026-12-16 18:00', NULL, 'Klient w Rzeszowie', NULL, NULL, NULL),
    (214, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, 'trip', 'booked', '2026-12-18 08:00', '2026-12-18 18:00', NULL, 'Na wszelki wypadek', NULL, NULL, NULL)
  ) AS r(n, vehicle_id, user_n, type, status, planned_start, planned_end, returned_at, purpose, km_start, km_end, cancel_reason);

-- Historyczne liczniki są niższe niż obecny stan aut — sprawdzenie przy wydaniu
-- wyłączamy tylko na czas tego skryptu (ta sama transakcja).
ALTER TABLE public.trip_logs DISABLE TRIGGER trg_trip_logs_odometer_start;

INSERT INTO public.reservations (
  id, vehicle_id, user_id, type, status, purpose,
  planned_start, planned_end, actual_start, actual_end, cancelled_by, cancel_reason
)
SELECT r.id,
       r.vehicle_id::uuid,
       CASE WHEN r.user_n = 0 THEN (SELECT id FROM demo_admin) ELSE u.id END,
       r.type, r.status, r.purpose,
       (r.planned_start || ' Europe/Warsaw')::timestamptz,
       (r.planned_end   || ' Europe/Warsaw')::timestamptz,
       CASE WHEN r.status = 'completed' THEN (r.planned_start || ' Europe/Warsaw')::timestamptz END,
       CASE WHEN r.status = 'completed' THEN (r.returned_at   || ' Europe/Warsaw')::timestamptz END,
       CASE WHEN r.status = 'cancelled' THEN u.id END,
       r.cancel_reason
  FROM demo_res r
  LEFT JOIN demo_users u ON u.n = r.user_n
 WHERE (r.user_n <> 0 OR EXISTS (SELECT 1 FROM demo_admin))
   -- Aktywna rezerwacja demo nie może wejść na istniejącą (ani jej anulować przez serwis).
   AND NOT (
     r.status = 'booked' AND EXISTS (
       SELECT 1 FROM public.reservations x
        WHERE x.vehicle_id = r.vehicle_id::uuid
          AND x.status IN ('booked', 'in_progress')
          AND tstzrange(x.planned_start, x.effective_end, '[)')
           && tstzrange((r.planned_start || ' Europe/Warsaw')::timestamptz,
                        (r.planned_end   || ' Europe/Warsaw')::timestamptz, '[)')
     )
   )
ON CONFLICT DO NOTHING;

-- Licznik końcowy od razu w INSERT: trigger przesuwający stan auta działa tylko przy UPDATE.
INSERT INTO public.trip_logs (reservation_id, user_id, vehicle_id, odometer_start_km, odometer_end_km)
SELECT x.id, x.user_id, x.vehicle_id, r.km_start, r.km_end
  FROM demo_res r
  JOIN public.reservations x ON x.id = r.id AND x.status = 'completed'
ON CONFLICT (reservation_id) DO NOTHING;

ALTER TABLE public.trip_logs ENABLE TRIGGER trg_trip_logs_odometer_start;

-- Prośby z czatu 17 i 19.11 (z zadania): nikt ich nie obsłużył, bo w arkuszu wszystkie auta
-- były zajęte. Lista oczekujących ze statusem 'expired' (termin minął bez rezerwacji).
-- Według analizy każdą dało się obsłużyć dzięki wcześniejszym zwrotom.
INSERT INTO public.waitlist (id, user_id, vehicle_id, wanted_start, wanted_end, purpose, status, created_at)
SELECT ('dddddddd-0000-0000-0002-' || lpad(c.n::text, 12, '0'))::uuid,
       u.id, NULL,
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
  JOIN demo_users u ON u.n = c.user_n
ON CONFLICT (id) DO NOTHING;

-- 5. Liczniki aut: co najmniej stan po ostatnim przejeździe demo (nigdy w dół).
UPDATE public.vehicles v
   SET current_odometer_km = m.km
  FROM (SELECT vehicle_id, max(odometer_end_km) AS km
          FROM public.trip_logs
         WHERE reservation_id IN (SELECT id FROM demo_res)
         GROUP BY vehicle_id) m
 WHERE v.id = m.vehicle_id AND v.current_odometer_km < m.km;

COMMIT;

-- Sprawdzenie (wynik pokaże się pod zapytaniem).
SELECT (SELECT count(*) FROM public.profiles WHERE email LIKE '%@firma.pl')        AS konta_firma_pl,
       (SELECT count(*) FROM public.profiles WHERE email LIKE 'demo.%')            AS konta_demo,
       (SELECT count(*) FROM public.reservations
         WHERE id::text LIKE 'dddddddd-0000-0000-0001-%')                           AS rezerwacje_demo,
       (SELECT sum(distance_km) FROM public.trip_logs t
          JOIN public.reservations r ON r.id = t.reservation_id
         WHERE r.actual_end >= '2026-11-01' AND r.actual_end < '2026-12-01')        AS km_listopad,
       (SELECT count(*) FROM public.waitlist
         WHERE id::text LIKE 'dddddddd-0000-0000-0002-%')                           AS prosby_z_czatu,
       (SELECT array_agg(current_odometer_km ORDER BY id) FROM public.vehicles)     AS liczniki_aut;
