-- Emergency containment applied to project vbsudrwjxasfkjmbxhyo.
-- This intentionally blocks the existing browser app from reading/writing
-- profiles until a server-authorized admin flow and appropriate RLS are ready.
-- It does not delete any rows and does not invalidate service-role credentials.
-- Rotate/revoke any previously exposed privileged keys separately.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
