-- Admin nadaje i odbiera rolę administratora w aplikacji (wcześniej tylko SQL Editor).
-- Zmiana roli wyłącznie przez set_user_role(); bezpośredni UPDATE na profiles jest
-- odebrany (aplikacja go nie używa), więc nikt nie obejdzie zasad poniżej:
-- - tylko admin zmienia role,
-- - admin nie odbierze roli sobie — w bazie zawsze zostaje co najmniej jeden admin
--   (blokada wierszy chroni też przed dwoma adminami odbierającymi sobie role naraz),
-- - konto demo (adres "demo.…") nie zostanie adminem: Supabase łączy konta po e-mailu,
--   więc rola na koncie demo trafiłaby do każdego, kto założy taki adres,
-- - kto i kiedy ostatnio zmienił rolę, zapisuje się w profilu.
-- Idempotentne.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS role_changed_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL;

-- Rola tylko przez RPC.
DROP POLICY IF EXISTS profiles_admin_update ON public.profiles;
REVOKE UPDATE ON public.profiles FROM authenticated;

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

REVOKE EXECUTE ON FUNCTION public.set_user_role(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_user_role(uuid, text) TO authenticated;
