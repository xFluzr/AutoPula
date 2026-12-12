-- AutoPula — domena z ENV, prywatność licznika, licznik auta nie cofa się.
-- Idempotentna.

-- ---------------------------------------------------------------------------
-- 1. Domena firmowa ustawiana z ALLOWED_EMAIL_DOMAIN (workflow deploy / ręcznie).
--    Tylko rola z uprawnieniami właściciela (postgres / service_role) może ją wywołać.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_allowed_email_domain(p_domain text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  d text := lower(trim(p_domain));
BEGIN
  IF d IS NULL OR d = '' OR d LIKE '%@%' OR d !~ '^[a-z0-9.-]+\.[a-z]{2,}$' THEN
    RAISE EXCEPTION 'Niepoprawna domena: %', p_domain USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM public.allowed_email_domains WHERE domain <> d;
  INSERT INTO public.allowed_email_domains (domain) VALUES (d) ON CONFLICT DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_allowed_email_domain(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Stan licznika widoczny tylko dla admina i osoby z aktywną rezerwacją auta
--    (wymaganie: liczniki i przebiegi tylko swoje). Zajętość aut widzą wszyscy.
-- ---------------------------------------------------------------------------
REVOKE SELECT ON public.vehicles FROM anon, authenticated;
GRANT SELECT (id, name, plate_number, is_active) ON public.vehicles TO authenticated;

CREATE OR REPLACE FUNCTION public.vehicle_odometers()
RETURNS TABLE (vehicle_id uuid, current_odometer_km integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT v.id, v.current_odometer_km
    FROM public.vehicles v
   WHERE public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.reservations r
         WHERE r.vehicle_id = v.id
           AND r.user_id = auth.uid()
           AND r.status IN ('booked', 'in_progress')
      );
$$;

REVOKE EXECUTE ON FUNCTION public.vehicle_odometers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vehicle_odometers() TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Licznik auta nie może się cofnąć — także przy ręcznej edycji przez admina.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_odometer_rollback()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.current_odometer_km < OLD.current_odometer_km THEN
    RAISE EXCEPTION 'current_odometer_km cannot decrease (% -> %)',
      OLD.current_odometer_km, NEW.current_odometer_km
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vehicles_odometer_no_rollback ON public.vehicles;
CREATE TRIGGER trg_vehicles_odometer_no_rollback
  BEFORE UPDATE OF current_odometer_km ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_odometer_rollback();
