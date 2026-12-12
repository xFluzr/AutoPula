-- Uzupełnia profile kont z auth.users utworzonych przed triggerem handle_new_user
-- (np. logowanie przed wdrożeniem migracji). Bez profilu aplikacja traktuje
-- użytkownika jak niezalogowanego. Idempotentne: dodaje tylko brakujące wiersze
-- i tylko dla adresów z dozwolonej domeny.

INSERT INTO public.profiles (id, email, full_name)
SELECT
  u.id,
  lower(u.email),
  COALESCE(
    NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(u.raw_user_meta_data ->> 'name'), ''),
    split_part(lower(u.email), '@', 1)
  )
FROM auth.users u
WHERE u.email IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.allowed_email_domains d
    WHERE d.domain = split_part(lower(u.email), '@', 2)
  )
ON CONFLICT (id) DO NOTHING;
