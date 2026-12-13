-- Powiadomienia na żywo: nowy wiersz w notifications trafia od razu do przeglądarki adresata
-- (Supabase Realtime, postgres_changes). Realtime stosuje RLS, więc każdy dostaje tylko swoje.
-- Aplikacja dalej odpytuje co 30 s — to zapas, gdy połączenie na żywo zerwie się na telefonie.
-- Idempotentna: tabela trafia do publikacji tylko raz; bez publikacji (np. testy) nic nie robi.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;
