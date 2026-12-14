-- Blokada auta dla osoby z listy oczekujących widoczna w aplikacji.
--
-- Od 0020 zwolnione auto czeka 10 min na pierwszą osobę z kolejki. Aplikacja o tym nie
-- wiedziała: zajętość brała tylko z reservations, więc po czyimś zwrocie pokazywała auto
-- jako wolne, a dotknięcie kończyło się błędem „To auto czeka do 11:49 na osobę z listy”.
--
-- waitlist_holds() zwraca aktywne cudze blokady (auto, termin, do kiedy) — bez danych
-- osoby, bo listę oczekujących widzi tylko jej właściciel i admin (RLS z 0013). Własna
-- blokada nie jest zwracana: dla tej osoby auto jest wolne. Idempotentna.

CREATE OR REPLACE FUNCTION public.waitlist_holds()
RETURNS TABLE (id uuid, vehicle_id uuid, wanted_start timestamptz, wanted_end timestamptz, held_until timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT w.id, w.offered_vehicle_id, w.wanted_start, w.wanted_end, w.offer_expires_at
    FROM public.waitlist w
   WHERE w.status = 'waiting'
     AND w.offered_vehicle_id IS NOT NULL
     AND w.offer_expires_at > now()
     AND w.user_id IS DISTINCT FROM auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.waitlist_holds() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.waitlist_holds() TO authenticated;
