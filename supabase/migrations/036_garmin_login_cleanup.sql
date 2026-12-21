-- Garmin now comes from the read-only Personal API key (034). The old email/password login is gone from the app,
-- so its functions and its empty tables go too. Checked live 2026-12-21: garmin_credentials 0 rows,
-- garmin_activities_legacy 0 rows, no garmin_% secrets in the vault, no foreign keys or views use either table.
DROP FUNCTION IF EXISTS public.store_garmin_credentials(text, text);
DROP FUNCTION IF EXISTS public.disconnect_garmin();
DROP FUNCTION IF EXISTS public.read_secret(uuid);
DROP TABLE IF EXISTS public.garmin_credentials;
DROP TABLE IF EXISTS public.garmin_activities_legacy;

-- Security definer functions were executable by signed-out callers (Supabase advisor).
-- close_mesocycle is still used by the app, signed in, and checks auth.uid(): signed-in only.
REVOKE EXECUTE ON FUNCTION public.close_mesocycle(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_mesocycle(uuid, jsonb) TO authenticated;
-- handle_new_user only runs as the new-user trigger, which needs no EXECUTE grant: nobody calls it directly.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
