-- Rejestracja tylko przez Google i tylko z domeny firmy (ALLOWED_EMAIL_DOMAIN).
-- Każdy nowy użytkownik z dozwolonej domeny dostaje przy pierwszym logowaniu profil pracownika.
-- Inne adresy nie mogą założyć konta (trigger przerywa INSERT do auth.users). Bez wyjątków. Idempotentna.

-- Lista wyjątków nie jest używana — sprzątamy, jeśli została ręcznie utworzona.
DROP FUNCTION IF EXISTS public.set_allowed_emails(text);
DROP TABLE IF EXISTS public.allowed_emails;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  user_email  text := lower(NEW.email);
  user_domain text := split_part(lower(NEW.email), '@', 2);
  display     text;
BEGIN
  IF user_email IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.allowed_email_domains WHERE domain = user_domain
  ) THEN
    RAISE EXCEPTION 'Adres % nie należy do dozwolonej domeny firmowej', NEW.email
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  display := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(user_email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (NEW.id, user_email, display, 'employee')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
