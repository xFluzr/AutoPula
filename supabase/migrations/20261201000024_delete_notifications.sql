-- Pracownik usuwa własne powiadomienia (pojedynczo albo wszystkie).
--
-- Dotąd powiadomienia dało się tylko oznaczyć jako przeczytane: lista rosła, a stare
-- „Zwolniło się auto” sprzed kilku dni zasłaniały nowe. Teraz każdy może usunąć swoje
-- (RLS: tylko user_id = auth.uid()); cudzych nie widzi ani nie usunie. Idempotentna.

DROP POLICY IF EXISTS notifications_delete ON public.notifications;
CREATE POLICY notifications_delete ON public.notifications
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

GRANT DELETE ON public.notifications TO authenticated;
