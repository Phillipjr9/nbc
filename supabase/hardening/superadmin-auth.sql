-- Applied to the connected project with a separately provisioned, verified
-- auth.users.id. This file creates no admins and grants no profile access.
-- The super-admin UI and profile operations still require a secure rollout.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.superadmins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
REVOKE ALL ON TABLE private.superadmins FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM private.superadmins WHERE user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO authenticated;
