-- Kilka dozwolonych domen naraz, np. 'cepixel.com,gmail.com' (docelowa domena firmy
-- + tymczasowy dostęp na czas prac). ALLOWED_EMAIL_DOMAIN może być listą po przecinku.
-- Ta sama sygnatura co w migracji 0003, więc workflow i wywołania się nie zmieniają. Idempotentna.

CREATE OR REPLACE FUNCTION public.set_allowed_email_domain(p_domain text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  domains text[];
BEGIN
  SELECT coalesce(array_agg(DISTINCT d), '{}')
    INTO domains
    FROM (
      SELECT ltrim(lower(trim(x)), '@') AS d
        FROM unnest(string_to_array(coalesce(p_domain, ''), ',')) AS x
    ) s
   WHERE d <> '';

  IF cardinality(domains) = 0 THEN
    RAISE EXCEPTION 'Podaj co najmniej jedną domenę.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(domains) d WHERE d !~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$') THEN
    RAISE EXCEPTION 'Niepoprawna domena: %', p_domain USING ERRCODE = 'check_violation';
  END IF;

  DELETE FROM public.allowed_email_domains WHERE domain <> ALL (domains);
  INSERT INTO public.allowed_email_domains (domain)
    SELECT unnest(domains)
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_allowed_email_domain(text) FROM PUBLIC, anon, authenticated;
