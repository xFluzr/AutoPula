-- Domena firmy wymuszana w bazie także dla kont, które już istnieją.
-- Dotąd baza sprawdzała domenę tylko przy zakładaniu konta (handle_new_user), a istniejące
-- konta odcinało proxy aplikacji. Kto był zalogowany przed zmianą domeny, miał jednak
-- ważny refresh token i mógł wołać API Supabase bezpośrednio, z pominięciem aplikacji.
--
-- Teraz przy każdej zmianie listy domen (set_allowed_email_domain w Deploy, skrypt demo)
-- i przy zmianie adresu konta:
-- - konto spoza domen dostaje blokadę Supabase Auth (banned_until = 2999-12-31), a jego
--   sesje i refresh tokeny są usuwane: nie zaloguje się i nie odświeży tokenu,
-- - blokadę zdejmujemy, gdy domena wróci na listę, przywracając poprzedni stan
--   (znaczniki domain_blocked i banned_before w raw_app_meta_data) — ręczny ban z panelu
--   Supabase zostaje,
-- - set_user_role() nie nada roli admina kontu spoza domeny,
-- - is_admin() wymaga dozwolonej domeny, więc uprawnienia admina znikają od razu, a nie
--   dopiero po wygaśnięciu tokenu dostępu (do 1 h).
-- Dane kont (rezerwacje, przejazdy, raporty) zostają. Idempotentne.

CREATE OR REPLACE FUNCTION public.email_domain_allowed(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.allowed_email_domains
     WHERE domain = split_part(lower(coalesce(p_email, '')), '@', 2)
  )
$$;

-- Nakłada / zdejmuje blokadę dla wszystkich kont według aktualnej listy domen.
CREATE OR REPLACE FUNCTION public.sync_domain_access()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  -- Blokada; poprzednią wartość banned_until (np. ręczny ban z panelu) zapamiętujemy,
  -- żeby przywrócić ją, gdy domena wróci na listę.
  UPDATE auth.users u
     SET banned_until = '2999-12-31 00:00+00', -- nie 'infinity': GoTrue (Go) nie odczyta takiej daty
         raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}')
                             || jsonb_build_object('domain_blocked', true, 'banned_before', u.banned_until)
   WHERE NOT public.email_domain_allowed(u.email)
     AND NOT coalesce((u.raw_app_meta_data ->> 'domain_blocked')::boolean, false);

  -- Sesje i refresh tokeny kont spoza domeny (tokeny także bez sesji — starsze GoTrue).
  DELETE FROM auth.sessions s
   USING auth.users u
   WHERE s.user_id = u.id AND NOT public.email_domain_allowed(u.email);
  DELETE FROM auth.refresh_tokens t
   USING auth.users u
   WHERE t.user_id = u.id::text AND NOT public.email_domain_allowed(u.email);

  -- Domena wróciła: przywracamy stan sprzed blokady.
  UPDATE auth.users u
     SET banned_until = (u.raw_app_meta_data ->> 'banned_before')::timestamptz,
         raw_app_meta_data = u.raw_app_meta_data - 'domain_blocked' - 'banned_before'
   WHERE public.email_domain_allowed(u.email)
     AND coalesce((u.raw_app_meta_data ->> 'domain_blocked')::boolean, false);
END;
$$;

-- Każda zmiana listy domen (INSERT/DELETE, także tymczasowa w skrypcie demo).
CREATE OR REPLACE FUNCTION public.trg_allowed_domains_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.sync_domain_access();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_allowed_domains_sync ON public.allowed_email_domains;
CREATE TRIGGER trg_allowed_domains_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.allowed_email_domains
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_allowed_domains_sync();

-- Zmiana adresu konta (np. przeniesienie kont demo na nową domenę).
CREATE OR REPLACE FUNCTION public.trg_auth_user_email_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.sync_domain_access();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_user_email_sync ON auth.users;
CREATE TRIGGER trg_auth_user_email_sync
  AFTER UPDATE OF email ON auth.users
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_auth_user_email_sync();

-- Admin tylko z dozwolonej domeny.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role = 'admin'
       AND public.email_domain_allowed(p.email)
  )
$$;

-- Rola admina tylko dla konta z domeny firmy (i tak nie miałoby uprawnień — is_admin wyżej).
CREATE OR REPLACE FUNCTION public.set_user_role(p_user_id uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Role nadaje tylko administrator.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('employee', 'admin') THEN
    RAISE EXCEPTION 'Nieznana rola.' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Blokada obu wierszy w stałej kolejności, potem ponowne sprawdzenie uprawnień:
  -- dwóch adminów odbierających sobie nawzajem role nie zostawi bazy bez admina.
  PERFORM 1 FROM public.profiles WHERE id IN (auth.uid(), p_user_id) ORDER BY id FOR UPDATE;
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Role nadaje tylko administrator.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO target FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono użytkownika.' USING ERRCODE = 'no_data_found';
  END IF;
  IF target.role = p_role THEN
    RETURN;
  END IF;
  IF target.id = auth.uid() THEN
    RAISE EXCEPTION 'Nie możesz odebrać roli administratora sobie — poproś innego administratora.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_role = 'admin' AND NOT public.email_domain_allowed(target.email) THEN
    RAISE EXCEPTION 'Konto spoza domeny firmy nie może być administratorem.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_role = 'admin' AND lower(target.email) LIKE 'demo.%' THEN
    RAISE EXCEPTION 'Konto demo nie może być administratorem.' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.profiles
     SET role = p_role,
         role_changed_at = now(),
         role_changed_by = auth.uid()
   WHERE id = target.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.email_domain_allowed(text)   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_domain_access()         FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_allowed_domains_sync()   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_auth_user_email_sync()   FROM PUBLIC, anon, authenticated;

-- Stan po wdrożeniu: zablokuj konta spoza obecnej listy.
SELECT public.sync_domain_access();
