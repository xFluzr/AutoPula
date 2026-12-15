-- Powiadomienie dla spóźnionego kierowcy wskazuje właściwy przycisk: „Zwrot kluczyków”.
-- W 0021 było „Zwróć auto”, a takiego przycisku w aplikacji nie ma. Reszta bez zmian. Idempotentna.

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
               THEN format('Zwrot był planowany na %s, a od tej godziny auto ma kolejną rezerwację. Wróć i naciśnij „Zwrot kluczyków”.', until_txt)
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
