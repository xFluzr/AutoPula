-- Firmy, do których przypisane są auta, oraz dodawanie aut i zdjęć przez administratora.
--
-- Przypisanie auta do firmy widzi każdy zalogowany, zmienia je tylko admin (RLS).
-- Istniejące auta zostają bez firmy, dopóki admin ich nie przypisze: baza nie zgaduje nazw.
-- Zdjęcia leżą w Supabase Storage (bucket `vehicles`), w tabeli jest tylko ścieżka pliku.
-- Idempotentna.

-- ---------------------------------------------------------------------------
-- 1. Firmy
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.companies (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name  text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80)
);

-- „Alfa” i „ALFA” to ta sama firma.
CREATE UNIQUE INDEX IF NOT EXISTS companies_name_key ON public.companies (lower(name));

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS companies_select ON public.companies;
CREATE POLICY companies_select ON public.companies
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS companies_admin_insert ON public.companies;
CREATE POLICY companies_admin_insert ON public.companies
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.companies FROM anon, authenticated;
GRANT SELECT, INSERT ON public.companies TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Auto: firma, zdjęcie, od kiedy we flocie
-- ---------------------------------------------------------------------------
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS company_id uuid NULL REFERENCES public.companies(id);
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS photo_path text NULL;

-- Od kiedy auto liczy się do pojemności floty w raporcie (0029). NULL = od zawsze: dotyczy aut
-- sprzed tej migracji. Wartość domyślna osobno, żeby nie dostały jej istniejące wiersze.
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS in_fleet_since date NULL;
ALTER TABLE public.vehicles ALTER COLUMN in_fleet_since
  SET DEFAULT (now() AT TIME ZONE 'Europe/Warsaw')::date;

CREATE INDEX IF NOT EXISTS idx_vehicles_company ON public.vehicles (company_id);

-- „RZE 1A2B” i „RZE1A2B” to ta sama rejestracja.
CREATE UNIQUE INDEX IF NOT EXISTS vehicles_plate_compact_key
  ON public.vehicles (replace(upper(plate_number), ' ', ''));

-- Licznik dalej tylko przez vehicle_odometers() (0003).
GRANT SELECT (company_id, photo_path, in_fleet_since) ON public.vehicles TO authenticated;

CREATE OR REPLACE FUNCTION public.normalize_vehicle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.name := regexp_replace(btrim(NEW.name), '\s+', ' ', 'g');
  NEW.plate_number := upper(regexp_replace(btrim(NEW.plate_number), '\s+', ' ', 'g'));
  IF NEW.name = '' OR char_length(NEW.name) > 60 THEN
    RAISE EXCEPTION 'vehicle: Podaj nazwę auta (do 60 znaków).' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.plate_number !~ '^[A-Z0-9][A-Z0-9 -]{1,10}[A-Z0-9]$' THEN
    RAISE EXCEPTION 'vehicle: Niepoprawny numer rejestracyjny: litery i cyfry, np. RZE 1A2B.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vehicles_normalize ON public.vehicles;
CREATE TRIGGER trg_vehicles_normalize
  BEFORE INSERT OR UPDATE OF name, plate_number ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.normalize_vehicle();

REVOKE EXECUTE ON FUNCTION public.normalize_vehicle() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Zdjęcia: odczyt publiczny (adres w <img>), zapis tylko admin.
--    Limit rozmiaru i typ pliku pilnuje Storage, nie tylko formularz.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('vehicles', 'vehicles', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- FOR ALL: usunięcie starego zdjęcia w Storage wymaga też SELECT.
DROP POLICY IF EXISTS vehicle_photos_admin ON storage.objects;
CREATE POLICY vehicle_photos_admin ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'vehicles' AND public.is_admin())
  WITH CHECK (bucket_id = 'vehicles' AND public.is_admin());
