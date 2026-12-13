-- „Żywy” tydzień demo 14–18.12.2026 — uruchamiany ręcznie w Supabase → SQL Editor, PO
-- supabase/demo/produkcja.sql (korzysta z jego rezerwacji demo). Nie jest migracją.
--
-- Konta demo nie odbierają aut same, więc bez tego skryptu każda ich rezerwacja po 30 min
-- wygasa jako „nieodebrana”, a raport tego tygodnia jest pusty. Tu konta demo odbierają,
-- zwracają i anulują według planu — przez te same funkcje co aplikacja (pickup_vehicle,
-- return_vehicle, cancel_reservation), więc działają wszystkie reguły, historia zmian
-- i powiadomienia listy oczekujących (np. wcześniejszy zwrot 15.12 zwalnia auto).
--
-- demo.tick() wykonuje zaległe kroki planu i wygasza no-show. Uruchamia go pg_cron co 5 min
-- (skrypt włącza rozszerzenie i zakłada zadanie „autopula-demo-tydzien”, które samo się
-- usuwa po 19.12). Bez pg_cron: SELECT demo.tick(); ręcznie albo przed testem.
-- Krok, którego nie da się wykonać (np. sprawdzający anulował tę rezerwację), jest
-- oznaczany błędem i pomijany — prawdziwych rezerwacji plan nie dotyka.
--
-- Idempotentny. Wyłączenie: SELECT cron.unschedule('autopula-demo-tydzien');
-- Stan: SELECT * FROM demo.plan ORDER BY at;

BEGIN;

CREATE SCHEMA IF NOT EXISTS demo;
REVOKE ALL ON SCHEMA demo FROM PUBLIC;

CREATE TABLE IF NOT EXISTS demo.plan (
  reservation_id uuid NOT NULL,
  action         text NOT NULL CHECK (action IN ('pickup', 'return', 'cancel')),
  at             timestamptz NOT NULL,
  distance_km    integer,          -- dla 'return': km przejechane od odbioru
  reason         text,             -- dla 'cancel'
  done_at        timestamptz,
  error          text,
  PRIMARY KEY (reservation_id, action)
);

-- Plan (czas Europe/Warsaw). Rezerwacje 201–214 z produkcja.sql.
INSERT INTO demo.plan (reservation_id, action, at, distance_km, reason)
SELECT ('dddddddd-0000-0000-0001-' || lpad(p.n::text, 12, '0'))::uuid,
       p.action, (p.at || ' Europe/Warsaw')::timestamptz, p.km, p.reason
  FROM (VALUES
    -- pn 14.12
    (201, 'pickup', '2026-12-14 08:00', NULL, NULL),
    (201, 'return', '2026-12-14 11:40', 170,  NULL),
    (202, 'pickup', '2026-12-14 08:05', NULL, NULL),
    (202, 'return', '2026-12-14 13:10', 188,  NULL),   -- całodniowa, zwrot wcześniej: pusta blokada
    (203, 'pickup', '2026-12-14 09:00', NULL, NULL),
    (203, 'return', '2026-12-14 13:35', 168,  NULL),   -- spóźniony zwrot (plan do 13:00)
    -- wt 15.12 — wszystkie auta zajęte od rana; wcześniejsze zwroty zwalniają je dla listy oczekujących
    (204, 'pickup', '2026-12-15 08:00', NULL, NULL),
    (204, 'return', '2026-12-15 11:45', 26,   NULL),
    (205, 'pickup', '2026-12-15 08:10', NULL, NULL),
    (205, 'return', '2026-12-15 13:00', 170,  NULL),
    (206, 'pickup', '2026-12-15 08:00', NULL, NULL),
    (206, 'return', '2026-12-15 16:50', 187,  NULL),
    -- śr 16.12 — 207 bez odbioru: wygaśnie jako no-show o 10:30
    (208, 'pickup', '2026-12-16 08:00', NULL, NULL),
    (208, 'return', '2026-12-17 17:30', 412,  NULL),   -- wyjazd kilkudniowy śr–czw
    (213, 'pickup', '2026-12-16 12:00', NULL, NULL),
    (213, 'return', '2026-12-16 15:40', 35,   NULL),
    -- czw 17.12 — Transporter w serwisie (209)
    (210, 'pickup', '2026-12-17 08:00', NULL, NULL),
    (210, 'return', '2026-12-17 12:20', 35,   NULL),   -- spóźniony zwrot (plan do 12:00)
    (212, 'cancel', '2026-12-17 15:00', NULL, 'Spotkanie przeniesione na przyszły tydzień'),
    -- pt 18.12
    (211, 'pickup', '2026-12-18 08:00', NULL, NULL),
    (211, 'return', '2026-12-18 11:30', 168,  NULL),
    (214, 'pickup', '2026-12-18 08:00', NULL, NULL),
    (214, 'return', '2026-12-18 10:30', 26,   NULL)    -- „na wszelki wypadek”, zwrot po 2,5 h
  ) AS p(n, action, at, km, reason)
  -- Tylko rezerwacje, które produkcja.sql faktycznie założył (kolidujące z prawdziwymi pominął).
 WHERE EXISTS (
   SELECT 1 FROM public.reservations r
    WHERE r.id = ('dddddddd-0000-0000-0001-' || lpad(p.n::text, 12, '0'))::uuid
 )
ON CONFLICT (reservation_id, action) DO NOTHING;

CREATE OR REPLACE FUNCTION demo.tick()
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  p     record;
  done  integer := 0;
BEGIN
  PERFORM public.expire_no_shows();

  FOR p IN
    SELECT d.*, r.user_id, r.vehicle_id
      FROM demo.plan d
      JOIN public.reservations r ON r.id = d.reservation_id
     WHERE d.done_at IS NULL AND d.at <= now()
     ORDER BY d.at, d.action DESC   -- przy równym czasie zwrot przed odbiorem
  LOOP
    -- Działamy jako właściciel rezerwacji (auth.uid()), jak w aplikacji.
    PERFORM set_config('request.jwt.claim.sub', p.user_id::text, true);
    PERFORM set_config('request.jwt.claims',
                       json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
    BEGIN
      CASE p.action
        WHEN 'pickup' THEN
          PERFORM public.pickup_vehicle(
            p.reservation_id,
            (SELECT current_odometer_km FROM public.vehicles WHERE id = p.vehicle_id));
        WHEN 'return' THEN
          PERFORM public.return_vehicle(
            p.reservation_id,
            (SELECT odometer_start_km FROM public.trip_logs WHERE reservation_id = p.reservation_id)
              + p.distance_km);
        WHEN 'cancel' THEN
          PERFORM public.cancel_reservation(p.reservation_id, p.reason);
      END CASE;
      UPDATE demo.plan SET done_at = now()
       WHERE reservation_id = p.reservation_id AND action = p.action;
      done := done + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE demo.plan SET done_at = now(), error = SQLERRM
       WHERE reservation_id = p.reservation_id AND action = p.action;
    END;
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);

  -- Po tygodniu demo zadanie crona usuwa się samo.
  IF now() > '2026-12-19 00:00 Europe/Warsaw'::timestamptz
     AND NOT EXISTS (SELECT 1 FROM demo.plan WHERE done_at IS NULL) THEN
    BEGIN
      EXECUTE $q$SELECT cron.unschedule('autopula-demo-tydzien')$q$;
    EXCEPTION WHEN OTHERS THEN NULL;  -- brak pg_cron albo zadania
    END;
  END IF;

  RETURN done;
END;
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA demo FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION demo.tick() FROM PUBLIC, anon, authenticated;

-- pg_cron co 5 min (Supabase ma go w każdym planie). Bez niego: SELECT demo.tick(); ręcznie.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    EXECUTE $q$SELECT cron.schedule('autopula-demo-tydzien', '*/5 * * * *', 'SELECT demo.tick()')$q$;
  ELSE
    RAISE NOTICE 'pg_cron niedostępny — uruchamiaj SELECT demo.tick(); ręcznie.';
  END IF;
END;
$$;

-- Zaległe kroki od razu (jeśli skrypt uruchomiono w trakcie tygodnia).
SELECT demo.tick() AS wykonane_kroki;

COMMIT;

-- Kontrola
SELECT action, count(*) AS kroki,
       count(*) FILTER (WHERE done_at IS NOT NULL AND error IS NULL) AS wykonane,
       count(*) FILTER (WHERE error IS NOT NULL) AS bledy
  FROM demo.plan GROUP BY action ORDER BY action;
