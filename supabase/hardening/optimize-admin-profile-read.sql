-- Avoid converting the entire large JSON document to a composite once per
-- output column. Keep the same authorization, output type, and redaction.
create or replace function public.admin_profiles_read()
returns setof public.profiles
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query
    select p.id, p.email, p.full_name, p.role_label, p.account_kind, p.status,
      p.member_since, p.branch_name, p.advisor_name,
      coalesce(p.profile_data, '{}'::jsonb) - 'password' - 'pin',
      p.created_at, p.updated_at, p.access_version
    from public.profiles p order by p.updated_at desc;
end;
$$;
