-- Read-only directory for explicitly provisioned Supabase Auth users.
-- Applied to the connected project; the admin user ID was provisioned separately
-- and is deliberately not hard-coded here. This does not grant table access and
-- does not expose profile_data (which contains credentials and other secrets).
-- The application does not yet call this function.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.profile_directory_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
REVOKE ALL ON TABLE private.profile_directory_admins FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_profile_directory()
RETURNS TABLE (email text, full_name text, account_kind text, status text, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM private.profile_directory_admins a WHERE a.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.email, p.full_name, p.account_kind, p.status, p.updated_at
    FROM public.profiles p ORDER BY p.updated_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_profile_directory() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_profile_directory() TO authenticated;
