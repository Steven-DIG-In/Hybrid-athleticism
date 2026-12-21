-- Supabase advisor: pin search_path on functions that left it open. None depends on it: handle_new_user names
-- public.profiles in full; the others touch no table (NOW() and COALESCE live in pg_catalog, always searched).
ALTER FUNCTION public.handle_new_user() SET search_path = '';
ALTER FUNCTION public.calculate_e1rm(numeric, integer, integer) SET search_path = '';
ALTER FUNCTION public.handle_updated_at() SET search_path = '';
ALTER FUNCTION public.update_updated_at_column() SET search_path = '';

-- mesocycle_domain_targets: made outside the migrations, never used by the app, 0 rows and no links (checked
-- 2026-12-21). RLS was on with no policy, so nothing but the service role could reach it anyway.
DROP TABLE IF EXISTS public.mesocycle_domain_targets;
