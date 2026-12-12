-- Jawne uprawnienia tabel dla roli authenticated. Nowe projekty Supabase nie zawsze
-- nadają je domyślnie (objaw: 403 / "permission denied for table profiles").
-- Co faktycznie wolno, i tak decydują polityki RLS z migracji 0002. Idempotentne.

REVOKE ALL ON public.profiles, public.reservations, public.trip_logs,
              public.allowed_email_domains FROM anon;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reservations TO authenticated;
GRANT SELECT ON public.trip_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.allowed_email_domains TO authenticated;

-- vehicles: odczyt tylko kolumn publicznych (licznik przez vehicle_odometers(), migracja 0003),
-- zapis dla admina przez politykę vehicles_admin_write.
GRANT SELECT (id, name, plate_number, is_active) ON public.vehicles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.vehicles TO authenticated;
